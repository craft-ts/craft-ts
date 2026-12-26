// @vitest-environment jsdom
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Equal, Expect } from 'test-type';
import { isCraftLoadingFeature } from './craft-pending';
import { provideCraftRouter } from './craft-router';
import {
  injectCraftViewTransition,
  provideCraftViewTransition,
  ɵinjectCraftStartViewTransition,
  ɵinjectCraftViewTransitionSkipBlank,
  ɵinjectCraftViewTransitionsEnabled,
  viewTransitionPayload,
  withCraftViewTransitions,
  type CraftViewTransitionInput,
  type ViewTransitionPayloadDef,
} from './craft-view-transition';

describe('withCraftViewTransitions', () => {
  beforeEach(() => CraftTestBed.resetTestingModule());

  it('is a craft loading feature enabling the outlet-driven transition', () => {
    const feature = withCraftViewTransitions();
    expect(isCraftLoadingFeature(feature)).toBe(true);

    CraftTestBed.configureTestingModule({ providers: feature.providers });
    expect(
      CraftTestBed.runInCraftContext(() =>
        ɵinjectCraftViewTransitionsEnabled(),
      ),
    ).toBe(true);
    expect(
      CraftTestBed.runInCraftContext(() =>
        ɵinjectCraftViewTransitionSkipBlank(),
      ),
    ).toBe(false);
  });

  it('forwards the skipBlank option', () => {
    const feature = withCraftViewTransitions({ skipBlank: true });
    CraftTestBed.configureTestingModule({ providers: feature.providers });
    expect(
      CraftTestBed.runInCraftContext(() =>
        ɵinjectCraftViewTransitionSkipBlank(),
      ),
    ).toBe(true);
  });

  it('defaults the enabled token to false without the feature', () => {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([])],
    });
    expect(
      CraftTestBed.runInCraftContext(() =>
        ɵinjectCraftViewTransitionsEnabled(),
      ),
    ).toBe(false);
  });
});

describe('viewTransitionPayload', () => {
  it('returns a marker carrying the declared payload type at the type level', () => {
    const marker = viewTransitionPayload<{
      name: string;
      image: string | null;
    }>();

    // Runtime is an opaque marker; the shape lives purely in the type.
    expect(typeof marker).toBe('object');

    type _DeclaredShape = Expect<
      Equal<
        typeof marker,
        ViewTransitionPayloadDef<{ name: string; image: string | null }>
      >
    >;
  });
});

describe('injectCraftViewTransition', () => {
  beforeEach(() => CraftTestBed.resetTestingModule());

  it('reads the payload published on CRAFT_VIEW_TRANSITION', () => {
    const sink = signal<CraftViewTransitionInput>(null);
    CraftTestBed.configureTestingModule({
      providers: [provideCraftViewTransition(sink)],
    });

    const payload = CraftTestBed.runInCraftContext(() =>
      injectCraftViewTransition(),
    );

    expect(payload()).toBeNull();
    sink.set({ name: 'photo-aurora', image: 'data:img' });
    expect(payload()).toEqual({ name: 'photo-aurora', image: 'data:img' });
  });
});

