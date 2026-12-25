// The "context first" form, `(c) => craftPipe(c, …)`: the primitive types its
// context before the pipe is resolved, so `identifier` and the previous
// exposures stay typed where `insertQueryPipe` refuses them.
import { craftUse } from './craft-use';
import { craftMethod } from './craft-method';
import { craftPipe } from './craft-pipe';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { insertQuerySelect } from './insert-select-resource';
import { insertPaginationPlaceholderData } from './insert-pagination-placeholder-data';
import { mutation } from './mutation';
import { query } from './query';
import { CraftTestBed } from './host/craft-test-bed';
type User = { id: string; name: string };
const params = () => ({ id: 'a' });
const save = () =>
  craftUse(
    mutation('save', {
      method: (u: User) => u,
      loader: async ({ params: p }) => p,
    }),
  );

it('3b: identifier + craftPipe', () =>
  CraftTestBed.runInCraftContext(() => {
    const q = craftUse(
      query(
        'q',
        {
          params,
          identifier: (p) => p.id,
          loader: function* ({ params: p }) {
            return { id: p.id, name: 'n' };
          },
        },
        (c) =>
          craftPipe(
            c,
            function* ({ resourceById }) {
              yield* craftMethod('one', () => resourceById);
            },
            function* ({ insertions }) {
              yield* craftMethod('two', () => insertions.one);
            },
          ),
      ),
    );
    expectTypeOf(q.one).toBeFunction();
    expectTypeOf(q.two).toBeFunction();
  }));
it('4a: identifier + reaction + craftPipe', () =>
  CraftTestBed.runInCraftContext(() => {
    craftUse(
      query(
        'q2',
        {
          params,
          identifier: (p) => p.id,
          loader: async ({ params: p }): Promise<User> => ({
            id: p.id,
            name: 'n',
          }),
        },
        (c) =>
          craftPipe(
            c,
            insertReactOnMutation(save(), {
              filter: ({ mutationParams, queryIdentifier }) => {
                expectTypeOf(queryIdentifier).toEqualTypeOf<string>();
                return mutationParams.id === queryIdentifier;
              },
              optimisticUpdate: ({ mutationParams }) => mutationParams,
            }),
            function* ({ insertions }) {
              yield* craftMethod('r', () => insertions);
            },
          ),
      ),
    );
  }));
it('4b: insertQuerySelect', () =>
  CraftTestBed.runInCraftContext(() => {
    const q = craftUse(
      query(
        'q',
        {
          params,
          loader: async ({ params: p }) => ({ user: { id: p.id, name: 'n' } }),
        },
        (c) =>
          craftPipe(
            c,
            insertQuerySelect('user', function* ({ update }) {
              yield* craftMethod('rename', () =>
                update((u) => ({ ...u, name: 'x' })),
              );
            }),
            function* ({ reload }) {
              yield* craftMethod('r', () => reload());
            },
          ),
      ),
    );
    expectTypeOf(q.r).toBeFunction();
  }));
it('4d: pagination', () =>
  CraftTestBed.runInCraftContext(() => {
    const q = craftUse(
      query(
        'q',
        {
          params,
          identifier: (p) => p.id,
          loader: function* ({ params: p }) {
            return [{ id: p.id, name: 'n' }];
          },
        },
        (c) =>
          craftPipe(
            c,
            insertPaginationPlaceholderData({ initialValue: [] }),
            function* ({ insertions }) {
              yield* craftMethod('r', () => insertions);
            },
          ),
      ),
    );
    const page = craftUse(q.currentPageData());
    expectTypeOf(page).items.toHaveProperty('name');
    expect(page).toEqual([]);
  }));

it('takes at least two insertions', () =>
  CraftTestBed.runInCraftContext(() => {
    const q = craftUse(
      query('q', { params, loader: async ({ params: p }) => p }, (c) =>
        // @ts-expect-error a single insertion is passed to the primitive itself
        craftPipe(c, function* ({ reload }) {
          yield* craftMethod('again', () => reload());
        }),
      ),
    );
    expect(q).toBeDefined();
  }));
