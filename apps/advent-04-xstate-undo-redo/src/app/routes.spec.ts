import { expectRouteToSettle } from '@craft-ts/component/testing';
import { expect, it } from 'vitest';
import { undoRedoRoutes } from './app.routes';

it('settles the lazy editor route', async () => {
  const report = await expectRouteToSettle(
    undoRedoRoutes.toRoutes(),
    '/editor',
    { settleMs: 100 },
  );
  expect(report.settled).toBe(true);
});
