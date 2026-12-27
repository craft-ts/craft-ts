import {
  craftService,
  craftUnique,
  insertQueryCache,
  insertPersisted,
  query,
  state,
} from '../craft-runtime';

export const { ShopUsers } = craftService(
  { name: 'ShopUsers', providedIn: 'global' },
  function* () {
    yield* query(
      'list',
      {},
      insertQueryCache(craftUnique({ key: 'user', storeName: 'shop' })),
    );
  },
);

export const { AdminUsers } = craftService(
  { name: 'AdminUsers', providedIn: 'global' },
  function* () {
    yield* state(
      'list',
      [],
      insertPersisted(craftUnique({ key: 'user', storeName: 'admin' })),
    );
  },
);
