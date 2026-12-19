import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftRoute,
  craftRoutes,
} from '@craft-ts/core';
import { E2eReplayQueryParams } from './e2e-replay-query-params';

const e2eReplayRoutesResult = craftRoutes('e2e-replay', [
  craftRoute('', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./e2e-replay-route')).then(
        (module) => module.E2eReplayRoute,
      ),
    ),
    queryParams: [E2eReplayQueryParams],
  }),
]);
export const e2eReplayRoutes = e2eReplayRoutesResult.e2eReplayRoutes;
assertExhaustiveRouteExceptions(e2eReplayRoutes);
