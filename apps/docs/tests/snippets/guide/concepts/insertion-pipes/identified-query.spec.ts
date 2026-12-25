// @vitest-environment jsdom
import { CraftTestBed } from '@craft-ts/core/testing';
import { craftUse } from '@craft-ts/core';
import { describe, expect, it } from 'vitest';

// #region identified-query
import {
  craftComputed,
  craftGen,
  craftPipe,
  insertPaginationPlaceholderData,
  insertQueryCache,
  insertReactOnMutation,
  mutation,
  query,
  removeOne,
} from '@craft-ts/core';

type User = { readonly id: string; readonly name: string };

export const loadedUser = craftGen(function* (
  loadUser: (id: string) => Promise<User>,
) {
  return yield* query(
    'user',
    {
      params: () => ({ id: 'a' }),
      identifier: ({ id }) => id,
      loader: ({ params }) => loadUser(params.id),
    },
    function* (context) {
      yield* craftPipe(
        context,
        function* ({ resourceById }) {
          yield* craftComputed('cachedIds', function* () {
            return Object.keys((yield* resourceById()) ?? {});
          });
        },
        // The second member reads what the first one exposed.
        function* ({ insertions }) {
          yield* craftComputed('cachedCount', function* () {
            return (yield* insertions.cachedIds()).length;
          });
        },
      );
    },
  );
});
// #endregion identified-query

// #region identified-reactions
export const userList = craftGen(function* (
  loadUsers: (page: number) => Promise<User[]>,
) {
  const deleteUser = yield* mutation('deleteUser', {
    method: (id: string) => id,
    identifier: (id) => id,
    loader: async ({ params }) => params,
  });
  return yield* query(
    'users',
    {
      params: () => ({ page: 1 }),
      identifier: ({ page }) => `${page}`,
      loader: ({ params }) => loadUsers(params.page),
    },
    function* (context) {
      yield* craftPipe(
        context,
        insertQueryCache({ staleTime: 30_000 }),
        insertReactOnMutation(deleteUser, {
          filter: ({ mutationIdentifier, queryResource }) =>
            !!queryResource.value()?.some((u) => u.id === mutationIdentifier),
          optimisticUpdate: ({ queryResource, mutationIdentifier }) =>
            removeOne({
              entities: queryResource.value() ?? [],
              id: mutationIdentifier,
            }),
        }),
        function* ({ resourceById }) {
          yield* craftComputed('cachedPages', function* () {
            return Object.keys((yield* resourceById()) ?? {});
          });
        },
        // On a query with an `identifier`, keep the placeholder last.
        insertPaginationPlaceholderData({ initialValue: Array<User>() }),
      );
    },
  );
});
// #endregion identified-reactions

describe('guide/concepts/insertion-pipes.md #identified-query', () => {
  it('composes two insertions on a query with an identifier', () =>
    CraftTestBed.runInCraftContext(() => {
      const users = craftUse(loadedUser(async (id) => ({ id, name: 'Ada' })));
      expect(craftUse(users.cachedCount())).toBe(1);
    }));

  it('adds reactions, a cache and a placeholder to an identified query', () =>
    CraftTestBed.runInCraftContext(() => {
      const users = craftUse(userList(async () => []));
      expect(craftUse(users.cachedPages())).toEqual(['1']);
      expect(craftUse(users.currentPageData())).toEqual([]);
    }));
});
