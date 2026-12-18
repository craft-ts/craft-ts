import {
  craftExpose,
  craftGen,
  craftService,
  craftSleep,
} from '@craft-ts/core';
import { usersServer, type RenameUser } from './fake-server';

/** A slow server: the list answers in one second, a detail in two. */
export const { EntityCacheUsersApi: UsersApi } = craftService(
  { name: 'EntityCacheUsersApi', providedIn: 'global' },
  function* () {
    yield* craftExpose(
      'listUsers',
      craftGen(function* () {
        yield* craftSleep(1000);
        return usersServer.list();
      }),
    );
    yield* craftExpose(
      'loadUser',
      craftGen(function* (id: number) {
        yield* craftSleep(2000);
        return usersServer.load(id);
      }),
    );
    yield* craftExpose(
      'renameUser',
      craftGen(function* (input: RenameUser) {
        yield* craftSleep(1000);
        return usersServer.rename(input);
      }),
    );
  },
);
