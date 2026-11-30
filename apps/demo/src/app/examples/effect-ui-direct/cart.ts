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
  craftComponent,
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
import { DirectCartProduct } from './cart-product';
import { DirectCartView, provideDirectCartView } from './cart-view';

const PRODUCTS: readonly string[] = ['Notebook', 'Fountain pen', 'Desk lamp'];

const DirectCartBadge = craftComponent('DirectCartBadge', {}, () =>
  span(
    { class: badgeUi.root, 'data-tone': 'info', 'data-testid': 'cart-count' },
    DirectCartView.items.count,
  ),
);

const DirectCart = craftComponent(
  'DirectCart',
  { providers: [provideDirectCartView()] },
  () =>
    section({ class: example.page, 'data-testid': 'direct-cart' }, [
      heading({ class: example.title }, 'Shop'),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        'The cart is provided once. The badge and every product reach it directly, at any depth.',
      ),
      div({ class: example.row }, [
        span('Items in cart'),
        DirectCartBadge({}),
        button('direct-clear-cart',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            click: DirectCartView.items.clear,
          },
          'Clear',
        ),
      ]),
      ul(
        { class: example.list },
        forNode(PRODUCTS, { track: (name) => name }, (name) =>
          DirectCartProduct({ name }),
        ),
      ),
    ]),
);

export default DirectCart;
