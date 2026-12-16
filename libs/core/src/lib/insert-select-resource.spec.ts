// @vitest-environment jsdom
// jsdom only because insert-select.ts reads an undeclared `name`, which resolves
// to `window.name`: drop this docblock once that defect is fixed.
import { computed, type Signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { asyncProcess } from './async-process';
import { craftUse } from './craft-use';
import { craftPipe } from './craft-pipe';
import { insertSelect } from './insert-select';
import {
  insertAsyncProcessSelect,
  insertMutationSelect,
  insertQuerySelect,
  insertSelectResource,
} from './insert-select-resource';
import { insertQueryPipe } from './insert-typed-pipes';
import { mutation } from './mutation';
import { injectPrimitiveMethodRuntimeContext } from './primitive-method-runtime-context';
import { query } from './query';
import { craftExpose } from './craft-primitive-gen';
import { craftMethod } from './craft-method';

type User = {
  id: string;
  name: string;
  profile: {
    displayName: string;
  };
};

describe('insertSelectResource types', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('preserves array item and nested object types for query', () => {
    CraftTestBed.runInCraftContext(() => {
      const _users = craftUse(
        query(
          'users',
          {
            params: () => 'users',
            loader: async () =>
              [
                {
                  id: '1',
                  name: 'Ada',
                  profile: { displayName: 'Ada Lovelace' },
                },
              ] satisfies User[],
          },
          insertSelectResource('user', function* (userContext) {
            yield* craftPipe(
              userContext,
              function* ({ state }) {
                yield* craftExpose(
                  'label',
                  computed(() => craftUse(state()).name),
                );
              },
              insertSelect('profile', function* ({ update }) {
                yield* craftMethod('rename', (displayName: string) =>
                  update((profile) => ({ ...profile, displayName })),
                );
              }),
            );
          }),
        ),
      );

      type UserSelection = NonNullable<ReturnType<typeof _users.selectUser>>;
      type ProfileSelection = ReturnType<UserSelection['selectProfile']>;
      expectTypeOf<UserSelection['id']>().toEqualTypeOf<string>();
      expectTypeOf<UserSelection['label']>().toMatchTypeOf<Signal<string>>();
      expectTypeOf<ProfileSelection['rename']>().toBeFunction();
      expectTypeOf<ProfileSelection['displayName']>().toMatchTypeOf<string>();
    });
  });

  it('preserves object property types for mutation', () => {
    CraftTestBed.runInCraftContext(() => {
      const _saveUser = craftUse(
        mutation(
          'saveUser',
          {
            method: (user: User) => user,
            // Typed so the resource state is known before the insertion is
            // checked: insertSelectResource infers it from the primitive.
            loader: async ({ params }: { params: User }) => params,
          },
          insertSelectResource('profile', function* ({ state, update }) {
            yield* craftExpose(
              'displayNameSignal',
              computed(() => craftUse(state()).displayName),
            );
            yield* craftMethod('rename', (displayName: string) =>
              update((profile) => ({ ...profile, displayName })),
            );
          }),
        ),
      );

      type ProfileSelection = ReturnType<typeof _saveUser.selectProfile>;
      expectTypeOf<ProfileSelection['displayNameSignal']>().toMatchTypeOf<
        Signal<string>
      >();
      expectTypeOf<ProfileSelection['rename']>().toBeFunction();
    });
  });

  it('preserves array item types for asyncProcess', () => {
    CraftTestBed.runInCraftContext(() => {
      const _processUsers = craftUse(
        asyncProcess(
          'processUsers',
          {
            method: (users: User[]) => users,
            // Typed so the resource state is known before the insertion is
            // checked: insertSelectResource infers it from the primitive.
            loader: async ({ params }: { params: User[] }) => params,
          },
          insertSelectResource('user', function* ({ state, update }) {
            yield* craftMethod('rename', (name: string) =>
              update((user) => ({ ...user, name })),
            );
            yield* craftExpose(
              'currentName',
              computed(() => craftUse(state()).name),
            );
          }),
        ),
      );

      type UserSelection = NonNullable<
        ReturnType<typeof _processUsers.selectUser>
      >;
      expectTypeOf<UserSelection['name']>().toEqualTypeOf<string>();
      expectTypeOf<UserSelection['currentName']>().toMatchTypeOf<
        Signal<string>
      >();
      expectTypeOf<UserSelection['rename']>().toBeFunction();
    });
  });

  it('updates a selected query array item and keeps the query runtime kind', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const users = craftUse(
        query(
          'runtimeUsers',
          {
            method: (run: string) => run,
            loader: async () =>
              [
                {
                  id: '1',
                  name: 'Ada',
                  profile: { displayName: 'Ada Lovelace' },
                },
              ] satisfies User[],
          },
          insertQueryPipe(
            function* ({ set }) {
              yield* craftMethod('initialize', () =>
                set([
                  {
                    id: '1',
                    name: 'Ada',
                    profile: { displayName: 'Ada Lovelace' },
                  },
                ]),
              );
            },
            insertSelectResource('user', function* ({ update }) {
              yield* craftMethod('rename', (name: string) =>
                update((user) => ({ ...user, name })),
              );
              yield* craftExpose(
                'currentName',
                computed(() => 'unused'),
              );
              yield* craftMethod(
                'kind',
                () => injectPrimitiveMethodRuntimeContext()?.kind,
              );
            }),
          ),
        ),
      );

      users.initialize();
      expect(craftUse(users.value())).toEqual([
        {
          id: '1',
          name: 'Ada',
          profile: { displayName: 'Ada Lovelace' },
        },
      ]);
      const selected = users.selectUser(0);
      expect(selected?.name).toBe('Ada');
      expect(selected).toBeDefined();
      if (!selected) throw new Error('Expected a selected user');
      expect(craftUse(selected.kind())).toBe('query');
      craftUse(selected.rename('Grace'));
      expect(craftUse(users.value())?.[0].name).toBe('Grace');
    });
  });

  it('updates a selected mutation object property and keeps the mutation runtime kind', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const saveUser = craftUse(
        mutation(
          'runtimeSaveUser',
          {
            method: (user: User) => user,
            // Typed so the resource state is known before the insertion is
            // checked: insertSelectResource infers it from the primitive.
            loader: async ({ params }: { params: User }) => params,
          },
          insertSelectResource('profile', function* ({ update }) {
            yield* craftMethod('rename', (displayName: string) =>
              update((profile) => ({ ...profile, displayName })),
            );
            yield* craftMethod(
              'kind',
              () => injectPrimitiveMethodRuntimeContext()?.kind,
            );
          }),
        ),
      );

      saveUser.mutate({
        id: '1',
        name: 'Ada',
        profile: { displayName: 'Ada Lovelace' },
      });
      await vi.runAllTimersAsync();
      expect(craftUse(saveUser.value())?.profile.displayName).toBe(
        'Ada Lovelace',
      );
      const selected = saveUser.selectProfile();
      expect(craftUse(selected.kind())).toBe('mutation');
      craftUse(selected.rename('Grace Hopper'));
      expect(craftUse(saveUser.value())?.profile.displayName).toBe(
        'Grace Hopper',
      );
    });
  });

  it('updates a selected asyncProcess array item and keeps the asyncProcess runtime kind', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const processUsers = craftUse(
        asyncProcess(
          'runtimeProcessUsers',
          {
            method: (users: User[]) => users,
            // Typed so the resource state is known before the insertion is
            // checked: insertSelectResource infers it from the primitive.
            loader: async ({ params }: { params: User[] }) => params,
          },
          insertSelectResource('user', function* ({ update }) {
            yield* craftMethod('rename', (name: string) =>
              update((user) => ({ ...user, name })),
            );
            yield* craftExpose(
              'currentName',
              computed(() => 'unused'),
            );
            yield* craftMethod(
              'kind',
              () => injectPrimitiveMethodRuntimeContext()?.kind,
            );
          }),
        ),
      );

      processUsers.method([
        {
          id: '1',
          name: 'Ada',
          profile: { displayName: 'Ada Lovelace' },
        },
      ]);
      await vi.runAllTimersAsync();
      const selected = processUsers.selectUser(0);
      expect(selected).toBeDefined();
      if (!selected) throw new Error('Expected a selected user');
      expect(craftUse(selected.kind())).toBe('asyncProcess');
      craftUse(selected.rename('Grace'));
      expect(selected?.name).toBe('Grace');
    });
  });

  it('does not accept grouped resources until per-resource selection is defined', () => {
    CraftTestBed.runInCraftContext(() => {
      expect(() =>
        craftUse(
          query(
            'groupedUsers',
            {
              params: () => '1',
              identifier: (id) => id,
              loader: async ({ params }) => ({
                id: params,
                name: 'Ada',
              }),
            },
            // @ts-expect-error insertSelectResource intentionally targets one resource, not resourceById.
            insertSelectResource('name', function* ({ state }) {
              yield* craftExpose(
                'upper',
                computed(() => craftUse(state()).toUpperCase()),
              );
            }),
          ),
        ),
      ).toThrowError(
        'insertSelectResource does not support grouped resources; select the resource instance first.',
      );
    });
  });
});

