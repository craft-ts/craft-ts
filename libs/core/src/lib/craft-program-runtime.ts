import { computed, DestroyRef, runInCraftContext } from './host/craft-compat';
import type { CraftInjector } from './host/craft-injector';
import { waitUntilTrue } from './stream-kernel';
import type { AnyCraftException } from './craft-exception';
import { ɵinjectCraftPlatform } from './craft-platform';
import { CraftGenShortCircuit, isCraftGenShortCircuit } from './craft-gen';
import {
  ɵCRAFT_PROMISE_AWAIT_REQUEST_MARKER,
  executeGeneratorCompatibleFactory,
  GUARD_AWAIT_REQUEST_MARKER,
  isGenerator,
  isGuardAwaitRequest,
  isPromiseAwaitRequest,
  isServiceAppStartRequest,
  resolveCraftGeneratorYield,
  type GuardAwaitResourceLike,
  type ResolveGeneratorResult,
  type RuntimeAwaitRequest,
  ɵBIND_LOAD_SIGNAL,
  type ɵLoadBoundValue,
} from './craft-generator-runtime';
import {
  isReactiveReadRequest,
  type ReactiveReadRequest,
} from './reactive-read';
import { isCraftNotSettled } from './craft-settled';
import type { CraftIdleWaitReporter } from './craft-idle-wait';
import { injectFnWrapper } from './fn-wrapper';
import {
  isTemporalAwaitRequest,
  RealCraftTemporalRuntime,
  ɵinjectCraftTemporalRuntime,
  TemporalCancelledError,
  type CraftTemporalRuntime,
} from './temporal-runtime';

// ---------------------------------------------------------------------------
// Generic async craft-program driver.
//
// A "program" is any craft generator (route guard, resolve stage, exception
// handler, or a primitive's generator loader): it yields craft service
// requests — resolved synchronously — and may suspend on an
// `craftUntilSettled`/`craftUntilDefined` await-request. The driver pumps synchronously
// between awaits and goes async only across real suspensions; a
// `CraftGenShortCircuit` (a composed `craftGen` producing a `craftException`)
// settles as a structured `shortCircuit` step instead of a thrown error.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Foreign yields.
//
// A "foreign yield" is a value the pump cannot resolve as a craft request —
// canonically an `Effect`, produced by `yield* someEffect`. A registered bridge
// turns such a yield into a promise of a `ForeignYieldOutcome`; the pump then
// suspends on the *existing* `'promise'` await path (nothing new to drive) and,
// on resume, either feeds the success value back into the generator or
// short-circuits with the carried craft exception.
//
// The bridge lives outside this file on purpose, so `libs/core` keeps no
// dependency on `effect`. Core only knows that
// *something* may claim a yield it does not understand.
// ---------------------------------------------------------------------------

/** What a foreign yield settled to, once its bridge resolved it. */
export type ForeignYieldOutcome =
  | { kind: 'value'; value: unknown }
  | { kind: 'exception'; exception: AnyCraftException };

const FOREIGN_YIELD_OUTCOME = Symbol('foreign-yield-outcome');

type TaggedForeignYieldOutcome = ForeignYieldOutcome & {
  [FOREIGN_YIELD_OUTCOME]: true;
};

function isTaggedForeignYieldOutcome(
  value: unknown,
): value is TaggedForeignYieldOutcome {
  return (
    typeof value === 'object' &&
    value !== null &&
    FOREIGN_YIELD_OUTCOME in value
  );
}

/** The context a bridge needs in order to resolve and run a foreign yield. */
export type ForeignYieldContext = {
  /**
   * The injector of the program that yielded. A bridge resolves its runtime
   * from here, which is what makes per-route runtimes and their inheritance
   * possible at all.
   */
  readonly injector: CraftInjector;
  /** Aborted when the owning program is superseded or destroyed. */
  readonly abortSignal?: AbortSignal;
};

/**
 * Returns a promise for yields it recognises, `undefined` for everything else
 * (which then falls through to the usual invalid-yield error).
 */
export type ForeignYieldBridge = (
  yielded: unknown,
  context: ForeignYieldContext,
) => PromiseLike<ForeignYieldOutcome> | undefined;

