import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';
import { insertReloadInterval } from './insert-reload-interval';
import { query } from './query';

describe('insertReloadInterval', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reloads the query on every interval tick', () =>
    CraftTestBed.runInCraftContext(async () => {
      const loader = vi.fn(async () => ({ n: 1 }));
      craftUse(query('polled', { params: () => 'x', loader }, insertReloadInterval(1000)));
      await vi.advanceTimersByTimeAsync(0);
      expect(loader).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(3000);
      expect(loader).toHaveBeenCalledTimes(4);
    }));
});
