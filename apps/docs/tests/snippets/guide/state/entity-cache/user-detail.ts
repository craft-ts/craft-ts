import {
  craftService,
  insertEntityCache,
  insertQueryPipe,
  insertReactOnMutation,
  mutation,
  query,
} from '@craft-ts/core';
import { server } from './fake-server';
import { UsersCache } from './users-cache';

// #region rename-user
// A mutation never writes the cache: the query that reacts to it does.
export const { RenameUser, provideRenameUser } = craftService(
  { name: 'RenameUser', providedIn: 'toProvide' },
  function* () {
    yield* mutation('rename', {
      method: (input: { id: number; name: string }) => input,
      loader: ({ params }) => server.renameUser(params),
    });
  },
);
// #endregion rename-user

// #region user-detail
// The detail starts from the listed user, then follows what its own load says.
export const { UserDetail, provideUserDetail } = craftService(
  { name: 'UserDetail', providedIn: 'toProvide' },
  function* () {
    const { rename } = yield* RenameUser();
    yield* query(
      'userRequest',
      { params: () => 2, loader: ({ params }) => server.loadUser(params) },
      insertQueryPipe(
        insertEntityCache(UsersCache, { entity: ({ params }) => params }),
        insertReactOnMutation(rename, {
          patch: { name: ({ mutationParams }) => mutationParams.name },
        }),
      ),
    );
  },
);
// #endregion user-detail
