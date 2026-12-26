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

export const isAvailable = (product: Product) =>
  product.kind === 'formule' || product.stock > 0;

const loadStore = function* (): Generator<unknown, Catalog, unknown> {
  try {
    return yield* catalog();
  } catch {
    return structuredClone(initialStore);
  }
};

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
        yield* craftComputed('featuredProducts', function* () {
          const products = (yield* resource.value())?.products ?? [];
          return [
            ...products.filter((product) => product.kind === 'formule'),
            ...products.filter(
              (product) => product.kind === 'simple' && product.stock > 0,
            ),
          ].slice(0, 3);
        });
        yield* craftComputed('categories', function* () {
          return (yield* resource.value())?.categories ?? [];
        });
        yield* craftComputed('promotion', function* () {
          return (yield* resource.value())?.promotion;
        });
      },
    );
    yield* mutation('placeOrderProcess', {
      method: (lines: readonly CartLine[]) => lines,
      loader: function* ({ params: lines }) {
        const order = yield* placeOrder({ lines });
        if (!isCraftException(order)) yield* (yield* Cart()).cartLines.clear();
        return order;
      },
    });
  },
);
