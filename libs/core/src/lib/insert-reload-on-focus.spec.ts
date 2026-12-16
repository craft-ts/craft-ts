// @vitest-environment jsdom
import { craftUse } from './craft-use';
import {
  createBrowserPlatform,
  createServerPlatform,
  provideCraftPlatform,
} from './craft-platform';
import { CraftTestBed } from './host/craft-test-bed';
import { insertReloadOnFocus } from './insert-reload-on-focus';
import { query } from './query';

const focus = () => window.dispatchEvent(new Event('focus'));

function setup() {
  const loader = vi.fn(async () => ({ n: 1 }));
  craftUse(
    query('focused', { params: () => 'x', loader }, insertReloadOnFocus),
  );
  return loader;
}

/**
 * Characterises `insertReloadOnFocus`. Without `insertQueryCache` (hence
 * without a `staleTime`) it reloads on every window `focus`, whatever the age
 * of the data; the `staleTime` behaviour is covered in
 * `insert-reload-on.spec.ts`.
 */
describe('insertReloadOnFocus', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    CraftTestBed.resetTestingModule();
  });

  it('reloads the query when the window receives focus', () =>
    CraftTestBed.runInCraftContext(async () => {
      const loader = setup();
      await vi.advanceTimersByTimeAsync(0);
      expect(loader).toHaveBeenCalledTimes(1);
      focus();
      await vi.advanceTimersByTimeAsync(0);
      expect(loader).toHaveBeenCalledTimes(2);
      focus();
      await vi.advanceTimersByTimeAsync(0);
      expect(loader).toHaveBeenCalledTimes(3);
    }));

  it('does not reload without a focus event', () =>
    CraftTestBed.runInCraftContext(async () => {
      const loader = setup();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(loader).toHaveBeenCalledTimes(1);
    }));

  // Changed on purpose (F-21): this used to be "reloads on focus even right
  // after the load (no freshness check yet)". `staleTime` now bounds every
  // reload policy, so right after a load the data is fresh and focus does
  // nothing — but only when a `staleTime` is declared (`insertQueryCache`).
  // Without one, nothing says the data is fresh and the reload stays
  // unconditional, which is what this test still asserts.
  it('reloads on focus right after the load when no staleTime is declared', () =>
    CraftTestBed.runInCraftContext(async () => {
      const loader = setup();
      await vi.advanceTimersByTimeAsync(0);
      focus();
      await vi.advanceTimersByTimeAsync(0);
      expect(loader).toHaveBeenCalledTimes(2);
    }));

  it('stops listening when the injector is destroyed', async () => {
    const loader = CraftTestBed.runInCraftContext(setup);
    await vi.advanceTimersByTimeAsync(0);
    CraftTestBed.resetTestingModule();
    focus();
    await vi.advanceTimersByTimeAsync(0);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('is a no-op on the server platform', async () => {
    await CraftTestBed.configureTestingModule({
      providers: [provideCraftPlatform(createServerPlatform())],
    }).compileComponents();
    await CraftTestBed.runInCraftContext(async () => {
      const loader = setup();
      await vi.advanceTimersByTimeAsync(0);
      const before = loader.mock.calls.length;
      focus();
      await vi.advanceTimersByTimeAsync(0);
      expect(loader).toHaveBeenCalledTimes(before);
    });
  });

  it('listens on the window of the provided platform', async () => {
    await CraftTestBed.configureTestingModule({
      providers: [provideCraftPlatform(createBrowserPlatform(window))],
    }).compileComponents();
    await CraftTestBed.runInCraftContext(async () => {
      const loader = setup();
      await vi.advanceTimersByTimeAsync(0);
      focus();
      await vi.advanceTimersByTimeAsync(0);
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });
});
