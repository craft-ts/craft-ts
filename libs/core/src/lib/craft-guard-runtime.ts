import { ɵhandleCraftError } from './craft-report-error';
import {
  computed,
  CraftErrorHandler,
  CraftInjector,
  runInCraftContext,
  untracked,
} from './host/craft-compat';
import type { CraftRouter, CraftUrlTree } from './craft-router';
import { runCraftCleanups } from './lifecycle';

/**
 * The router surface the route chain actually uses — the three navigation
 * methods it binds onto the exception handler context. Exported so callers and
 * tests can supply a router without introducing an application token.
 */
export type CraftRouteRouterLike = {
  readonly url?: string;
  createUrlTree: (...args: any[]) => unknown;
  navigate: (...args: any[]) => Promise<boolean>;
  navigateByUrl: (...args: any[]) => Promise<boolean>;
};
import { isCraftException, type AnyCraftException } from './craft-exception';
import {
  craftExceptionOutcomeApi,
  type CraftExceptionComponentInput,
  type CraftExceptionHandlerContext,
  type CraftExceptionOutcome,
  type CraftRoutePhase,
} from './craft-route-exceptions';
import { isGenerator, isGuardAwaitRequest } from './craft-generator-runtime';
import { isCraftNotSettled } from './craft-settled';
import { ɵidleWaitOfRoute } from './craft-idle-wait';
import { craftSignal, craftWatch } from './host/craft-signal';
import { ɵinjectCraftPlatform } from './craft-platform';
import {
  ɵwithActiveReactiveReader,
  type ReactiveReadRequest,
} from './reactive-read';
import { waitUntilTrue } from './stream-kernel';
import {
  driveCraftProgramAsync,
  isResourceSettled,
  pumpCraftProgramSync,
  ɵretriedYield,
  type CraftProgramPumpOptions,
  type CraftProgramSettledStep,
  type CraftProgramStep,
} from './craft-program-runtime';
import { executeCraftRouterTrace } from './craft-router-trace';

const GUARD_INVALID_YIELD_ERROR_MESSAGE =
  'craft route guards can only yield craftService dependencies, exposed dependency helpers, reactive reads, or an craftUntilSettled/craftUntilDefined await request.';

const GUARD_PUMP_OPTIONS: CraftProgramPumpOptions = {
  invalidYieldErrorMessage: GUARD_INVALID_YIELD_ERROR_MESSAGE,
};

/** What keeps a read from answering: `undefined` once it no longer suspends. */
function suspensionOf({ identity, read }: ReactiveReadRequest) {
  try {
    ɵwithActiveReactiveReader(identity, read);
  } catch (failure) {
    if (isCraftNotSettled(failure)) return failure;
  }
  return undefined;
}

/**
 * At the entry of a page, and in a `redirectTo`, a read that has no value yet suspends the stage, then
 * is made again.
 */
export function ɵentryPumpOptions(
  injector: CraftInjector,
  awaited: Set<object> | undefined,
  /** Without it, the wait says nothing: the router always has an address. */
  route: string | undefined,
  /** Aborted once the wait is given up, which only the diagnostic hears. */
  abortSignal?: AbortSignal,
): CraftProgramPumpOptions {
  const reportIdleWait =
    route === undefined ? undefined : ɵidleWaitOfRoute(route);
  return {
    ...GUARD_PUMP_OPTIONS,
    reportIdleWait,
    onSettleAwait: (key) => awaited?.add(key),
    readReactive: (request, resolve) => {
      try {
        return { value: resolve() };
      } catch (error) {
        if (!isCraftNotSettled(error)) throw error;
        // A server render starts a query only when something needs it.
        runInCraftContext(injector, () =>
          ɵinjectCraftPlatform(),
        )?.serverResources?.decide(error.source, 'block');
        // Over once the read no longer suspends, whatever it then gives, since a
        // resolved source may still be held back. Over too when it suspends on
        // another source, which a computed reads next: that one must be decided
        // in its turn.
        const moved = computed(() => {
          const now = suspensionOf(request);
          return !now || now.source !== error.source;
        });
        const retry = waitUntilTrue(moved, injector);
        const stopReporting = reportIdleWait?.({
          injector,
          idle: () => {
            const now = suspensionOf(request);
            return now?.source === error.source && now.reason === 'idle';
          },
          source: error.source,
          abortSignal,
        });
        return {
          retryAfter: stopReporting ? retry.finally(stopReporting) : retry,
        };
      }
    },
  };
}

