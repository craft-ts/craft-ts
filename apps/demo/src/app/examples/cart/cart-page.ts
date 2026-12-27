// The example of the CraftTS home page, and `/cart` in the online demo. The two
// copies of this file are kept identical by `tools/release-local.test.mjs`.
// #region home-cart
import { button, craftComponent, div, heading, p } from '@craft-ts/component';
import {
  craftComputed,
  craftMethod,
  craftService,
  state,
  withProviders,
} from '@craft-ts/core';

const { Cart, provideCart } = craftService(
  { name: 'cart', providedIn: 'toProvide' },
  function* () {
    yield* state('quantity', 1, function* ({ state, update }) {
      yield* craftMethod('add', () => update((count) => count + 1));
      const total = yield* craftComputed('total', function* () {
        return (yield* state()) * 12;
      });
      yield* craftComputed('summary', function* () {
        return `${yield* state()} items: €${yield* total()}`;
      });
    });
  },
);

export const CartPage = craftComponent('CartPage', () =>
  div([
    heading('Cart'),
    p(Cart.quantity.summary),
    button(
      'addToCart',
      { type: 'button', click: Cart.quantity.add },
      'Add one',
    ),
  ]),
).pipe(withProviders(() => [provideCart()]));
// #endregion home-cart

export { Cart };
