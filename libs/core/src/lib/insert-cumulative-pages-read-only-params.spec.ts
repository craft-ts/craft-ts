import { craftExpose } from './craft-primitive-gen';
import { craftUse } from './craft-use';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { insertCumulativePages } from './insert-cumulative-pages';
import { query } from './query';
import { state } from './state';

// Params the insertion cannot write: `extend` keeps the extent's request beside
// them, and a change of the params starts over.

type Params = { filter: string; cursor: number };
const next = ({ params }: { params: Params; value: string[] }) =>
  params.cursor < 2 ? { ...params, cursor: params.cursor + 1 } : undefined;
const loader = async ({ params }: { params: Params }) => [
  `${params.filter}${params.cursor}`,
];
const identifier = ({ filter, cursor }: Params) => `${filter}${cursor}`;

const settle = () => vi.advanceTimersByTimeAsync(0);

describe('insertCumulativePages with read-only query params', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function checkExtent(
    feed: {
      items: () => Generator<unknown, readonly string[], unknown>;
      extend: () => unknown;
    },
    changeFilter: (filter: string) => void,
  ) {
    await settle();
    expect(craftUse(feed.items())).toEqual(['a0']);
    craftUse(feed.extend() as Generator<never, void, unknown>);
    await settle();
    craftUse(feed.extend() as Generator<never, void, unknown>);
    await settle();
    expect(craftUse(feed.items())).toEqual(['a0', 'a1', 'a2']);

    changeFilter('b');
    await settle();
    expect(craftUse(feed.items())).toEqual(['b0']);
    craftUse(feed.extend() as Generator<never, void, unknown>);
    await settle();
    expect(craftUse(feed.items())).toEqual(['b0', 'b1']);

    // Back to the first filter: a new extent, not the one left behind.
    changeFilter('a');
    await settle();
    expect(craftUse(feed.items())).toEqual(['a0']);
  }

  it('extends a query whose params are a function', () =>
    CraftTestBed.runInCraftContext(async () => {
      const filter = signal('a');
      const feed = craftUse(
        query(
          'feed',
          {
            params: (): Params => ({ filter: filter(), cursor: 0 }),
            identifier,
            loader,
          },
          insertCumulativePages({ next }),
        ),
      );
      await checkExtent(feed, (value) => filter.set(value));
    }));

  it('extends a query whose params are a generator', () =>
    CraftTestBed.runInCraftContext(async () => {
      const filter = craftUse(
        state('filter', 'a', function* ({ set }) {
          yield* craftExpose('choose', set);
        }),
      );
      const feed = craftUse(
        query(
          'feed',
          {
            params: function* () {
              return { filter: yield* filter(), cursor: 0 };
            },
            identifier,
            loader,
          },
          insertCumulativePages({ next }),
        ),
      );
      await checkExtent(feed, (value) => craftUse(filter.choose(value)));
    }));

  it.each([
    ['a state', false],
    ['a state exposing set and update', true],
  ])('extends a query whose params are %s', (_, exposesWrites) =>
    CraftTestBed.runInCraftContext(async () => {
      const initial: Params = { filter: 'a', cursor: 0 };
      const page = craftUse(
        state('page', initial, function* ({ set, update }) {
          if (exposesWrites) {
            yield* craftExpose('set', set);
            yield* craftExpose('update', update);
          }
          yield* craftExpose('choose', set);
        }),
      );
      const feed = craftUse(
        query(
          'feed',
          { params: page, identifier, loader },
          insertCumulativePages({ next }),
        ),
      );
      await checkExtent(feed, (value) =>
        craftUse(page.choose({ filter: value, cursor: 0 })),
      );
    }),
  );
});
