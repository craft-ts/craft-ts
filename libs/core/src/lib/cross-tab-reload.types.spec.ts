import { craftUse } from './craft-use';
import { insertQueryPipe } from './insert-typed-pipes';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { mutation } from './mutation';
import { query } from './query';
import { setupCraftServiceTest } from './setup-craft-service-test';

// Types are proved by compiling this file; the bodies only need to type-check.
const declare = (body: () => void) => {
  const { injector } = setupCraftServiceTest();
  injector.run(body);
};

const save = () =>
  craftUse(
    mutation('save', {
      method: (id: string) => id,
      loader: async ({ params }) => ({ id: params }),
    }),
  );
const saveEach = () =>
  craftUse(
    mutation('saveEach', {
      method: (id: string) => id,
      identifier: (id) => id,
      loader: async ({ params }) => ({ id: params }),
    }),
  );
const list = {
  params: () => true as const,
  loader: async () => ({ count: 1 }),
};
const byId = {
  params: () => 'a',
  identifier: (id: string) => id,
  loader: async () => ({ count: 1 }),
};

describe('insertReactOnMutation crossTab types', () => {
  it('accepts a plain reload on success, inside a pipe too', () => {
    declare(() => {
      const items = craftUse(
        query(
          'items',
          list,
          insertReactOnMutation(save(), {
            reload: { onMutationResolved: true },
            crossTab: true,
          }),
        ),
      );
      expectTypeOf(craftUse(items.value())).toEqualTypeOf<
        { count: number } | undefined
      >();
      craftUse(
        query(
          'piped',
          list,
          insertQueryPipe(
            insertReactOnMutation(save(), {
              reload: { onMutationException: true },
            }),
            insertReactOnMutation(save(), {
              reload: { onMutationResolved: true },
              crossTab: true,
            }),
          ),
        ),
      );
    });
  });

  it('refuses every other reaction next to it', () => {
    declare(() => {
      craftUse(
        query(
          'filtered',
          list,
          insertReactOnMutation(save(), {
            reload: { onMutationResolved: true },
            crossTab: true,
            // @ts-expect-error crossTab cannot be combined with filter
            filter: () => true,
          }),
        ),
      );
      craftUse(
        query(
          'updated',
          list,
          insertReactOnMutation(save(), {
            reload: { onMutationResolved: true },
            crossTab: true,
            // @ts-expect-error crossTab cannot be combined with update
            update: () => ({ count: 2 }),
          }),
        ),
      );
      craftUse(
        query(
          'optimistic',
          list,
          insertReactOnMutation(save(), {
            reload: { onMutationResolved: true },
            crossTab: true,
            // @ts-expect-error crossTab cannot be combined with optimisticUpdate
            optimisticUpdate: () => ({ count: 2 }),
          }),
        ),
      );
      craftUse(
        query(
          'patched',
          list,
          insertReactOnMutation(save(), {
            reload: { onMutationResolved: true },
            crossTab: true,
            // @ts-expect-error crossTab cannot be combined with patch
            patch: { count: () => 2 },
          }),
        ),
      );
      craftUse(
        query(
          'optimisticPatched',
          list,
          insertReactOnMutation(save(), {
            reload: { onMutationResolved: true },
            crossTab: true,
            // @ts-expect-error crossTab cannot be combined with optimisticPatch
            optimisticPatch: { count: () => 2 },
          }),
        ),
      );
      craftUse(
        query(
          'conditional',
          list,
          insertReactOnMutation(save(), {
            // @ts-expect-error a function cannot travel to another tab
            reload: { onMutationResolved: () => true },
            crossTab: true,
          }),
        ),
      );
      craftUse(
        query(
          'onException',
          list,
          insertReactOnMutation(save(), {
            // @ts-expect-error no other trigger
            reload: { onMutationResolved: true, onMutationException: true },
            crossTab: true,
          }),
        ),
      );
      craftUse(
        query(
          'onLoading',
          list,
          insertReactOnMutation(save(), {
            // @ts-expect-error no other trigger
            reload: { onMutationLoading: true },
            crossTab: true,
          }),
        ),
      );
      craftUse(
        query(
          'noReload',
          list,
          // @ts-expect-error reload is required
          insertReactOnMutation(save(), { crossTab: true }),
        ),
      );
    });
  });

  it('refuses a query or a mutation with an identifier', () => {
    declare(() => {
      craftUse(
        query(
          'eachQuery',
          byId,
          insertReactOnMutation(save(), {
            reload: { onMutationResolved: true },
            // @ts-expect-error the signal cannot say which entry changed
            crossTab: true,
            filter: () => true,
          }),
        ),
      );
      craftUse(
        query(
          'eachMutation',
          list,
          insertReactOnMutation(saveEach(), {
            reload: { onMutationResolved: true },
            // @ts-expect-error the signal cannot say which entry changed
            crossTab: true,
            filter: () => true,
          }),
        ),
      );
    });
  });
});
