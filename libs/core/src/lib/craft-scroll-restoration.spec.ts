// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CraftRouter } from './craft-router';
import type { CraftRouteActivationEvent } from './craft-route-activation';
import type { CraftRouterEvent } from './craft-router-tokens';
import {
  installCraftScrollRestoration,
  isCraftScrollRestorationFeature,
  withScrollRestoration,
} from './craft-scroll-restoration';

describe('withScrollRestoration (F-12)', () => {
  let y: number;
  let scrollTo: ReturnType<typeof vi.fn>;
  let url: string;
  let listener: (event: CraftRouterEvent) => void;
  let stop: () => void;
  let activate: (url?: string) => void;

  const navigate = (next: string, trigger?: 'history') => {
    if (trigger !== 'history') listener({ type: 'NavigationStart', url: next });
    url = next;
    if (trigger === 'history') listener({ type: 'NavigationStart', url: next, trigger });
    listener({ type: 'NavigationEnd', url: next, ...(trigger ? { trigger } : {}) });
  };
  // The activation of a route is published once its DOM is in place.
  const tick = async () => {
    activate();
    await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    y = 0;
    url = '/list';
    scrollTo = vi.fn((_x: number, top: number) => {
      y = top;
    });
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
    Object.defineProperty(window, 'scrollTo', { configurable: true, value: scrollTo });
    const router = {
      get url() {
        return url;
      },
      events: {
        subscribe(fn: (event: CraftRouterEvent) => void) {
          listener = fn;
          return { unsubscribe: () => undefined };
        },
      },
    } as unknown as CraftRouter;
    let activation: (event: CraftRouteActivationEvent) => void = () => undefined;
    activate = (at = url) =>
      activation({
        activationId: 'a',
        url: at,
        routePath: at,
        outcome: 'activated',
      });
    stop = installCraftScrollRestoration(router, window, (listener) => {
      activation = listener;
      return () => undefined;
    });
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('is a router feature', () => {
    expect(isCraftScrollRestorationFeature(withScrollRestoration())).toBe(true);
    expect(isCraftScrollRestorationFeature({})).toBe(false);
  });

  it('goes back to the top on a new path, and gives the old position back on Back', async () => {
    y = 480;
    window.dispatchEvent(new Event('scroll'));
    navigate('/detail');
    await tick();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);

    navigate('/list', 'history');
    await tick();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 480);
  });

  it('waits for the activation of the route, not for a delay', async () => {
    y = 480;
    window.dispatchEvent(new Event('scroll'));
    navigate('/detail');
    activate();
    navigate('/list', 'history');
    // The page being left is still on screen: nothing may move, whatever the time.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    // The DOM of the new page is applied, then its route activates.
    const panel = document.createElement('div');
    panel.setAttribute('data-scroll-restoration-id', 'panel');
    Object.defineProperty(panel, 'scrollTop', { configurable: true, writable: true, value: 0 });
    document.body.append(panel);
    activate();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 480);
    panel.remove();
  });

  it('restores when the activation came before the end of the navigation', () => {
    y = 480;
    window.dispatchEvent(new Event('scroll'));
    navigate('/detail');
    url = '/list';
    listener({ type: 'NavigationStart', url, trigger: 'history' });
    activate();
    listener({ type: 'NavigationEnd', url, trigger: 'history' });
    expect(scrollTo).toHaveBeenLastCalledWith(0, 480);
  });

  it('keeps the scroll when only the search params change', async () => {
    y = 300;
    window.dispatchEvent(new Event('scroll'));
    navigate('/list?page=2');
    await tick();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('scrolls to the #hash target on a new navigation', async () => {
    const target = document.createElement('section');
    target.id = 'details';
    target.scrollIntoView = vi.fn();
    document.body.append(target);
    navigate('/detail#details');
    await tick();
    expect(target.scrollIntoView).toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();
    target.remove();
  });

  it('restores an element marked data-scroll-restoration-id', async () => {
    const panel = document.createElement('div');
    panel.setAttribute('data-scroll-restoration-id', 'panel');
    document.body.append(panel);
    Object.defineProperty(panel, 'scrollTop', { configurable: true, writable: true, value: 0 });
    panel.scrollTop = 90;
    panel.dispatchEvent(new Event('scroll'));
    navigate('/detail');
    panel.scrollTop = 0;

    navigate('/list', 'history');
    await tick();
    expect(panel.scrollTop).toBe(90);
    panel.remove();
  });
});
