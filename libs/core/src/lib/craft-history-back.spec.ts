// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { ɵinjectCraftHistory } from './craft-router-tokens';
import { createBrowserHistory } from './host/craft-router-runtime';
import { craftSignal } from './host/craft-signal';

class Page {}

// jsdom traverses on its own turns, one for the move and one to undo a refused
// one: wait until the history has been still for a while.
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

const setup = () => {
  CraftTestBed.configureTestingModule({
    providers: [
      provideCraftRouter(
        ['a', 'b', 'c', 'd'].map((path) => ({ path, component: Page })),
      ),
    ],
  });
  const dirty = craftSignal(false);
  const router = CraftTestBed.runInCraftContext(() => craftUse(CraftRouter()));
  const history = CraftTestBed.runInCraftContext(() => ɵinjectCraftHistory()!);
  const blocker = router.block({ when: () => dirty() });
  const visit = async (...urls: string[]) => {
    for (const url of urls) await router.navigateByUrl(url);
  };
  const back = () => history.back!();
  const browser = async (delta: number) => {
    window.history.go(delta);
    await settled();
  };
  return { router, history, blocker, dirty, visit, back, browser };
};

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  window.history.replaceState(null, '', '/a');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('one Back at a time', () => {
  it('goes back one page for two back() in a row', async () => {
    const { router, visit, back } = setup();
    await visit('/b', '/c');
    // jsdom does not move two pages for two traversals, a browser does.
    const traverse = vi.spyOn(window.history, 'back');

    expect(back()).toBe(true);
    expect(back()).toBe(true);
    expect(traverse).toHaveBeenCalledTimes(1);
    await settled();

    expect(router.url).toBe('/b');
    back();
    await settled();
    expect(router.url).toBe('/a');
  });

  it('leaves the Back button of the browser alone', async () => {
    const { router, visit, browser } = setup();
    await visit('/b', '/c');

    await browser(-1);
    await browser(-1);

    expect(router.url).toBe('/a');
  });

  it('goes back again after a Back that never lands', async () => {
    const { visit, back } = setup();
    await visit('/b', '/c');
    const traverse = vi
      .spyOn(window.history, 'back')
      .mockImplementation(() => undefined);
    vi.useFakeTimers();

    back();
    back();
    expect(traverse).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    back();
    expect(traverse).toHaveBeenCalledTimes(2);
  });

  it('goes back again after a navigation that overtook it', async () => {
    const { visit, back } = setup();
    await visit('/b', '/c');
    const traverse = vi
      .spyOn(window.history, 'back')
      .mockImplementation(() => undefined);

    back();
    await visit('/d');
    back();

    expect(traverse).toHaveBeenCalledTimes(2);
  });

  it('goes back again after a skipped navigation', async () => {
    const { router, visit, back } = setup();
    await visit('/b', '/c');
    const traverse = vi
      .spyOn(window.history, 'back')
      .mockImplementation(() => undefined);

    back();
    await router.navigateByUrl('/d', { skipLocationChange: true });
    back();

    expect(traverse).toHaveBeenCalledTimes(2);
  });
});

