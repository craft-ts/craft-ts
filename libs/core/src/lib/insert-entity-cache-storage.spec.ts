// @vitest-environment jsdom
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { craftEntityCache } from './craft-entity-cache';
import { createServerPlatform, provideCraftPlatform } from './craft-platform';
import {
  craftRoute,
  craftRoutes,
  type CanRun,
  type ComponentDepsCarrier,
  type ValidateCascadeRoutesFile,
} from '../index';
import { LocalStorageService } from './browser-boundaries';
import { craftService, type GetServiceDependencies } from './craft-service';
import { craftUnique } from './craft-unique';
import { craftUse } from './craft-use';
import { insertEntityCache } from './insert-entity-cache';
import { insertEntityCacheStorage } from './insert-entity-cache-storage';
import { query } from './query';
import {
  LocalStoragePersister,
  provideLocalStoragePersister,
  provideStoragePersister,
  StoragePersister,
} from './storage-persister.service';
import { craftSleep } from './temporal-runtime';

type UserSummary = { readonly id: number; readonly name: string };
type User = UserSummary & { readonly email: string };

const SERVER: readonly User[] = [
  { id: 1, name: 'Leanne', email: 'leanne@example.com' },
  { id: 2, name: 'Ervin', email: 'ervin@example.com' },
];
const summary = ({ id, name }: User): UserSummary => ({ id, name });

/** `craft-ts-<storeName>-resource-<key>` */
const STORAGE_KEY = 'craft-ts-app-resource-users';

function createStorage() {
  const store: Record<string, string> = {};
  return {
    store,
    getItem: vi.fn((key: string) => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      Object.keys(store).forEach((key) => delete store[key]);
    }),
    key: vi.fn((index: number) => Object.keys(store)[index] ?? null),
    get length() {
      return Object.keys(store).length;
    },
  };
}

/** What a previous visit left in the storage. */
const stored = (
  entries: readonly (readonly [number, UserSummary | User])[],
  timestamp = Date.now(),
) => JSON.stringify({ queryValue: entries, timestamp });

function createWorld(keepStoredFor = 60_000) {
  const server = { users: SERVER.map((user) => ({ ...user })), userCalls: 0 };
  const userId = signal(2);

  const { UsersCache, provideUsersCache } = craftService(
    { name: 'UsersCache', providedIn: 'toProvide' },
    function* () {
      yield* craftEntityCache<User, User | UserSummary>(
        'users',
        {
          id: (user) => user.id,
          merge: ({ cached, incoming }) => ({ ...cached, ...incoming }),
        },
        insertEntityCacheStorage(
          craftUnique({ storeName: 'app', key: 'users' }),
          { keepStoredFor },
        ),
      );
    },
  );
  const { UsersList, provideUsersList } = craftService(
    { name: 'UsersList', providedIn: 'toProvide' },
    function* () {
      yield* query(
        'usersRequest',
        {
          params: () => true,
          defaultValue: [] as readonly UserSummary[],
          loader: async (): Promise<readonly UserSummary[]> => {
            await craftSleep(100);
            return server.users.map(summary);
          },
        },
        insertEntityCache(UsersCache, { entities: (users) => users }),
      );
    },
  );
  const { UserDetail, provideUserDetail } = craftService(
    { name: 'UserDetail', providedIn: 'toProvide' },
    function* () {
      yield* query(
        'userRequest',
        {
          params: userId,
          loader: async ({ params }) => {
            server.userCalls++;
            await craftSleep(100);
            return server.users.find((user) => user.id === params) as User;
          },
        },
        insertEntityCache(UsersCache, { entity: ({ params }) => params }),
      );
    },
  );

  return {
    server,
    userId,
    UsersCache,
    UsersList,
    UserDetail,
    provideUsersCache,
    providers: () => [
      provideUsersCache(),
      provideUsersList(),
      provideUserDetail(),
    ],
  };
}