/** The steps of a route that decide whether its target may be displayed. */
export type CraftRouteStage = 'match' | 'guard' | 'holdUntil';

const STAGE_ANSWERS: Record<CraftRouteStage, string> = {
  match: 'canMatch must answer `true`',
  guard: 'canActivate must answer `true` or an object, the guarded data',
  holdUntil: 'holdUntil must end without a value of its own',
};

/**
 * What a stage that ended with `value` decides: `null` when it lets the
 * navigation go on, the outcome that stops it otherwise.
 *
 * It lists what allows, never what refuses: an answer nobody thought of
 * (`undefined`, `0`, a promise left unresolved...) stops the navigation. The
 * caller deals with a `craftException` first, since only it has the handlers.
 */
export function refusalOf(
  stage: CraftRouteStage,
  value: unknown,
): RouteChainOutcome | null {
  if (stage === 'holdUntil' ? value === undefined : value === true) return null;
  if (stage === 'guard' && isGuardedData(value)) return null;
  if (value === false) return { kind: 'stay' };
  if (isRedirectTree(value)) return { kind: 'redirect', target: value };
  return {
    kind: 'thrownError',
    error: isCraftException(value)
      ? value
      : new Error(
          `A route was not activated: ${STAGE_ANSWERS[stage]}, not ${describeAnswer(value)}. Answer \`false\`, a redirection or a craftException to refuse.`,
        ),
  };
}

function isRedirectTree(value: unknown): value is CraftUrlTree {
  return (
    typeof value === 'object' && value !== null && '__craftUrlTree' in value
  );
}

function isGuardedData(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !isCraftException(value) &&
    !isRedirectTree(value) &&
    !isGenerator(value) &&
    typeof (value as { then?: unknown }).then !== 'function'
  );
}

function describeAnswer(value: unknown): string {
  if (value === null || value === undefined) return String(value);
  if (isGenerator(value)) return 'a generator that was not run';
  return typeof value === 'object' ? 'this object' : `a ${typeof value}`;
}

/**
 * The result of a synchronous guard re-evaluation (reactive "live" guards):
 * - `valid` — the guard answered something that allows (see {@link refusalOf});
 * - `refused` — it answered something else, or threw;
 * - `exception` — the guard short-circuited / returned a `craftException`;
 * - `pending` — the guard suspended on a not-yet-settled `craftUntilSettled` (cannot be
 *   resolved synchronously) — the reactive check treats this as "still valid".
 */
export type CraftGuardSyncResult =
  | { kind: 'valid'; value: unknown }
  | { kind: 'refused'; outcome: RouteChainOutcome }
  | { kind: 'exception'; exception: AnyCraftException }
  | { kind: 'pending' };

// Goes on past the waits that are over, as long as they are about a resource
// the guard already waited for when the page was entered. Any other one is new
// at each run, such as a query the guard creates: following it would start the
// next one, without end. It is not even read, so that nothing subscribes to it.
//
// A read that has no value yet throws `CraftNotSettled` and leaves the program
// on its `yield`: `suspended` is told which one. It is probed without
// subscribing, so that the run which creates a query is not the one its answer
// starts again.
function pumpPastSettled(
  iterator: Generator<unknown, unknown, unknown>,
  injector: CraftInjector,
  awaited: ReadonlySet<object>,
  resume: unknown,
  suspended: ((request: ReactiveReadRequest) => void) | undefined,
): CraftProgramStep {
  const options: CraftProgramPumpOptions = {
    ...GUARD_PUMP_OPTIONS,
    readReactive: (request, resolve) => {
      const waiting = untracked(() => suspensionOf(request));
      if (waiting) {
        suspended?.(request);
        throw waiting;
      }
      return { value: resolve() };
    },
  };
  let step = pumpCraftProgramSync(iterator, injector, options, resume);
  while (step.kind === 'await') {
    const { request } = step;
    if (
      !isGuardAwaitRequest(request) ||
      request.kind !== 'settle' ||
      !awaited.has(request.key) ||
      !isResourceSettled(request.resource)
    ) {
      break;
    }
    step = pumpCraftProgramSync(iterator, injector, options);
  }
  return step;
}

/**
 * Evaluates a guard generator **synchronously** for the reactive `phase: 'active'`
 * re-check. Pumping the generator reads the craft signals it yields synchronously,
 * so an enclosing `effect` tracks them. A `craftUntilSettled` or
 * `craftUntilDefined` on a resource waited for at entry is passed once settled;
 * any other await, and a read without a value yet, yield `'pending'`.
 */