describe('proceed() after a held Back or Forward', () => {
  /** On /c, between /b and /d. */
  const between = async () => {
    const app = setup();
    await app.visit('/b', '/c', '/d');
    await app.browser(-1);
    app.dirty.set(true);
    return { ...app, length: window.history.length };
  };

  it.each([
    ['one Back', -1, '/b', 1],
    ['one Forward', 1, '/d', 3],
    ['two Back', -2, '/a', 0],
  ])(
    'replays %s without writing an entry',
    async (_, delta, reached, index) => {
      const { router, blocker, dirty, browser, length } = await between();
      await browser(delta);
      expect(router.url).toBe('/c');

      await expect(blocker.proceed()).resolves.toBe(true);

      expect(router.url).toBe(reached);
      expect(window.location.pathname).toBe(reached);
      expect(window.history.length).toBe(length);
      expect(window.history.state).toEqual({ ɵcraftIndex: index });
      dirty.set(false);
      await browser(-delta);
      expect(router.url).toBe('/c');
    },
  );

  it('replays the Back of the application', async () => {
    const { router, blocker, back, length } = await between();
    back();
    await settled();

    await expect(blocker.proceed()).resolves.toBe(true);
    expect(router.url).toBe('/b');
    expect(window.history.length).toBe(length);
    expect(window.history.state).toEqual({ ɵcraftIndex: 1 });
  });

  it('answers when called before the refused move is undone', async () => {
    const { router, blocker, length } = await between();
    const answer = new Promise<boolean>((resolve) => {
      window.addEventListener('popstate', () => resolve(blocker.proceed()), {
        once: true,
      });
    });
    window.history.back();

    await expect(answer).resolves.toBe(true);
    await settled();
    expect(router.url).toBe('/b');
    expect(window.location.pathname).toBe('/b');
    expect(window.history.length).toBe(length);
  });

  it('is held again after reset()', async () => {
    const { router, blocker, browser, length } = await between();
    await browser(-1);
    blocker.reset();
    await browser(-1);
    expect(blocker.status()).toBe('blocked');

    await expect(blocker.proceed()).resolves.toBe(true);
    expect(router.url).toBe('/b');
    expect(window.history.length).toBe(length);
  });

  it('waits for every blocker', async () => {
    const { router, blocker, browser, length } = await between();
    const other = router.block({ when: () => true });
    await browser(-1);

    await expect(blocker.proceed()).resolves.toBe(false);
    expect(router.url).toBe('/c');
    await expect(other.proceed()).resolves.toBe(true);
    expect(router.url).toBe('/b');
    expect(window.history.length).toBe(length);
  });

  it('still reaches the held entry after the visitor moved in the history', async () => {
    const { router, blocker, dirty, browser, length } = await between();
    await browser(-1);
    dirty.set(false);
    await browser(1);
    expect(router.url).toBe('/d');
    dirty.set(true);

    await expect(blocker.proceed()).resolves.toBe(true);
    expect(router.url).toBe('/b');
    expect(window.history.length).toBe(length);
  });

  it('navigates to the held address when a new page replaced that entry', async () => {
    const { router, blocker, dirty, browser } = await between();
    await browser(1);
    dirty.set(false);
    await router.navigateByUrl('/a');

    await expect(blocker.proceed()).resolves.toBe(true);
    expect(router.url).toBe('/d');
    expect(window.location.pathname).toBe('/d');
  });

  it('keeps a held replace a replacement, and a held navigation a new entry', async () => {
    const { router, blocker, length } = await between();
    await router.navigateByUrl('/a', { replaceUrl: true });
    await expect(blocker.proceed()).resolves.toBe(true);
    expect(window.history.length).toBe(length);
    expect(window.history.state).toEqual({ ɵcraftIndex: 2 });

    await router.navigateByUrl('/b');
    await expect(blocker.proceed()).resolves.toBe(true);
    expect(window.history.state).toEqual({ ɵcraftIndex: 3 });
  });

  it('navigates to the held address when the move never lands', async () => {
    const { router, blocker, browser } = await between();
    await browser(-1);
    // An iframe navigating under the question: the browser drops the traversal.
    vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    vi.useFakeTimers();

    const answer = blocker.proceed();
    await vi.advanceTimersByTimeAsync(1000);

    await expect(answer).resolves.toBe(true);
    expect(router.url).toBe('/b');
    expect(window.location.pathname).toBe('/b');
  });

  it('writes a navigation asked while the move never lands', async () => {
    const { router, blocker, dirty, browser } = await between();
    await browser(-1);
    dirty.set(false);
    vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    vi.useFakeTimers();

    const proceeded = blocker.proceed();
    const navigated = router.navigateByUrl('/a');
    await vi.advanceTimersByTimeAsync(1000);

    await expect(proceeded).resolves.toBe(true);
    await expect(navigated).resolves.toBe(true);
    expect(router.url).toBe('/a');
    expect(window.location.pathname).toBe('/a');
  });

  // Entries added behind the back of the router while the question is shown:
  // an `href="#"` under Firefox, a dialog closed by the Back button.
  it.each([
    ['no state', () => null],
    ['a state of its own', () => ({ dialog: 1 })],
    ['a copy of the state', (): unknown => window.history.state],
  ])(
    'navigates to the held address past an entry with %s',
    async (_, state) => {
      const { router, blocker, browser } = await between();
      await browser(-1);
      window.history.pushState(state(), '', '/c');

      await expect(blocker.proceed()).resolves.toBe(true);
      await settled();

      expect(router.url).toBe('/b');
      expect(window.location.pathname).toBe('/b');
      expect(blocker.status()).toBe('idle');
    },
  );

  it.each([
    ['no state', () => null],
    ['a state of its own', () => ({ dialog: 1 })],
  ])(
    'lets a navigation asked right after proceed() win, past an entry with %s',
    async (_, state) => {
      const { router, blocker, dirty, browser } = await between();
      await browser(-1);
      window.history.pushState(state(), '', '/c');
      dirty.set(false);

      const proceeded = blocker.proceed();
      const navigated = router.navigateByUrl('/d');

      await expect(proceeded).resolves.toBe(true);
      await expect(navigated).resolves.toBe(true);
      await settled();
      expect(router.url).toBe('/d');
      expect(window.location.pathname).toBe('/d');
    },
  );

  it('lets a navigation asked in the turn the move is given up win', async () => {
    const { router, blocker, dirty, browser } = await between();
    await browser(-1);
    dirty.set(false);
    vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    vi.useFakeTimers();

    const proceeded = blocker.proceed();
    // No microtask runs between the last timer and the navigation.
    vi.advanceTimersByTime(1000);
    const navigated = router.navigateByUrl('/d');

    await expect(proceeded).resolves.toBe(true);
    await expect(navigated).resolves.toBe(true);
    expect(router.url).toBe('/d');
    expect(window.location.pathname).toBe('/d');
  });

  it('answers when a popstate that is not the move follows proceed()', async () => {
    const { router, blocker, browser } = await between();
    await browser(-1);

    const answer = blocker.proceed();
    window.dispatchEvent(new PopStateEvent('popstate'));

    await expect(answer).resolves.toBe(true);
    await settled();
    expect(router.url).toBe('/b');
    expect(window.location.pathname).toBe('/b');
  });
});

