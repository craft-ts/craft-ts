import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import {
  createCraftChildInjector,
  getCraftRootDefaultProviders,
} from './host/craft-compat';
import { createCraftInjector } from './host/craft-injector';
import { ɵcraftTestProviders } from './craft-test-providers';
import { craftEntityCache, ɵentityCacheWriter } from './craft-entity-cache';
import { craftException } from './craft-exception';
import { CraftGenShortCircuit } from './craft-gen';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { insertEntityCache } from './insert-entity-cache';
import { insertQueryPipe } from './insert-typed-pipes';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { craftMethod } from './craft-method';
import { mutation } from './mutation';
import { query } from './query';
import { craftSleep } from './temporal-runtime';
import type {
  CraftSettledSourcesOf,
  CraftSettledLoadingSourcesOf,
  CraftSettledReplacedSourcesOf,
} from './craft-settled';

type UserSummary = { readonly id: number; readonly name: string };
type User = UserSummary & { readonly email: string };
type Post = { readonly id: number; readonly title: string };

const SERVER: readonly User[] = [
  { id: 1, name: 'Leanne', email: 'leanne@example.com' },
  { id: 2, name: 'Ervin', email: 'ervin@example.com' },
  { id: 3, name: 'Clementine', email: 'clementine@example.com' },
];

/** A reload nothing asked for: the one a reload policy would trigger. */
function insertRefresh() {
  return function* (context: { readonly reload: () => unknown }) {
    yield* craftMethod('refresh', () => context.reload());
  };
}

/** What the cache holds, read through its internal writer. */
const held = (cache: Parameters<typeof ɵentityCacheWriter>[0]) =>
  (ɵentityCacheWriter(cache)?.entries() ?? new Map()) as ReadonlyMap<
    number | string,
    User | UserSummary
  >;

const summary = ({ id, name }: User): UserSummary => ({ id, name });

/** Users 1 and 2 are on the first page of the list, user 3 on the second. */
const PAGES: Record<number, readonly number[]> = { 1: [1, 2], 2: [3] };

function createWorld() {
  const server = {
    users: SERVER.map((user) => ({ ...user })),
    listCalls: 0,
    userCalls: [] as number[],
    failUser: false,
  };
  const merged: number[] = [];
  const page = signal(1);
  const userId = signal(2);

  const { UsersCache, provideUsersCache } = craftService(
    { name: 'UsersCache', providedIn: 'toProvide' },
    function* () {
      yield* craftEntityCache<User, User | UserSummary>('users', {
        id: (user) => user.id,
        merge: ({ cached, incoming }) => {
          merged.push(incoming.id);
          return { ...cached, ...incoming };
        },
      });
    },
  );

  const { UsersList, provideUsersList } = craftService(
    { name: 'UsersList', providedIn: 'toProvide' },
    function* () {
      // Removes a user and says so to the list: the list writes the new value.
      const removeLocally = yield* mutation('removeLocally', {
        method: (id: number) => id,
        loader: async ({ params }) => {
          await craftSleep(50);
          server.users = server.users.filter((user) => user.id !== params);
          return params;
        },
      });
      // Removes a user and asks the list to load again.
      const removeRemotely = yield* mutation('removeRemotely', {
        method: (id: number) => id,
        loader: async ({ params }) => {
          await craftSleep(50);
          server.users = server.users.filter((user) => user.id !== params);
          return params;
        },
      });
      yield* query(
        'usersRequest',
        {
          params: page,
          defaultValue: [] as readonly UserSummary[],
          loader: async ({ params }): Promise<readonly UserSummary[]> => {
            server.listCalls++;
            await craftSleep(100);
            return server.users
              .filter((user) => PAGES[params].includes(user.id))
              .map(summary);
          },
        },
        insertQueryPipe(
          insertEntityCache(UsersCache, { entities: (users) => users }),
          insertRefresh(),
          insertReactOnMutation(removeLocally, {
            update: ({ queryResource, mutationParams }) =>
              (queryResource.value() ?? []).filter(
                (user: UserSummary) => user.id !== mutationParams,
              ),
          }),
          insertReactOnMutation(removeRemotely, {
            reload: { onMutationResolved: true },
          }),
        ),
      );
    },
  );

  const { UsersPages, provideUsersPages } = craftService(
    { name: 'UsersPages', providedIn: 'toProvide' },
    function* () {
      yield* query(
        'pagesRequest',
        {
          params: page,
          identifier: (current: number) => String(current),
          loader: async ({ params }): Promise<readonly UserSummary[]> => {
            await craftSleep(100);
            return server.users
              .filter((user) => PAGES[params].includes(user.id))
              .map(summary);
          },
        },
        insertEntityCache(UsersCache, { entities: (users) => users }),
      );
    },
  );

  const { UserDetail, provideUserDetail } = craftService(
    { name: 'UserDetail', providedIn: 'toProvide' },
    function* () {
      const rename = yield* mutation('rename', {
        method: (input: { id: number; name: string }) => input,
        loader: async ({ params }) => {
          await craftSleep(50);
          server.users = server.users.map((user) =>
            user.id === params.id ? { ...user, name: params.name } : user,
          );
          return params;
        },
      });
      yield* query(
        'userRequest',
        {
          params: userId,
          loader: async ({ params }) => {
            server.userCalls.push(params);
            await craftSleep(100);
            if (server.failUser) return craftException({ _tag: 'UserGone' });
            return server.users.find((user) => user.id === params) as User;
          },
        },
        insertQueryPipe(
          insertEntityCache(UsersCache, { entity: ({ params }) => params }),
          insertReactOnMutation(rename, {
            patch: {
              name: ({ mutationParams }) => mutationParams.name,
            },
          }),
        ),
      );
    },
  );

  // The same detail with a single insertion: the query is then known by name,
  // which the brand of `entity` needs to say what an `asyncStateNode` demands.
  const { SeededDetail, provideSeededDetail } = craftService(
    { name: 'SeededDetail', providedIn: 'toProvide' },
    function* () {
      yield* query(
        'seededRequest',
        {
          params: userId,
          loader: async ({ params }) => {
            await craftSleep(100);
            return server.users.find((user) => user.id === params) as User;
          },
        },
        insertEntityCache(UsersCache, { entity: ({ params }) => params }),
      );
    },
  );

  const providers = () => [
    provideUsersCache(),
    provideUsersList(),
    provideUsersPages(),
    provideUserDetail(),
    provideSeededDetail(),
  ];

  return {
    server,
    merged,
    page,
    userId,
    providers,
    UsersCache,
    UsersList,
    UsersPages,
    UserDetail,
    SeededDetail,
  };
}

