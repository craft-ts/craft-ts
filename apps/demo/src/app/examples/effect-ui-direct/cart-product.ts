/**
 * One product of the shop. It sends the cart a message by calling the cart's
 * `add`, never through a callback handed down by its parents. It needs no service of
 * its own: the name is its input, and the cart is the only state it touches.
 */
import {
  button,
  craftComponent,
  li,
  span,
  type Input,
} from '@craft-ts/component';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { DirectCartView } from './cart-view';

export const DirectCartProduct = craftComponent(
  'DirectCartProduct',
  {},
  (inputs: { readonly name: Input<string> }) =>
    li({ class: example.item }, [
      span({ class: example.itemTitle }, inputs.name),
      button('direct-add-to-cart',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'primary',
          *click() {
            yield* DirectCartView.items.add(yield* inputs.name());
          },
        },
        'Add to cart',
      ),
    ]),
);
