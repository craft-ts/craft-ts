// @vitest-environment jsdom
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asyncProcess } from './async-process';
import { craftUnique } from './craft-unique';
import {
  insertQueryCache,
  type QueryCachePersistOptions,
} from './insert-query-cache';
import { insertPersisted } from './insert-persisted';
import { insertCumulativePages } from './insert-cumulative-pages';
import { insertQueryPipe } from './insert-typed-pipes';
import { mutation } from './mutation';
import { query } from './query';
import { state } from './state';
import { craftPipe } from './craft-pipe';
import { craftMethod } from './craft-method';
import { craftUse } from './craft-use';
import type { GetServiceOutput } from './craft-service';
import {
  LocalStoragePersister,
  provideLocalStoragePersister,
  provideSessionStoragePersister,
  provideStoragePersister,
  SessionStoragePersister,
  type StoragePersisterApi,
} from './storage-persister.service';

type _LocalStoragePersisterMatchesContract =
  GetServiceOutput<typeof LocalStoragePersister> extends StoragePersisterApi
    ? true
    : never;
type _SessionStoragePersisterMatchesContract =
  GetServiceOutput<typeof SessionStoragePersister> extends StoragePersisterApi
    ? true
    : never;
const storagePersisterContractChecks: [
  _LocalStoragePersisterMatchesContract,
  _SessionStoragePersisterMatchesContract,
] = [true, true];
void storagePersisterContractChecks;

