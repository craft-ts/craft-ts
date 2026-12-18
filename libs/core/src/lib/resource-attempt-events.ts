import { EventEmitter, untracked } from './host/craft-compat';
import { unwrapMethodParams } from './util/method-trigger-nonce';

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
 * Why an attempt started when `params` did not change: it is a reload asked by
 * a reaction to a mutation (`insertReactOnMutation` with `reload`). An attempt
 * that nothing asked for (new parameters, a first load, a reload policy) has no
 * cause.
 */
export type ResourceAttemptStartCause = 'mutation';

/**
 * Events of a loader invocation, not changes inferred from status().
 * Every `started` is followed by exactly one of `resolved`, `failed` or `cancelled`.
 *
 * Every event carries the `params` its attempt was started with: what a
 * `resolved` answers, what a `failed` could not do, what a `cancelled` left
 * unsent. They are the subject of the attempt, in the same way `reason` is the
 * cause of a cancellation. They describe what happened; they are not a way to
 * make it happen again (`no-attempt-params-replay`).
 */
export type ResourceAttemptEvent<Value = unknown, Params = unknown> = {
  readonly attemptId: number;
  readonly identifier?: string;
  readonly params: Params;
} & (
  | { readonly type: 'started'; readonly cause?: ResourceAttemptStartCause }
  | { readonly type: 'resolved'; readonly value: Value }
  | { readonly type: 'failed'; readonly error: unknown }
  | { readonly type: 'cancelled'; readonly reason: ResourceAttemptCancellation }
);

/** Live, read-only stream. No event is replayed to new subscribers. */
export interface ResourceAttemptEvents<Value = unknown, Params = unknown> {
  subscribe(listener: (event: ResourceAttemptEvent<Value, Params>) => void): {
    unsubscribe(): void;
  };
}

/** Private channel for a policy that decides whether an attempt may start now. */
const ATTEMPT_HOLD = Symbol('craft-attempt-hold');

/**
 * An attempt that was asked for and not launched. It is not an attempt yet: it
 * has no `attemptId` and emitted no event. `launch()` starts it with the params
 * it was asked with; its events are then those of any attempt.
 */
export type ResourceAttemptIntent<Params = unknown> = {
  readonly params: Params;
  readonly identifier?: string;
  /** Aborted when the resource that was asked for the attempt is destroyed. */
  readonly destroyed: AbortSignal;
  launch(): void;
};

/**
 * Answers `true` to take the intent (the holder now owns `launch`), `false` to
 * let the attempt start. Read at the moment an attempt would start.
 */
export type ResourceAttemptHold = (intent: ResourceAttemptIntent) => boolean;

export function ɵholdResourceAttempts<Value, Params>(
  events: ResourceAttemptEvents<Value, Params>,
  hold: ResourceAttemptHold,
): { release(): void } {
  const install: (hold: ResourceAttemptHold) => { release(): void } =
    Reflect.get(events, ATTEMPT_HOLD);
  return install(hold);
}

/** @internal */
export function createResourceAttemptEvents<Value>() {
  const emitter = new EventEmitter<ResourceAttemptEvent<Value>>();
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
  let holder: ResourceAttemptHold | undefined;
  const events: ResourceAttemptEvents<Value> = {
    subscribe: (listener) => emitter.subscribe(listener),
  };
  Object.defineProperty(events, ATTEMPT_HOLD, {
    value: (hold: ResourceAttemptHold) => {
      if (holder) {
        throw new Error(
          'The attempts of a resource can be held by one policy.',
        );
      }
      holder = hold;
      return {
        release() {
          if (holder === hold) holder = undefined;
        },
      };
    },
  });
  const emit = (event: ResourceAttemptEvent<Value>) =>
    untracked(() => emitter.emit(event));
  return {
    events,
    /** Asks the policy, if any, whether this attempt is held instead of started. */
    holds(intent: ResourceAttemptIntent): boolean {
      const current = holder;
      return current ? untracked(() => current(intent)) : false;
    },
    start(
      signal: AbortSignal,
      params: unknown,
      identifier?: string,
      cause?: ResourceAttemptStartCause,
    ) {
      const attempt = {
        attemptId: ++sequence,
        ...(identifier === undefined ? {} : { identifier }),
        // The event says what the attempt was about, not how the primitive
        // makes a repeated call distinct.
        params: unwrapMethodParams(params),
      };
      attempts.set(signal, attempt);
      emit({
        ...attempt,
        type: 'started',
        ...(cause === undefined ? {} : { cause }),
      });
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
      const { failure: _failure, ...identity } = attempt;
      emit({ ...identity, type: 'cancelled', reason });
    },
    settle(
      signal: AbortSignal,
      outcome: { value: Value } | { error: unknown },
    ) {
      const attempt = attempts.get(signal);
      attempts.delete(signal);
      if (!attempt || signal.aborted) return;
      const { failure, ...identity } = attempt;
      const result = failure ?? outcome;
      emit(
        'error' in result
          ? { ...identity, type: 'failed', error: result.error }
          : { ...identity, type: 'resolved', value: result.value },
      );
    },
  };
}

/** @internal */
export type ResourceAttemptChannel<Value> = ReturnType<
  typeof createResourceAttemptEvents<Value>
>;
