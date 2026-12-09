/** Private subscription shared by a mutation and its state insertions. */
export const MUTATION_RESOLUTION = Symbol('craft.mutationResolution');

/**
 * How one loader request of a mutation ended: with a value, or with the
 * `craftException` its loader returned or short-circuited with. A request
 * superseded by a newer one, a thrown error and a local write end nothing.
 */
export type MutationResolution<Value, Params, Exception = never> =
  | {
      readonly outcome: 'resolved';
      readonly mutationValue: Value;
      readonly mutationParams: Params;
    }
  | {
      readonly outcome: 'exception';
      readonly mutationException: Exception;
      readonly mutationParams: Params;
    };

export type SubscribeToMutationResolution<Value, Params, Exception = never> = (
  listener: (resolution: MutationResolution<Value, Params, Exception>) => void,
) => { unsubscribe(): void };
