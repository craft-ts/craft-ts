// The two other primitives that take an `identifier`, kept under the same
// check as `query`.
import { asyncProcess, mutation } from '@craft-ts/core';

type User = { id: string; name: string };

export function* renameUser() {
  return yield* mutation('renameUser', {
    method: (id: string) => ({ id }),
    identifier: (params) => params.id,
    loader: async ({ params }): Promise<User> => ({ id: params.id, name: '' }),
  });
}

export function* exportUser() {
  return yield* asyncProcess('exportUser', {
    method: (id: string) => ({ id }),
    identifier: (params) => params.id,
    loader: async ({ params }): Promise<User> => ({ id: params.id, name: '' }),
  });
}
