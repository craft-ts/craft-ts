// #region service
import { craftComputed, craftService, state } from '@craft-ts/core';

export interface Product {
  readonly id: string;
  readonly kind: 'single' | 'bundle';
  readonly name: string;
}

const openProductDataOf = (product: Product) => ({
  productId: product.id,
  kind: product.kind,
});

export const { ProductView, provideProductView } = craftService(
  { name: 'ProductView', providedIn: 'toProvide' },
  function* () {
    const products = yield* state('products', [
      { id: 'p1', kind: 'single', name: 'Coffee' },
      { id: 'p2', kind: 'bundle', name: 'Coffee break' },
    ] as readonly Product[]);
    const featured = yield* state('featured', undefined as Product | undefined);

    yield* craftComputed('openFeaturedData', function* () {
      const product = yield* featured();
      return product && openProductDataOf(product);
    });
    yield* craftComputed('cards', function* () {
      return (yield* products()).map((product) => ({
        product,
        openProductData: openProductDataOf(product),
      }));
    });
  },
);
// #endregion service

// #region page
import { a, craftComponent, forNode, main, ul, li } from '@craft-ts/component';
import { deepYieldable } from '@craft-ts/core';

export const ShopPage = craftComponent('ShopPage', () =>
  main([
    a('back', {}, 'Back'),
    a('openProduct', { data: ProductView.openFeaturedData }, 'Featured'),
    ul(
      forNode(
        deepYieldable(ProductView.cards),
        { track: (card) => card.product.id },
        (card) =>
          li(
            a('openProduct', { data: card.openProductData }, card.product.name),
          ),
      ),
    ),
  ]),
);
// #endregion page

export const { Session } = craftService(
  { name: 'Session', providedIn: 'global' },
  function* () {
    yield* state('isOpen', true);
  },
);