let foreignYieldBridge: ForeignYieldBridge | undefined;

/** Registers the bridge; returns a disposer restoring the previous one. */
export function setForeignYieldBridge(bridge: ForeignYieldBridge): () => void {
  const previous = foreignYieldBridge;
  foreignYieldBridge = bridge;
  return () => {
    foreignYieldBridge = previous;
  };
}

/** A program's driver step: settled (`done`/`shortCircuit`) or suspended on an await. */
export type CraftProgramStep =
  | { kind: 'done'; value: unknown }
  | { kind: 'await'; request: RuntimeAwaitRequest }
  | { kind: 'shortCircuit'; exception: AnyCraftException };

/** A settled program step (the `await` suspension already driven through). */
export type CraftProgramSettledStep = Exclude<
  CraftProgramStep,
  { kind: 'await' }
>;

export type CraftProgramPumpOptions = {
  /** Error raised when the program yields something the driver cannot resolve. */
  invalidYieldErrorMessage: string;
  /**
   * When set, an `onAppStart(...)` yield raises this dedicated error instead of
   * the generic invalid-yield one (primitive loaders keep their historical
   * message); when omitted, an app-start yield falls through to
   * `invalidYieldErrorMessage` (route guards).
   */
  appStartNotSupportedErrorMessage?: string;
  /** Abort signal for temporal awaits owned by the current async program. */
  abortSignal?: AbortSignal;
  /** Cancels the program at its `craftSleep`s only: other awaits complete. */
  sleepSignal?: AbortSignal;
  /** Aborts, while the program runs, the reads it yields: `GET` and `HEAD`. */
  requestSignal?: AbortSignal;
  /** Clock captured by the owning runtime (for example, a stream context). */
  temporalRuntime?: CraftTemporalRuntime;
  /**
   * Says a wait which stays idle. Given by the routes alone, so that a resource
   * does not carry the diagnostic.
   */
  reportIdleWait?: CraftIdleWaitReporter;
  /** Told the {@link RuntimeGuardAwaitRequest} key of each resource waited for. */
  onSettleAwait?: (key: object) => void;
  /**
   * Answers the reads the program asks with `yield*`, `resolve` making the read.
   * `retryAfter` suspends the program on its `yield`: the same read is made
   * again once that promise resolves. What it throws is raised in the program,
   * where a `try` or a `catchTag` may take it, except `CraftNotSettled`.
   */
  readReactive?: (
    request: ReactiveReadRequest,
    resolve: () => unknown,
  ) => { value: unknown } | { retryAfter: PromiseLike<unknown> };
};

const RETRIED_YIELD = Symbol('retried-yield');

function isRetriedYield(
  value: unknown,
): value is { readonly [RETRIED_YIELD]: unknown } {
  return typeof value === 'object' && value !== null && RETRIED_YIELD in value;
}

/**
 * The `resumeValue` that makes `request` again, for a program left suspended on
 * it because its `readReactive` threw.
 */
export function ɵretriedYield(request: ReactiveReadRequest): unknown {
  return { [RETRIED_YIELD]: request };
}

function isLoadBoundValue(value: unknown): value is ɵLoadBoundValue {
  return typeof value === 'function' && ɵBIND_LOAD_SIGNAL in value;
}

function bindLoadSignal(
  value: unknown,
  loadSignal: AbortSignal | undefined,
): unknown {
  return loadSignal && isLoadBoundValue(value)
    ? value[ɵBIND_LOAD_SIGNAL](loadSignal)
    : value;
}

// The requests of a program follow its signal while it runs only: a load that
// has settled is aborted too when the next one starts, and a request kept from
// it must still be sendable.
function followUntilReleased(source: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort(source.reason);
  if (source.aborted) abort();
  else source.addEventListener('abort', abort, { once: true });
  return {
    signal: controller.signal,
    release: () => source.removeEventListener('abort', abort),
  };
}

