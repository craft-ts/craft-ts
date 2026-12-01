/**
 * Effect UI "Shared state with Providers": a shop and its cart badge.
 *
 * The Shop provides the cart. The badge in the header and the products in the
 * list never talk to each other and never go through the Shop: they both reach
 * the cart, which is the only thing they share.
 *
 * Source: https://ui.effect.website/ ("Shared state with Providers")
 */
import {
  button,
  craftComponent, withProviders,
  div,
  forNode,
  heading,
  p,
  section,
  span,
  ul,
} from '@craft-ts/component';
import { buttonUi, badgeUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { EffectCartProduct } from './cart-product';
import { EffectCartView, provideEffectCartView } from './cart-view';

const PRODUCTS: readonly string[] = ['Notebook', 'Fountain pen', 'Desk lamp'];

const EffectCartBadge = craftComponent('EffectCartBadge', () =>
  span(
    { class: badgeUi.root, 'data-tone': 'info', 'data-testid': 'cart-count' },
    EffectCartView.items.count,
  ),
);

const EffectCart = craftComponent(
  'EffectCart',
  () =>
    section({ class: example.page, 'data-testid': 'effect-cart' }, [
      heading({ class: example.title }, 'Shop'),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        'The cart is provided once. The badge and every product reach it directly, at any depth.',
      ),
      div({ class: example.row }, [
        span('Items in cart'),
        EffectCartBadge({}),
        button('clear-cart',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            click: EffectCartView.items.clear,
          },
          'Clear',
        ),
      ]),
      ul(
        { class: example.list },
        forNode(PRODUCTS, { track: (name) => name }, (name) =>
          EffectCartProduct({ name }),
        ),
      ),
    ]),
).pipe(withProviders([provideEffectCartView()]));

export default EffectCart;
