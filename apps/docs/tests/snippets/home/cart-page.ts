// The example of the home page. The page imports the region below, so what a
// visitor reads is what `cart-page.spec.ts` compiles and runs.
// #region home-cart
import { button, craftComponent, div, p } from '@craft-ts/component';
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
      yield* craftComputed('total', function* () {
        return (yield* state()) * 12;
      });
    });
  },
);

export const CartPage = craftComponent('CartPage', () =>
  div([
    p(function* () {
      return `${yield* Cart.quantity()} items: €${yield* Cart.quantity.total()}`;
    }),
    button('add', { type: 'button', click: Cart.quantity.add }, 'Add one'),
  ]),
).pipe(withProviders(() => [provideCart()]));
// #endregion home-cart

export { Cart };
