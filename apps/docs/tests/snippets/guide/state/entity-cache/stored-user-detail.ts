import { craftService, insertEntityCache, query } from '@craft-ts/core';
import { server } from './fake-server';
import { StoredUsersCache } from './stored-users-cache';

export const { StoredUserDetail, provideStoredUserDetail } = craftService(
  { name: 'StoredUserDetail', providedIn: 'toProvide' },
  function* () {
    yield* query(
      'userRequest',
      { params: () => 2, loader: ({ params }) => server.loadUser(params) },
      insertEntityCache(StoredUsersCache, { entity: ({ params }) => params }),
    );
  },
);
