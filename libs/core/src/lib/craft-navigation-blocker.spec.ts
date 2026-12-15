// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { craftSignal } from './host/craft-signal';

class Page {}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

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
    const router = CraftTestBed.runInCraftContext(() => craftUse(CraftRouter()));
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

    window.history.back();
    await settle();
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
});
