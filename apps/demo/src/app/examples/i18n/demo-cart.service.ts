import { craftMethod, craftService, state } from '@craft-ts/core';

/** A counter a translation reads: `{ count: DemoCart.count }`. */
export const { DemoCart, provideDemoCart } = craftService(
  { name: 'DemoCart', providedIn: 'toProvide' },
  function* () {
    yield* state('count', 1, function* ({ set, state: count }) {
      yield* craftMethod('add', function* () {
        yield* set((yield* count()) + 1);
      });
    });
  },
);
