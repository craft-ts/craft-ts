/**
 * The shared cart: what Effect UI calls a Provider.
 *
 * A Provider shares part of its Model with the components inside it, at any
 * depth, and lists the Messages they may send it. A `toProvide` service is the
 * same idea: whichever component provides it owns the state, every component
 * rendered below reads it or calls its methods directly, and nothing passes
 * through the components in between.
 */
import {
  craftComputed,
  craftService,
  state,
  craftMethod,
} from '@craft-ts/core';

const EMPTY_CART: readonly string[] = [];

export const { EffectCartView, provideEffectCartView } = craftService(
  { name: 'effectCartView', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'items',
      EMPTY_CART,
      function* ({ set, update, state: items }) {
        yield* craftMethod('add', (name: string) =>
          update((current) => [...current, name]),
        );
        yield* craftMethod('clear', () => set(EMPTY_CART));
        yield* craftComputed('count', function* () {
          return (yield* items()).length;
        });
      },
    );
  },
);
