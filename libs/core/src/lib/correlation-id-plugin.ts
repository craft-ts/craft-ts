import {
  DestroyRef,
  inject,
  CraftInjector,
  provideAppStart,
  runInCraftContext,
  untracked,
  type CraftProviders,
  type Provider,
} from './host/craft-compat';
import {
  createCorrelationIdService,
  ɵcorrelationIdForDomEvent,
  getCurrentStartCorrelationId,
  setCurrentStartCorrelationId,
} from './correlation-id';
import {
  ɵinjectCorrelationIdService,
  ɵinjectCorrelationIdServiceIn,
  provideCorrelationIdService,
} from './correlation-id';
import {
  provideCraftDomEventHook,
  type CraftDomEventHook,
} from './dom-event-hook';
import { SERVICE_YIELD_REQUEST_MARKER } from './craft-generator-runtime';
import { ɵHOST_TAG_LIST } from './craft-service';
import { provideFnWrapper, type FnWrapper } from './fn-wrapper';
import { ɵinjectCraftTemporalRuntime } from './temporal-runtime';

const correlationIdDomEventHook: CraftDomEventHook = (interaction, next) => {
  const service = ɵinjectCorrelationIdService();
  ɵcorrelationIdForDomEvent(
    interaction.event,
    service,
    interaction.interactionName,
  );
  return next();
};

const POPSTATE_COUNTER_KEY = '__craftTsNavCounter';

function initPopstateTracking(injector: CraftInjector): void {
  if (typeof window === 'undefined') return;

  // Initialize navigation counter in history state
  const currentState = window.history.state ?? {};
  const initialCounter = (currentState[POPSTATE_COUNTER_KEY] as number) ?? 0;
  if (currentState[POPSTATE_COUNTER_KEY] === undefined) {
    window.history.replaceState(
      { ...currentState, [POPSTATE_COUNTER_KEY]: initialCounter },
      '',
    );
  }

  let lastCounter = initialCounter;

  const onPopState = (event: PopStateEvent) => {
    const state = event.state ?? {};
    const newCounter = (state[POPSTATE_COUNTER_KEY] as number) ?? 0;

    runInCraftContext(injector, () => {
      const service = ɵinjectCorrelationIdService();
      if (service) {
        const prefix = newCounter > lastCounter ? 'nav-forward' : 'nav-back';
        service.generateAndSet(prefix);
      }
    });

    lastCounter = newCounter;
  };
  window.addEventListener('popstate', onPopState);
  inject(DestroyRef).onDestroy(() =>
    window.removeEventListener('popstate', onPopState),
  );
}

// FnWrapper that captures lastCorrelationId at generator invocation time
const correlationIdFnWrapper: FnWrapper = function* (factory, thisArg, args) {
  const service = (yield {
    [SERVICE_YIELD_REQUEST_MARKER]: true,
    providedIn: 'function' as const,
    resolve: (injector: CraftInjector) => {
      const hostTags = injector.get(ɵHOST_TAG_LIST, []);
      const hostName = hostTags[hostTags.length - 1] ?? '';
      // Resolving CorrelationIdService also runs its factory through every
      // FnWrapper. Resolving the service here while its own factory is in
      // flight would recursively instantiate the same provider.
      if (
        hostName === 'service:CorrelationIdService' ||
        hostName.startsWith('service:CorrelationIdService#')
      ) {
        return null;
      }
      return ɵinjectCorrelationIdServiceIn(injector);
    },
  }) as ReturnType<typeof createCorrelationIdService> | null;

  // Untracked, and this is load-bearing: this wrapper runs inside EVERY craft
  // factory execution, template bindings included, so a tracked read here
  // subscribes every binding in the application to `lastCorrelationId`. The DOM
  // event hook writes that signal on every interaction — so one click would
  // invalidate every binding on the page, whatever its real dependencies.
  // The correlation id is ambient observability metadata: it describes the
  // computation, it is never an input to it.
  const startCorrelationId =
    untracked(() => service?.lastCorrelationId()) ?? null;
  // The start id is this generator's only while it runs: set before each of
  // its synchronous steps, given back after. Held across a suspension (a
  // request awaited, a resource pending), it became the start id of
  // everything that ran meanwhile — a countdown's tick recorded as the click
  // whose cart sync was in flight.
  const step = <R>(run: () => R): R => {
    const previous = getCurrentStartCorrelationId();
    setCurrentStartCorrelationId(startCorrelationId);
    try {
      return run();
    } finally {
      setCurrentStartCorrelationId(previous);
    }
  };
  const iterator = step(() =>
    (
      factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
    ).apply(thisArg as object, args),
  );
  let next = step(() => iterator.next());
  let finished = false;
  try {
    for (;;) {
      if (next.done) {
        finished = true;
        return next.value;
      }
      let sent: unknown;
      try {
        sent = yield next.value;
      } catch (error) {
        next = step(() => iterator.throw(error));
        continue;
      }
      next = step(() => iterator.next(sent));
    }
  } catch (error) {
    finished = true;
    throw error;
  } finally {
    // Closed by its caller while suspended: close it too, as `yield*` did.
    if (!finished) step(() => iterator.return(undefined));
  }
};

export function provideCorrelationIdTracking(): (Provider | CraftProviders)[] {
  return [
    provideCorrelationIdService(
      createCorrelationIdService(ɵinjectCraftTemporalRuntime()),
    ),
    provideCraftDomEventHook(correlationIdDomEventHook),
    provideAppStart(() => {
      initPopstateTracking(inject(CraftInjector));
    }),
    provideFnWrapper(
      'Warning: dependency injection here is not type-safe and may fail at runtime',
      correlationIdFnWrapper,
    ),
  ];
}
