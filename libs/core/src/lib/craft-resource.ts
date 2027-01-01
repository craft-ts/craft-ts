import {
  CraftErrorHandler,
  DestroyRef,
  ɵdataEffect,
  inject,
  CraftInjector,
  type ResourceLoaderParams,
  type ResourceOptions,
  type ResourceSnapshot,
  type ResourceStatus,
  type Signal,
} from './host/craft-compat';
import {
  craftBatch,
  craftComputed,
  craftSignal,
  ɵcraftDataWatch,
  ɵcraftViewWatch,
  ɵcurrentReserve,
  ɵwhenAwake,
  untracked,
} from './host/craft-signal';
import { CraftResourceRef } from './util/craft-resource-ref';
import { ɵisCraftRestoringState } from './craft-replay';
import { ɵinjectCraftPlatform } from './craft-platform';
import { runCraftCleanups } from './lifecycle';
import { unwrapMethodParams } from './util/method-trigger-nonce';
import {
  ɵmarkCraftFailureReported,
  ɵrestoreCraftError,
  ɵtoCraftError,
} from './util/craft-error';

import type {
  ResourceAttemptCancellation,
  ResourceAttemptChannel,
  ResourceAttemptStartCause,
} from './resource-attempt-events';

export type CraftResourceOptions<Value, Params> = Omit<
  ResourceOptions<Value, Params>,
  'loader' | 'stream'
> & {
  loader?: (params: ResourceLoaderParams<Params>) => Value | PromiseLike<Value>;
  stream?: ResourceOptions<Value, Params>['stream'];
  /** @internal Source name used by the server policy gate. */
  ssrSourceName?: string;
  /** @internal Loader lifecycle for the owning primitive. */
  attempts?: ResourceAttemptChannel<Value>;
  attemptIdentifier?: string;
  /**
   * @internal The params change on a call or a source emission, not with the
   * state: the watch then keeps running while a view is kept in reserve.
   */
  ɵparamsAreEvents?: boolean;
  /**
   * @internal Whether new params are the ones already in force. By reference
   * without it. Never asked about `undefined`, which means idle.
   */
  sameParams?: (
    current: NonNullable<Params>,
    next: NonNullable<Params>,
  ) => boolean;
  /** @internal Adopt the initial params/value pair without starting a loader. */
  initialValueIsLocal?: boolean;
  /** @internal Notified when an active loader actually publishes its result. */
  /** Clear the previous attempt's business error in the same batch as the value. */
  onParamsIdle?: () => void;
  onLoaderResolved?: (
    value: Value,
    params: Params,
    signal: AbortSignal,
  ) => void;
};