// Pumps `iterator` synchronously, resolving craft service yields, until it
// completes, throws a `CraftGenShortCircuit` (caught and surfaced as the carried
// exception), or yields an await-request — at which point the iterator is
// left positioned right after the await so the caller can resume it once the
// awaited value is available. `resumeValue` feeds the first `next(...)` (used to
// resume after an await; ignored on the initial pump).
export function pumpCraftProgramSync(
  iterator: Generator<unknown, unknown, unknown>,
  injector: CraftInjector,
  options: CraftProgramPumpOptions,
  resumeValue?: unknown,
): CraftProgramStep {
  try {
    // A resumed foreign yield either carries its value back into the generator
    // or short-circuits here, so the exception lands on the regular
    // `shortCircuit` step rather than surfacing as a thrown error.
    let resumeWith = resumeValue;
    if (isTaggedForeignYieldOutcome(resumeWith)) {
      if (resumeWith.kind === 'exception') {
        throw new CraftGenShortCircuit(resumeWith.exception);
      }
      resumeWith = resumeWith.value;
    }

    // A read to make again: the generator is still suspended on its `yield`.
    let current: IteratorResult<unknown, unknown> = isRetriedYield(resumeWith)
      ? { done: false, value: resumeWith[RETRIED_YIELD] }
      : iterator.next(resumeWith as never);

    while (!current.done) {
      const yielded = current.value;

      // Started here, while the injection context of the program is current.
      if (isPromiseAwaitRequest(yielded) && yielded.start) {
        return {
          kind: 'await',
          request: {
            [ɵCRAFT_PROMISE_AWAIT_REQUEST_MARKER]: true,
            value: yielded.start(options.abortSignal),
          },
        };
      }

      if (
        isGuardAwaitRequest(yielded) ||
        isPromiseAwaitRequest(yielded) ||
        isTemporalAwaitRequest(yielded)
      ) {
        return { kind: 'await', request: yielded };
      }

      if (options.readReactive && isReactiveReadRequest(yielded)) {
        let answer: ReturnType<typeof options.readReactive>;
        try {
          answer = options.readReactive(yielded, () => {
            const read = resolveCraftGeneratorYield(
              yielded,
              injector,
              'function',
            );
            return read.handled ? read.value : undefined;
          });
        } catch (failure) {
          // Not there yet is not a failure: the program never sees it.
          if (isCraftNotSettled(failure)) throw failure;
          current = iterator.throw(failure);
          continue;
        }
        if ('retryAfter' in answer) {
          return {
            kind: 'await',
            request: {
              [GUARD_AWAIT_REQUEST_MARKER]: true,
              kind: 'promise',
              value: answer.retryAfter.then(() => ({
                [RETRIED_YIELD]: yielded,
              })),
            },
          };
        }
        current = iterator.next(
          bindLoadSignal(answer.value, options.requestSignal) as never,
        );
        continue;
      }

      const resolution = resolveCraftGeneratorYield(
        yielded,
        injector,
        'function',
      );

      if (!resolution.handled) {
        if (
          options.appStartNotSupportedErrorMessage &&
          isServiceAppStartRequest(yielded)
        ) {
          throw new Error(options.appStartNotSupportedErrorMessage);
        }

        // Last chance before the invalid-yield error: a bridged foreign yield
        // suspends through the existing `'promise'` await path.
        const bridged = foreignYieldBridge?.(yielded, {
          injector,
          abortSignal: options.abortSignal,
        });
        if (bridged) {
          return {
            kind: 'await',
            request: {
              [GUARD_AWAIT_REQUEST_MARKER]: true,
              kind: 'promise',
              value: bridged.then((outcome) => ({
                ...outcome,
                [FOREIGN_YIELD_OUTCOME]: true as const,
              })),
            },
          };
        }

        throw new Error(options.invalidYieldErrorMessage);
      }

      current = iterator.next(
        bindLoadSignal(resolution.value, options.requestSignal) as never,
      );
    }

    return { kind: 'done', value: current.value };
  } catch (error) {
    if (isCraftGenShortCircuit(error)) {
      return { kind: 'shortCircuit', exception: error.exception };
    }

    throw error;
  }
}

export function isResourceSettled(resource: GuardAwaitResourceLike): boolean {
  const status = resource.status();

  // The underlying resource reports technical loader failures as `error`,
  // while Craft resources map business failures to `exception`.
  // `local` is a value set by hand or restored from a cache.
  return (
    status === 'resolved' ||
    status === 'local' ||
    status === 'exception' ||
    status === 'error'
  );
}

