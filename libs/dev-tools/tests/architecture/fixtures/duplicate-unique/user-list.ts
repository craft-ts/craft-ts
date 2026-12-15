import {
  craftService,
  craftUnique,
  insertQueryCache,
  query,
} from '../craft-runtime';

export const { UserList, provideUserList } = craftService(
  { name: 'UserList', providedIn: 'toProvide' },
  function* () {
    yield* query(
      'list',
      {},
      insertQueryCache(
        craftUnique({ key: 'user', storeName: 'shop' }),
      ),
    );
  },
);
