import {
  craftComputed,
  craftService,
  isCraftException,
  mutation,
  query,
} from '@craft-ts/core';
import { catalog, placeOrder } from './api';
import { Cart } from './shop-state';
import {
  initialStore,
  type CartLine,
  type Catalog,
  type Product,
} from '../shared/model';

const loadStore = function* (): Generator<unknown, Catalog, unknown> {
  try {
    return yield* catalog();
  } catch {
    return structuredClone(initialStore);
  }
};

/** Ce qu'un lien donne à la route pour ouvrir un produit, rien de plus. */
export const openProductDataOf = ({ id, kind }: Product) => ({
  productId: id,
  kind,
});

/** Une carte de produit : le produit, et de quoi l'ouvrir. */
export const productCardOf = (product: Product) => ({
  product,
  openProductData: openProductDataOf(product),
});

export const { StorefrontView, provideStorefrontView } = craftService(
  { name: 'storefrontView', providedIn: 'toProvide' },
  function* () {
    yield* query(
      'storeQuery',
      {
        params: () => true,
        loader: loadStore,
      },
      function* ({ resource }) {
        yield* craftComputed('products', function* () {
          return (yield* resource.value())?.products ?? [];
        });
        yield* craftComputed('simpleProducts', function* () {
          return ((yield* resource.value())?.products ?? []).filter(
            (product) => product.kind === 'simple',
          );
        });
        yield* craftComputed('featuredCards', function* () {
          const products = (yield* resource.value())?.products ?? [];
          return [
            ...products.filter((product) => product.kind === 'formule'),
            ...products.filter(
              (product) => product.kind === 'simple' && product.stock > 0,
            ),
          ]
            .slice(0, 3)
            .map(productCardOf);
        });
        yield* craftComputed('categories', function* () {
          return (yield* resource.value())?.categories ?? [];
        });
        yield* craftComputed('promotion', function* () {
          return (yield* resource.value())?.promotion;
        });
      },
    );
    yield* mutation(
      'placeOrderProcess',
      {
        method: (lines: readonly CartLine[]) => lines,
        loader: function* ({ params: lines }) {
          const order = yield* placeOrder({ lines });
          if (!isCraftException(order))
            yield* (yield* Cart()).cartLines.clear();
          return order;
        },
      },
      function* ({ resource }) {
        yield* craftComputed('placedOrder', function* () {
          const order = yield* resource.value();
          return order && !isCraftException(order) ? order : undefined;
        });
      },
    );
  },
);
