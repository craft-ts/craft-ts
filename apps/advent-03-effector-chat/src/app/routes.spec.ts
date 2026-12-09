import { expectRouteToSettle } from '@craft-ts/component/testing';
import { expect, it } from 'vitest';
import { adventChatRoutes } from './app.routes';

it('settles the lazy chat route', async () => {
  const report = await expectRouteToSettle(
    adventChatRoutes.toRoutes(),
    '/chat',
    { settleMs: 100 },
  );
  expect(report.settled).toBe(true);
});