export function evaluateCraftGuardSync(
  iterator: Generator<unknown, unknown, unknown>,
  injector: CraftInjector,
  /** What the guard waited for when the page was entered. */
  awaited: ReadonlySet<object> = new Set(),
  /** Goes on with a run left on a read. */
  resume?: unknown,
  /** Told the read the run is left on, without a value yet. */
  suspended?: (request: ReactiveReadRequest) => void,
): CraftGuardSyncResult {
  let step: CraftProgramStep;
  try {
    step = executeCraftRouterTrace(
      injector,
      {
        kind: 'routeStage',
        phase: 'run',
        stage: 'guard',
        routePhase: 'active',
      },
      () =>
        runInCraftContext(injector, () =>
          pumpPastSettled(iterator, injector, awaited, resume, suspended),
        ),
    );
  } catch (error) {
    // A value the guard reads is not there yet: like an await, it says nothing.
    if (isCraftNotSettled(error)) return { kind: 'pending' };
    if (isCraftException(error)) return { kind: 'exception', exception: error };
    return { kind: 'refused', outcome: { kind: 'thrownError', error } };
  }

  if (step.kind === 'await') {
    return { kind: 'pending' };
  }

  if (step.kind === 'shortCircuit') {
    return { kind: 'exception', exception: step.exception };
  }

  if (isCraftException(step.value)) {
    return { kind: 'exception', exception: step.value };
  }

  const refusal = refusalOf('guard', step.value);
  return refusal
    ? { kind: 'refused', outcome: refusal }
    : { kind: 'valid', value: step.value };
}

/**
 * Judges a guard again after each change, its page on screen. A run that meets a
 * read without a value stays on it and goes on from there once it answers: what
 * it already did, a query it created included, is not done again. A change to
 * anything it read before gives that run up and starts a new one.
 *
 * What answers a read may also change what the run read before it, in any order:
 * the run goes on in a microtask, once every watch has seen the change, and only
 * if none of them gave it up.
 *
 * What a run creates lives in an injector of its own, released once the run is
 * replaced, given up, or the page left. A shared service it is the first to ask
 * for belongs to the injector that provides it, and stays.
 */
export function ɵwatchCraftLiveGuard(
  start: () => Generator<unknown, unknown, unknown>,
  injector: CraftInjector,
  awaited: ReadonlySet<object> | undefined,
  /**
   * What it returns keeps alive what the run created: an exception may hold a
   * query of the guard. `true` leaves it to `injector`, for an exception that
   * stays on screen.
   */
  decide: (result: CraftGuardSyncResult) => Promise<boolean> | undefined,
): { destroy(): void } {
  const restarts = craftSignal(0);
  let current: LiveGuardRun | undefined;
  // Whoever wrote the signal has nothing to do with a run that fails to end.
  const reportEnd = (error: unknown) =>
    ɵhandleCraftError(
      injector.get(CraftErrorHandler, null) ?? new CraftErrorHandler(),
      error,
    );
  const giveUp = () => {
    const run = current;
    current = undefined;
    if (!run) return;
    untracked(() =>
      runCraftCleanups([
        ...run.waits.map((wait) => () => wait.destroy()),
        () => {
          if (!run.deciding) run.scope.destroy();
        },
      ]),
    );
  };

  const settle = (run: LiveGuardRun, result: CraftGuardSyncResult) => {
    const decided = (kept: boolean) => {
      run.deciding = kept;
      if (kept || run === current) return;
      try {
        run.scope.destroy();
      } catch (error) {
        reportEnd(error);
      }
    };
    let decision: Promise<boolean> | undefined;
    run.deciding = true;
    try {
      decision = decide(result);
    } finally {
      if (!decision) decided(false);
    }
    void decision?.then(decided, (error) => {
      decided(false);
      throw error;
    });
  };

  const advance = (
    run: LiveGuardRun,
    iterator: Generator<unknown, unknown, unknown>,
    resume?: unknown,
  ) => {
    let request: ReactiveReadRequest | undefined;
    const result = evaluateCraftGuardSync(
      iterator,
      run.scope,
      awaited,
      resume,
      (left) => (request = left),
    );
    // The guard itself may have left the page.
    if (run !== current) return;
    if (request) waitFor(run, iterator, request);
    else settle(run, result);
  };

  const waitFor = (
    run: LiveGuardRun,
    iterator: Generator<unknown, unknown, unknown>,
    request: ReactiveReadRequest,
  ) => {
    const ready = computed(() => !suspensionOf(request));
    const due = craftSignal(false);
    let scheduled = false;
    let resumed = false;
    const wait = craftWatch(() => {
      if (!due()) {
        if (scheduled || !ready()) return;
        scheduled = true;
        queueMicrotask(() => {
          if (run === current) due.set(true);
        });
        return;
      }
      // Something read since the wait has changed.
      if (resumed) {
        restarts.set(untracked(restarts) + 1);
        return;
      }
      resumed = true;
      advance(run, iterator, ɵretriedYield(request));
    });
    run.waits.push(wait);
  };

  const watch = runInCraftContext(injector, () =>
    craftWatch(() => {
      restarts();
      // The page is being taken down.
      if (injector.destroyed) return;
      try {
        giveUp();
      } catch (error) {
        // The guard is judged again all the same.
        reportEnd(error);
      }
      current = {
        scope: CraftInjector.create({
          providers: [],
          parent: injector,
          name: 'CraftLiveGuardRun',
        }),
        waits: [],
        deciding: false,
      };
      advance(current, start());
    }),
  );
  return {
    destroy: () => runCraftCleanups([() => watch.destroy(), giveUp]),
  };
}

