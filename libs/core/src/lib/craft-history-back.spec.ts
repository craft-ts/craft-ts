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
    await visit('/b');
    const traverse = vi
      .spyOn(window.history, 'back')
      .mockImplementation(() => undefined);

    back();
    await visit('/c');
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

  it('answers false when the move never lands', async () => {
    const { blocker, browser } = await between();
    await browser(-1);
    vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    vi.useFakeTimers();

    const answer = blocker.proceed();
    await vi.advanceTimersByTimeAsync(1000);

    await expect(answer).resolves.toBe(false);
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

describe('after an anchor', () => {
  const anchor = async (hash: string) => {
    window.location.hash = hash;
    await settled();
  };

  it('goes back to the previous page, over the anchors', async () => {
    const { router, visit, back } = setup();
    await visit('/b');
    await anchor('x');
    await anchor('y');

    expect(back()).toBe(true);
    await settled();
    expect(router.url).toBe('/a');
    expect(window.location.hash).toBe('');
  });

  it('takes the fallback on the first page, anchors or not', async () => {
    const { back } = setup();
    await anchor('x');
    await anchor('y');
    // Two anchors: one page of the application, which was never left.
    expect(back()).toBe(false);
  });

  it('holds an anchor, and follows it on proceed() without another entry', async () => {
    const { router, blocker, dirty, visit } = setup();
    await visit('/b');
    dirty.set(true);
    await anchor('x');
    expect(window.location.hash).toBe('');
    const length = window.history.length;

    await expect(blocker.proceed()).resolves.toBe(true);
    expect(router.url).toBe('/b#x');
    expect(window.history.length).toBe(length);
  });

  it('keeps the position of an entry read after a reload', async () => {
    const first = createBrowserHistory(window);
    first.push('/b');
    first.push('/c');
    first.dispose();
    const reloaded = createBrowserHistory(window);

    expect(reloaded.back!()).toBe(true);
    await settled();
    expect(window.location.pathname).toBe('/b');
    reloaded.dispose();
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
