import {
  button,
  craftComponent,
  li,
  span,
  type Input,
} from '@craft-ts/component';
import type { ProductView } from './shop';
import { shop } from './shop.style';
import { ShopStore } from './shop-store';

/** Upstream `ProductList.vue`, one `<li v-for="product in products">`. */
export const ProductItem = craftComponent(
  'ProductItem',
  (props: { readonly row: Input<ProductView> }) =>
    li({ class: shop.productRow }, [
      span({ class: shop.code }, function* () {
        return (yield* props.row()).label;
      }),
      span({ class: shop.stock, 'data-testid': 'stock' }, function* () {
        return (yield* props.row()).stockLabel;
      }),
      button(
        'addToCart',
        {
          type: 'button',
          class: shop.control,
          *disabled() {
            return (yield* props.row()).soldOut;
          },
          *click() {
            yield* ShopStore.addProductToCart((yield* props.row()).product);
          },
        },
        'Add to cart',
      ),
    ]),
);
