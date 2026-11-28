/**
 * One product of the shop. It sends the cart a message by calling the cart's
 * `add`, never through a callback handed down by its parents.
 */
import {
  button,
  craftComponent,
  li,
  span,
  withComponentProviders,
  type Input,
} from '@craft-ts/component';
import {
  craftExpose,
  craftMethod,
  craftService,
  type CraftServiceInput,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { EffectCartView } from './cart-view';

export const { EffectCartProductView, provideEffectCartProductView } =
  craftService(
    { name: 'effectCartProductView', providedIn: 'toProvide' },
    function* (inputs: {
      readonly $provided: { readonly name: CraftServiceInput<string> };
    }) {
      const name = yield* inputs.$provided.name();
      yield* craftExpose('name', name);
      yield* craftMethod('addToCart', function* () {
        const { items } = yield* EffectCartView();
        yield* items.add(name);
      });
    },
  );

export const CartProduct = craftComponent(
  'CartProduct',
  {},
  (_inputs: { readonly name: Input<string> }) =>
    li({ class: example.item }, [
      span({ class: example.itemTitle }, EffectCartProductView.name),
      button(
        'add-to-cart',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'primary',
          click: EffectCartProductView.addToCart,
        },
        'Add to cart',
      ),
    ]),
).pipe(
  withComponentProviders(({ name }) => [
    provideEffectCartProductView({ name }),
  ]),
);
