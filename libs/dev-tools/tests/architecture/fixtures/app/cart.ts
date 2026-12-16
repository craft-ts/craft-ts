import {
  craftService,
  craftUnique,
  insertQueryCache,
  state,
} from '../craft-runtime';

export const { Cart, provideCart } = craftService(
  { name: 'Cart', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'items',
      [],
      insertQueryCache(craftUnique({ storeName: 'shop', key: 'cart' })),
    );
  },
);
