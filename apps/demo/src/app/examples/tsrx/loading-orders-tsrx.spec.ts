// @vitest-environment jsdom
import { expectRouteToSettle } from '@craft-ts/component';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { demoRoutes } from '../../app.routes';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('settles without starting another refresh on its own', async () => {
  await expectRouteToSettle(demoRoutes.toRoutes(), '/tsrx-orders', {
    wait: async (ms) => {
      await vi.advanceTimersByTimeAsync(ms);
    },
  });
});
