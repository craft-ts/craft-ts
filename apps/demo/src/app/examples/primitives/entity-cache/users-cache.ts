import {
  craftEntityCache,
  craftService,
  craftUnique,
  insertEntityCacheStorage,
} from '@craft-ts/core';
import type { User, UserSummary } from './fake-server';

/**
 * The users the page has seen, as a list or as a detail. Kept between visits in
 * the storage the app provides (`StoragePersister`): a reload shows the last
 * known user at once, and the detail still loads.
 */
export const {
  EntityCacheUsersCache: UsersCache,
  provideEntityCacheUsersCache,
} = craftService(
  { name: 'EntityCacheUsersCache', providedIn: 'toProvide' },
  function* () {
    yield* craftEntityCache<User, User | UserSummary>(
      'users',
      {
        id: (user) => user.id,
        // The list only knows a summary: it never erases what a detail says.
        merge: ({ cached, incoming }) => ({ ...cached, ...incoming }),
      },
      insertEntityCacheStorage(
        craftUnique({ storeName: 'demo-app', key: 'entity-cache-users' }),
        { keepStoredFor: 600_000 },
      ),
    );
  },
);
