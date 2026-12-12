import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type RouteCheckedDI,
} from '@craft-ts/core';

export const { boxesRoutes } = craftRoutes('boxes', [
  { path: '', redirectTo: '/boxes' },
  {
    path: 'boxes',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./boxes-page/boxes-page')).then(
        (entry) => entry.BoxesPage,
      ),
    ),
  },
  { path: '**', redirectTo: '/boxes' },
]);

assertExhaustiveRouteExceptions(boxesRoutes);

// The page owns its store; the app root provides the wire (`main.ts`).
type _CanRunBoxes = CanRun<
  RouteCheckedDI<
    ComponentDepsOf<(typeof import('./boxes-page/boxes-page'))['BoxesPage']>,
    'PatchTransport',
    never,
    'component: boxes'
  >
>;
