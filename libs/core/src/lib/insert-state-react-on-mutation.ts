import { DestroyRef, inject, untracked } from './host/craft-compat';
import type { InsertionsStateFactory } from './query.core';
import {
  rawReactiveFacade,
  rawReactiveValue,
  type RawReactiveProperties,
} from './reactive-read';
import {
  MUTATION_RESOLUTION,
  type MutationResolution,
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

/** Values visible to a state insertion reacting to a failed mutation. */
export type StateReactOnMutationExceptionContext<
  MutationException,
  MutationParams,
  StateValue,
  Insertions,
> = {
  /** The `craftException` the mutation's loader ended with. */
  readonly mutationException: MutationException;
  /** What the mutation was called with. */
  readonly mutationParams: MutationParams;
  /** The state as it is right now. */
  readonly stateValue: StateValue;
  readonly insertions: RawReactiveProperties<Insertions>;
};

/**
 * Makes a `state` react to each result of a mutation, declaratively: the state
 * says what it becomes, instead of a method or an `afterRecomputation` relay
 * writing it by hand. It is the state-side twin of `insertReactOnMutation`
 * (which targets a query) and of `insertReactOnQuery` (state ← query).
 *
 * `update` returns the next state after a successful load; returning
 * `stateValue` leaves it as it is. `filter` decides, from the result and its
 * params, whether to react to that success at all.
 *
 * `onMutationException` returns the next state after a load that ended with a
 * `craftException` (returned by the loader, or short-circuited by a `craftGen`
 * guard it yields), with that exception and the params of the request: the
 * state can restore what the failed request carried. Give `update`,
 * `onMutationException`, or both.
 *
 * Use with a non-grouped mutation backed by a loader. The insertion responds
 * to the loader completions that happen after it is registered; each carries
 * the parameters of its request, even if successive results are equal. A
 * request superseded by a newer one, a thrown error, a params exception (the
 * loader never runs) and a local write do not notify.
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
 *
 * // Effector's `sample({ clock: sendFx.fail, fn: ({ params }) => params.text })`
 * yield* state(
 *   'draft',
 *   '',
 *   insertStateReactOnMutation(send, {
 *     update: () => '',
 *     onMutationException: ({ mutationParams }) => mutationParams.text,
 *   }),
 * );
 * ```
 */
export function insertStateReactOnMutation<
  MutationValue,
  MutationParams,
  MutationException,
  StateValue,
  Insertions,
>(
  mutation: {
    readonly kind: 'mutation';
    readonly type: 'resourceLike';
    readonly [MUTATION_RESOLUTION]: SubscribeToMutationResolution<
      MutationValue,
      MutationParams,
      MutationException
    >;
  },
  options: StateReactOnMutationOptions<
    MutationValue,
    MutationParams,
    MutationException,
    StateValue,
    Insertions
  >,
): InsertionsStateFactory<StateValue, {}, Insertions> {
  return function* (context) {
    const stateValue = rawReactiveValue(context.state);
    const set = rawReactiveFacade(context.set);
    const insertions = rawReactiveFacade(
      context.insertions,
    ) as RawReactiveProperties<Insertions>;

    const subscription = mutation[MUTATION_RESOLUTION]((resolution) => {
      untracked(() => {
        const current = stateValue();
        const next = nextState(resolution, current, insertions, options);
        if (!Object.is(next, current)) set(next);
      });
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  };
}

type StateReactOnMutationSuccessOptions<
  MutationValue,
  MutationParams,
  StateValue,
  Insertions,
> = {
  readonly filter?: (
    context: StateReactOnMutationContext<
      MutationValue,
      MutationParams,
      StateValue,
      Insertions
    >,
  ) => boolean;
  readonly update: (
    context: StateReactOnMutationContext<
      MutationValue,
      MutationParams,
      StateValue,
      Insertions
    >,
  ) => StateValue;
};

type StateReactOnMutationExceptionOption<
  MutationException,
  MutationParams,
  StateValue,
  Insertions,
> = (
  context: StateReactOnMutationExceptionContext<
    MutationException,
    MutationParams,
    StateValue,
    Insertions
  >,
) => StateValue;

/** What `insertStateReactOnMutation` reacts to: success, failure, or both. */
export type StateReactOnMutationOptions<
  MutationValue,
  MutationParams,
  MutationException,
  StateValue,
  Insertions,
> =
  | (StateReactOnMutationSuccessOptions<
      MutationValue,
      MutationParams,
      StateValue,
      Insertions
    > & {
      readonly onMutationException?: StateReactOnMutationExceptionOption<
        MutationException,
        MutationParams,
        StateValue,
        Insertions
      >;
    })
  | {
      readonly filter?: never;
      readonly update?: never;
      readonly onMutationException: StateReactOnMutationExceptionOption<
        MutationException,
        MutationParams,
        StateValue,
        Insertions
      >;
    };

function nextState<
  MutationValue,
  MutationParams,
  MutationException,
  StateValue,
  Insertions,
>(
  resolution: MutationResolution<
    MutationValue,
    MutationParams,
    MutationException
  >,
  stateValue: StateValue,
  insertions: RawReactiveProperties<Insertions>,
  options: StateReactOnMutationOptions<
    MutationValue,
    MutationParams,
    MutationException,
    StateValue,
    Insertions
  >,
): StateValue {
  if (resolution.outcome === 'exception') {
    return options.onMutationException
      ? options.onMutationException({
          mutationException: resolution.mutationException,
          mutationParams: resolution.mutationParams,
          stateValue,
          insertions,
        })
      : stateValue;
  }
  if (!options.update) return stateValue;
  const reaction = {
    mutationValue: resolution.mutationValue,
    mutationParams: resolution.mutationParams,
    stateValue,
    insertions,
  };
  if (options.filter && !options.filter(reaction)) return stateValue;
  return options.update(reaction);
}