describe('an address the history refuses', () => {
  it('does not count the entry it did not write', async () => {
    const history = createBrowserHistory(window);

    // A browser refuses a foreign origin, or too many writes; jsdom does not
    // refuse what it should.
    vi.spyOn(window.history, 'pushState').mockImplementationOnce(() => {
      throw new DOMException('refused', 'SecurityError');
    });
    expect(() => history.push('/b')).toThrow('refused');

    expect(history.back!()).toBe(false);
    expect(history.getState()).toBeNull();
    history.dispose();
  });
});

describe('hash strategy', () => {
  it('replays a held Back without writing an entry', async () => {
    window.history.replaceState(null, '', '/#/a');
    const history = createBrowserHistory(window, { useHashLocation: true });
    history.push('/b');
    history.push('/c');
    const length = window.history.length;
    let replay: (() => Promise<boolean> | null) | undefined;
    const stop = history.intercept!((next) => {
      replay = () =>
        (
          next as {
            ɵreplay?: (arriving: () => void) => Promise<boolean> | null;
          }
        ).ɵreplay!(() => undefined);
      return false;
    });

    window.history.back();
    await settled();
    expect(history.get().pathname).toBe('/c');
    await expect(replay!()).resolves.toBe(true);
    await settled();

    expect(history.get().pathname).toBe('/b');
    expect(window.location.hash).toBe('#/b');
    expect(window.history.length).toBe(length);
    stop();
    history.dispose();
  });
});

