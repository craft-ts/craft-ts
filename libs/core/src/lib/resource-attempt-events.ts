import { EventEmitter, untracked } from './host/craft-compat';

/** Events of a loader invocation, not changes inferred from status(). */
export type ResourceAttemptEvent<Value = unknown> = {
  readonly attemptId: number;
  readonly identifier?: string;
} & (
  | { readonly type: 'started' }
  | { readonly type: 'resolved'; readonly value: Value }
  | { readonly type: 'failed'; readonly error: unknown }
);

/** Live, read-only stream. No event is replayed to new subscribers. */
export interface ResourceAttemptEvents<Value = unknown> {
  subscribe(listener: (event: ResourceAttemptEvent<Value>) => void): {
    unsubscribe(): void;
  };
}

/** @internal */
export function createResourceAttemptEvents<Value>() {
  const emitter = new EventEmitter<ResourceAttemptEvent<Value>>();
  const attempts = new WeakMap<
    AbortSignal,
    { attemptId: number; identifier?: string; failure?: { error: unknown } }
  >();
  let sequence = 0;
  return {
    events: {
      subscribe: emitter.subscribe.bind(emitter),
    } satisfies ResourceAttemptEvents<Value>,
    start(signal: AbortSignal, identifier?: string) {
      const attempt = {
        attemptId: ++sequence,
        ...(identifier === undefined ? {} : { identifier }),
      };
      attempts.set(signal, attempt);
      untracked(() => emitter.emit({ ...attempt, type: 'started' }));
    },
    noteFailure(signal: AbortSignal, error: unknown) {
      const attempt = attempts.get(signal);
      if (attempt) attempt.failure = { error };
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
      untracked(() =>
        emitter.emit(
          'error' in result
            ? { ...identity, type: 'failed', error: result.error }
            : { ...identity, type: 'resolved', value: result.value },
        ),
      );
    },
  };
}

/** @internal */
export type ResourceAttemptChannel<Value> = ReturnType<
  typeof createResourceAttemptEvents<Value>
>;