describe('resource select aliases', () => {
  it('keeps the selector factory type on all aliases', () => {
    CraftTestBed.runInCraftContext(() => {
      const users = craftUse(
        query(
          'querySelectAlias',
          {
            params: () => 'users',
            loader: async () => [] as User[],
          },
          insertQuerySelect('user', function* ({ update }) {
            yield* craftMethod('rename', (name: string) =>
              update((user) => ({ ...user, name })),
            );
          }),
        ),
      );
      expectTypeOf<
        NonNullable<ReturnType<typeof users.selectUser>>['rename']
      >().toBeFunction();

      const saveUser = craftUse(
        mutation(
          'mutationSelectAlias',
          {
            method: (user: User) => user,
            // Typed so the resource state is known before the insertion is
            // checked: insertSelectResource infers it from the primitive.
            loader: async ({ params }: { params: User }) => params,
          },
          insertMutationSelect('profile', function* ({ update }) {
            yield* craftExpose(
              'displayNameSignal',
              computed(() => 'unused'),
            );
            yield* craftMethod('rename', (displayName: string) =>
              update((profile) => ({ ...profile, displayName })),
            );
          }),
        ),
      );
      expectTypeOf<
        ReturnType<typeof saveUser.selectProfile>['rename']
      >().toBeFunction();

      const processUsers = craftUse(
        asyncProcess(
          'asyncProcessSelectAlias',
          {
            method: (users: User[]) => users,
            // Typed so the resource state is known before the insertion is
            // checked: insertSelectResource infers it from the primitive.
            loader: async ({ params }: { params: User[] }) => params,
          },
          insertAsyncProcessSelect('user', function* ({ update }) {
            yield* craftMethod('rename', (name: string) =>
              update((user) => ({ ...user, name })),
            );
            yield* craftExpose(
              'currentName',
              computed(() => 'unused'),
            );
          }),
        ),
      );
      expectTypeOf<
        NonNullable<ReturnType<typeof processUsers.selectUser>>['rename']
      >().toBeFunction();
    });
  });
});
