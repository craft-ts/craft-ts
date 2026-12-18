import {
  craftEntityCache,
  craftService,
  craftUnique,
  insertEntityCacheStorage,
  LocalStoragePersister,
  provideLocalStoragePersister,
  provideStoragePersister,
} from '@craft-ts/core';
import type { User, UserSummary } from './fake-server';

// #region stored-users-cache
export const { StoredUsersCache, provideStoredUsersCache } = craftService(
  { name: 'StoredUsersCache', providedIn: 'toProvide' },
  function* () {
    yield* craftEntityCache<User, User | UserSummary>(
      'users',
      {
        id: (user) => user.id,
        merge: ({ cached, incoming }) => ({ ...cached, ...incoming }),
      },
      insertEntityCacheStorage(
        craftUnique({ storeName: 'app', key: 'users' }),
        {
          keepStoredFor: 600_000,
        },
      ),
    );
  },
);
// #endregion stored-users-cache

// #region provide-persistence
// Once, where the application is configured: the storage the caches are kept in.
export const providePersistence = () => [
  provideLocalStoragePersister(),
  provideStoragePersister(function* () {
    return yield* LocalStoragePersister();
  }),
];
// #endregion provide-persistence
