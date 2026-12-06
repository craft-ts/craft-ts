import { expectRouteToSettle } from '@craft-ts/component/testing';
import { expect, it } from 'vitest';
import { adventTreeRoutes } from './app.routes';

it('settles the lazy tree route', async () => {
  const report = await expectRouteToSettle(
    adventTreeRoutes.toRoutes(),
    '/tree',
    { settleMs: 100 },
  );
  expect(report.settled).toBe(true);
});
