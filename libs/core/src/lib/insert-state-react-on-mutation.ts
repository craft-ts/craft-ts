import { DestroyRef, inject, untracked } from './host/craft-compat';
import type { InsertionsStateFactory } from './query.core';
import {
  rawReactiveFacade,
  rawReactiveValue,
  type RawReactiveProperties,
} from './reactive-read';
import {
  MUTATION_RESOLUTION,
  type SubscribeToMutationResolution,
} from './util/mutation-resolution';

/** Values visible to a state insertion reacting to a mutation result. */
export type StateReactOnMutationContext<
  MutationValue,
  MutationParams,
  StateValue,
  Insertions,
> = {
  /** What the mutation resolved with. */
  readonly mutationValue: MutationValue;
  /** What the mutation was called with. */
  readonly mutationParams: MutationParams;
  /** The state as it is right now. */
  readonly stateValue: StateValue;
  readonly insertions: RawReactiveProperties<Insertions>;
};

/**
 * Makes a `state` react to each result of a mutation, declaratively: the state
 * says what it becomes, instead of a method or an `on$(toChanges(...))` relay
 * writing it by hand. It is the state-side twin of `insertReactOnMutation`
 * (which targets a query) and of `insertReactOnQuery` (state ← query).
 *
 * `update` returns the next state; returning `stateValue` leaves it as it is.
 * `filter` decides, from the result and its params, whether to react at all.
 * Use with a non-grouped mutation backed by a loader. The insertion responds
 * to successful loader completions after it is registered. The completion
 * carries the parameters of that request, even if successive results are equal.
 *
 * @example
 * ```ts
 * const signIn = yield* mutation('signIn', { method: login, loader: authenticate });
 * yield* state(
 *   'session',
 *   noSession(),
 *   insertStateReactOnMutation(signIn, {
 *     filter: ({ mutationValue }) => mutationValue.ok,
 *     update: ({ mutationValue }) => mutationValue.session,
 *   }),
 * );
 * ```
 */
export function insertStateReactOnMutation<
  MutationValue,
  MutationParams,
  StateValue,
  Insertions,
>(
  mutation: {
    readonly kind: 'mutation';
    readonly type: 'resourceLike';
    readonly [MUTATION_RESOLUTION]: SubscribeToMutationResolution<
      MutationValue,
      MutationParams
    >;
  },
  options: {
    readonly filter?: (
      context: StateReactOnMutationContext<
        MutationValue,
        MutationParams,
        NoInfer<StateValue>,
        Insertions
      >,
    ) => boolean;
    readonly update: (
      context: StateReactOnMutationContext<
        MutationValue,
        MutationParams,
        NoInfer<StateValue>,
        Insertions
      >,
    ) => NoInfer<StateValue>;
  },
): InsertionsStateFactory<StateValue, {}, Insertions> {
  return function* (context) {
    const stateValue = rawReactiveValue(context.state);
    const set = rawReactiveFacade(context.set);
    const insertions = rawReactiveFacade(
      context.insertions,
    ) as RawReactiveProperties<Insertions>;

    const subscription = mutation[MUTATION_RESOLUTION]((resolution) => {
      untracked(() => {
        const reaction = {
          ...resolution,
          stateValue: stateValue(),
          insertions,
        };
        if (options.filter && !options.filter(reaction)) return;
        const next = options.update(reaction);
        if (!Object.is(next, reaction.stateValue)) set(next);
      });
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  };
}