/** One judgement of a live guard. */
type LiveGuardRun = {
  /** Owns what the guard creates during it. */
  readonly scope: CraftInjector;
  /** The watches that carry it on, one for each wait it met. */
  readonly waits: { destroy(): void }[];
  /** What it decided still needs what it created. */
  deciding: boolean;
};

// ---------------------------------------------------------------------------
// Non-blocking route chain driver.
//
// Drives a route's `canActivate` → `holdUntil` chain *after* the URL has committed
// (the `CraftRouterOutlet` calls this), routing any `craftException` through the
// route's exhaustive `handleExceptions` map to a {@link RouteChainOutcome}.
// It never returns a `CraftGuardResult`/`Observable` — the outlet owns rendering, and
// mounts the target only on `'data'`/`'noop'`.
// ---------------------------------------------------------------------------

/** The settled result of a route's guard/holdUntil chain, consumed by the outlet. */
export type RouteChainOutcome =
  | { kind: 'data'; guardData: unknown }
  | { kind: 'redirect'; target: CraftUrlTree | string }
  | {
      kind: 'render';
      component: CraftExceptionComponentInput;
      exception: AnyCraftException;
    }
  | { kind: 'global'; exception: AnyCraftException }
  | { kind: 'stay' }
  | { kind: 'noop' }
  | { kind: 'thrownError'; error: unknown };

export type CraftRouteExceptionHandler = (
  context: CraftExceptionHandlerContext<AnyCraftException>,
) => Generator<unknown, CraftExceptionOutcome, unknown>;

/** Runtime view of a route's `handleExceptions`, keyed by exception code. */
export type CraftRouteExceptionHandlerMap = Record<
  string,
  CraftRouteExceptionHandler | undefined
>;

export interface CraftRouteChainSteps {
  /** `canMatch` generator — run first; its success value is discarded. */
  match?: Generator<unknown, unknown, unknown>;
  /** `canActivate` generator — its success value is the route's guarded data. */
  guard?: Generator<unknown, unknown, unknown>;
  /**
   * `holdUntil` generator — settles the queries the route names; it yields no
   * data, only the wait (and the exception that short-circuits the chain).
   */
  holdUntil?: Generator<unknown, unknown, unknown>;
  /**
   * Called once `match` and `guard` have passed, just before `holdUntil` starts,
   * with what the guard produced. The outlet publishes that data, then starts
   * the descendants' chains in parallel: they may read it.
   */
  afterGuards?: (guardData: unknown) => void;
}

function mapOutcome(
  outcome: CraftExceptionOutcome,
  exception: AnyCraftException,
): RouteChainOutcome {
  switch (outcome.kind) {
    case 'redirect':
      return { kind: 'redirect', target: outcome.target };
    case 'render':
      return { kind: 'render', component: outcome.component, exception };
    case 'global':
      return { kind: 'global', exception };
    case 'stay':
      return { kind: 'stay' };
    case 'noop':
      return { kind: 'noop' };
  }
}

