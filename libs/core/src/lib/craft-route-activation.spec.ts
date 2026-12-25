import { vi } from 'vitest';
import { ɵinjectCraftRouteActivationTracker } from './craft-route-activation';
import { CraftTestBed } from './host/craft-test-bed';

describe('route activation waiters', () => {
  afterEach(() => vi.useRealTimers());

  const tracker = () =>
    CraftTestBed.runInCraftContext(() => ɵinjectCraftRouteActivationTracker());

  it('gives up after 10 s by default', async () => {
    vi.useFakeTimers();
    const failed = vi.fn();
    void tracker().waitForNext('/slow-page').promise.catch(failed);

    await vi.advanceTimersByTimeAsync(10_000);

    expect(failed).toHaveBeenCalledOnce();
  });

  it('waits without a timer when its caller carries the limit', async () => {
    vi.useFakeTimers();
    const routes = tracker();
    const settled = vi.fn();
    const next = routes.waitForNext('/slow-page', null);
    const current = routes.waitFor('/other-page', null);
    void next.promise.then(settled, settled);
    void current.promise.then(settled, settled);

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(settled).not.toHaveBeenCalled();

    routes.publish({
      url: '/slow-page',
      routePath: 'slow-page',
      outcome: 'activated',
    });
    await expect(next.promise).resolves.toMatchObject({ url: '/slow-page' });
    current.cancel();
    await expect(current.promise).rejects.toThrow('cancelled');
  });

  it('tells whether anything still has a page to show', () => {
    const routes = tracker();
    const waiting: boolean[] = [];
    const stop = routes.subscribeWaiting((value) => waiting.push(value));
    const parent = {};
    const child = {};

    routes.hold(parent);
    routes.hold(child);
    routes.release(parent);
    routes.release(parent);
    routes.release(child);
    stop();
    routes.hold(child);

    expect(waiting).toEqual([false, true, true, true, false]);
  });
});
