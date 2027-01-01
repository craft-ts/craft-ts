// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { craftSignal } from './host/craft-signal';
import { createYieldableReactiveValue } from './reactive-read';

class Page {}

// jsdom traverses the history asynchronously and gives no promise for it: the
// signal that the Back button landed is the `popstate` event. The router's own
// listener is registered first, so by the time this one fires the router has
// already decided (and undone the move if a blocker refused it). The timer is
// only the bound that turns a missing event into a named failure instead of a
// hung suite; it is never what the test waits for.
const popstateAfter = (trigger: () => void, boundMs = 2000) =>
  new Promise<void>((resolve, reject) => {
    const onPopState = () => {
      clearTimeout(bound);
      resolve();
    };
    const bound = setTimeout(() => {
      window.removeEventListener('popstate', onPopState);
      reject(
        new Error(
          `Expected a "popstate" event within ${boundMs}ms of the history traversal, but none fired.`,
        ),
      );
    }, boundMs);
    window.addEventListener('popstate', onPopState, { once: true });
    trigger();
  });

describe('router.block (F-11)', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/form');
  });

  const setup = () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter(
          ['form', 'other', 'third'].map((path) => ({ path, component: Page })),
        ),
      ],
    });
    const dirty = craftSignal(true);
    const router = CraftTestBed.runInCraftContext(() =>
      craftUse(CraftRouter()),
    );
    const blocker = router.block({ when: () => dirty() });
    return { router, blocker, dirty };
  };

  it('holds a programmatic navigation until proceed()', async () => {
    const { router, blocker } = setup();

    await expect(router.navigateByUrl('/other')).resolves.toBe(false);
    expect(router.url).toBe('/form');
    expect(blocker.status()).toBe('blocked');
    expect(blocker.next()).toBe('/other');

    await expect(blocker.proceed()).resolves.toBe(true);
    expect(router.url).toBe('/other');
    expect(blocker.status()).toBe('idle');
    expect(blocker.next()).toBeNull();
  });

  it('stays on the page after reset(), and lets a clean page go', async () => {
    const { router, blocker, dirty } = setup();

    await router.navigateByUrl('/other');
    blocker.reset();
    expect(blocker.status()).toBe('idle');
    expect(router.url).toBe('/form');

    dirty.set(false);
    await expect(router.navigateByUrl('/other')).resolves.toBe(true);
    expect(router.url).toBe('/other');
  });

  it('does not block a navigation to the current URL', async () => {
    const { router, blocker } = setup();
    await router.navigateByUrl('/form');
    expect(blocker.status()).toBe('idle');
  });

  it('undoes the browser Back button, then follows it on proceed()', async () => {
    window.history.replaceState(null, '', '/other');
    const { router, blocker, dirty } = setup();
    dirty.set(false);
    await router.navigateByUrl('/form');
    dirty.set(true);

    await popstateAfter(() => window.history.back());
    // Undoing the move is a second traversal.
    await popstateAfter(() => undefined);
    expect(window.location.pathname).toBe('/form');
    expect(router.url).toBe('/form');
    expect(blocker.status()).toBe('blocked');
    expect(blocker.next()).toBe('/other');

    await blocker.proceed();
    expect(router.url).toBe('/other');
    expect(window.location.pathname).toBe('/other');
  });

  it('asks the browser to confirm closing the tab only while blocking', () => {
    const { blocker, dirty } = setup();
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    expect(unload()).toBe(true);
    dirty.set(false);
    expect(unload()).toBe(false);
    dirty.set(true);
    blocker.dispose();
    expect(unload()).toBe(false);
  });

  it('can leave the tab prompt out with beforeUnload: false', () => {
    const { router } = setup();
    router.block({ when: () => true, beforeUnload: false }).dispose();
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/form');
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([{ path: 'form', component: Page }])],
    });
    const quiet = CraftTestBed.runInCraftContext(() => craftUse(CraftRouter()));
    quiet.block({ when: () => true, beforeUnload: false });
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('lets proceed() run before the refused Back is undone', async () => {
    const { router, blocker, dirty } = setup();
    dirty.set(false);
    await router.navigateByUrl('/other');
    dirty.set(true);

    await popstateAfter(() => window.history.back());
    // The move is made again once undone: the answer comes when it has landed.
    await expect(blocker.proceed()).resolves.toBe(true);

    expect(window.location.pathname).toBe('/form');
    expect(router.url).toBe('/form');
  });

  describe('a refused Back or Forward', () => {
    // The refused move and the move that undoes it each take a turn of jsdom.
    const settled = () => new Promise((resolve) => setTimeout(resolve, 50));
    const traverse = async (trigger: () => void) => {
      await popstateAfter(trigger);
      await settled();
    };

    const onSecondPage = async () => {
      const { router, blocker, dirty } = setup();
      dirty.set(false);
      await router.navigateByUrl('/other');
      await router.navigateByUrl('/third');
      await traverse(() => window.history.back());
      const length = window.history.length;
      dirty.set(true);
      return { router, blocker, dirty, length };
    };

    it.each([
      ['Back', -1, 1, '/third'],
      ['Forward', 1, -1, '/form'],
    ])('%s leaves the history as it was', async (_, refused, then, reached) => {
      const { router, dirty, length } = await onSecondPage();

      await traverse(() => window.history.go(refused));
      expect(window.location.pathname).toBe('/other');
      expect(router.url).toBe('/other');
      expect(window.history.length).toBe(length);

      dirty.set(false);
      await traverse(() => window.history.go(then));
      expect(router.url).toBe(reached);
    });

    it('asks once, and keeps the state the page was opened with', async () => {
      const { router, blocker, dirty } = setup();
      dirty.set(false);
      await router.navigateByUrl('/other', { state: { from: 'list' } });
      const asked = vi.fn(() => true);
      router.block({ when: asked });

      await traverse(() => window.history.back());

      expect(asked).toHaveBeenCalledTimes(1);
      expect(blocker.status()).toBe('idle');
      expect(window.history.state).toMatchObject({ from: 'list' });
    });
  });
});