// Resolves one exception through `handleExceptions`. A generator handler (it
// `yield*`s craft services before its outcome) is delegated to so its yields
// reach the driver, exactly like a generator guard/holdUntil stage.
function* resolveRouteException(
  exception: AnyCraftException,
  router: CraftRouteRouterLike,
  handleExceptions: CraftRouteExceptionHandlerMap,
  phase: CraftRoutePhase,
): Generator<unknown, RouteChainOutcome, unknown> {
  const handler = handleExceptions[exception._tag];

  if (!handler) {
    // No handler for this code — surface as a thrown error (the outlet defaults
    // unhandled errors to the global error component).
    return { kind: 'thrownError', error: exception };
  }

  const context: CraftExceptionHandlerContext<AnyCraftException> = {
    ...craftExceptionOutcomeApi,
    exception,
    payload: exception.payload,
    phase,
    attemptedUrl: router.url ?? '',
    router: router as CraftRouter,
    createUrlTree: router.createUrlTree.bind(
      router,
    ) as CraftRouter['createUrlTree'],
    navigate: router.navigate.bind(router) as CraftRouter['navigate'],
    navigateByUrl: router.navigateByUrl.bind(
      router,
    ) as CraftRouter['navigateByUrl'],
  };

  const result = handler(context);
  if (!isGenerator(result)) {
    throw new Error(
      'Route exception handlers must be wrapped with craftExceptionHandler(function* (...) {}).',
    );
  }
  const outcome = yield* result;

  return mapOutcome(outcome, exception);
}

// Drives any composing generator (guard, holdUntil, or exception handler) to a
// settled step, going async only across real `craftUntilSettled`/`craftUntilDefined`
// awaits — reusing the same pump/await plumbing as the synchronous re-check.
async function driveStageToSettled(
  iterator: Generator<unknown, unknown, unknown>,
  injector: CraftInjector,
  awaited: Set<object> | undefined,
  route: string | undefined,
): Promise<CraftProgramSettledStep> {
  const options = ɵentryPumpOptions(injector, awaited, route);
  const first = runInCraftContext(injector, () =>
    pumpCraftProgramSync(iterator, injector, options),
  );

  return driveCraftProgramAsync(iterator, injector, first, options);
}

async function resolveExceptionOutcomeInternal(
  exception: AnyCraftException,
  injector: CraftInjector,
  router: CraftRouteRouterLike,
  handleExceptions: CraftRouteExceptionHandlerMap,
  phase: CraftRoutePhase,
): Promise<RouteChainOutcome> {
  const iterator = resolveRouteException(
    exception,
    router,
    handleExceptions,
    phase,
  );
  const first = runInCraftContext(injector, () =>
    pumpCraftProgramSync(iterator, injector, GUARD_PUMP_OPTIONS),
  );

  if (first.kind === 'await') {
    throw new Error(
      'Route exception handlers cannot suspend with craftUntilSettled/craftUntilDefined.',
    );
  }

  // A handler that itself short-circuited (rare) cannot be handled again —
  // surface it as a thrown error.
  return first.kind === 'shortCircuit'
    ? { kind: 'thrownError', error: first.exception }
    : (first.value as RouteChainOutcome);
}

async function resolveExceptionOutcome(
  exception: AnyCraftException,
  injector: CraftInjector,
  router: CraftRouteRouterLike,
  handleExceptions: CraftRouteExceptionHandlerMap,
  phase: CraftRoutePhase,
): Promise<RouteChainOutcome> {
  return executeCraftRouterTrace(
    injector,
    {
      kind: 'routeStage',
      phase: 'run',
      stage: 'exceptionHandler',
      routePhase: phase,
      url: router.url ?? '',
    },
    () =>
      resolveExceptionOutcomeInternal(
        exception,
        injector,
        router,
        handleExceptions,
        phase,
      ),
  );
}

// Drives one data stage (guard or holdUntil): either it yields an outcome to
// short-circuit the whole chain (an exception was handled), or it produces the
// stage's success data.
async function driveDataStage(
  stage: CraftRouteStage,
  iterator: Generator<unknown, unknown, unknown>,
  injector: CraftInjector,
  router: CraftRouteRouterLike,
  handleExceptions: CraftRouteExceptionHandlerMap,
  phase: CraftRoutePhase,
  awaited?: Set<object>,
): Promise<{ outcome: RouteChainOutcome } | { data: unknown }> {
  let settled: CraftProgramSettledStep;
  try {
    settled = await driveStageToSettled(
      iterator,
      injector,
      awaited,
      router.url,
    );
  } catch (error) {
    // A rethrown `craftException` (e.g. the generic `HttpError`) routes through
    // `handleExceptions` when a matching handler exists; anything else (a real
    // error, or an unhandled code) becomes a thrown error → global by default.
    if (!isCraftException(error) || !handleExceptions[error._tag]) throw error;
    settled = { kind: 'shortCircuit', exception: error };
  }

  // A stage may signal an exception by throwing (`CraftGenShortCircuit`) or by
  // returning a bare `craftException` — handle both (mirrors the handler path).
  const exception =
    settled.kind === 'shortCircuit'
      ? settled.exception
      : isCraftException(settled.value)
        ? settled.value
        : undefined;

  if (exception) {
    return {
      outcome: await resolveExceptionOutcome(
        exception,
        injector,
        router,
        handleExceptions,
        phase,
      ),
    };
  }

  const data = settled.kind === 'done' ? settled.value : undefined;
  const refusal = refusalOf(stage, data);
  return refusal ? { outcome: refusal } : { data };
}

