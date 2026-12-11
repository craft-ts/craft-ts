import { expectRouteToSettle } from '@craft-ts/component/testing';
import { expect, it } from 'vitest';
import { shopRoutes } from './app.routes';

it('settles the lazy shop route', async () => {
  const report = await expectRouteToSettle(shopRoutes.toRoutes(), '/shop', {
    settleMs: 300,
  });
  expect(report.settled).toBe(true);
});
