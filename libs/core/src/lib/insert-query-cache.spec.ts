import { craftUse } from './craft-use';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { insertQueryCache } from './insert-query-cache';
import { query } from './query';

async function setup(options: Parameters<typeof insertQueryCache>[0]) {
  const id = signal('a');
  const loader = vi.fn(async ({ params }: { params: string }) => ({
    v: params,
  }));
  const q = craftUse(
    query(
      'cache',
      { params: () => id(), identifier: (p: string) => p, loader },
      insertQueryCache<string>(options),
    ),
  );
  const go = async (next: string, wait = 0) => {
    id.set(next);
    await vi.advanceTimersByTimeAsync(wait);
  };
  await vi.advanceTimersByTimeAsync(0);
  return { q, loader, go };
}

describe('insertQueryCache', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('requires a query identifier', () =>
    CraftTestBed.runInCraftContext(() => {
      expect(() =>
        craftUse(
          query(
            'noId',
            // @ts-expect-error the type already requires an identifier
            { params: () => 'a', loader: async () => ({ v: 'a' }) },
            insertQueryCache<string>(),
          ) as never,
        ),
      ).toThrow('insertQueryCache requires a query identifier.');
    }));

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
});