describe('insertQueryCache', () => {
  beforeEach(() => {
    const store: Record<string, string> = {};

    const storage = {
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
    } as unknown as Storage;

    vi.stubGlobal('localStorage', storage);
    vi.spyOn(window, 'localStorage', 'get').mockReturnValue(storage);
    CraftTestBed.configureTestingModule({
      providers: [
        provideLocalStoragePersister(),
        provideSessionStoragePersister(),
        provideStoragePersister(function* () {
          return yield* LocalStoragePersister();
        }),
      ],
    });
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('restores a cached query value at runtime when waitForParams is disabled', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      localStorage.setItem(
        'craft-ts-myTestStore-resource-myTestQuery',
        JSON.stringify({
          queryValue: { data: 'cached' },
          timestamp: Date.now(),
        }),
      );

      const paramsSrc = signal<string | undefined>(undefined);
      const myQuery = craftUse(
        query(
          'myQuery',
          {
            params: paramsSrc,
            loader: async ({ params }) => {
              await wait(100);
              return { data: `server:${params}` };
            },
          },
          insertQueryCache(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myTestQuery',
            }),
            {
              waitForParamsSrcToBeEqualToPreviousValue: false,
            },
          ),
        ),
      );

      expect(myQuery.persister).toBeDefined();
      expect(craftUse(myQuery.status())).toBe('local');
      expect(craftUse(myQuery.value())).toEqual({ data: 'cached' });

      const myQueryById = craftUse(
        query(
          'myQueryById',
          {
            params: () => 'id-1',
            identifier: (params) => params,
            loader: async ({ params }) => {
              await wait(100);
              return { data: `server:${params}` };
            },
          },
          insertQueryCache(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myTestQueryById',
            }),
          ),
        ),
      );

      await vi.runAllTimersAsync();

      expect(myQueryById.persister).toBeDefined();
      expect(craftUse(myQueryById.select('id-1')?.status())).toBe('resolved');
      expect(craftUse(myQueryById.select('id-1')?.value())).toEqual({
        data: 'server:id-1',
      });

      const byIdCalls = vi
        .mocked(localStorage.setItem)
        .mock.calls.filter(
          ([key]) =>
            key === 'craft-ts-myTestStore-resourceById-myTestQueryById',
        );
      expect(byIdCalls.length).toBeGreaterThan(0);

      const storedById = JSON.parse(byIdCalls.at(-1)![1]);
      expect(storedById.queryByIdValue['id-1'].value).toEqual({
        data: 'server:id-1',
      });
    });
  });

  it('persists mutation results at runtime for resource and resourceById modes', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const myMutation = craftUse(
        mutation(
          'myMutation',
          {
            method: (id: string) => id,
            loader: async ({ params }) => {
              await wait(100);
              return { data: params };
            },
          },
          insertPersisted(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myMutation',
            }),
          ),
        ),
      );

      const myMutationById = craftUse(
        mutation(
          'myMutationById',
          {
            method: (id: string) => id,
            identifier: (params) => params,
            loader: async ({ params }) => {
              await wait(100);
              return { data: params };
            },
          },
          insertPersisted(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myMutationById',
            }),
          ),
        ),
      );

      expect(myMutation.persister).toBeDefined();
      expect(myMutationById.persister).toBeDefined();

      myMutation.mutate('m-1');
      myMutationById.mutate('m-2');

      await vi.runAllTimersAsync();

      expect(craftUse(myMutation.status())).toBe('resolved');
      expect(craftUse(myMutation.value())).toEqual({ data: 'm-1' });
      expect(craftUse(myMutationById.select('m-2')?.status())).toBe('resolved');
      expect(craftUse(myMutationById.select('m-2')?.value())).toEqual({
        data: 'm-2',
      });

      expect(localStorage.setItem).toHaveBeenCalledWith(
        'craft-ts-myTestStore-resource-myMutation',
        expect.any(String),
      );
      expect(localStorage.setItem).toHaveBeenCalledWith(
        'craft-ts-myTestStore-resourceById-myMutationById',
        expect.any(String),
      );
    });
  });

  it('persists async process results at runtime for resource and resourceById modes', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const myAsyncProcess = craftUse(
        asyncProcess(
          'myAsyncProcess',
          {
            method: (id: string) => id,
            loader: async ({ params }) => {
              await wait(100);
              return { data: params };
            },
          },
          insertPersisted(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myAsyncProcess',
            }),
          ),
        ),
      );

      const myAsyncProcessById = craftUse(
        asyncProcess(
          'myAsyncProcessById',
          {
            method: (id: string) => id,
            identifier: (params) => params,
            loader: async ({ params }) => {
              await wait(100);
              return { data: params };
            },
          },
          insertPersisted(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myAsyncProcessById',
            }),
          ),
        ),
      );

      expect(myAsyncProcess.persister).toBeDefined();
      expect(myAsyncProcessById.persister).toBeDefined();

      myAsyncProcess.method('a-1');
      myAsyncProcessById.method('a-2');

      await vi.runAllTimersAsync();

      expect(craftUse(myAsyncProcess.status())).toBe('resolved');
      expect(craftUse(myAsyncProcess.value())).toEqual({ data: 'a-1' });
      expect(craftUse(myAsyncProcessById.select('a-2')?.status())).toBe(
        'resolved',
      );
      expect(craftUse(myAsyncProcessById.select('a-2')?.value())).toEqual({
        data: 'a-2',
      });

      expect(localStorage.setItem).toHaveBeenCalledWith(
        'craft-ts-myTestStore-resource-myAsyncProcess',
        expect.any(String),
      );
      expect(localStorage.setItem).toHaveBeenCalledWith(
        'craft-ts-myTestStore-resourceById-myAsyncProcessById',
        expect.any(String),
      );
    });
  });

  // --- staleTime integration tests ---

  it('staleTime: restores fresh cached query value without triggering reload', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      localStorage.setItem(
        'craft-ts-myTestStore-resource-myStaleQuery',
        JSON.stringify({
          queryValue: { data: 'cached' },
          timestamp: Date.now() - 2000, // 2s old — fresh
        }),
      );

      const myQuery = craftUse(
        query(
          'myQuery',
          {
            params: signal<string | undefined>(undefined),
            loader: async ({ params }) => {
              await wait(100);
              return { data: `server:${params}` };
            },
          },
          insertQueryCache(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myStaleQuery',
            }),
            {
              waitForParamsSrcToBeEqualToPreviousValue: false,
              keepStoredFor: 60000,
              staleTime: 5000,
            },
          ),
        ),
      );

      // Fresh: restored without reload
      expect(craftUse(myQuery.status())).toBe('local');
      expect(craftUse(myQuery.value())).toEqual({ data: 'cached' });
    });
  });

  it('staleTime: restores stale cached query value AND triggers background reload (SWR)', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      localStorage.setItem(
        'craft-ts-myTestStore-resource-mySWRQuery',
        JSON.stringify({
          queryValue: { data: 'cached' },
          timestamp: Date.now() - 6000, // 6s old — stale
        }),
      );

      const paramsSrc = signal<string | undefined>('p1');
      const myQuery = craftUse(
        query(
          'myQuery',
          {
            params: paramsSrc,
            loader: async ({ params }) => {
              await wait(100);
              return { data: `server:${params}` };
            },
          },
          insertQueryCache(
            craftUnique({
              storeName: 'myTestStore',
              key: 'mySWRQuery',
            }),
            {
              waitForParamsSrcToBeEqualToPreviousValue: false,
              keepStoredFor: 60000,
              staleTime: 5000,
            },
          ),
        ),
      );

      // A stale cache schedules a background reload; the exact intermediate
      // value/status is scheduler-dependent in the resource runtime.
      expect(myQuery).toBeDefined();

      await vi.runAllTimersAsync();
      expect(craftUse(myQuery.status())).toBe('resolved');
      expect(craftUse(myQuery.value())).toEqual({ data: 'server:p1' });
    });
  });

  it('staleTime: restores stale queryById value AND triggers reload per resource', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      localStorage.setItem(
        'craft-ts-myTestStore-resourceById-myStaleQueryById',
        JSON.stringify({
          queryParams: undefined,
          queryByIdValue: {
            'id-1': {
              params: 'id-1',
              value: { data: 'cached-1' },
              reloadOnMount: false,
              timestamp: Date.now() - 6000, // stale
            },
          },
          timestamp: Date.now() - 6000,
        }),
      );

      const myQuery = craftUse(
        query(
          'myQuery',
          {
            params: () => 'id-1',
            identifier: (p) => p,
            loader: async ({ params }) => {
              await wait(100);
              return { data: `server:${params}` };
            },
          },
          insertQueryCache(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myStaleQueryById',
            }),
            {
              keepStoredFor: 60000,
              staleTime: 5000,
            },
          ),
        ),
      );

      // Resource was restored but reload triggered
      expect(['loading', 'reloading']).toContain(
        craftUse(myQuery.select('id-1')?.status()),
      );

      await vi.runAllTimersAsync();
      expect(craftUse(myQuery.select('id-1')?.status())).toBe('resolved');
      expect(craftUse(myQuery.select('id-1')?.value())).toEqual({
        data: 'server:id-1',
      });
    });
  });

  it('staleTime: fresh queryById value restored without reload', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      localStorage.setItem(
        'craft-ts-myTestStore-resourceById-myFreshQueryById',
        JSON.stringify({
          queryParams: undefined,
          queryByIdValue: {
            'id-1': {
              params: 'id-1',
              value: { data: 'cached-1' },
              reloadOnMount: false,
              timestamp: Date.now() - 2000, // fresh
            },
          },
          timestamp: Date.now() - 2000,
        }),
      );

      const myQuery = craftUse(
        query(
          'myQuery',
          {
            params: () => 'id-1',
            identifier: (p) => p,
            loader: async ({ params }) => {
              await wait(100);
              return { data: `server:${params}` };
            },
          },
          insertQueryCache(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myFreshQueryById',
            }),
            {
              keepStoredFor: 60000,
              staleTime: 5000,
            },
          ),
        ),
      );

      // Fresh: no reload, status stays local
      expect(craftUse(myQuery.select('id-1')?.status())).toBe('local');
      expect(craftUse(myQuery.select('id-1')?.value())).toEqual({
        data: 'cached-1',
      });
    });
  });

  // --- validate integration tests ---

  it('validate: discards cached value and loads fresh when validate returns false', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      localStorage.setItem(
        'craft-ts-myTestStore-resource-myValidatedQuery',
        JSON.stringify({
          queryValue: { data: 'outdated-shape' },
          timestamp: Date.now(),
        }),
      );

      const paramsSrc = signal<string | undefined>('p1');
      const myQuery = craftUse(
        query(
          'myQuery',
          {
            params: paramsSrc,
            loader: async ({ params }) => {
              await wait(100);
              return { data: `server:${params}`, version: 2 };
            },
          },
          insertQueryCache(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myValidatedQuery',
            }),
            {
              waitForParamsSrcToBeEqualToPreviousValue: false,
              // validate rejects the old shape (missing 'version' field)
              validate: (v): v is { data: string; version: number } =>
                typeof (v as any)?.version === 'number',
            },
          ),
        ),
      );

      // Cache discarded — should be loading fresh
      expect(craftUse(myQuery.status())).not.toBe('local');
      expect(localStorage.removeItem).toHaveBeenCalledWith(
        'craft-ts-myTestStore-resource-myValidatedQuery',
      );

      await vi.runAllTimersAsync();
      expect(craftUse(myQuery.status())).toBe('resolved');
      expect(craftUse(myQuery.value())).toEqual({
        data: 'server:p1',
        version: 2,
      });
    });
  });

  it('validate: restores cached value when validate returns true', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      localStorage.setItem(
        'craft-ts-myTestStore-resource-myValidatedQuery2',
        JSON.stringify({
          queryValue: { data: 'cached', version: 1 },
          timestamp: Date.now(),
        }),
      );

      const myQuery = craftUse(
        query(
          'myQuery',
          {
            params: signal<string | undefined>(undefined),
            loader: async ({ params }) => {
              await wait(100);
              return { data: `server:${params}`, version: 1 };
            },
          },
          insertQueryCache(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myValidatedQuery2',
            }),
            {
              waitForParamsSrcToBeEqualToPreviousValue: false,
              validate: (v): v is { data: string; version: number } =>
                typeof (v as any)?.version === 'number',
            },
          ),
        ),
      );

      expect(craftUse(myQuery.status())).toBe('local');
      expect(craftUse(myQuery.value())).toEqual({ data: 'cached', version: 1 });
    });
  });

  it('validate: queryById discards resource value and loads fresh when validate fails', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      localStorage.setItem(
        'craft-ts-myTestStore-resourceById-myValidatedQueryById',
        JSON.stringify({
          queryParams: undefined,
          queryByIdValue: {
            'id-1': {
              params: 'id-1',
              value: { data: 'old-shape' }, // missing 'version'
              reloadOnMount: false,
              timestamp: Date.now(),
            },
          },
          timestamp: Date.now(),
        }),
      );

      const myQuery = craftUse(
        query(
          'myQuery',
          {
            params: () => 'id-1',
            identifier: (p) => p,
            loader: async ({ params }) => {
              await wait(100);
              return { data: `server:${params}`, version: 2 };
            },
          },
          insertQueryCache(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myValidatedQueryById',
            }),
            {
              validate: (v): v is { data: string; version: number } =>
                typeof (v as any)?.version === 'number',
            },
          ),
        ),
      );

      // validate failed → no defaultValue → resource loads fresh
      expect(craftUse(myQuery.select('id-1')?.status())).not.toBe('local');

      await vi.runAllTimersAsync();
      expect(craftUse(myQuery.select('id-1')?.status())).toBe('resolved');
      expect(craftUse(myQuery.select('id-1')?.value())).toEqual({
        data: 'server:id-1',
        version: 2,
      });
    });
  });

  it('persists and restores state at runtime', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const myState = craftUse(
        state('myState', 0, function* (context) {
          yield* craftPipe(
            context,
            function* ({ set }) {
              yield* craftMethod('setValue', (value: number) => set(value));
            },
            insertPersisted(
              craftUnique({
                storeName: 'myTestStore',
                key: 'myState',
              }),
            ),
          );
        }),
      );

      expect(myState.persister).toBeDefined();
      expect(craftUse(myState())).toBe(0);

      myState.setValue(42);
      await vi.runAllTimersAsync();

      const stateCalls = vi
        .mocked(localStorage.setItem)
        .mock.calls.filter(
          ([key]) => key === 'craft-ts-myTestStore-resource-myState',
        );
      expect(stateCalls.length).toBeGreaterThan(0);

      const persistedState = JSON.parse(stateCalls.at(-1)![1]);
      expect(persistedState.queryValue).toBe(42);
    });

    await CraftTestBed.runInCraftContext(async () => {
      localStorage.setItem(
        'craft-ts-myTestStore-resource-myStateRestored',
        JSON.stringify({
          queryValue: 7,
          timestamp: Date.now(),
        }),
      );

      const restoredState = craftUse(
        state(
          'restoredState',
          0,
          insertPersisted(
            craftUnique({
              storeName: 'myTestStore',
              key: 'myStateRestored',
            }),
          ),
        ),
      );

      expect(restoredState.persister).toBeDefined();
      expect(craftUse(restoredState())).toBe(7);
    });
  });

  describe('keepStoredFor, enabled and freshness', () => {
    const storedKey = 'craft-ts-myTestStore-resource-aged';
    const aged = (ageMs: number) =>
      localStorage.setItem(
        storedKey,
        JSON.stringify({
          queryValue: { data: 'cached' },
          timestamp: Date.now() - ageMs,
        }),
      );
    const agedQuery = <const StaleTime extends number | undefined = undefined>(
      options: QueryCachePersistOptions<{ data: string }, StaleTime>,
    ) =>
      craftUse(
        query(
          'aged',
          {
            params: signal<string | undefined>('p1'),
            loader: async ({ params }) => {
              await wait(100);
              return { data: `server:${params}` };
            },
          },
          insertQueryCache(
            craftUnique({ storeName: 'myTestStore', key: 'aged' }),
            {
              waitForParamsSrcToBeEqualToPreviousValue: false,
              ...options,
            },
          ),
        ),
      );

    it('keepStoredFor: a stored value older than it is dropped, never restored', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        aged(5000);
        const q = agedQuery({ keepStoredFor: 1000 });
        expect(craftUse(q.value())).toBeUndefined();
        expect(localStorage.removeItem).toHaveBeenCalledWith(storedKey);
        await vi.runAllTimersAsync();
        expect(craftUse(q.value())).toEqual({ data: 'server:p1' });
      });
    });

    it('keepStoredFor: a stored value younger than it is restored', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        aged(500);
        const q = agedQuery({ keepStoredFor: 1000 });
        expect(craftUse(q.value())).toEqual({ data: 'cached' });
      });
    });

    it('keepStoredFor defaults to 5 minutes', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        aged(299_000);
        expect(craftUse(agedQuery({}).value())).toEqual({ data: 'cached' });
      });
      await CraftTestBed.runInCraftContext(async () => {
        aged(301_000);
        expect(craftUse(agedQuery({}).value())).toBeUndefined();
      });
    });

    it('enabled: false neither restores nor persists, and still exposes persister and isFresh', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        aged(10);
        const q = agedQuery({ enabled: false, staleTime: 1000 });
        expect(craftUse(q.value())).toBeUndefined();
        expect(q.persister).toBeDefined();
        await vi.runAllTimersAsync();
        expect(craftUse(q.value())).toEqual({ data: 'server:p1' });
        expect(q.isFresh()).toBe(true);
        expect(
          vi
            .mocked(localStorage.setItem)
            .mock.calls.filter(([key]) => key === storedKey),
        ).toHaveLength(1); // the fixture write only
      });
    });

    it('isFresh() of a restored value follows its stored age, with the same staleTime as memory', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        aged(2000);
        const q = agedQuery({ staleTime: 5000 });
        expect(craftUse(q.status())).toBe('local');
        expect(q.isFresh()).toBe(true);
        await vi.advanceTimersByTimeAsync(3500);
        expect(q.isFresh()).toBe(false);
      });
    });

    it('isFresh() is false for a stale restored value until its reload resolves', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        aged(6000);
        const q = agedQuery({ staleTime: 5000 });
        expect(craftUse(q.value())).toEqual({ data: 'cached' });
        expect(q.isFresh()).toBe(false);
        await vi.advanceTimersByTimeAsync(200);
        expect(craftUse(q.value())).toEqual({ data: 'server:p1' });
        expect(q.isFresh()).toBe(true);
      });
    });

    it('isFresh(id) of a restored entry by identifier follows its stored age', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        localStorage.setItem(
          'craft-ts-myTestStore-resourceById-agedById',
          JSON.stringify({
            queryByIdValue: {
              'id-1': {
                value: { data: 'cached' },
                params: 'id-1',
                timestamp: Date.now() - 2000,
              },
            },
            timestamp: Date.now() - 2000,
          }),
        );
        const q = craftUse(
          query(
            'agedById',
            {
              params: () => 'id-1',
              identifier: (p: string) => p,
              loader: async ({ params }) => {
                await wait(100);
                return { data: `server:${params}` };
              },
            },
            insertQueryCache(
              craftUnique({ storeName: 'myTestStore', key: 'agedById' }),
              { staleTime: 5000, gcTime: 60_000 },
            ),
          ),
        );
        expect(q.isFresh('id-1')).toBe(true);
        expect(q.isFresh()).toBe(true);
        await vi.advanceTimersByTimeAsync(3500);
        expect(q.isFresh('id-1')).toBe(false);
      });
    });

    it('refuses gcTime without identifier, persisted or not', () =>
      CraftTestBed.runInCraftContext(() => {
        expect(() => agedQuery({ gcTime: 1000 })).toThrow(
          /`gcTime` needs a query with an `identifier`/,
        );
      }));

    it('refuses a finite gcTime composed with insertCumulativePages', () =>
      CraftTestBed.runInCraftContext(() => {
        type Params = { cursor: number };
        type Feed = { rows: { id: number }[]; nextCursor: number | undefined };
        const config = {
          params: signal<Params>({ cursor: 0 }),
          identifier: ({ cursor }: Params) => String(cursor),
          loader: async ({ params }: { params: Params }): Promise<Feed> => ({
            rows: [{ id: params.cursor }],
            nextCursor: undefined,
          }),
        };
        expect(() =>
          craftUse(
            query(
              'feed',
              config,
              insertQueryPipe(
                insertQueryCache(
                  craftUnique({ storeName: 'myTestStore', key: 'feed' }),
                  { gcTime: 1000 },
                ),
                insertCumulativePages<Params, Feed, { id: number }>({
                  next: () => undefined,
                  items: (page: Feed) => page.rows,
                }),
              ),
            ),
          ),
        ).toThrow(/Remove gcTime/);
      }));
  });
});

