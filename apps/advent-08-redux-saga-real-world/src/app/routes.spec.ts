import { expectRouteToSettle } from '@craft-ts/component/testing';
import { expect, it } from 'vitest';
import { githubBrowserRoutes } from './app.routes';

it('settles the lazy browser route', async () => {
  const report = await expectRouteToSettle(
    githubBrowserRoutes.toRoutes(),
    '/',
    { settleMs: 300 },
  );
  expect(report.settled).toBe(true);
});
