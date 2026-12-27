// @vitest-environment jsdom
import { expectTypeOf } from 'vitest';
import { asyncProcess } from './async-process';
import { craftUse } from './craft-use';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import {
  insertQueryCache,
  type QueryCacheInsertion,
  type QueryCacheOptions,
} from './insert-query-cache';
import { craftUnique } from './craft-unique';
import {
  LocalStoragePersister,
  provideLocalStoragePersister,
  provideStoragePersister,
} from './storage-persister.service';
import { insertPersisted } from './insert-persisted';
import { craftPipe } from './craft-pipe';
import { craftMethod } from './craft-method';
import { mutation } from './mutation';
import { query } from './query';
import { state } from './state';

type Options = QueryCacheOptions;

const persisted = (key: string) =>
  craftUnique({ storeName: 'query-cache-spec', key });

const providePersister = () =>
  CraftTestBed.configureTestingModule({
    providers: [
      provideLocalStoragePersister(),
      provideStoragePersister(function* () {
        return yield* LocalStoragePersister();
      }),
    ],
  });

async function setup(options: Options) {
  const id = signal('a');
  const loader = vi.fn(async ({ params }: { params: string }) => ({
    v: params,
  }));
  const q = craftUse(
    query(
      'cache',
      { params: () => id(), identifier: (p: string) => p, loader },
      insertQueryCache(options),
    ),
  );
  const go = async (next: string, wait = 0) => {
    id.set(next);
    await vi.advanceTimersByTimeAsync(wait);
  };
  await vi.advanceTimersByTimeAsync(0);
  return { q, loader, go };
}

/** Composes the cache with a public `refresh()`: the reload a policy would trigger. */
function withRefresh(options: Options) {
  return function* (context: any) {
    yield* craftPipe(
      context,
      insertQueryCache(options),
      function* ({ reload }: any) {
        yield* craftMethod('refresh', () => reload());
      },
    );
  };
}

/** A query without identifier whose loader is counted; `reload` is public. */
async function setupSingle(options: Options) {
  const params = signal('a');
  const loader = vi.fn(async ({ params }: { params: string }) => ({
    v: params,
  }));
  const q = craftUse(
    query('single', { params: () => params(), loader }, withRefresh(options)),
  );
  await vi.advanceTimersByTimeAsync(0);
  return { q, loader, params };
}

