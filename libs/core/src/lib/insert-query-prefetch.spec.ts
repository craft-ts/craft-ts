import { craftUse } from './craft-use';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { insertPaginationPlaceholderData } from './insert-pagination-placeholder-data';
import { insertQueryPrefetch } from './insert-query-prefetch';
import { insertQueryPipe } from './insert-typed-pipes';
import { query } from './query';

type Params = { page: number };
type Page = { page: number; hasMore: boolean };

const next = ({ params, value }: { params: Params; value: Page }) =>
  value.hasMore ? { page: params.page + 1 } : undefined;

function deferredPage() {
  let resolve!: (value: Page) => void;
  const promise = new Promise<Page>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('insertQueryPrefetch', () => {
  afterEach(() => vi.useRealTimers());

  it('only follows the selected resolved page, including a cached prefetched page when selected', async () => {
    vi.useFakeTimers();
    await CraftTestBed.runInCraftContext(async () => {
      const params = signal({ page: 1 });
      const first = deferredPage();
      const loader = vi.fn(({ params: { page } }: { params: Params }) =>
        page === 1
          ? first.promise
          : Promise.resolve({ page, hasMore: page < 3 }),
      );
      const pages = craftUse(
        query(
          'pages',
          {
            params,
            identifier: ({ page }) => String(page),
            loader,
          },
          insertQueryPipe(
            insertPaginationPlaceholderData<Page>({
              initialValue: { page: 0, hasMore: true },
            }),
            insertQueryPrefetch({ next }),
          ),
        ),
      );

      const calls = () => loader.mock.calls.map(([entry]) => entry.params.page);
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(pages.currentPageData()).page).toBe(0);
      expect(calls()).toEqual([1]);
      first.resolve({ page: 1, hasMore: true });
      await vi.advanceTimersByTimeAsync(1);
      expect(calls()).toEqual([1, 2]);
      expect(craftUse(pages.currentPageData()).page).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls()).toEqual([1, 2]); // page 2 is warm, but not selected
      params.set({ page: 2 });
      await vi.advanceTimersByTimeAsync(1);
      expect(craftUse(pages.currentPageData()).page).toBe(2);
      expect(calls()).toEqual([1, 2, 3]);
    });
  });

  it('reuses the in-flight prefetch when its key becomes selected', async () => {
    vi.useFakeTimers();
    await CraftTestBed.runInCraftContext(async () => {
      const params = signal({ page: 1 });
      const second = deferredPage();
      const loader = vi.fn(({ params: { page } }: { params: Params }) =>
        page === 2 ? second.promise : Promise.resolve({ page, hasMore: true }),
      );
      const pages = craftUse(
        query(
          'pages',
          {
            params,
            identifier: ({ page }) => String(page),
            loader,
          },
          insertQueryPrefetch({ next }),
        ),
      );
      await vi.advanceTimersByTimeAsync(1);
      expect(loader.mock.calls.map(([entry]) => entry.params.page)).toEqual([
        1, 2,
      ]);
      params.set({ page: 2 });
      await vi.advanceTimersByTimeAsync(1);
      expect(loader.mock.calls.map(([entry]) => entry.params.page)).toEqual([
        1, 2,
      ]);
      second.resolve({ page: 2, hasMore: false });
      await vi.advanceTimersByTimeAsync(1);
      expect(craftUse(pages.select('2')?.value())).toEqual({
        page: 2,
        hasMore: false,
      });
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });
});
