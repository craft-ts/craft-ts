import { craftEntityCache, craftService } from '@craft-ts/core';
import type { User, UserSummary } from './fake-server';

// #region users-cache
// One cache per injector: the queries provided below it share it, and nothing else does.
export const { UsersCache, provideUsersCache } = craftService(
  { name: 'UsersCache', providedIn: 'toProvide' },
  function* () {
    yield* craftEntityCache<User, User | UserSummary>('users', {
      id: (user) => user.id,
      // The list only knows a summary: it never erases what a complete user says.
      merge: ({ cached, incoming }) => ({ ...cached, ...incoming }),
    });
  },
);
// #endregion users-cache
