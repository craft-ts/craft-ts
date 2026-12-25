// What `craftPipe` accepts after `insertPaginationPlaceholderData` on a query
// with an identifier.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { craftPipe } from './craft-pipe';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';
import { insertCancelOnLeave } from './insert-cancel-on-leave';
import { insertCumulativePages } from './insert-cumulative-pages';
import { insertPaginationPlaceholderData } from './insert-pagination-placeholder-data';
import { insertQueryPrefetch } from './insert-query-prefetch';
import { query } from './query';

type Page = { readonly rows: readonly string[] };
const empty: Page = { rows: [] };
const config = {
  params: () => ({ page: 1 }),
  identifier: (params: { page: number }) => String(params.page),
  loader: async (): Promise<Page> => ({ rows: ['a'] }),
};

export const { Probe } = craftService(
  { name: 'Probe', providedIn: 'global' },
  function* () {
    yield* query('cancelled', config, function* (context) {
      yield* craftPipe(
        context,
        insertPaginationPlaceholderData({ initialValue: empty }),
        insertCancelOnLeave(),
      );
    });
    yield* query('prefetched', config, function* (context) {
      yield* craftPipe(
        context,
        insertPaginationPlaceholderData({ initialValue: empty }),
        insertQueryPrefetch({
          next: ({ params, value }) => {
            expectTypeOf(params).toEqualTypeOf<{ page: number }>();
            expectTypeOf(value).toEqualTypeOf<Page>();
            return undefined;
          },
        }),
      );
    });
    yield* query('cumulated', config, function* (context) {
      yield* craftPipe(
        context,
        insertPaginationPlaceholderData({ initialValue: empty }),
        insertCumulativePages({
          next: (_: { params: { page: number }; value: Page }) => undefined,
          items: (page: Page) => page.rows,
        }),
      );
    });
  },
);

describe('insertions after insertPaginationPlaceholderData in craftPipe', () => {
  it('keeps the outputs of both members', async () => {
    const { cancelled, prefetched, cumulated } = CraftTestBed.runInCraftContext(
      () => craftUse(Probe()),
    );
    await new Promise((resolve) => setTimeout(resolve));

    expect(craftUse(cancelled.currentPageData())).toEqual({ rows: ['a'] });
    expect(craftUse(prefetched.currentPageData())).toEqual({ rows: ['a'] });
    expectTypeOf(craftUse(cumulated.currentPageData())).toEqualTypeOf<Page>();
    expectTypeOf(craftUse(cumulated.items())).toEqualTypeOf<
      readonly string[]
    >();
    expect(craftUse(cumulated.items())).toEqual(['a']);
  });
});
