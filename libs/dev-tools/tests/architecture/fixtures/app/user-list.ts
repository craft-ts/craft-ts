import {
  craftService,
  craftUnique,
  insertQueryCache,
  query,
} from '../craft-runtime';
import { UsersApi } from './users-api';

export const { UserList, provideUserList } = craftService(
  { name: 'UserList', providedIn: 'toProvide' },
  function* () {
    yield* UsersApi();
    yield* query(
      'list',
      {},
      insertQueryCache(
        craftUnique({ storeName: 'shop', key: 'user-list' }),
      ),
    );
  },
);
