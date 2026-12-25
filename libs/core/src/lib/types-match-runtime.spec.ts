// @vitest-environment jsdom
// Places where the announced type and the behaviour differed. Half of each
// proof is the compilation of this file (`typecheck-spec`).
import { z } from 'zod';
import { asyncProcess } from './async-process';
import { craftException } from './craft-exception';
import { craftUse } from './craft-use';
import { insertFormAttributes } from './form/insert-form-attributes';
import { insertForm } from './form/insert-form';
import { cEmail, cRequired, cValidate } from './form/validator';
import { CraftTestBed } from './host/craft-test-bed';
import { insertEntities } from './insert-entities';
import { insertPaginationPlaceholderData } from './insert-pagination-placeholder-data';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { mutation } from './mutation';
import { pathParams, type PathParamsRefOf } from './path-params';
import { query } from './query';
import { sourceFromEvent } from './source-from-event';
import { state } from './state';
import {
  removeAll,
  removeOne,
  updateMany,
  updateOne,
} from './util/entities-util';

type User = { id: string; name: string };
type Todo = { id: string; done: boolean };
const todos: Todo[] = [
  { id: 'a', done: false },
  { id: 'b', done: false },
];
const user = (id: string): Promise<User> =>
  Promise.resolve({ id, name: 'Ada' });

// The type of the value `yield*` gives for a reader.
const valueOf = <Value>(
  _read: () => Generator<unknown, Value, unknown>,
): Value | undefined => undefined;

// Declared and compiled, never run.
const typeOnly = (_body: () => void): void => undefined;

describe('a generator loader that returns a promise', () => {
  it('announces the loaded value, not the promise', () => {
    typeOnly(() => {
      const byMethod = craftUse(
        query('byMethod', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            return user(params);
          },
        }),
      );
      const schemaQuery = craftUse(
        query('schemaQuery', {
          methodSchema: z.string(),
          method: (id) => id,
          loader: function* ({ params }) {
            return user(params);
          },
        }),
      );
      const methodSchemaMutation = craftUse(
        mutation('methodSchemaMutation', {
          methodSchema: z.string(),
          method: (id) => id,
          loader: function* ({ params }) {
            return user(params);
          },
        }),
      );
      const paramsSchemaMutation = craftUse(
        mutation('paramsSchemaMutation', {
          paramsSchema: z.string(),
          params: () => 'a',
          loader: function* ({ params }) {
            return user(params);
          },
        }),
      );
      const methodSchemaProcess = craftUse(
        asyncProcess('methodSchemaProcess', {
          methodSchema: z.string(),
          method: (id) => id,
          loader: function* ({ params }) {
            return user(params);
          },
        }),
      );
      const paramsSchemaProcess = craftUse(
        asyncProcess('paramsSchemaProcess', {
          paramsSchema: z.string(),
          params: () => 'a',
          loader: function* ({ params }) {
            return user(params);
          },
        }),
      );

      expectTypeOf(
        valueOf(function* () {
          return yield* byMethod.settledValue();
        }),
      ).toEqualTypeOf<User | undefined>();
      expectTypeOf(
        valueOf(function* () {
          return yield* schemaQuery.settledValue();
        }),
      ).toEqualTypeOf<User | undefined>();
      expectTypeOf(
        valueOf(function* () {
          return yield* methodSchemaMutation.settledValue();
        }),
      ).toEqualTypeOf<User | undefined>();
      expectTypeOf(
        valueOf(function* () {
          return yield* paramsSchemaMutation.settledValue();
        }),
      ).toEqualTypeOf<User | undefined>();
      expectTypeOf(
        valueOf(function* () {
          return yield* methodSchemaProcess.settledValue();
        }),
      ).toEqualTypeOf<User | undefined>();
      expectTypeOf(
        valueOf(function* () {
          return yield* paramsSchemaProcess.settledValue();
        }),
      ).toEqualTypeOf<User | undefined>();
    });
  });
});

describe('pathParams without codec nor fallbackValue', () => {
  it('reads and writes a string, with a config too', () => {
    type Written<Definition> =
      PathParamsRefOf<Definition> extends {
        set(value: infer Value, ...rest: infer _Rest): unknown;
      }
        ? Value
        : never;
    const empty = pathParams('id', {});
    const navigation = pathParams('id', { replaceUrl: true });
    const inserted = pathParams('id', {}, function* ({ value }) {
      expectTypeOf(value()).toEqualTypeOf<string>();
    });

    expectTypeOf<Written<typeof empty>>().toEqualTypeOf<string>();
    expectTypeOf<Written<typeof navigation>>().toEqualTypeOf<string>();
    expectTypeOf<Written<typeof inserted>>().toEqualTypeOf<string>();
  });
});