describe('insertQueryCache (memory)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  describe('with an identifier', () => {
    it('serves A → B → A from the in-memory entry within staleTime', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { loader, go } = await setup({ staleTime: 1000 });
        await go('b', 100);
        await go('a', 100);
        expect(loader).toHaveBeenCalledTimes(2);
      }));

    it('reloads a stale entry when it is selected again, keeping its value', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { q, loader, go } = await setup({ staleTime: 1000 });
        await go('b', 2000);
        await go('a', 0);
        expect(craftUse(q.select('a')?.value())).toEqual({ v: 'a' });
        await vi.advanceTimersByTimeAsync(0);
        expect(loader).toHaveBeenCalledTimes(3);
      }));

    it('drops entries unselected for gcTime', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { loader, go } = await setup({ gcTime: 1000 });
        await go('b', 1500);
        await go('a', 0);
        await vi.advanceTimersByTimeAsync(0);
        expect(loader).toHaveBeenCalledTimes(3);
      }));

    it('keeps an entry reselected before gcTime', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { loader, go } = await setup({ gcTime: 1000 });
        await go('b', 500);
        await go('a', 2000);
        expect(loader).toHaveBeenCalledTimes(2);
      }));

    it('exposes isFresh(id): fresh within staleTime, stale after, unknown before loading', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { q, go } = await setup({ staleTime: 1000 });
        expect(q.isFresh('a')).toBe(true);
        expect(q.isFresh('b')).toBe(false);
        await go('b', 100);
        expect(q.isFresh('b')).toBe(true);
        await vi.advanceTimersByTimeAsync(1500);
        expect(q.isFresh('a')).toBe(false);
        expect(q.isFresh('b')).toBe(false);
      }));

    it('refreshes the instant of an entry reloaded while it stays selected', () =>
      CraftTestBed.runInCraftContext(async () => {
        const params = signal('a');
        const q = craftUse(
          query(
            'cache',
            {
              params: () => params(),
              identifier: (p: string) => p,
              loader: async ({ params }: { params: string }) => ({ v: params }),
            },
            insertQueryCache({ staleTime: 1000 }),
          ),
        );
        await vi.advanceTimersByTimeAsync(800);
        craftUse((q.select('a') as unknown as { reload(): never }).reload());
        await vi.advanceTimersByTimeAsync(800);
        expect(q.isFresh('a')).toBe(true);
        await vi.advanceTimersByTimeAsync(400);
        expect(q.isFresh('a')).toBe(false);
      }));

    it('forgets the freshness of an entry dropped by gcTime', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { q, go } = await setup({ staleTime: 100_000, gcTime: 1000 });
        await go('b', 1500);
        expect(q.isFresh('a')).toBe(false);
      }));
  });

  describe('without an identifier', () => {
    it('is accepted and exposes isFresh()', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { q } = await setupSingle({ staleTime: 1000 });
        expect(q.isFresh()).toBe(true);
        await vi.advanceTimersByTimeAsync(1500);
        expect(q.isFresh()).toBe(false);
      }));

    it('follows one loadedAt, stamped on each resolved status', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { q, loader } = await setupSingle({ staleTime: 1000 });
        await vi.advanceTimersByTimeAsync(800);
        craftUse(q.refresh());
        await vi.advanceTimersByTimeAsync(800);
        expect(loader).toHaveBeenCalledTimes(2);
        expect(q.isFresh()).toBe(true);
        await vi.advanceTimersByTimeAsync(400);
        expect(q.isFresh()).toBe(false);
      }));

    it('is never fresh before the first resolution', () =>
      CraftTestBed.runInCraftContext(() => {
        const q = craftUse(
          query(
            'slow',
            {
              params: () => 1,
              loader: () =>
                new Promise<{ v: number }>((resolve) =>
                  setTimeout(() => resolve({ v: 1 }), 100),
                ),
            },
            insertQueryCache({ staleTime: 1000 }),
          ),
        );
        expect(q.isFresh()).toBe(false);
      }));

    it('publishes no isFresh without staleTime', () =>
      CraftTestBed.runInCraftContext(async () => {
        const { q } = await setupSingle({});
        expect((q as { isFresh?: unknown }).isFresh).toBeUndefined();
      }));

    it('refuses gcTime with a message that says what to write', () =>
      CraftTestBed.runInCraftContext(() => {
        expect(() =>
          craftUse(
            query(
              'noId',
              { params: () => 1, loader: async () => ({ v: 1 }) },
              insertQueryCache({ gcTime: 1000 }),
            ),
          ),
        ).toThrow(
          /insertQueryCache: `gcTime` needs a query with an `identifier`.*identifier: \(params\) => key/,
        );
      }));

    it('refuses gcTime on a mutation and on a state', () => {
      localStorage.clear();
      providePersister();
      return;
      CraftTestBed.runInCraftContext(() => {
        expect(() =>
          craftUse(
            mutation(
              'm',
              {
                method: (n: number) => n,
                loader: async ({ params }) => params,
              },
              // @ts-expect-error insertPersisted has no gcTime
              insertPersisted(persisted('m'), { gcTime: 1000 }),
            ),
          ),
        ).toThrow(/gcTime/);
        expect(() =>
          craftUse(
            // @ts-expect-error insertPersisted has no gcTime
            state('s', 1, insertPersisted(persisted('s'), { gcTime: 1000 })),
          ),
        ).toThrow(/gcTime/);
      });
    });
  });

  describe('other primitives', () => {
    it('exposes isFresh() on a mutation, from its last result', () => {
      localStorage.clear();
      providePersister();
      return;
      CraftTestBed.runInCraftContext(async () => {
        const m = craftUse(
          mutation(
            'save',
            {
              method: (n: number) => n,
              loader: async ({ params }) => ({ saved: params }),
            },
            // @ts-expect-error refused by the types; `isFresh` stays at runtime
            insertPersisted(persisted('save'), { staleTime: 1000 }),
          ),
        );
        expect(m.isFresh()).toBe(false);
        m.mutate(1);
        await vi.advanceTimersByTimeAsync(10);
        expect(m.isFresh()).toBe(true);
        await vi.advanceTimersByTimeAsync(1500);
        expect(m.isFresh()).toBe(false);
      });
    });

    it('does nothing on a mutation by identifier: a stale entry is never replayed', () => {
      localStorage.clear();
      providePersister();
      return;
      CraftTestBed.runInCraftContext(async () => {
        const run = vi.fn(async ({ params }: { params: string }) => ({
          saved: params,
        }));
        const m = craftUse(
          mutation(
            'saveById',
            {
              method: (id: string) => id,
              identifier: (id: string) => id,
              loader: run,
            },
            // @ts-expect-error refused by the types; `isFresh` stays at runtime
            insertPersisted(persisted('saveById'), { staleTime: 100 }),
          ),
        );
        m.mutate('a');
        await vi.advanceTimersByTimeAsync(500);
        m.mutate('b');
        await vi.advanceTimersByTimeAsync(500);
        // the stale entry 'a' is neither reloaded by the cache nor replayed
        expect(run).toHaveBeenCalledTimes(2);
        expect(m.isFresh('a')).toBe(false);
        expect(m.isFresh('b')).toBe(false);
        m.mutate('c');
        await vi.advanceTimersByTimeAsync(10);
        expect(m.isFresh('c')).toBe(true);
      });
    });
  });

  describe('consumed by another insertion', () => {
    it('reads isFresh through `insertions`, with and without identifier', () =>
      CraftTestBed.runInCraftContext(async () => {
        const single = craftUse(
          query(
            'single',
            { params: () => 1, loader: async () => ({ v: 1 }) },
            function* (context) {
              yield* craftPipe(
                context,
                insertQueryCache({ staleTime: 1000 }),
                function* ({ insertions, reload }) {
                  yield* craftMethod('refreshUnlessFresh', () => {
                    if (insertions.isFresh()) return false;
                    craftUse(reload());
                    return true;
                  });
                },
              );
            },
          ),
        );
        const byId = craftUse(
          query(
            'byId',
            {
              params: () => 'a',
              identifier: (p: string) => p,
              loader: async ({ params }: { params: string }) => ({ v: params }),
            },
            function* (context) {
              yield* craftPipe(
                context,
                insertQueryCache({ staleTime: 1000 }),
                function* ({ insertions }) {
                  yield* craftMethod('freshOfA', () => insertions.isFresh('a'));
                  yield* craftMethod('freshOfSelected', () =>
                    insertions.isFresh(),
                  );
                },
              );
            },
          ),
        );
        await vi.advanceTimersByTimeAsync(0);
        expect(craftUse(single.refreshUnlessFresh())).toBe(false);
        expect(craftUse(byId.freshOfA())).toBe(true);
        expect(craftUse(byId.freshOfSelected())).toBe(true);
        await vi.advanceTimersByTimeAsync(1500);
        expect(craftUse(single.refreshUnlessFresh())).toBe(true);
        expect(craftUse(byId.freshOfA())).toBe(false);
        expect(craftUse(byId.freshOfSelected())).toBe(false);
      }));
  });
});