describe('insertEntityCache', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    CraftTestBed.resetTestingModule();
  });

  function mount() {
    const world = createWorld();
    CraftTestBed.configureTestingModule({ providers: world.providers() });
    return world;
  }

  describe('the seed', () => {
    it('shows a listed entity at once, then the loader replaces it (called once)', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(100);
        const { entityCache } = craftUse(world.UsersCache());
        const afterList = held(entityCache);
        expect([...afterList.keys()]).toEqual([1, 2]);

        const { userRequest } = craftUse(world.UserDetail());
        // No value of its own yet: the cached summary stands in.
        expect(craftUse(userRequest.value())).toBeUndefined();
        expect(craftUse(userRequest.status())).toBe('loading');
        expect(craftUse(userRequest.entity())).toEqual({
          id: 2,
          name: 'Ervin',
        });
        // The seed was only read: the cache was not written.
        expect(held(entityCache)).toBe(afterList);
        expect(world.merged).toEqual([]);

        await vi.advanceTimersByTimeAsync(100);
        expect(world.server.userCalls).toEqual([2]);
        expect(craftUse(userRequest.entity())).toEqual(SERVER[1]);
        expect(held(entityCache).get(2)).toEqual(SERVER[1]);
      });
    });

    it('loads normally when the entity is not in the cache', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const { entityCache } = craftUse(world.UsersCache());
        const { userRequest } = craftUse(world.UserDetail());
        expect(craftUse(userRequest.entity())).toBeUndefined();
        expect(craftUse(userRequest.status())).toBe('loading');

        await vi.advanceTimersByTimeAsync(100);
        expect(world.server.userCalls).toEqual([2]);
        expect(craftUse(userRequest.entity())).toEqual(SERVER[1]);
        expect(held(entityCache).get(2)).toEqual(SERVER[1]);
      });
    });

    it('loads normally when the list is empty', async () => {
      const world = mount();
      world.server.users = [];
      await CraftTestBed.runInCraftContext(async () => {
        const list = craftUse(world.UsersList()).usersRequest;
        await vi.advanceTimersByTimeAsync(100);
        expect(craftUse(list.entities())).toEqual([]);
        world.server.users = SERVER.map((user) => ({ ...user }));

        const { userRequest } = craftUse(world.UserDetail());
        expect(craftUse(userRequest.entity())).toBeUndefined();
        await vi.advanceTimersByTimeAsync(100);
        expect(craftUse(userRequest.entity())).toEqual(SERVER[1]);
      });
    });

    it('still raises the exceptions of the query, seed or not', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(100);
        world.server.failUser = true;
        const { userRequest } = craftUse(world.UserDetail());
        // Seeded while it loads…
        expect(craftUse(userRequest.entity())).toEqual({
          id: 2,
          name: 'Ervin',
        });
        await vi.advanceTimersByTimeAsync(100);
        // …and the exception is not hidden behind the cached version.
        expect(() => craftUse(userRequest.entity())).toThrow(
          CraftGenShortCircuit,
        );
      });
    });
  });

  describe('the last version received wins', () => {
    it('a rename reacted to on the detail reaches the list', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const list = craftUse(world.UsersList()).usersRequest;
        await vi.advanceTimersByTimeAsync(100);
        const detail = craftUse(world.UserDetail());
        await vi.advanceTimersByTimeAsync(100);
        expect(craftUse(list.entities())[1]?.name).toBe('Ervin');

        detail.rename.mutate({ id: 2, name: 'Ervin Renamed' });
        await vi.advanceTimersByTimeAsync(50);

        expect(craftUse(detail.userRequest.entity())?.name).toBe(
          'Ervin Renamed',
        );
        expect(craftUse(list.entities())).toEqual([
          { id: 1, name: 'Leanne' },
          { ...SERVER[1], name: 'Ervin Renamed' },
        ]);
        // The list's own value is what its loader answered; only the view of it
        // follows the cache.
        expect(craftUse(list.value())?.[1]).toEqual({ id: 2, name: 'Ervin' });
      });
    });

    it('merges what a query receives over what the cache holds', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(100);
        const { userRequest } = craftUse(world.UserDetail());
        await vi.advanceTimersByTimeAsync(100);
        // The complete user arrived over the summary: the email is kept, and
        // the list now shows it too (a summary never erases fields).
        expect(world.merged).toEqual([2]);
        const { entityCache } = craftUse(world.UsersCache());
        expect(held(entityCache).get(2)).toEqual(SERVER[1]);
        expect(craftUse(userRequest.entity())).toEqual(SERVER[1]);
      });
    });
  });

  describe('eviction', () => {
    it('drops what a list loses after an update reaction', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const list = craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(100);
        const { entityCache } = craftUse(world.UsersCache());
        expect([...held(entityCache).keys()]).toEqual([1, 2]);

        list.removeLocally.mutate(2);
        await vi.advanceTimersByTimeAsync(50);

        expect(craftUse(list.usersRequest.value())).toEqual([
          { id: 1, name: 'Leanne' },
        ]);
        expect([...held(entityCache).keys()]).toEqual([1]);

        // A detail opened for it afterwards has no seed.
        const { userRequest } = craftUse(world.UserDetail());
        expect(craftUse(userRequest.entity())).toBeUndefined();
      });
    });

    it('drops what a list loses after a reload a mutation asked for', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const list = craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(100);
        const { entityCache } = craftUse(world.UsersCache());
        const started: unknown[] = [];
        list.usersRequest.events$.subscribe((event) => {
          if (event.type === 'started') started.push(event.cause);
        });

        list.removeRemotely.mutate(2);
        await vi.advanceTimersByTimeAsync(50 + 100);

        expect(started).toEqual(['mutation']);
        expect(craftUse(list.usersRequest.value())).toEqual([
          { id: 1, name: 'Leanne' },
        ]);
        expect([...held(entityCache).keys()]).toEqual([1]);
      });
    });

    it('keeps what a list loses after an ordinary reload', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const list = craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(100);
        const { entityCache } = craftUse(world.UsersCache());
        // Nobody asked for it: the server just stopped listing user 2.
        world.server.users = world.server.users.filter((user) => user.id !== 2);

        list.usersRequest.refresh();
        await vi.advanceTimersByTimeAsync(100);

        expect(craftUse(list.usersRequest.value())).toEqual([
          { id: 1, name: 'Leanne' },
        ]);
        expect([...held(entityCache).keys()]).toEqual([1, 2]);
      });
    });

    it('keeps what a list loses by changing page', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const list = craftUse(world.UsersList()).usersRequest;
        await vi.advanceTimersByTimeAsync(100);
        const { entityCache } = craftUse(world.UsersCache());

        world.page.set(2);
        await vi.advanceTimersByTimeAsync(100);

        expect(craftUse(list.entities())).toEqual([
          { id: 3, name: 'Clementine' },
        ]);
        expect([...held(entityCache).keys()]).toEqual([1, 2, 3]);
      });
    });
  });

  describe('a query with an identifier', () => {
    it('writes every entry, not only the selected one', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const { pagesRequest } = craftUse(world.UsersPages());
        await vi.advanceTimersByTimeAsync(100);
        const { entityCache } = craftUse(world.UsersCache());
        expect([...held(entityCache).keys()]).toEqual([1, 2]);

        world.page.set(2);
        await vi.advanceTimersByTimeAsync(100);

        // Page 2 is selected; page 1 is still an entry of the query.
        expect([...held(entityCache).keys()]).toEqual([1, 2, 3]);
        expect(craftUse(pagesRequest.entities())).toEqual([
          { id: 3, name: 'Clementine' },
        ]);
      });
    });
  });

  describe('identity', () => {
    it('shares nothing between two injectors', async () => {
      const world = createWorld();
      const mountInjector = () =>
        createCraftChildInjector(
          [
            ...getCraftRootDefaultProviders(),
            ...ɵcraftTestProviders(),
            ...world.providers(),
          ],
          createCraftInjector([]),
          'entity-cache-spec',
        );
      const first = mountInjector();
      const second = mountInjector();

      await first.run(async () => {
        craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(100);
      });

      const inFirst = first.run(
        () => held(craftUse(world.UsersCache()).entityCache).size,
      );
      const inSecond = second.run(
        () => held(craftUse(world.UsersCache()).entityCache).size,
      );
      expect(inFirst).toBe(2);
      expect(inSecond).toBe(0);

      // The second mount has nothing to seed from: its detail loads on its own.
      await second.run(async () => {
        const { userRequest } = craftUse(world.UserDetail());
        expect(craftUse(userRequest.entity())).toBeUndefined();
        await vi.advanceTimersByTimeAsync(100);
        expect(craftUse(userRequest.entity())).toEqual(SERVER[1]);
      });
      first.destroy?.();
      second.destroy?.();
    });
  });

  describe('types', () => {
    it('keeps the own value of a resource and widens only the seed', () => {
      const world = mount();
      CraftTestBed.runInCraftContext(() => {
        const { userRequest } = craftUse(world.UserDetail());
        const { usersRequest } = craftUse(world.UsersList());
        expectTypeOf(craftUse(userRequest.value())).toEqualTypeOf<
          User | undefined
        >();
        expectTypeOf(craftUse(userRequest.entity())).toEqualTypeOf<
          User | UserSummary | undefined
        >();
        expectTypeOf(craftUse(usersRequest.value())).toEqualTypeOf<
          readonly UserSummary[] | undefined
        >();
        expectTypeOf(craftUse(usersRequest.entities())).toEqualTypeOf<
          readonly (User | UserSummary)[]
        >();
      });
    });

    it('inside an insertQueryPipe the pipe does not know the query: entity declares no source', () => {
      const world = mount();
      CraftTestBed.runInCraftContext(() => {
        const _detail = craftUse(world.UserDetail());
        expectTypeOf<
          CraftSettledSourcesOf<typeof _detail.userRequest.entity>
        >().toEqualTypeOf<never>();
      });
    });

    it('declares the seed a replaced source: no loading handler is demanded', () => {
      const world = mount();
      CraftTestBed.runInCraftContext(() => {
        const _seeded = craftUse(world.SeededDetail());
        expectTypeOf<
          CraftSettledReplacedSourcesOf<typeof _seeded.seededRequest.entity>
        >().toEqualTypeOf<'seededRequest'>();
        expectTypeOf<
          CraftSettledLoadingSourcesOf<typeof _seeded.seededRequest.entity>
        >().toEqualTypeOf<never>();
      });
    });

    it('requires `merge` as soon as the cache declares a union', () => {
      craftService(
        { name: 'MergeRequired', providedIn: 'global' },
        function* () {
          // @ts-expect-error merge is required when the cache declares several shapes
          yield* craftEntityCache<User, User | UserSummary>('users', {
            id: (user) => user.id,
          });
          // One shape: replacing is enough, `merge` stays optional.
          yield* craftEntityCache<User>('plain', { id: (user) => user.id });
        },
      );
    });

    it('refuses a query whose value is outside the union', () => {
      const { UsersCache } = createWorld();
      craftService(
        { name: 'OutsideTheUnion', providedIn: 'toProvide' },
        function* () {
          yield* query(
            'posts',
            {
              params: () => true,
              loader: async (): Promise<readonly Post[]> => [],
            },
            insertEntityCache(UsersCache, {
              // @ts-expect-error a Post is not one of the shapes the users cache declares
              entities: (posts) => posts,
            }),
          );
          yield* query(
            'post',
            {
              params: () => 1,
              loader: async (): Promise<Post> => ({ id: 1, title: '' }),
            },
            // @ts-expect-error a Post is not one of the shapes the users cache declares
            insertEntityCache(UsersCache, {
              entity: ({ params }) => params,
            }),
          );
        },
      );
    });
  });
});
