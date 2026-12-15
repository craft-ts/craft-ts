import { craftUse } from './craft-use';
import { createServerPlatform, provideCraftPlatform } from './craft-platform';
import { CraftTestBed } from './host/craft-test-bed';
import { insertReloadInterval } from './insert-reload-interval';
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
});