// Awaits a promise request. When the request carries a `cancel` hook it is
// called — and the wait rejected with `TemporalCancelledError` — as soon as the
// program is aborted or its injector destroyed, so the producer behind the
// promise (a stream subscription, say) is released instead of leaking.
function awaitPromiseRequest(
  value: PromiseLike<unknown>,
  cancel: (() => void) | undefined,
  injector: CraftInjector,
  abortSignal: AbortSignal | undefined,
): Promise<unknown> {
  if (!cancel) return Promise.resolve(value);

  return new Promise<unknown>((resolve, reject) => {
    let settled = false;
    // Assigned after `cleanup`/`onCancel`, which both release it.
    // oxlint-disable-next-line prefer-const
    let releaseDestroy: (() => void) | undefined;

    const cleanup = () => {
      settled = true;
      abortSignal?.removeEventListener('abort', onCancel);
      releaseDestroy?.();
    };
    const onCancel = () => {
      if (settled) return;
      cleanup();
      cancel();
      reject(new TemporalCancelledError());
    };

    if (abortSignal?.aborted) {
      onCancel();
      return;
    }
    abortSignal?.addEventListener('abort', onCancel, { once: true });
    releaseDestroy = injector.get(DestroyRef, null)?.onDestroy(onCancel);

    Promise.resolve(value).then(
      (result) => {
        if (settled) return;
        cleanup();
        resolve(result);
      },
      (error) => {
        if (settled) return;
        cleanup();
        reject(error);
      },
    );
  });
}

// Bridges a single await-request to a Promise: `'promise'` requests await
// the thenable directly; `'settle'` requests subscribe to the resource's settled
// status (computed off its signals, observed on `injector`) and resolve on the
// first settle.
export function awaitCraftProgramRequest(
  request: RuntimeAwaitRequest,
  injector: CraftInjector,
  abortSignal?: AbortSignal,
  temporalRuntime?: CraftTemporalRuntime,
  reportIdleWait?: CraftIdleWaitReporter,
): Promise<unknown> {
  if (isTemporalAwaitRequest(request)) {
    const runtime =
      temporalRuntime ??
      runInCraftContext(injector, () => ɵinjectCraftTemporalRuntime());
    return runtime.sleep(request.delayMs, {
      kind: 'sleep',
      owner: request.owner,
      destroyRef: injector.get(DestroyRef, null) ?? undefined,
      signal: request.signal ?? abortSignal,
    });
  }

  if (isPromiseAwaitRequest(request)) {
    return awaitPromiseRequest(
      request.value,
      request.cancel,
      injector,
      abortSignal,
    );
  }

  if (request.kind === 'promise') {
    return awaitPromiseRequest(
      request.value,
      request.cancel,
      injector,
      abortSignal,
    );
  }

  // A server render starts a query only when something needs it. A boundary
  // says so for the queries it shows; a program says so by waiting.
  if (request.source) {
    runInCraftContext(injector, () =>
      ɵinjectCraftPlatform(),
    )?.serverResources?.decide(request.source, 'block');
  }

  const settled = waitUntilTrue(
    computed(() => isResourceSettled(request.resource)),
    injector,
  );
  if (!reportIdleWait) return settled;
  const stopReporting = reportIdleWait({
    injector,
    idle: () => request.resource.status() === 'idle',
    source: request.source,
    abortSignal,
    temporalRuntime,
  });
  return settled.finally(stopReporting);
}

// Resumes `iterator` across every await it hits until it settles (completes or
// short-circuits). Each post-await segment runs inside the injection context —
// ambient context is gone after an `await`, so service resolution and the next
// `toObservable({ injector })` need it restored.
export async function driveCraftProgramAsync(
  iterator: Generator<unknown, unknown, unknown>,
  injector: CraftInjector,
  step: CraftProgramStep,
  options: CraftProgramPumpOptions,
): Promise<CraftProgramSettledStep> {
  let current = step;

  while (current.kind === 'await') {
    const { request } = current;
    if (isGuardAwaitRequest(request) && request.kind === 'settle') {
      options.onSettleAwait?.(request.key);
    }
    const value = await awaitCraftProgramRequest(
      current.request,
      injector,
      isTemporalAwaitRequest(current.request)
        ? (options.sleepSignal ?? options.abortSignal)
        : options.abortSignal,
      options.temporalRuntime,
      options.reportIdleWait,
    );
    if (options.abortSignal?.aborted) {
      throw new TemporalCancelledError();
    }
    current = runInCraftContext(injector, () =>
      pumpCraftProgramSync(iterator, injector, options, value),
    );
  }

  return current;
}

