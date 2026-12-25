import {
  CraftHttpClient,
  parseLinkHeader,
  response,
} from './craft-http-client';
import { craftUse } from './craft-use';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { insertCumulativePages } from './insert-cumulative-pages';
import { insertQueryCache } from './insert-query-cache';
import { insertQueryPipe } from './insert-typed-pipes';
import { query } from './query';
import { signalSource } from './signal-source';

type Params = { cursor: number };
type Row = { id: number };
type Feed = { rows: Row[]; nextCursor: number | undefined };

const PAGE_SIZE = 2;
const feedPage = ({ cursor }: Params): Feed => ({
  rows: [{ id: cursor }, { id: cursor + 1 }],
  nextCursor: cursor + PAGE_SIZE < 6 ? cursor + PAGE_SIZE : undefined,
});
const next = ({ value }: { params: Params; value: Feed }) =>
  value.nextCursor === undefined ? undefined : { cursor: value.nextCursor };
const rowsOf = (page: Feed) => page.rows;

function setup() {
  const params = signal<Params>({ cursor: 0 });
  const loader = vi.fn(async ({ params }: { params: Params }) =>
    feedPage(params),
  );
  const feed = craftUse(
    query(
      'feed',
      { params, identifier: ({ cursor }) => String(cursor), loader },
      insertCumulativePages({ next, items: rowsOf }),
    ),
  );
  return { params, loader, feed };
}