describe('asked while the browser is on the way', () => {
  /** On /c, a Back held by the blocker and now agreed to. */
  const agreed = async () => {
    const app = setup();
    await app.visit('/b', '/c');
    app.dirty.set(true);
    await app.browser(-1);
    app.dirty.set(false);
    return app;
  };

  const expectAt = (router: { url: string }, url: string) => {
    expect(router.url).toBe(url);
    const { pathname, search, hash } = window.location;
    expect(pathname + search + hash).toBe(url);
  };

  it.each([
    ['a navigation', '/d', false],
    ['a replacement', '/d', true],
    ['a replacement of the query', '/c?q=1', true],
  ])('ends on %s asked after proceed()', async (_, url, replaceUrl) => {
    const { router, blocker } = await agreed();

    const proceeded = blocker.proceed();
    const navigated = router.navigateByUrl(url, { replaceUrl });

    await expect(proceeded).resolves.toBe(true);
    await expect(navigated).resolves.toBe(true);
    await settled();
    expectAt(router, url);
  });

  it('ends on a navigation asked before the refused move is undone', async () => {
    const { router, blocker, dirty, visit } = setup();
    await visit('/b', '/c');
    dirty.set(true);
    const answers = new Promise((resolve) => {
      window.addEventListener(
        'popstate',
        () => {
          dirty.set(false);
          resolve(Promise.all([blocker.proceed(), router.navigateByUrl('/d')]));
        },
        { once: true },
      );
    });
    window.history.back();

    await expect(answers).resolves.toEqual([true, true]);
    await settled();
    expectAt(router, '/d');
  });

  it('ends on a skipped navigation asked after proceed()', async () => {
    const { router, blocker } = await agreed();
    const length = window.history.length;

    const proceeded = blocker.proceed();
    const navigated = router.navigateByUrl('/d', { skipLocationChange: true });

    await expect(proceeded).resolves.toBe(true);
    await expect(navigated).resolves.toBe(true);
    await settled();
    expect(router.url).toBe('/d');
    expect(window.history.state).toEqual({ ɵcraftIndex: 1 });
    expect(window.history.length).toBe(length);
  });

  it('goes on after a write the browser refuses while it waits', async () => {
    const { router, history, blocker, browser } = await agreed();
    const errors: string[] = [];
    // A browser reports what a timer throws; here it would end the test run.
    const timer = globalThis.setTimeout;
    vi.spyOn(window, 'setTimeout').mockImplementation((handler, delay) =>
      timer(() => {
        try {
          if (typeof handler === 'function') handler();
        } catch (error) {
          errors.push(String(error));
        }
      }, delay),
    );
    vi.spyOn(window.history, 'pushState').mockImplementationOnce(() => {
      throw new DOMException('too many', 'SecurityError');
    });

    const proceeded = blocker.proceed();
    history.push('/a');
    history.push('/d');
    await expect(proceeded).resolves.toBe(true);
    await settled();

    expect(errors.join()).toContain('too many');
    expectAt(router, '/d');
    await browser(-1);
    expectAt(router, '/b');
  });

  it('numbers a waiting write from the entry the browser is on', async () => {
    const { router, blocker } = await agreed();
    // The browser goes elsewhere than asked.
    const traverse = window.history.go.bind(window.history);
    vi.spyOn(window.history, 'go').mockImplementationOnce(() => traverse(-2));

    const proceeded = blocker.proceed();
    const navigated = router.navigateByUrl('/d', { replaceUrl: true });

    await expect(proceeded).resolves.toBe(false);
    await expect(navigated).resolves.toBe(true);
    await settled();
    expectAt(router, '/d');
    expect(window.history.state).toEqual({ ɵcraftIndex: 0 });
  });

  it('does not reload for a move the browser is already on', async () => {
    const { router, blocker, browser } = await agreed();
    await browser(-1);
    const traverse = vi.spyOn(window.history, 'go');

    await expect(blocker.proceed()).resolves.toBe(true);
    expect(traverse).not.toHaveBeenCalled();
    expectAt(router, '/b');
  });

  it('does not go further back when back() follows proceed()', async () => {
    const { router, blocker, back } = await agreed();
    const traverse = vi.spyOn(window.history, 'back');

    const proceeded = blocker.proceed();
    expect(back()).toBe(true);

    await expect(proceeded).resolves.toBe(true);
    expect(traverse).not.toHaveBeenCalled();
    expectAt(router, '/b');
  });

  it('does not leave a move under way when a blocker throws', async () => {
    const { router, visit, browser } = setup();
    await visit('/b', '/c');
    const report = (event: ErrorEvent) => event.preventDefault();
    window.addEventListener('error', report);
    const guard = router.block({
      when: () => {
        throw new Error('guard');
      },
    });
    await browser(-1);
    window.removeEventListener('error', report);
    guard.dispose();

    await router.navigateByUrl('/d');
    expectAt(router, '/d');
    expect(window.history.state).toEqual({ ɵcraftIndex: 2 });
  });

  // Chromium and WebKit still make the Back after an anchor followed meanwhile.
  it('answers true when the Back lands after an anchor', async () => {
    const { router, blocker } = await agreed();
    const traverse = window.history.go.bind(window.history);
    vi.spyOn(window.history, 'go').mockImplementationOnce((delta = 0) => {
      // One more entry to cross: the one of the anchor.
      setTimeout(() => traverse(delta - 1), 0);
    });

    const proceeded = blocker.proceed();
    window.location.hash = 'x';

    await expect(proceeded).resolves.toBe(true);
    await settled();
    expectAt(router, '/b');
  });

  it('does not ask again about an agreed move the browser is late to make', async () => {
    const { router, blocker, dirty } = await agreed();
    dirty.set(true);
    await router.navigateByUrl('/d');
    blocker.reset();
    await settled();
    const traverse = window.history.go.bind(window.history);
    vi.spyOn(window.history, 'go').mockImplementationOnce((delta) => {
      setTimeout(() => traverse(delta), 1100);
    });
    window.history.back();
    await settled();
    const length = window.history.length;

    const proceeded = blocker.proceed();
    const busyUntil = Date.now() + 1200;
    while (Date.now() < busyUntil);

    await expect(proceeded).resolves.toBe(true);
    expect(blocker.status()).toBe('idle');
    expect(window.history.length).toBe(length);
    expectAt(router, '/b');
  });

  it('gives the error of a listener that throws as the move arrives', async () => {
    const { history, blocker } = await agreed();
    const stop = history.listen(() => {
      throw new Error('listener');
    });

    await expect(blocker.proceed()).rejects.toThrow('listener');
    stop();
  });
});
