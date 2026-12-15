import { EventEmitter, untracked } from './host/craft-compat';

/**
 * Why an attempt that had started never settled.
 *
 * - `params` — a newer attempt (new parameters, a new call, a reload) replaced it.
 * - `set` — a value was written directly (`set`, `update`, `restore`), so the
 *   in-flight load no longer has anything to publish.
 * - `cancelLoading` — `cancelLoading()` was called.
 * - `requestAborted` — the server request that owns the resource was aborted.
 * - `destroy` — the primitive or its injector was destroyed.
 */
export type ResourceAttemptCancellation =
  | 'params'
  | 'set'
  | 'cancelLoading'
  | 'requestAborted'
  | 'destroy';

/**
 * Events of a loader invocation, not changes inferred from status().
 * Every `started` is followed by exactly one of `resolved`, `failed` or `cancelled`.
 */
export type ResourceAttemptEvent<Value = unknown> = {
  readonly attemptId: number;
  readonly identifier?: string;
} & (
  | { readonly type: 'started' }
  | { readonly type: 'resolved'; readonly value: Value }
  | { readonly type: 'failed'; readonly error: unknown }
  | { readonly type: 'cancelled'; readonly reason: ResourceAttemptCancellation }
);

/** Live, read-only stream. No event is replayed to new subscribers. */
export interface ResourceAttemptEvents<Value = unknown> {
  subscribe(listener: (event: ResourceAttemptEvent<Value>) => void): {
    unsubscribe(): void;
  };
}

/** Private channel for reactions that need the request, without publishing it on events$. */
const ATTEMPT_WITH_PARAMS = Symbol('craft-attempt-with-params');

export type ResourceAttemptWithParams<Value = unknown> = {
  readonly event: ResourceAttemptEvent<Value>;
  readonly params: unknown;
};

export function ɵsubscribeToResourceAttempts<Value>(
  events: ResourceAttemptEvents<Value>,
  listener: (details: ResourceAttemptWithParams<Value>) => void,
): { unsubscribe(): void } {
  const subscribe: (
    listener: (details: ResourceAttemptWithParams<Value>) => void,
  ) => { unsubscribe(): void } = Reflect.get(events, ATTEMPT_WITH_PARAMS);
  return subscribe(listener);
}

/** @internal */
export function createResourceAttemptEvents<Value>() {
  const emitter = new EventEmitter<ResourceAttemptWithParams<Value>>();
  const attempts = new WeakMap<
    AbortSignal,
    {
      attemptId: number;
      identifier?: string;
      params: unknown;
      failure?: { error: unknown };
    }
  >();
  let sequence = 0;
  const events: ResourceAttemptEvents<Value> = {
    subscribe: (listener) => emitter.subscribe(({ event }) => listener(event)),
  };
  Object.defineProperty(events, ATTEMPT_WITH_PARAMS, {
    value: emitter.subscribe.bind(emitter),
  });
  const emit = (event: ResourceAttemptEvent<Value>, params: unknown) =>
    untracked(() => emitter.emit({ event, params }));
  return {
    events,
    start(signal: AbortSignal, params: unknown, identifier?: string) {
      const attempt = {
        attemptId: ++sequence,
        ...(identifier === undefined ? {} : { identifier }),
      };
      attempts.set(signal, { ...attempt, params });
      emit({ ...attempt, type: 'started' }, params);
    },
    noteFailure(signal: AbortSignal, error: unknown) {
      const attempt = attempts.get(signal);
      if (attempt) attempt.failure = { error };
    },
    /** A started attempt that will never settle: say so, once, with the reason. */
    cancel(signal: AbortSignal, reason: ResourceAttemptCancellation) {
      const attempt = attempts.get(signal);
      if (!attempt) return;
      attempts.delete(signal);
      const { failure: _failure, params, ...identity } = attempt;
      emit({ ...identity, type: 'cancelled', reason }, params);
    },
    settle(
      signal: AbortSignal,
      outcome: { value: Value } | { error: unknown },
    ) {
      const attempt = attempts.get(signal);
      attempts.delete(signal);
      if (!attempt || signal.aborted) return;
      const { failure, params, ...identity } = attempt;
      const result = failure ?? outcome;
      emit(
        'error' in result
          ? { ...identity, type: 'failed', error: result.error }
          : { ...identity, type: 'resolved', value: result.value },
        params,
      );
    },
  };
}

/** @internal */
export type ResourceAttemptChannel<Value> = ReturnType<
  typeof createResourceAttemptEvents<Value>
>;
