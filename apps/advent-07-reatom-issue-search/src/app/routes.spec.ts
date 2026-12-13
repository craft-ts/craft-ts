import { expectRouteToSettle } from '@craft-ts/component/testing';
import { expect, it } from 'vitest';
import { issueSearchRoutes } from './app.routes';

it('settles the lazy search route', async () => {
  const report = await expectRouteToSettle(
    issueSearchRoutes.toRoutes(),
    '/search',
    { settleMs: 300 },
  );
  expect(report.settled).toBe(true);
});
