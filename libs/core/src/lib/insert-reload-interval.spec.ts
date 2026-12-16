import { craftUse } from './craft-use';
import { createServerPlatform, provideCraftPlatform } from './craft-platform';
import { CraftTestBed } from './host/craft-test-bed';
import { craftPipe } from './craft-pipe';
import { insertQueryCache } from './insert-query-cache';
import { insertReloadInterval } from './insert-reload-interval';
import { insertQueryPipe } from './insert-typed-pipes';
import { query } from './query';
import {
  provideCraftTemporalRuntime,
  VirtualCraftTemporalRuntime,
} from './temporal-runtime';

function setup() {
  const loader = vi.fn(async () => ({ n: 1 }));
  craftUse(
    query('polled', { params: () => 'x', loader }, insertReloadInterval(1000)),
  );
  return loader;
}

describe('insertReloadInterval', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    CraftTestBed.resetTestingModule();
  });

  it('reloads the query on every interval tick', () =>
    CraftTestBed.runInCraftContext(async () => {
      const loader = setup();
      await vi.advanceTimersByTimeAsync(0);
      expect(loader).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(3000);
      expect(loader).toHaveBeenCalledTimes(4);
    }));

  it('ticks on the injected temporal runtime and stops with its injector', async () => {
    const temporal = new VirtualCraftTemporalRuntime();
    await CraftTestBed.configureTestingModule({
      providers: [provideCraftTemporalRuntime(temporal)],
    }).compileComponents();
    const loader = await CraftTestBed.runInCraftContext(async () => {
      const loader = setup();
      await vi.advanceTimersByTimeAsync(0);
      expect(temporal.pendingTasks()).toHaveLength(1);
      await temporal.advanceBy(2000);
      await vi.advanceTimersByTimeAsync(0);
      expect(loader).toHaveBeenCalledTimes(3);
      return loader;
    });
    CraftTestBed.resetTestingModule();
    expect(temporal.pendingTasks()).toHaveLength(0);
    await temporal.advanceBy(5000);
    await vi.advanceTimersByTimeAsync(0);
    expect(loader).toHaveBeenCalledTimes(3);
  });

  it('puts no timer on the server platform', async () => {
    const temporal = new VirtualCraftTemporalRuntime();
    await CraftTestBed.configureTestingModule({
      providers: [
        provideCraftPlatform(createServerPlatform()),
        provideCraftTemporalRuntime(temporal),
      ],
    }).compileComponents();
    await CraftTestBed.runInCraftContext(async () => {
      setup();
      await vi.advanceTimersByTimeAsync(0);
      expect(temporal.pendingTasks()).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('staleTime', () => {
    const setupCached = (staleTime: number) => {
      const loader = vi.fn(async () => ({ n: 1 }));
      craftUse(
        query(
          'polled',
          { params: () => 'x', loader },
          insertQueryPipe(
            insertQueryCache({ staleTime }),
            insertReloadInterval(1000),
          ),
        ),
      );
      return loader;
    };

    it('skips a tick while the data is fresh, and reloads once it is stale', () =>
      CraftTestBed.runInCraftContext(async () => {
        const loader = setupCached(1500);
        await vi.advanceTimersByTimeAsync(0);
        expect(loader).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1000); // t=1000: fresh
        expect(loader).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1000); // t=2000: stale
        expect(loader).toHaveBeenCalledTimes(2);
      }));

    it('keeps its cadence after a skipped tick', () =>
      CraftTestBed.runInCraftContext(async () => {
        const loader = setupCached(1500);
        await vi.advanceTimersByTimeAsync(0);
        // Ticks at 1000 (fresh, skipped), 2000 (stale), 3000 (fresh, the
        // reload of 2000 restarted the window), 4000 (stale).
        await vi.advanceTimersByTimeAsync(4000);
        expect(loader).toHaveBeenCalledTimes(3);
      }));

    it('refuses a staleTime cache declared after it', () => {
      const declarations = () => [
        query(
          'after',
          { params: () => 'x', loader: async () => 1 },
          function* (context) {
            yield* craftPipe(
              context,
              insertReloadInterval(1000),
              // @ts-expect-error A policy only sees the insertions before it: the cache must come first.
              insertQueryCache({ staleTime: 1000 }),
            );
          },
        ),
      ];
      expect(declarations).toBeTypeOf('function');
    });
  });
});
