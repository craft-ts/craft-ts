import { expectRouteToSettle } from '@craft-ts/component/testing';
import { never } from '@craft-ts/stream';
import { expect, it } from 'vitest';
import { boxesRoutes } from './app.routes';
import { providePatchTransport } from './patch-transport';

it('settles the lazy boxes route', async () => {
  const report = await expectRouteToSettle(boxesRoutes.toRoutes(), '/boxes', {
    settleMs: 300,
    // A wire that never delivers anything: the page alone.
    providers: [providePatchTransport(() => ({ link: () => never() }))],
  });
  expect(report.settled).toBe(true);
});
