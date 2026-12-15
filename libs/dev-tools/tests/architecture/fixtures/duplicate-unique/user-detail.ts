import {
  craftService,
  craftUnique,
  insertQueryCache,
  query,
} from '../craft-runtime';

export const { UserDetail, provideUserDetail } = craftService(
  { name: 'UserDetail', providedIn: 'toProvide' },
  function* () {
    yield* query(
      'detail',
      {},
      insertQueryCache(
        craftUnique({ storeName: 'shop', key: 'user' }),
      ),
    );
  },
);