describe('CRAFT_START_VIEW_TRANSITION (default seam)', () => {
  const originalMatchMedia = window.matchMedia;
  const globals = globalThis as { reportError?: (error: unknown) => void };
  const originalReportError = globals.reportError;
  let docWithVt: { startViewTransition?: (cb: () => void) => unknown };

  beforeEach(() => {
    vi.useRealTimers();
    CraftTestBed.resetTestingModule();
    docWithVt = document as unknown as typeof docWithVt;
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as never;
  });

  afterEach(() => {
    vi.useRealTimers();
    window.matchMedia = originalMatchMedia;
    globals.reportError = originalReportError;
    delete docWithVt.startViewTransition;
    delete (document as { visibilityState?: string }).visibilityState;
  });

  function start(): (cb: () => void) => void {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([], withCraftViewTransitions())],
    });
    return CraftTestBed.runInCraftContext(() =>
      ɵinjectCraftStartViewTransition(),
    );
  }

  /** A browser: it keeps the update callback and runs it later, when asked to. */
  function browser() {
    const updates: Array<() => void> = [];
    const skipTransition = vi.fn();
    const startViewTransition = vi.fn((update: () => void) => {
      updates.push(update);
      return { skipTransition };
    });
    docWithVt.startViewTransition = startViewTransition;
    return { updates, skipTransition, startViewTransition };
  }

  it('wraps document.startViewTransition when available and motion is allowed', () => {
    const startViewTransition = vi.fn((cb: () => void) => cb());
    docWithVt.startViewTransition = startViewTransition;

    const cb = vi.fn();
    start()(cb);

    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('runs cb directly when the API is missing', () => {
    delete docWithVt.startViewTransition;

    const cb = vi.fn();
    start()(cb);

    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('runs cb directly (no view transition) under prefers-reduced-motion', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never;
    const startViewTransition = vi.fn((cb: () => void) => cb());
    docWithVt.startViewTransition = startViewTransition;

    const cb = vi.fn();
    start()(cb);

    expect(startViewTransition).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('runs cb directly when the page is hidden', () => {
    const { startViewTransition } = browser();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });

    const cb = vi.fn();
    start()(cb);

    expect(startViewTransition).not.toHaveBeenCalled();
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('leaves the swap to the browser, which runs it after it captured the page', async () => {
    vi.useFakeTimers();
    const { updates, skipTransition, startViewTransition } = browser();

    const cb = vi.fn();
    start()(cb);
    await Promise.resolve();
    await Promise.resolve();

    // Swapping here, before the browser asks, is what skipped every transition.
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(cb).not.toHaveBeenCalled();
    expect(skipTransition).not.toHaveBeenCalled();

    updates[0]!();
    expect(cb).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60_000);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(skipTransition).not.toHaveBeenCalled();
  });

  it('falls back after a delay when the browser does not invoke the update callback', () => {
    vi.useFakeTimers();
    const { updates, skipTransition } = browser();

    const cb = vi.fn();
    start()(cb);

    vi.advanceTimersByTime(499);
    expect(cb).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(skipTransition).toHaveBeenCalledTimes(1);

    // A callback that comes after all swaps nothing twice.
    updates[0]!();
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('joins the swaps asked for before the update callback into one transition', () => {
    const { updates, startViewTransition } = browser();
    const order: string[] = [];

    const startTransition = start();
    startTransition(() => order.push('first'));
    startTransition(() => order.push('second'));

    // A second transition would have skipped the first.
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(order).toEqual([]);

    updates[0]!();
    expect(order).toEqual(['first', 'second']);
  });

  it('runs at once a swap asked for while the transition commits', () => {
    const { updates, startViewTransition } = browser();
    const order: string[] = [];

    const startTransition = start();
    startTransition(() => {
      order.push('page');
      // An outlet the new page mounts.
      startTransition(() => order.push('outlet of the page'));
      order.push('page rendered');
    });
    updates[0]!();

    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['page', 'outlet of the page', 'page rendered']);
  });

  it('starts another transition once the previous one has swapped', () => {
    const { updates, startViewTransition } = browser();
    const first = vi.fn();
    const second = vi.fn();

    const startTransition = start();
    startTransition(first);
    updates[0]!();
    startTransition(second);

    expect(startViewTransition).toHaveBeenCalledTimes(2);
    expect(second).not.toHaveBeenCalled();
    updates[1]!();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('reports a swap that throws, commits the others and lets the browser skip the animation', () => {
    const { updates } = browser();
    const reported = vi.fn();
    globals.reportError = reported;
    const failure = new Error('the page fails to render');
    const other = vi.fn();

    const startTransition = start();
    startTransition(() => {
      throw failure;
    });
    startTransition(other);

    // The browser skips a transition whose update callback throws.
    expect(() => updates[0]!()).toThrow(failure);
    expect(reported).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledWith(failure);
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('commits the swap and holds nothing back when startViewTransition itself throws', () => {
    const reported = vi.fn();
    globals.reportError = reported;
    const failure = new Error('broken implementation');
    docWithVt.startViewTransition = () => {
      throw failure;
    };

    const startTransition = start();
    const first = vi.fn();
    startTransition(first);

    expect(first).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledWith(failure);

    // Nothing is left waiting: the next swap gets a transition of its own.
    const { updates } = browser();
    const second = vi.fn();
    startTransition(second);
    expect(updates).toHaveLength(1);
    updates[0]!();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('reports once the error of a swap that an implementation runs at once', () => {
    const reported = vi.fn();
    globals.reportError = reported;
    const failure = new Error('the page fails to render');
    docWithVt.startViewTransition = (update: () => void) => update();

    expect(() =>
      start()(() => {
        throw failure;
      }),
    ).not.toThrow();
    expect(reported).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledWith(failure);
  });

  it('reports a swap that throws from the fallback too', () => {
    vi.useFakeTimers();
    browser();
    const reported = vi.fn();
    globals.reportError = reported;
    const failure = new Error('the page fails to render');

    start()(() => {
      throw failure;
    });
    vi.advanceTimersByTime(500);

    expect(reported).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledWith(failure);
  });
});
