import {
  craftUntracked as untracked,
  type CraftProviders,
  type Provider,
  CraftInjector,
} from '@craft-ts/core';
import { ɵinject as inject } from '@craft-ts/core/internal';
import {
  CraftCircularDependencyError,
  Console,
  craftException,
  executeGeneratorCompatibleFactory,
  isCraftGenShortCircuit,
  isCraftNotSettled,
  provideCraftHttpTrace,
  provideCraftRouterTrace,
  provideCraftDomEventHook,
  provideTemplateTrace,
  type CraftHttpTraceWrapper,
  type CraftRouterTraceWrapper,
  type TemplateTraceContext,
} from '@craft-ts/core';

let logging = false;

function optionalCraftInjector(): CraftInjector | undefined {
  try {
    return inject(CraftInjector);
  } catch {
    return undefined;
  }
}

function isDestroyedInjector(injector: CraftInjector): boolean {
  return (
    'destroyed' in injector &&
    (injector as CraftInjector & { destroyed?: boolean }).destroyed === true
  );
}

function logTrace(
  label: string,
  value: unknown,
  injector?: CraftInjector,
): void {
  if (logging) {
    return;
  }

  const resolvedInjector = injector ?? optionalCraftInjector();
  if (!resolvedInjector || isDestroyedInjector(resolvedInjector)) {
    return;
  }

  logging = true;
  try {
    untracked(() =>
      executeGeneratorCompatibleFactory({
        factory: function* () {
          yield* Console.log(label, value);
        },
        thisArg: undefined,
        args: [],
        getInjector: () => resolvedInjector,
        invalidYieldErrorMessage: 'Demo tracing yielded an invalid value',
        multipleAppStartErrorMessage:
          'Demo tracing cannot register multiple app-start hooks',
      }),
    );
  } catch {
    // Tracing must never leak teardown or injection-context failures into the app.
  } finally {
    logging = false;
  }
}

function logTemplateTrace(context: TemplateTraceContext): void {
  logTrace('[trace:template]', context);
}

/**
 * Control-flow signals, not failures: a `CraftGenShortCircuit` is on its way to
 * a `catchNode`, a `CraftNotSettled` to a `pendingNode`. Turning them into an
 * `UNEXPECTED_ERROR` here would strand them — the boundary never sees them and
 * the fabricated exception renders in their place.
 */
function isCraftControlFlow(error: unknown): boolean {
  return (
    error instanceof CraftCircularDependencyError ||
    isCraftGenShortCircuit(error) ||
    isCraftNotSettled(error)
  );
}

function traceAsync<T>(label: string, context: unknown, next: () => T): T {
  // Promise callbacks run after Angular's synchronous injection context has
  // ended. Capture the injector while the wrapper is still in that context so
  // the completion/error logs can reuse it safely.
  const injector = inject(CraftInjector);

  logTrace(`${label}:start`, context, injector);
  try {
    const result = next();
    if (isPromiseLike(result)) {
      return result.then(
        (value) => {
          logTrace(`${label}:end`, { context, result: value }, injector);
          return value;
        },
        (error) => {
          if (isCraftControlFlow(error)) {
            throw error;
          }
          logTrace(`${label}:error`, { context, error }, injector);
          return craftException({ _tag: 'UNEXPECTED_ERROR' }, { error });
        },
      ) as T;
    }
    logTrace(`${label}:end`, { context, result }, injector);
    return result;
  } catch (error) {
    if (isCraftControlFlow(error)) {
      throw error;
    }
    logTrace(`${label}:error`, { context, error }, injector);
    return craftException({ _tag: 'UNEXPECTED_ERROR' }, { error }) as T;
  }
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'then' in value &&
    typeof value.then === 'function'
  );
}

const demoRouterTrace: CraftRouterTraceWrapper = (context, next) =>
  traceAsync('[trace:router]', context, next);

const demoHttpTrace: CraftHttpTraceWrapper = (context, next) =>
  traceAsync('[trace:http]', context, next);

export function provideDemoTracing(): (Provider | CraftProviders)[] {
  return [
    provideTemplateTrace((context, next) => {
      logTemplateTrace(context);
      return next();
    }),
    provideCraftRouterTrace(demoRouterTrace),
    provideCraftHttpTrace(demoHttpTrace),
    provideCraftDomEventHook((interaction, next) =>
      traceAsync('[trace:dom]', interaction, next),
    ),
  ];
}
