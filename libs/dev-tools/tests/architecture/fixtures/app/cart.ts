import {
  craftService,
  craftUnique,
  insertPersisted,
  state,
} from '../craft-runtime';

export const { Cart, provideCart } = craftService(
  { name: 'Cart', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'items',
      [],
      insertPersisted(craftUnique({ storeName: 'shop', key: 'cart' })),
    );
  },
);