async function driveTracedDataStage(
  stage: CraftRouteStage,
  iterator: Generator<unknown, unknown, unknown>,
  injector: CraftInjector,
  router: CraftRouteRouterLike,
  handleExceptions: CraftRouteExceptionHandlerMap,
  phase: CraftRoutePhase,
  awaited?: Set<object>,
): Promise<{ outcome: RouteChainOutcome } | { data: unknown }> {
  return executeCraftRouterTrace(
    injector,
    {
      kind: 'routeStage',
      phase: 'run',
      stage,
      routePhase: phase,
      url: router.url ?? '',
    },
    () =>
      driveDataStage(
        stage,
        iterator,
        injector,
        router,
        handleExceptions,
        phase,
        awaited,
      ),
  );
}

/**
 * Drives a route's `canActivate` → `holdUntil` chain to a {@link RouteChainOutcome}.
 *
 * `phase` is `'enter'` for the initial activation and `'active'` for a reactive
 * guard re-evaluation; it is forwarded to each exception handler so a handler can
 * react differently (e.g. a softer redirect on session expiry).
 */
async function runCraftRouteChainAsyncInternal(
  steps: CraftRouteChainSteps,
  injector: CraftInjector,
  router: CraftRouteRouterLike,
  handleExceptions: CraftRouteExceptionHandlerMap,
  phase: CraftRoutePhase = 'enter',
  awaited?: Set<object>,
): Promise<RouteChainOutcome> {
  // A handler that answers `noop()` lets the navigation go on without the stage
  // that failed, not without the ones after it.
  let ignored = false;
  try {
    if (steps.match) {
      const result = await driveTracedDataStage(
        'match',
        steps.match,
        injector,
        router,
        handleExceptions,
        phase,
      );

      // `canMatch` only gates: an exception short-circuits the chain; its
      // success value is discarded (no data path).
      if ('outcome' in result) {
        if (result.outcome.kind !== 'noop') return result.outcome;
        ignored = true;
      }
    }

    let guardData: unknown;
    let guarded = false;

    if (steps.guard) {
      const result = await driveTracedDataStage(
        'guard',
        steps.guard,
        injector,
        router,
        handleExceptions,
        phase,
        awaited,
      );

      if ('outcome' in result) {
        if (result.outcome.kind !== 'noop') return result.outcome;
        ignored = true;
      } else {
        guardData = result.data;
        guarded = true;
      }
    }

    steps.afterGuards?.(guardData);

    if (steps.holdUntil) {
      const result = await driveTracedDataStage(
        'holdUntil',
        steps.holdUntil,
        injector,
        router,
        handleExceptions,
        phase,
      );

      if ('outcome' in result) {
        if (result.outcome.kind !== 'noop') return result.outcome;
        ignored = true;
      }
    }

    return ignored && !guarded ? { kind: 'noop' } : { kind: 'data', guardData };
  } catch (error) {
    return { kind: 'thrownError', error };
  }
}

export function runCraftRouteChainAsync(
  steps: CraftRouteChainSteps,
  injector: CraftInjector,
  router: CraftRouteRouterLike,
  handleExceptions: CraftRouteExceptionHandlerMap,
  phase: CraftRoutePhase = 'enter',
  /** Filled with what the guard waits for, for its live re-runs. */
  awaited?: Set<object>,
): Promise<RouteChainOutcome> {
  return executeCraftRouterTrace(
    injector,
    {
      kind: 'routeChain',
      phase: 'run',
      routePhase: phase,
      url: router.url ?? '',
    },
    () =>
      runCraftRouteChainAsyncInternal(
        steps,
        injector,
        router,
        handleExceptions,
        phase,
        awaited,
      ),
  );
}