describe('router.block given a reader', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/form');
  });

  it('reads the value instead of blocking on the reader itself', async () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter(
          ['form', 'other'].map((path) => ({ path, component: Page })),
        ),
      ],
    });
    const dirty = craftSignal(false);
    const router = CraftTestBed.runInCraftContext(() =>
      craftUse(CraftRouter()),
    );
    const blocker = router.block({
      when: createYieldableReactiveValue(dirty, 'dirty'),
    });

    await expect(router.navigateByUrl('/other')).resolves.toBe(true);
    dirty.set(true);
    await expect(router.navigateByUrl('/form')).resolves.toBe(false);
    expect(blocker.status()).toBe('blocked');
  });
});

describe('several blockers', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/form');
  });

  const setup = () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter(
          ['form', 'other'].map((path) => ({ path, component: Page })),
        ),
      ],
    });
    const router = CraftTestBed.runInCraftContext(() =>
      craftUse(CraftRouter()),
    );
    const dirty = craftSignal(true);
    const first = router.block({ when: () => true });
    const second = router.block({ when: () => dirty() });
    return { router, first, second, dirty };
  };

  it('needs the agreement of each one', async () => {
    const { router, first, second } = setup();
    await router.navigateByUrl('/other');

    await expect(first.proceed()).resolves.toBe(false);
    expect(router.url).toBe('/form');
    expect(first.status()).toBe('idle');
    expect(second.status()).toBe('blocked');
    expect(second.next()).toBe('/other');

    await expect(second.proceed()).resolves.toBe(true);
    expect(router.url).toBe('/other');
  });

  it('does not wait for a blocker whose when() no longer holds', async () => {
    const { router, first, dirty } = setup();
    await router.navigateByUrl('/other');
    dirty.set(false);

    await expect(first.proceed()).resolves.toBe(true);
    expect(router.url).toBe('/other');
  });

  it('dispose() withdraws only its own hold', async () => {
    const { router, first, second } = setup();
    await router.navigateByUrl('/other');

    first.dispose();

    expect(second.status()).toBe('blocked');
    expect(router.url).toBe('/form');
    await expect(second.proceed()).resolves.toBe(true);
  });

  it('reset() of one keeps the user on the page', async () => {
    const { router, first, second } = setup();
    await router.navigateByUrl('/other');

    first.reset();

    expect(second.status()).toBe('idle');
    expect(router.url).toBe('/form');
  });
});

describe('router.block, the address aimed at', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    window.history.replaceState(null, '', '/form');
  });

  it('is given to when(), and absent when the tab closes', async () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter(
          ['form', 'other', 'third'].map((path) => ({ path, component: Page })),
        ),
      ],
    });
    const router = CraftTestBed.runInCraftContext(() =>
      craftUse(CraftRouter()),
    );
    const asked: (string | undefined)[] = [];
    const blocker = router.block({
      when: ({ url }) => {
        asked.push(url);
        return url !== '/third';
      },
    });

    await expect(router.navigateByUrl('/third')).resolves.toBe(true);
    await router.navigateByUrl('/other?tab=1');
    expect(blocker.status()).toBe('blocked');
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

    expect(asked).toEqual(['/third', '/other?tab=1', undefined]);
  });
});
