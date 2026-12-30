import {
  inject,
  CraftInjector,
  provideAppStart,
  runInCraftContext,
  type CraftProviders,
  type Provider,
} from './host/craft-compat';
import { ɵcraftValueService } from './craft-service';
import type { CraftRoutePhase } from './craft-route-exceptions';
import { isCraftDevelopment } from './craft-runtime-mode';
import {
  ɵinjectCraftRouterRuntime,
  type CraftRouterEvent,
} from './craft-router-tokens';

export type CraftRouterTraceStage =
  | 'match'
  | 'guard'
  | 'holdUntil'
  | 'navigateWhen'
  | 'exceptionHandler';

export type CraftRouterTraceContext = Readonly<{
  kind: 'routerEvent' | 'routeChain' | 'routeStage';
  phase: 'event' | 'run';
  eventName?: string;
  event?: CraftRouterEvent;
  navigationOptions?: Readonly<{
    replaceUrl?: boolean;
    skipLocationChange?: boolean;
  }>;
  stage?: CraftRouterTraceStage;
  /** The name of the reaction, for the stage `navigateWhen`. */
  reaction?: string;
  routePhase?: CraftRoutePhase;
  url?: string;
}>;

export type CraftRouterTraceWrapper = (
  context: CraftRouterTraceContext,
  next: () => unknown,
) => unknown;

const craftRouterTraceService = ɵcraftValueService(
  { name: 'CraftRouterTraces', providedIn: 'toProvide', collection: true },
  (inputs: { $provided?: CraftRouterTraceWrapper }) =>
    inputs.$provided ? [inputs.$provided] : [],
) as unknown as {
  provideCraftRouterTraces: (value?: CraftRouterTraceWrapper) => unknown;
  CRAFT_ROUTER_TRACES_META_DATA: {
    inject(): readonly CraftRouterTraceWrapper[];
  };
};

export const ɵinjectCraftRouterTraces = (
  injector?: CraftInjector,
): readonly CraftRouterTraceWrapper[] => {
  try {
    return injector
      ? runInCraftContext(injector, () =>
          craftRouterTraceService.CRAFT_ROUTER_TRACES_META_DATA.inject(),
        )
      : craftRouterTraceService.CRAFT_ROUTER_TRACES_META_DATA.inject();
  } catch {
    return [];
  }
};

const routerTraceListeners = new WeakSet<CraftInjector>();

type CraftRouterEvents = {
  subscribe(fn: (event: CraftRouterEvent) => void): { unsubscribe(): void };
};

function craftRouterEvents(router: object): CraftRouterEvents | undefined {
  const events = (router as { events?: CraftRouterEvents }).events;
  return events && typeof events.subscribe === 'function' ? events : undefined;
}

export function provideCraftRouterTrace(
  wrapper: CraftRouterTraceWrapper,
): (Provider | CraftProviders)[] {
  return [
    craftRouterTraceService.provideCraftRouterTraces(wrapper) as Provider,
    provideAppStart(() => {
      const injector = inject(CraftInjector);
      if (!isCraftDevelopment(injector)) {
        return;
      }
      const router = ɵinjectCraftRouterRuntime();
      const events = router ? craftRouterEvents(router) : undefined;

      if (!router || !events || routerTraceListeners.has(injector)) {
        return;
      }
      routerTraceListeners.add(injector);

      events.subscribe((event) => {
        const extras = router.getCurrentNavigation()?.extras;
        executeCraftRouterTrace(
          injector,
          {
            kind: 'routerEvent',
            phase: 'event',
            eventName: event.type,
            event,
            url: event.url,
            ...(extras?.replaceUrl === undefined &&
            extras?.skipLocationChange === undefined
              ? {}
              : {
                  navigationOptions: {
                    ...(extras.replaceUrl === undefined
                      ? {}
                      : { replaceUrl: extras.replaceUrl }),
                    ...(extras.skipLocationChange === undefined
                      ? {}
                      : { skipLocationChange: extras.skipLocationChange }),
                  },
                }),
          },
          () => undefined,
        );
      });
    }),
  ];
}

export function executeCraftRouterTrace<Value>(
  injector: CraftInjector,
  context: CraftRouterTraceContext,
  next: () => Value,
): Value {
  if (!isCraftDevelopment(injector)) {
    return next();
  }
  const wrappers = ɵinjectCraftRouterTraces(injector);
  if (wrappers.length === 0) {
    return next();
  }

  const run = (index: number): Value => {
    if (index === wrappers.length) {
      return next();
    }

    const wrapper = wrappers[index];
    return wrapper(context, () => run(index + 1)) as Value;
  };

  return runInCraftContext(injector, () => run(0));
}
