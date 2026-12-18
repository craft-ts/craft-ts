import { craftService, insertEntityCache, query } from '@craft-ts/core';
import { server, type UserSummary } from './fake-server';
import { UsersCache } from './users-cache';

// #region users-list
// The list feeds the cache with every user it loads.
export const { UsersList, provideUsersList } = craftService(
  { name: 'UsersList', providedIn: 'toProvide' },
  function* () {
    yield* query(
      'usersRequest',
      {
        params: () => true,
        defaultValue: [] as readonly UserSummary[],
        loader: server.listUsers,
      },
      insertEntityCache(UsersCache, { entities: (users) => users }),
    );
  },
);
// #endregion users-list