describe('insertEntities', () => {
  it('types id, update and updates', () => {
    CraftTestBed.runInCraftContext(() => {
      const list = craftUse(
        state(
          'list',
          todos,
          insertEntities({ methods: [removeOne, updateOne, updateMany] }),
        ),
      );

      craftUse(
        list.updateOne({ update: { id: 'a', changes: { done: true } } }),
      );
      craftUse(
        list.updateMany({ updates: [{ id: 'b', changes: { done: true } }] }),
      );
      craftUse(list.removeOne({ id: 'a' }));

      expect(craftUse(list())).toEqual([{ id: 'b', done: true }]);
    });
  });

  it('removes all without an argument', () => {
    CraftTestBed.runInCraftContext(() => {
      const list = craftUse(
        state('list', todos, insertEntities({ methods: [removeAll] })),
      );

      craftUse(list.removeAll());

      expect(craftUse(list())).toEqual([]);
    });
  });

  it('removes all of a nested list without an argument', () => {
    CraftTestBed.runInCraftContext(() => {
      const board = craftUse(
        state(
          'board',
          { todos },
          insertEntities({ methods: [removeAll], path: 'todos' }),
        ),
      );

      craftUse(board.todosRemoveAll());

      expect(craftUse(board())).toEqual({ todos: [] });
    });
  });
});

describe('sourceFromEvent options', () => {
  it('leaves source optional', () => {
    CraftTestBed.runInCraftContext(() => {
      const scrolls = sourceFromEvent<Event>(window, 'scroll', {
        event: { passive: true },
      });
      // A source only delivers what is emitted after its first read.
      expect(scrolls()).toBeUndefined();
      const scroll = new Event('scroll');
      window.dispatchEvent(scroll);

      expect(scrolls()).toBe(scroll);
    });
  });

  it('gives equal the computed value', () => {
    CraftTestBed.runInCraftContext(() => {
      sourceFromEvent(window, 'scroll', {
        computedValue: (event: Event) => event.type.length,
        source: {
          equal: (previous, next) => {
            expectTypeOf(previous).toEqualTypeOf<number | undefined>();
            return previous === next;
          },
        },
      });
    });
  });
});

describe('insertPaginationPlaceholderData', () => {
  it('reads the page type from the loader, not from an empty initialValue', () => {
    typeOnly(() => {
      const users = craftUse(
        query(
          'users',
          {
            params: () => ({ page: 1 }),
            identifier: (params) => `${params.page}`,
            loader: function* ({ params }) {
              return [{ id: `${params.page}`, name: 'Ada' }];
            },
          },
          insertPaginationPlaceholderData({ initialValue: [] }),
        ),
      );

      expectTypeOf(
        valueOf(function* () {
          return yield* users.currentPageData();
        }),
      ).toEqualTypeOf<User[] | undefined>();
    });
  });
});

describe('exceptions().byValidator', () => {
  it('is keyed by the validator name, each entry optional', () => {
    CraftTestBed.runInCraftContext(() => {
      const email = craftUse(
        state(
          'email',
          '',
          insertForm(
            insertFormAttributes(() => ({
              validators: [
                cRequired(),
                cEmail(),
                cValidate({
                  name: 'custom',
                  validWhen: false,
                  exception: () =>
                    craftException({ _tag: 'blocked' }, { a: 1 }),
                }),
              ],
            })),
          ),
        ),
      );

      const { byValidator } = craftUse(email.form.exceptions());

      expectTypeOf<keyof typeof byValidator>().toEqualTypeOf<
        'cRequired' | 'cEmail' | 'custom'
      >();
      expectTypeOf(byValidator.cEmail).toExtend<object | undefined>();
      expectTypeOf<undefined>().toExtend<typeof byValidator.cEmail>();
      expect(Object.keys(byValidator).sort()).toEqual(['cRequired', 'custom']);
      expect(byValidator.cEmail).toBeUndefined();
    });
  });
});

describe('insertReactOnMutation patch keys', () => {
  type Profile = { name: string; address?: { city: string } };
  const profile = (): Promise<Profile> => Promise.resolve({ name: 'Ada' });
  const save = () =>
    craftUse(
      mutation('save', {
        method: (name: string) => name,
        loader: async ({ params }) => params,
      }),
    );

  it('accepts the paths of the query state, nested ones included', () => {
    typeOnly(() => {
      query(
        'profile',
        { params: () => true, loader: profile },
        insertReactOnMutation(save(), {
          optimisticPatch: {
            name: ({ mutationParams }) => mutationParams,
            'address.city': ({ mutationParams }) => mutationParams,
          },
          patch: { name: ({ mutationValue }) => mutationValue },
        }),
      );
    });
  });

  it('accepts an index of an array and a field below a nullable object', () => {
    typeOnly(() => {
      query(
        'tags',
        { params: () => true, loader: async (): Promise<string[]> => [] },
        insertReactOnMutation(save(), { patch: { '0': () => 'x' } }),
      );
      query(
        'account',
        {
          params: () => true,
          loader: async (): Promise<{ owner: { name: string } | null }> => ({
            owner: null,
          }),
        },
        insertReactOnMutation(save(), { patch: { 'owner.name': () => 'x' } }),
      );
    });
  });

  it('refuses a key that is not in the query state', () => {
    typeOnly(() => {
      query(
        'profile',
        { params: () => true, loader: profile },
        insertReactOnMutation(save(), {
          // @ts-expect-error unknown key
          optimisticPatch: { unknown: () => 'x' },
        }),
      );
      query(
        'profile',
        { params: () => true, loader: profile },
        insertReactOnMutation(save(), {
          // @ts-expect-error unknown key beside a known one
          patch: { name: () => 'x', unknown: () => 'x' },
        }),
      );
    });
  });
});
