/** Private subscription shared by a mutation and its state insertions. */
export const MUTATION_RESOLUTION = Symbol('craft.mutationResolution');

export type MutationResolution<Value, Params> = {
  readonly mutationValue: Value;
  readonly mutationParams: Params;
};

export type SubscribeToMutationResolution<Value, Params> = (
  listener: (resolution: MutationResolution<Value, Params>) => void,
) => { unsubscribe(): void };
