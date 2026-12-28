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

it('settles on its own', async () => {
  await expectRouteToSettle(demoRoutes.toRoutes(), '/tsrx-tasks', {
    wait: async (ms) => {
      await vi.advanceTimersByTimeAsync(ms);
    },
  });
});
