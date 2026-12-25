// @vitest-environment jsdom
import { CraftTestBed } from '@craft-ts/core/testing';
import { craftUse } from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  asyncProcess,
  craftComputed,
  craftExpose,
  craftGen,
  craftMethod,
  craftPipe,
  insertQueryCache,
  mutation,
  query,
  queryParamCodec,
  queryParams,
  state,
} from '@craft-ts/core';

type User = { readonly id: number; readonly name: string };

export const counterState = craftGen(function* () {
  // #region state
  const counter = yield* state('counter', 0, function* (context) {
    yield* craftPipe(
      context,
      function* ({ update }) {
        yield* craftMethod('increment', () => update((value) => value + 1));
      },
      function* ({ state, insertions }) {
        yield* craftComputed('isOdd', function* () {
          return (yield* state()) % 2 === 1;
        });
        yield* craftMethod('incrementAndReport', function* () {
          yield* insertions.increment();
          return yield* state();
        });
      },
    );
  });
  // #endregion state
  return counter;
});

export const usersQuery = craftGen(function* (
  loadUsers: (page: number) => Promise<User[]>,
) {
  // #region query
  const users = yield* query(
    'users',
    {
      params: () => ({ page: 1 }),
      loader: ({ params }) => loadUsers(params.page),
    },
    function* (context) {
      yield* craftPipe(
        context,
        insertQueryCache({ staleTime: 30_000 }),
        function* ({ reload }) {
          yield* craftMethod('reloadUsers', () => reload());
        },
      );
    },
  );
  // #endregion query
  return users;
});

export const saveUserMutation = craftGen(function* (
  save: (user: User) => Promise<User>,
) {
  // #region mutation
  const saveUser = yield* mutation(
    'saveUser',
    {
      method: (user: User) => user,
      loader: ({ params }) => save(params),
    },
    function* (context) {
      yield* craftPipe(
        context,
        function* ({ resource }) {
          yield* craftMethod('reload', () => resource.reload());
        },
        function* ({ insertions }) {
          yield* craftMethod('retry', () => insertions.reload());
        },
      );
    },
  );
  // #endregion mutation
  return saveUser;
});

export const filtersParams = craftGen(function* () {
  // #region query-params
  const filters = yield* queryParams(
    'filters',
    {
      state: {
        page: { fallbackValue: 1, codec: queryParamCodec.integer() },
        search: { fallbackValue: '', codec: queryParamCodec.string() },
      },
    },
    function* (context) {
      yield* craftPipe(
        context,
        function* ({ state }) {
          yield* craftComputed('hasSearch', function* () {
            return (yield* state()).search.length > 0;
          });
        },
        function* ({ state, patch }) {
          yield* craftMethod('nextPage', function* () {
            const current = yield* state();
            return yield* patch({ page: current.page + 1 });
          });
        },
      );
    },
  );
  // #endregion query-params
  return filters;
});

export const searchProcess = craftGen(function* (
  searchApi: (term: string) => Promise<string[]>,
) {
  // #region async-process
  const search = yield* asyncProcess(
    'search',
    {
      method: (term: string) => term,
      loader: ({ params }) => searchApi(params),
    },
    function* (context) {
      yield* craftPipe(
        context,
        function* () {
          yield* craftExpose('origin', 'search-box');
        },
        function* ({ insertions }) {
          yield* craftMethod(
            'prefixTerm',
            (term: string) => `${insertions.origin}:${term}`,
          );
        },
      );
    },
  );
  // #endregion async-process
  return search;
});

describe('guide/concepts/insertion-pipes.md', () => {
  it('composes insertions on each primitive', () =>
    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(counterState());
      expect(craftUse(counter.incrementAndReport())).toBe(1);
      expect(craftUse(counter.isOdd())).toBe(true);
      expect(craftUse(usersQuery(async () => [])).reloadUsers).toBeDefined();
      expect(
        craftUse(saveUserMutation(async (user) => user)).retry,
      ).toBeDefined();
      // `queryParams` needs a browser location: its snippet is type-checked only.
      const search = craftUse(searchProcess(async () => []));
      expect(craftUse(search.prefixTerm('a'))).toBe('search-box:a');
    }));
});