describe('insertEntityCacheStorage', () => {
  let storage: ReturnType<typeof createStorage>;

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    storage = createStorage();
    vi.stubGlobal('localStorage', storage);
    vi.spyOn(window, 'localStorage', 'get').mockReturnValue(
      storage as unknown as Storage,
    );
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    CraftTestBed.resetTestingModule();
  });

  /** What an application provides once: the storage the caches are kept in. */
  const providePersistence = () => [
    provideLocalStoragePersister(),
    provideStoragePersister(function* () {
      return yield* LocalStoragePersister();
    }),
  ];

  function mount() {
    const world = createWorld();
    CraftTestBed.configureTestingModule({
      providers: [...providePersistence(), ...world.providers()],
    });
    return world;
  }

  describe('keeping', () => {
    it('keeps nothing before a query wrote the cache', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        craftUse(world.UsersCache());
        await vi.advanceTimersByTimeAsync(100);
        expect(storage.setItem).not.toHaveBeenCalled();
      });
    });

    it('keeps the whole cache each time a query changes it', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(100);
        expect(JSON.parse(storage.store[STORAGE_KEY]).queryValue).toEqual([
          [1, { id: 1, name: 'Leanne' }],
          [2, { id: 2, name: 'Ervin' }],
        ]);

        craftUse(world.UserDetail());
        await vi.advanceTimersByTimeAsync(100);
        expect(JSON.parse(storage.store[STORAGE_KEY]).queryValue).toEqual([
          [1, { id: 1, name: 'Leanne' }],
          [2, SERVER[1]],
        ]);
      });
    });
  });

  describe('restoring', () => {
    it('serves a restored entity as the seed of a detail, which still loads once', async () => {
      storage.store[STORAGE_KEY] = stored([[2, { id: 2, name: 'Ervin' }]]);
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const { userRequest } = craftUse(world.UserDetail());
        expect(craftUse(userRequest.value())).toBeUndefined();
        expect(craftUse(userRequest.status())).toBe('loading');
        expect(craftUse(userRequest.entity())).toEqual({
          id: 2,
          name: 'Ervin',
        });
        // A seed is read, not kept again: the storage is as the visit left it.
        expect(storage.setItem).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(100);
        expect(world.server.userCalls).toBe(1);
        expect(craftUse(userRequest.entity())).toEqual(SERVER[1]);
      });
    });

    it('never brings a query back to life: a list restored from nothing still loads its own rows', async () => {
      storage.store[STORAGE_KEY] = stored([
        [1, { id: 1, name: 'Leanne' }],
        [2, { id: 2, name: 'Ervin' }],
      ]);
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const { usersRequest } = craftUse(world.UsersList());
        expect(craftUse(usersRequest.status())).toBe('loading');
        expect(craftUse(usersRequest.value())).toEqual([]);
        expect(craftUse(usersRequest.entities())).toEqual([]);

        await vi.advanceTimersByTimeAsync(100);
        expect(craftUse(usersRequest.status())).toBe('resolved');
        expect(craftUse(usersRequest.entities())).toHaveLength(2);
      });
    });

    it('does not write over an entity a query received since', async () => {
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(100);

        // A late restore (a replayed session, say) holds an older user 2 and a
        // user 9 the cache never saw.
        const persister = craftUse(StoragePersister());
        await persister.restorePersistedValues?.([
          {
            backend: 'localStorage',
            storeName: 'app',
            key: 'users',
            kind: 'query',
            value: [
              [2, { id: 2, name: 'Stale' }],
              [9, { id: 9, name: 'Late' }],
            ],
          },
        ]);

        // The newer user 2 stays; user 9 is a seed for a detail asking for it.
        const { userRequest } = craftUse(world.UserDetail());
        expect(craftUse(userRequest.entity())).toEqual({
          id: 2,
          name: 'Ervin',
        });
        world.userId.set(9);
        expect(craftUse(userRequest.entity())).toEqual({
          id: 9,
          name: 'Late',
        });
      });
    });

    it('drops a stored cache older than keepStoredFor and does not seed from it', async () => {
      storage.store[STORAGE_KEY] = stored(
        [[2, { id: 2, name: 'Old' }]],
        Date.now() - 120_000,
      );
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const { userRequest } = craftUse(world.UserDetail());
        expect(craftUse(userRequest.entity())).toBeUndefined();
        expect(storage.removeItem).toHaveBeenCalledWith(STORAGE_KEY);
      });
    });

    it('drops a stored value that is not a list of entities, and does not throw', async () => {
      storage.store[STORAGE_KEY] = JSON.stringify({
        queryValue: { 2: 'not a list' },
        timestamp: Date.now(),
      });
      const world = mount();
      await CraftTestBed.runInCraftContext(async () => {
        const { userRequest } = craftUse(world.UserDetail());
        expect(craftUse(userRequest.entity())).toBeUndefined();
        expect(storage.removeItem).toHaveBeenCalledWith(STORAGE_KEY);
      });
    });
  });

  describe('on the server', () => {
    it('measures what the browser boundary does where there is no browser', async () => {
      // With a server platform, the storage is a memory one, per request.
      CraftTestBed.configureTestingModule({
        providers: [provideCraftPlatform(createServerPlatform())],
      });
      await CraftTestBed.runInCraftContext(async () => {
        const local = craftUse(LocalStorageService());
        local.setItem('a', '1');
        expect(local.getItem('a')).toBe('1');
        expect(storage.setItem).not.toHaveBeenCalled();
      });
      CraftTestBed.resetTestingModule();

      // Without a platform and without a window, it refuses.
      vi.stubGlobal('window', undefined);
      await CraftTestBed.runInCraftContext(async () => {
        const local = craftUse(LocalStorageService());
        expect(() => local.getItem('a')).toThrow(
          'Browser boundary "window" is not available outside a browser environment.',
        );
      });
    });

    it('keeps and reads nothing on a server platform, and does not ask for a persister', async () => {
      const world = createWorld();
      // No persister is provided: the insertion must not resolve one.
      CraftTestBed.configureTestingModule({
        providers: [
          provideCraftPlatform(createServerPlatform()),
          ...world.providers(),
        ],
      });
      await CraftTestBed.runInCraftContext(async () => {
        // The service that declares the cache builds without a persister.
        const { userRequest } = craftUse(world.UserDetail());
        craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(200);
        expect(craftUse(userRequest.entity())).toBeUndefined();
      });
      expect(storage.getItem).not.toHaveBeenCalled();
      expect(storage.setItem).not.toHaveBeenCalled();
    });

    it('keeps and reads nothing where there is no window at all', async () => {
      const world = createWorld();
      CraftTestBed.configureTestingModule({ providers: world.providers() });
      vi.stubGlobal('window', undefined);
      await CraftTestBed.runInCraftContext(async () => {
        const { userRequest } = craftUse(world.UserDetail());
        craftUse(world.UsersList());
        await vi.advanceTimersByTimeAsync(200);
        expect(craftUse(userRequest.entity())).toEqual(SERVER[1]);
      });
      expect(storage.setItem).not.toHaveBeenCalled();
    });
  });

  describe('types', () => {
    const cacheWorld = createWorld();
    type UsersCache = typeof cacheWorld.UsersCache;
    // Named, not `providers()[0]`: that entry could be any of the three.
    const provideCache = cacheWorld.provideUsersCache();
    const providePersister = provideStoragePersister(function* () {
      return yield* LocalStoragePersister();
    });
    const load = async () => null as never;
    const needsCache = {} as ComponentDepsCarrier<{
      deps: Record<never, never>;
      provided: Record<never, never>;
      publicProperties: Record<never, never>;
      missingProvider: {
        UsersCache: GetServiceDependencies<UsersCache>;
      };
    }>;

    it('declares the persister as a dependency of the service that declares the cache', () => {
      expectTypeOf<
        'StoragePersister' extends keyof GetServiceDependencies<UsersCache>['dependencies']
          ? true
          : false
      >().toEqualTypeOf<true>();
    });

    it('refuses a route that does not provide a persister', () => {
      const { unprovenRoutes } = craftRoutes('unproven', [
        craftRoute('page', {
          loadComponent: load,
          ...needsCache,
        }).withProviders(() => [provideCache]),
      ]);
      type Check = ValidateCascadeRoutesFile<
        never,
        never,
        typeof unprovenRoutes
      >;
      expectTypeOf<Check>().toEqualTypeOf<
        ['Missing provider for the StoragePersister service in path: "page"']
      >();
      // @ts-expect-error - StoragePersister is not provided: the route cannot run.
      type _CanRun = CanRun<Check>;
      expect(unprovenRoutes.name).toBe('unproven');
    });

    it('accepts a route that provides one', () => {
      const { provenRoutes } = craftRoutes('proven', [
        craftRoute('page', {
          loadComponent: load,
          ...needsCache,
        }).withProviders(() => [
          provideCache,
          providePersister,
          provideLocalStoragePersister(),
        ]),
      ]);
      expectTypeOf<
        CanRun<ValidateCascadeRoutesFile<never, never, typeof provenRoutes>>
      >().toEqualTypeOf<true>();
      expect(provenRoutes.name).toBe('proven');
    });

    it('keeps `merge` required for a union, with or without storage', () => {
      craftService(
        { name: 'MergeStillRequired', providedIn: 'toProvide' },
        function* () {
          yield* craftEntityCache<User, User | UserSummary>(
            'users',
            // @ts-expect-error merge is required when the cache declares several shapes
            { id: (user) => user.id },
            insertEntityCacheStorage(
              craftUnique({ storeName: 'app', key: 'users' }),
            ),
          );
        },
      );
    });
  });
});