/**
 * Async counterpart of `executeGeneratorCompatibleFactory`: same contract (a
 * factory that returns either a plain value or a craft generator), but the
 * generator path is driven by the async program pump — `craftUntilSettled` /
 * `craftUntilDefined` awaits suspend instead of erroring, and a
 * `CraftGenShortCircuit` settles as a `shortCircuit` step instead of throwing.
 * The `done` value is awaited (generator loaders may return a bare promise).
 */
export async function executeGeneratorCompatibleFactoryAsync<
  This,
  Args extends unknown[],
  Result,
>({
  factory,
  thisArg,
  getInjector,
  args,
  invalidYieldErrorMessage,
  appStartNotSupportedErrorMessage,
  abortSignal,
  sleepSignal,
  readReactive,
  stopSignal,
  reportIdleWait,
}: {
  factory: (this: This, ...args: Args) => Result;
  thisArg: This;
  getInjector: () => CraftInjector;
  args: Args;
  invalidYieldErrorMessage: string;
  appStartNotSupportedErrorMessage?: string;
  abortSignal?: AbortSignal;
  sleepSignal?: AbortSignal;
  readReactive?: CraftProgramPumpOptions['readReactive'];
  /**
   * Stops the program at its next wait, and leaves the requests it has sent:
   * {@link abortSignal} cancels those too.
   */
  stopSignal?: AbortSignal;
  reportIdleWait?: CraftIdleWaitReporter;
}): Promise<CraftProgramSettledStep> {
  const injector = getInjector();
  const load = abortSignal && followUntilReleased(abortSignal);
  const options: CraftProgramPumpOptions = {
    invalidYieldErrorMessage,
    appStartNotSupportedErrorMessage,
    abortSignal: stopSignal ?? abortSignal,
    sleepSignal,
    requestSignal: load?.signal,
    readReactive,
    reportIdleWait,
  };
  const wrappedFactory = runInCraftContext(injector, () =>
    injectFnWrapper()(factory),
  );
  // A plain factory does its work right here: a reload comes from any writer,
  // so it needs its owner's injector as much as a generator does.
  const result = runInCraftContext(injector, () =>
    wrappedFactory.apply(thisArg, args),
  );

  try {
    if (!isGenerator(result)) {
      return { kind: 'done', value: await result };
    }

    const first = runInCraftContext(injector, () =>
      pumpCraftProgramSync(result, injector, options),
    );
    const settled = await driveCraftProgramAsync(
      result,
      injector,
      first,
      options,
    );

    return settled.kind === 'done'
      ? { kind: 'done', value: await settled.value }
      : settled;
  } finally {
    load?.release();
  }
}

/**
 * Runs the `params` or the `method` of a resource primitive (`query`,
 * `mutation`, `asyncProcess`).
 *
 * Both hand an exception back as a value: `return craftException(...)`. A
 * program they delegate to fails another way — a `craftGen` invocation that
 * produces an exception throws {@link CraftGenShortCircuit} through every
 * generator above it. Left alone, that throw would leave the primitive and
 * reach whoever read the params or called the method, where a loader's ends on
 * the resource. It is turned back into the exception the factory would have
 * returned, so both ways of failing end on the resource's `exception`.
 */
export function ɵexecuteReturningShortCircuit<
  This,
  Args extends unknown[],
  Result,
>(
  options: Parameters<
    typeof executeGeneratorCompatibleFactory<This, Args, Result>
  >[0],
): ResolveGeneratorResult<Result> | AnyCraftException {
  try {
    return executeGeneratorCompatibleFactory(options);
  } catch (error) {
    if (isCraftGenShortCircuit(error)) {
      return error.exception;
    }
    throw error;
  }
}