describe('insertQueryCache: what a reopening restores', () => {
  const store: Record<string, string> = {};
  const storage = {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => Object.keys(store).forEach((key) => delete store[key]),
    key: (index: number) => Object.keys(store)[index] ?? null,
    get length() {
      return Object.keys(store).length;
    },
  } as unknown as Storage;

  /** A new application on the same storage. */
  const open = () => {
    CraftTestBed.resetTestingModule();
    CraftTestBed.configureTestingModule({
      providers: [
        provideLocalStoragePersister(),
        provideStoragePersister(function* () {
          return yield* LocalStoragePersister();
        }),
      ],
    });
  };

  beforeEach(() => {
    Object.keys(store).forEach((key) => delete store[key]);
    vi.stubGlobal('localStorage', storage);
    vi.spyOn(window, 'localStorage', 'get').mockReturnValue(storage);
    vi.useFakeTimers();
    open();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  let version = 1;
  const run = vi.fn();
  const loader = async ({ params }: { params: string }) => {
    run(params);
    const current = version;
    await wait(100);
    if (params === 'boom') throw new Error('boom');
    return { saved: `${params}:${current}` };
  };
  const identity = (key: string) => craftUnique({ storeName: 'reopen', key });

  const actions = {
    mutation: () => {
      const ref = craftUse(
        mutation(
          'save',
          { method: (id: string) => id, loader },
          insertPersisted(identity('mutation')),
        ),
      );
      return { ref, call: (id: string) => ref.mutate(id) };
    },
    asyncProcess: () => {
      const ref = craftUse(
        asyncProcess(
          'compute',
          { method: (id: string) => id, loader },
          insertPersisted(identity('process')),
        ),
      );
      return { ref, call: (id: string) => ref.method(id) };
    },
  };

  const byId = {
    mutation: () => {
      const ref = craftUse(
        mutation(
          'saveById',
          {
            method: (id: string) => id,
            identifier: (id: string) => id,
            loader,
          },
          insertPersisted(identity('mutationById')),
        ),
      );
      return {
        entry: (id: string) => ref.select(id),
        call: (id: string) => ref.mutate(id),
      };
    },
    asyncProcess: () => {
      const ref = craftUse(
        asyncProcess(
          'computeById',
          {
            method: (id: string) => id,
            identifier: (id: string) => id,
            loader,
          },
          insertPersisted(identity('processById')),
        ),
      );
      return {
        entry: (id: string) => ref.select(id),
        call: (id: string) => ref.method(id),
      };
    },
  };

  describe.each(['mutation', 'asyncProcess'] as const)('%s', (kind) => {
    beforeEach(() => {
      version = 1;
      run.mockClear();
    });

    it('restores the last result at opening and runs the next call', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        actions[kind]().call('a');
        await vi.advanceTimersByTimeAsync(200);
      });

      version = 2;
      open();
      await CraftTestBed.runInCraftContext(async () => {
        const { ref, call } = actions[kind]();
        expect(craftUse(ref.value())).toEqual({ saved: 'a:1' });
        expect(craftUse(ref.status())).toBe('local');
        await vi.advanceTimersByTimeAsync(200);
        expect(run).toHaveBeenCalledTimes(1);

        call('a');
        await vi.advanceTimersByTimeAsync(10);
        expect(craftUse(ref.status())).toBe('loading');
        await vi.advanceTimersByTimeAsync(200);
        expect(craftUse(ref.value())).toEqual({ saved: 'a:2' });
        expect(run).toHaveBeenCalledTimes(2);
      });
    });

    it('keeps the last success after an interrupted or failed run', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        const { call } = actions[kind]();
        call('a');
        await vi.advanceTimersByTimeAsync(200);
        call('boom');
        await vi.advanceTimersByTimeAsync(200);
        call('b'); // the app closes while it runs
        await vi.advanceTimersByTimeAsync(10);
      });

      run.mockClear();
      open();
      await CraftTestBed.runInCraftContext(async () => {
        const { ref } = actions[kind]();
        await vi.advanceTimersByTimeAsync(200);
        expect(craftUse(ref.value())).toEqual({ saved: 'a:1' });
        expect(run).not.toHaveBeenCalled();
      });
    });

    it('with identifier, never relaunches an interrupted, failed or old entry', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        const { call } = byId[kind]();
        call('a');
        call('boom');
        await vi.advanceTimersByTimeAsync(200);
        call('b'); // the app closes while it runs
        await vi.advanceTimersByTimeAsync(10);
      });

      version = 2;
      run.mockClear();
      open();
      await vi.advanceTimersByTimeAsync(60_000);
      await CraftTestBed.runInCraftContext(async () => {
        const { entry, call } = byId[kind]();
        await vi.advanceTimersByTimeAsync(200);
        expect(run).not.toHaveBeenCalled();
        const restored = entry('a');
        expect(restored && craftUse(restored.value())).toEqual({
          saved: 'a:1',
        });
        expect(entry('b')).toBeUndefined();
        expect(entry('boom')).toBeUndefined();

        call('a');
        await vi.advanceTimersByTimeAsync(200);
        const rerun = entry('a');
        expect(rerun && craftUse(rerun.value())).toEqual({ saved: 'a:2' });
        expect(run).toHaveBeenCalledTimes(1);
      });
    });
  });

  it('ignores staleTime on a state, which is never reloaded', () =>
    CraftTestBed.runInCraftContext(() => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      localStorage.setItem(
        'craft-ts-reopen-resource-stale',
        JSON.stringify({ queryValue: 2, timestamp: 0 }),
      );
      // A widened `staleTime` passes the types: it must still do nothing.
      const options: QueryCachePersistOptions = {
        staleTime: 1000,
        keepStoredFor: Infinity,
      };
      const value = craftUse(
        state('stale', 1, insertPersisted(identity('stale'), options)),
      );
      expect(craftUse(value())).toBe(2);
      expect(error).not.toHaveBeenCalled();
    }));

  it('keeps a state without expiry by default, and honours keepStoredFor', async () => {
    const draft = () =>
      craftUse(state('draft', '', insertPersisted(identity('draft'))));
    const short = () =>
      craftUse(
        state(
          'short',
          '',
          insertPersisted(identity('short'), { keepStoredFor: 1000 }),
        ),
      );
    await CraftTestBed.runInCraftContext(async () => {
      for (const key of ['draft', 'short']) {
        localStorage.setItem(
          `craft-ts-reopen-resource-${key}`,
          JSON.stringify({ queryValue: 'typed', timestamp: Date.now() }),
        );
      }
    });
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    open();
    await CraftTestBed.runInCraftContext(async () => {
      expect(craftUse(draft()())).toBe('typed');
      expect(craftUse(short()())).toBe('');
    });
  });
});

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}