describe('insertCumulativePages', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps the pages in the order they were asked for', () =>
    CraftTestBed.runInCraftContext(async () => {
      const { feed } = setup();
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(feed.pages()).map((page) => page.rows[0].id)).toEqual([
        0,
      ]);
      craftUse(feed.extend());
      await vi.advanceTimersByTimeAsync(0);
      craftUse(feed.extend());
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(feed.pages()).map((page) => page.rows[0].id)).toEqual([
        0, 2, 4,
      ]);
    }));

  it('advances the extent through the query params, without reloading the pages already loaded', () =>
    CraftTestBed.runInCraftContext(async () => {
      const { params, loader, feed } = setup();
      await vi.advanceTimersByTimeAsync(0);
      craftUse(feed.extend());
      expect(params()).toEqual({ cursor: 2 });
      await vi.advanceTimersByTimeAsync(0);
      expect(loader.mock.calls.map(([entry]) => entry.params.cursor)).toEqual([
        0, 2,
      ]);
    }));

  it('types pages and items with the business types of the query', () =>
    CraftTestBed.runInCraftContext(async () => {
      const { feed } = setup();
      expectTypeOf(craftUse(feed.pages())).toEqualTypeOf<readonly Feed[]>();
      expectTypeOf(craftUse(feed.items())).toEqualTypeOf<readonly Row[]>();
      expectTypeOf(craftUse(feed.hasFurtherPages())).toEqualTypeOf<boolean>();
      expectTypeOf(craftUse(feed.isExtending())).toEqualTypeOf<boolean>();
    }));

  it('derives the items from the pages', () =>
    CraftTestBed.runInCraftContext(async () => {
      const { feed } = setup();
      await vi.advanceTimersByTimeAsync(0);
      craftUse(feed.extend());
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(feed.items()).map((row) => row.id)).toEqual([0, 1, 2, 3]);
    }));

  it('uses the page itself as the items of a query whose pages are lists', () =>
    CraftTestBed.runInCraftContext(async () => {
      const params = signal({ cursor: 0 });
      const rows = craftUse(
        query(
          'rows',
          {
            params,
            identifier: ({ cursor }) => String(cursor),
            loader: async ({ params: { cursor } }) => [cursor, cursor + 1],
          },
          insertCumulativePages({
            next: ({
              params: { cursor },
            }: {
              params: Params;
              value: number[];
            }) => (cursor < 2 ? { cursor: cursor + 2 } : undefined),
          }),
        ),
      );
      await vi.advanceTimersByTimeAsync(0);
      craftUse(rows.extend());
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(rows.items())).toEqual([0, 1, 2, 3]);
    }));

  it('has further pages until next returns undefined', () =>
    CraftTestBed.runInCraftContext(async () => {
      const { feed } = setup();
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(feed.hasFurtherPages())).toBe(true);
      craftUse(feed.extend());
      await vi.advanceTimersByTimeAsync(0);
      craftUse(feed.extend());
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(feed.hasFurtherPages())).toBe(false);
      craftUse(feed.extend());
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(feed.pages())).toHaveLength(3);
    }));

  it('is extending while the next slice loads, not while the first page does', () =>
    CraftTestBed.runInCraftContext(async () => {
      const params = signal<Params>({ cursor: 0 });
      const gate: { release?: () => void } = {};
      const feed = craftUse(
        query(
          'feed',
          {
            params,
            identifier: ({ cursor }) => String(cursor),
            loader: ({ params }: { params: Params }) =>
              params.cursor === 0
                ? Promise.resolve(feedPage(params))
                : new Promise<Feed>((resolve) => {
                    gate.release = () => resolve(feedPage(params));
                  }),
          },
          insertCumulativePages({ next, items: rowsOf }),
        ),
      );
      expect(craftUse(feed.isExtending())).toBe(false);
      await vi.advanceTimersByTimeAsync(0);
      craftUse(feed.extend());
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(feed.isExtending())).toBe(true);
      expect(craftUse(feed.pages())).toHaveLength(1);
      gate.release?.();
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(feed.isExtending())).toBe(false);
      expect(craftUse(feed.pages())).toHaveLength(2);
    }));

  it('starts a new extent when the params change without extend', () =>
    CraftTestBed.runInCraftContext(async () => {
      const { params, feed } = setup();
      await vi.advanceTimersByTimeAsync(0);
      craftUse(feed.extend());
      await vi.advanceTimersByTimeAsync(0);
      params.set({ cursor: 0 });
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(feed.pages())).toHaveLength(1);
    }));

  it('refuses a query connected to a source', () =>
    CraftTestBed.runInCraftContext(() => {
      expect(() =>
        craftUse(
          query(
            'connected',
            {
              method: signalSource<Params>('cursor'),
              // @ts-expect-error the types already refuse a source here
              identifier: (params) => JSON.stringify(params),
              loader: async () => feedPage({ cursor: 0 }),
            },
            insertCumulativePages({ next, items: rowsOf }),
          ),
        ),
      ).toThrow(
        'insertCumulativePages cannot extend a query connected to a source',
      );
    }));

  it('refuses a query without identifier', () =>
    CraftTestBed.runInCraftContext(() => {
      expect(() =>
        craftUse(
          query(
            'noId',
            // @ts-expect-error the type already requires an identifier
            {
              params: () => ({ cursor: 0 }),
              loader: async () => feedPage({ cursor: 0 }),
            },
            insertCumulativePages({ next, items: rowsOf }),
          ) as never,
        ),
      ).toThrow('insertCumulativePages requires a query identifier.');
    }));

  describe('with insertQueryCache', () => {
    const config = {
      params: signal<Params>({ cursor: 0 }),
      identifier: ({ cursor }: Params) => String(cursor),
      loader: async ({ params }: { params: Params }) => feedPage(params),
    };
    const cumulative = insertCumulativePages({ next, items: rowsOf });

    it('refuses a finite gcTime, cache composed first', () =>
      CraftTestBed.runInCraftContext(() => {
        expect(() =>
          craftUse(
            query(
              'feed',
              config,
              insertQueryPipe(insertQueryCache({ gcTime: 1000 }), cumulative),
            ),
          ),
        ).toThrow(
          /cannot be composed with a finite insertQueryCache\(\{ gcTime \}\)/,
        );
      }));

    it('refuses a finite gcTime, cumulative pages composed first', () =>
      CraftTestBed.runInCraftContext(() => {
        expect(() =>
          craftUse(
            query(
              'feed',
              config,
              insertQueryPipe(cumulative, insertQueryCache({ gcTime: 1000 })),
            ),
          ),
        ).toThrow(/Remove gcTime/);
      }));

    it('accepts staleTime and the default infinite gcTime', () =>
      CraftTestBed.runInCraftContext(() => {
        expect(() =>
          craftUse(
            query(
              'feed',
              config,
              insertQueryPipe(
                insertQueryCache({ staleTime: 1000 }),
                cumulative,
              ),
            ),
          ),
        ).not.toThrow();
      }));
  });

  describe('driven by the Link header of an HTTP API', () => {
    type Repo = { id: number };
    type RepoPage = { repos: Repo[]; nextCursor: number | undefined };

    // 4 repos, pages of 2: the total is a multiple of the page size, a full
    // page does not mean there is a next one.
    const linkApi = (input: string | URL | Request) => {
      const cursor = Number(
        new URL(String(input), 'https://api.test').searchParams.get('cursor') ??
          0,
      );
      const body = [{ id: cursor }, { id: cursor + 1 }];
      const headers = new Headers();
      if (cursor + 2 < 4) {
        headers.set(
          'Link',
          `<https://api.test/repos?cursor=${cursor + 2}>; rel="next"`,
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify(body), { status: 200, headers }),
      );
    };

    afterEach(() => vi.unstubAllGlobals());

    it('stops at the last page without loading an empty one', () =>
      CraftTestBed.runInCraftContext(async () => {
        const fetchMock = vi.fn(linkApi);
        vi.stubGlobal('fetch', fetchMock);
        const params = signal<Params>({ cursor: 0 });
        const repos = craftUse(
          query(
            'repos',
            {
              params,
              identifier: ({ cursor }) => String(cursor),
              loader: function* ({ params: { cursor } }) {
                return yield* CraftHttpClient.get(() => ({
                  url: `https://api.test/repos?cursor=${cursor}`,
                  success: response({
                    decode: (body: unknown, { headers }): RepoPage => {
                      const next = new URL(
                        parseLinkHeader(headers.get('Link')).next ??
                          'https://api.test/',
                      ).searchParams.get('cursor');
                      return {
                        repos: body as Repo[],
                        nextCursor: next === null ? undefined : Number(next),
                      };
                    },
                  }),
                }));
              },
            },
            insertCumulativePages({
              next: ({ value }: { params: Params; value: RepoPage }) =>
                value.nextCursor === undefined
                  ? undefined
                  : { cursor: value.nextCursor },
              items: (page: RepoPage) => page.repos,
            }),
          ),
        );
        await vi.advanceTimersByTimeAsync(0);
        expect(craftUse(repos.hasFurtherPages())).toBe(true);

        craftUse(repos.extend());
        await vi.advanceTimersByTimeAsync(0);

        expect(craftUse(repos.items()).map((repo) => repo.id)).toEqual([
          0, 1, 2, 3,
        ]);
        expect(craftUse(repos.hasFurtherPages())).toBe(false);
        expect(fetchMock).toHaveBeenCalledTimes(2);
      }));
  });
});
