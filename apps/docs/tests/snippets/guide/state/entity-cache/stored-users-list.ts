import { craftService, insertEntityCache, query } from '@craft-ts/core';
import { server, type UserSummary } from './fake-server';
import { StoredUsersCache } from './stored-users-cache';

export const { StoredUsersList, provideStoredUsersList } = craftService(
  { name: 'StoredUsersList', providedIn: 'toProvide' },
  function* () {
    yield* query(
      'usersRequest',
      {
        params: () => true,
        defaultValue: [] as readonly UserSummary[],
        loader: server.listUsers,
      },
      insertEntityCache(StoredUsersCache, { entities: (users) => users }),
    );
  },
);