export function craftResource<Value, Params>(
  options: CraftResourceOptions<Value, Params>,
): CraftResourceRef<Value, Params> {
  const injector = options.injector ?? inject(CraftInjector);
  const valueState = craftSignal<Value | undefined>(options.defaultValue, {
    equal: options.equal as
      | ((a: Value | undefined, b: Value | undefined) => boolean)
      | undefined,
  });
  const statusState = craftSignal<ResourceStatus>(
    options.initialValueIsLocal ? 'local' : 'idle',
  );
  const errorState = craftSignal<Error | undefined>(undefined);
  // A deferred query with params is awaiting its first load, not a user
  // action. Derive this lazily: never start a loader or change the snapshot
  // restored by cancellation just to let a server binding request suspension.
  let deferred = false;
  const status = craftComputed(() => {
    const current = statusState();
    return deferred &&
      current === 'idle' &&
      !destroyed &&
      options.params?.() !== undefined
      ? 'loading'
      : current;
  });
  const isLoading = craftComputed(() => {
    const current = status();
    return current === 'loading' || current === 'reloading';
  });
  let currentParams: Params | undefined;
  let hasCurrentParams = false;
  // What a value kept from before any claim (a restored one) belongs to.
  let firstParams: { params: Params | undefined } | undefined;
  const claimParams = (params: Params | undefined): void => {
    currentParams = params;
    hasCurrentParams = true;
    firstParams ??= { params };
  };
  let destroyed = false;
  const errorHandler =
    injector.get(CraftErrorHandler, null) ?? new CraftErrorHandler();
  // A stream can be read again while it still holds the failure it reported.
  let reportedFailure: { error: unknown } | undefined;
  const destruction = new AbortController();
  let requestVersion = 0;
  let abortController: AbortController | undefined;
  let stopStream: (() => void) | undefined;
  let requestActive = false;
  let previousRequestState:
    | {
        value: Value | undefined;
        status: ResourceStatus;
        error: Error | undefined;
      }
    | undefined;

  /**
   * Publishes the end of an attempt. A reader runs as soon as the state is
   * written, and may throw: one that reads a settled value throws the failure
   * again. Nobody awaits this publication, so what readers throw goes to the
   * error handler. Left alone it is an unhandled rejection, which stops a Node
   * server.
   */
  const publishOutcome = (write: () => void, failure?: Error): void => {
    try {
      craftBatch(write);
    } catch (thrown) {
      // The failure itself is reported by `finishWithError`.
      if (thrown === failure) return;
      const errors: unknown[] =
        thrown instanceof AggregateError ? thrown.errors : [thrown];
      for (const error of new Set(errors)) {
        if (error !== failure) untracked(() => errorHandler.handleError(error));
      }
    }
  };

  const finishWithError = (version: number, error: unknown): void => {
    const signal = abortController?.signal;
    if (destroyed || version !== requestVersion || signal?.aborted) return;
    requestActive = false;
    previousRequestState = undefined;
    const failure = ɵtoCraftError(error);
    publishOutcome(() => {
      valueState.set(undefined);
      errorState.set(failure);
      statusState.set('error');
    }, failure);
    if (signal) options.attempts?.settle(signal, { error });
    if (reportedFailure && Object.is(reportedFailure.error, error)) return;
    reportedFailure = { error };
    ɵmarkCraftFailureReported(failure, errorHandler);
    // A thrown value is not part of the typed exceptions: nothing else says it.
    untracked(() => errorHandler.handleError(error));
  };

  // Aborting an attempt is also the moment it is cancelled: the event is
  // emitted at the same place, so no abort can go unreported.
  const abortActiveAttempt = (
    reason: ResourceAttemptCancellation,
    abortReason?: unknown,
  ): void => {
    const signal = abortController?.signal;
    if (!signal) return;
    if (!signal.aborted) abortController?.abort(abortReason);
    options.attempts?.cancel(signal, reason);
  };

  const startLoad = (
    params: Params,
    reload: boolean,
    cause?: ResourceAttemptStartCause,
  ): void => {
    // A sibling resource can publish its reset before this resource's own
    // cleanup runs. No new work belongs to an injector tree being destroyed.
    for (
      let owner: CraftInjector | null | undefined = injector;
      owner;
      owner = owner.ɵparent
    ) {
      if (owner.destroyed) return;
    }
    // A policy may keep this intention back: nothing starts, nothing is
    // aborted, no event is emitted and the state is left as it is. The
    // intention is not an attempt until `launch` starts it.
    if (
      (options.loader || options.stream) &&
      !ɵisCraftRestoringState() &&
      options.attempts?.holds({
        params: unwrapMethodParams(params),
        ...(options.attemptIdentifier === undefined
          ? {}
          : { identifier: options.attemptIdentifier }),
        destroyed: destruction.signal,
        launch: () => {
          if (!destroyed) startLoad(params, reload, cause);
        },
      })
    ) {
      return;
    }
    const stateBeforeActiveLoad = requestActive
      ? previousRequestState
      : undefined;
    abortActiveAttempt('params');
    stopStream?.();
    stopStream = undefined;
    const controller = new AbortController();
    abortController = controller;
    reportedFailure = undefined;
    const version = ++requestVersion;
    const previousStatus = statusState();
    previousRequestState = stateBeforeActiveLoad ?? {
      value: valueState(),
      status: previousStatus,
      error: errorState(),
    };
    requestActive = true;
    // One transition, one notification. These writes describe a single state,
    // and every write notifies synchronously — a reader let in between them
    // sees a resource half in its old state and half in its new one, and code
    // it wakes (a cache restoring a value, say) is then overwritten by the
    // rest of this very function.
    craftBatch(() => {
      errorState.set(undefined);
      if (reload && valueState() !== undefined) {
        statusState.set('reloading');
      } else {
        statusState.set('loading');
        valueState.set(options.defaultValue);
      }
    });
    // Loaders remain application logic during replay. Their external effects
    // are replaced at the transport boundary (CraftHttpClient / fetch), while
    // writing a recorded primitive snapshot must not start another load.
    if (ɵisCraftRestoringState()) {
      requestActive = false;
      previousRequestState = undefined;
      return;
    }
    const loaderParams: ResourceLoaderParams<Params> = {
      params: params as Exclude<Params, undefined>,
      abortSignal: controller.signal,
      previous: { status: previousStatus },
    };

    if (options.loader) {
      options.attempts?.start(
        controller.signal,
        params,
        options.attemptIdentifier,
        cause,
      );
      if (destroyed || controller.signal.aborted || version !== requestVersion)
        return;
      let result: Value | PromiseLike<Value>;
      try {
        result = options.loader(loaderParams);
      } catch (error) {
        finishWithError(version, error);
        return;
      }
      Promise.resolve(result).then(
        (value) => {
          if (
            destroyed ||
            controller.signal.aborted ||
            version !== requestVersion
          ) {
            return;
          }
          requestActive = false;
          previousRequestState = undefined;
          publishOutcome(() => {
            valueState.set(value);
            statusState.set('resolved');
            options.onLoaderResolved?.(value, params, controller.signal);
          });
          options.attempts?.settle(controller.signal, { value });
        },
        (error) => finishWithError(version, error),
      );
      return;
    }

    if (options.stream) {
      options.attempts?.start(
        controller.signal,
        params,
        options.attemptIdentifier,
        cause,
      );
      if (destroyed || controller.signal.aborted || version !== requestVersion)
        return;
      let startedStream: ReturnType<NonNullable<typeof options.stream>>;
      try {
        startedStream = options.stream(loaderParams);
      } catch (error) {
        finishWithError(version, error);
        return;
      }
      Promise.resolve(startedStream).then(
        (stream) => {
          if (
            destroyed ||
            controller.signal.aborted ||
            version !== requestVersion
          ) {
            return;
          }
          const streamEffect = ɵdataEffect(
            () => {
              if (
                destroyed ||
                controller.signal.aborted ||
                version !== requestVersion
              ) {
                return;
              }
              const item =
                typeof stream === 'function'
                  ? stream()
                  : { value: undefined as Value };
              // Reading a user-provided stream can itself change params.
              if (
                !item ||
                destroyed ||
                controller.signal.aborted ||
                version !== requestVersion
              ) {
                return;
              }
              if ('error' in item) {
                finishWithError(version, item.error);
              } else {
                reportedFailure = undefined;
                publishOutcome(() => {
                  valueState.set(item.value);
                  statusState.set('resolved');
                });
                options.attempts?.settle(controller.signal, {
                  value: item.value,
                });
              }
            },
            { injector },
          );
          stopStream = () => streamEffect.destroy();
        },
        (error) => finishWithError(version, error),
      );
    }
  };

  const isCurrentParams = (params: Params | undefined): boolean =>
    Object.is(currentParams, params) ||
    (options.sameParams !== undefined &&
      currentParams !== undefined &&
      currentParams !== null &&
      params !== undefined &&
      params !== null &&
      options.sameParams(currentParams, params));

  const synchronizeParams = (params: Params | undefined): void => {
    if (destroyed) return;
    if (hasCurrentParams && isCurrentParams(params)) return;
    const adoptInitialParams = !hasCurrentParams && options.initialValueIsLocal;
    claimParams(params);
    if (adoptInitialParams) return;
    // A replay restores a parameter and the value that belongs to it as one
    // pair. Claiming the parameter without loading is what `set` already does
    // for a locally set value — "this value belongs to the params in force, do
    // not reload over it" — and it is the same statement here.
    if (ɵisCraftRestoringState()) return;
    if (params === undefined) {
      requestActive = false;
      previousRequestState = undefined;
      stopStream?.();
      stopStream = undefined;
      abortActiveAttempt('params');
      ++requestVersion;
      craftBatch(() => {
        errorState.set(undefined);
        options.onParamsIdle?.();
        if (statusState() !== 'local') {
          valueState.set(options.defaultValue);
          statusState.set('idle');
        }
      });
      return;
    }
    startLoad(params, false);
  };

  // The params source is a craft signal like everything else, so one watch
  // keeps the resource in step with it. This used to be a linked signal,
  // an effect reading it, and a craft watch underneath — three ways of noticing
  // the same change, needed only while two reactive systems had to agree.
  // Params read from the state belong to the view the resource is created in: a
  // view kept in reserve must not read what its condition now excludes. A call
  // or a source emission is an event, and still loads.
  const watchParams = options.ɵparamsAreEvents
    ? ɵcraftDataWatch
    : ɵcraftViewWatch;
  const startParamsWatch = () =>
    options.params
      ? watchParams(() => {
          // Reading params can publish state of its own (a schema refusal being
          // lifted): readers must not see it before the resource has followed.
          craftBatch(() => {
            const params = options.params!();
            untracked(() => synchronizeParams(params));
          });
        })
      : undefined;
  let paramsWatch: ReturnType<typeof ɵcraftViewWatch> | undefined;
  // A deferred first observation starts outside of the view it belongs to.
  const reserve = ɵcurrentReserve();
  let cancelStart: (() => void) | undefined;
  const platform = ɵinjectCraftPlatform();
  const abortForRequest = () =>
    abortActiveAttempt('requestAborted', platform?.requestSignal?.reason);
  if (platform?.requestSignal) {
    platform.requestSignal.addEventListener('abort', abortForRequest, {
      once: true,
    });
    if (platform.requestSignal.aborted) abortForRequest();
  }
  if (
    platform?.kind === 'server' &&
    platform.serverResources &&
    options.params &&
    options.ssrSourceName
  ) {
    deferred = true;
    platform.serverResources.defer(options.ssrSourceName, () => {
      deferred = false;
      if (!destroyed) paramsWatch = startParamsWatch();
    });
  } else if (platform?.hydrating && options.params) {
    // The transfer registry is primed synchronously while the component tree
    // is being created. Delaying only this first observation lets a restored
    // query claim its params/value pair before a loader can issue a duplicate
    // request. Subsequent param changes remain fully synchronous.
    deferred = true;
    queueMicrotask(() => {
      if (destroyed) return;
      cancelStart = ɵwhenAwake(reserve, () => {
        deferred = false;
        paramsWatch = startParamsWatch();
      });
    });
  } else {
    paramsWatch = startParamsWatch();
  }

  // Readers are the state signals themselves. They used to be wrappers that
  // mirrored each value into a second signal and re-synchronized the params on
  // every read — a lazy pull that could restart a load from inside an unrelated
  // read, wiping whatever was being written at the time.
  const value = craftComputed(() => valueState());
  const publicIsLoading = isLoading;
  const error = craftComputed(() => errorState());
  const snapshot = craftComputed(
    () =>
      (status() === 'error'
        ? { status: 'error', error: errorState() }
        : { status: status(), value: value() }) as ResourceSnapshot<
        Value | undefined
      >,
  );
  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    destruction.abort();
    requestActive = false;
    previousRequestState = undefined;
    ++requestVersion;
    const releaseStream = stopStream;
    stopStream = undefined;
    runCraftCleanups([
      () => abortActiveAttempt('destroy'),
      () => releaseStream?.(),
      () =>
        craftBatch(() => {
          valueState.set(options.defaultValue);
          errorState.set(undefined);
          statusState.set('idle');
        }),
      () => cancelStart?.(),
      () => paramsWatch?.destroy(),
      () =>
        platform?.requestSignal?.removeEventListener('abort', abortForRequest),
    ]);
  };
  const publish = (next: Value | undefined, status: ResourceStatus): void => {
    requestActive = false;
    previousRequestState = undefined;
    abortActiveAttempt('set');
    stopStream?.();
    stopStream = undefined;
    ++requestVersion;
    // Claim the params before publishing: a locally set value belongs to the
    // params in force, so the watch must not read the write back as a new
    // request and reload over it.
    if (options.params) {
      claimParams(untracked(() => options.params!()));
    }
    craftBatch(() => {
      valueState.set(next);
      errorState.set(undefined);
      statusState.set(status);
    });
  };
  const set = (next: Value | undefined): void => publish(next, 'local');
  /**
   * Puts back a value the resource had produced itself, rather than one an
   * application decided. `set` means "this is mine now" and marks the resource
   * local, which detaches it from its loader for good; a restored value came
   * FROM the loader, so it settles as resolved and the resource stays attached.
   */
  const restore = (next: Value | undefined): void => publish(next, 'resolved');
  const restoreError = (nextError: unknown): void => {
    requestActive = false;
    previousRequestState = undefined;
    abortActiveAttempt('set');
    stopStream?.();
    stopStream = undefined;
    ++requestVersion;
    if (options.params) {
      claimParams(untracked(() => options.params!()));
    }
    craftBatch(() => {
      valueState.set(undefined);
      errorState.set(ɵrestoreCraftError(nextError));
      statusState.set('error');
    });
  };
  const update = (
    updater: (value: Value | undefined) => Value | undefined,
  ): void => set(updater(untracked(valueState)));
  const reload = (cause?: ResourceAttemptStartCause): boolean => {
    if (destroyed || !hasCurrentParams || currentParams === undefined) {
      return false;
    }
    startLoad(currentParams, true, cause);
    return true;
  };
  const cancelLoading = (): boolean => {
    if (destroyed || !requestActive || !previousRequestState) return false;
    requestActive = false;
    const previous = previousRequestState;
    previousRequestState = undefined;
    ++requestVersion;
    abortActiveAttempt('cancelLoading');
    stopStream?.();
    stopStream = undefined;
    craftBatch(() => {
      valueState.set(previous.value);
      errorState.set(previous.error);
      statusState.set(previous.status);
    });
    return true;
  };

  const resourceRef = {
    value,
    hasValue: () => status() !== 'error' && value() !== undefined,
    snapshot,
    status,
    // Internal channel only: `error` is not part of the CraftResourceRef surface
    // (replaced by the exceptions API) but stays on the object at runtime so
    // `craftUntilSettled` can rethrow a residual technical failure.
    error,
    isLoading: publicIsLoading,
    reload,
    cancelLoading,
    destroy,
    update,
    set,
    restore,
    restoreError,
    asReadonly: () => resourceRef,
    paramSrc: options.params as Signal<Params | undefined>,
    state: value,
  };
  Object.defineProperties(resourceRef, {
    __craftCaptureParams: {
      value: (): (() => boolean) => {
        const captured = hasCurrentParams
          ? { params: currentParams }
          : undefined;
        return () => {
          const kept = captured ?? firstParams;
          return !kept || isCurrentParams(kept.params);
        };
      },
    },
    __craftRawValue: {
      value: valueState,
      enumerable: false,
      configurable: true,
    },
    __craftRawStatus: {
      value: statusState,
      enumerable: false,
      configurable: true,
    },
  });

  injector.get(DestroyRef).onDestroy(destroy);
  return resourceRef as unknown as CraftResourceRef<Value, Params>;
}