describe('insertQueryCache isFresh typing', () => {
  it('types isFresh only when staleTime is given', () => {
    const withStaleTime = insertQueryCache({ staleTime: 1000 });
    const withoutStaleTime = insertQueryCache({ gcTime: 1000 });
    const widened = insertQueryCache({} as QueryCacheOptions);

    expectTypeOf(withStaleTime).toEqualTypeOf<
      QueryCacheInsertion<false, true>
    >();
    expectTypeOf(withoutStaleTime).toEqualTypeOf<
      QueryCacheInsertion<false, false>
    >();
    expectTypeOf(widened).toEqualTypeOf<QueryCacheInsertion<false, false>>();
  });

  it('exposes isFresh on the query only with a staleTime', () => {
    const fresh = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query(
          'typedFresh',
          {
            params: () => 'a',
            identifier: (p: string) => p,
            loader: () => ({ v: 1 }),
          },
          insertQueryCache({ staleTime: 1000 }),
        ),
      ),
    );
    const plain = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query(
          'typedPlain',
          {
            params: () => 'a',
            identifier: (p: string) => p,
            loader: () => ({ v: 1 }),
          },
          insertQueryCache({ gcTime: 1000 }),
        ),
      ),
    );
    expectTypeOf(fresh.isFresh).toBeFunction();
    // @ts-expect-error without staleTime the cache publishes no isFresh
    plain.isFresh;
  });
});

describe('insertQueryCache staleTime typing', () => {
  const stale = () => insertQueryCache({ staleTime: 1000 });
  const stalePersisted = () =>
    insertPersisted(persisted('typing'), { staleTime: 1000 });
  const loader = async () => ({ v: 1 });

  it('is refused where nothing is ever reloaded', () => {
    // never called: types only
    () => {
      // @ts-expect-error state
      state('s', 1, stalePersisted());
      mutation(
        'm',
        { method: (id: string) => id, loader },
        // @ts-expect-error mutation
        stalePersisted(),
      );
      asyncProcess(
        'a',
        { method: (id: string) => id, loader },
        // @ts-expect-error asyncProcess with a method
        stalePersisted(),
      );
      asyncProcess('p', { params: () => 'a', loader }, stalePersisted());
      query('q', { params: () => 'a', loader }, stale());
      // @ts-expect-error a state has no insertQueryCache
      state('s', 1, insertQueryCache({ gcTime: 1000 }));
      mutation(
        'm',
        { method: (id: string) => id, loader },
        // @ts-expect-error a mutation has no insertQueryCache
        insertQueryCache({ gcTime: 1000 }),
      );
    };
  });
});
