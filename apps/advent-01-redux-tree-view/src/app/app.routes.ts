import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type RouteCheckedDI,
} from '@craft-ts/core';

export const { adventTreeRoutes } = craftRoutes('adventTree', [
  { path: '', redirectTo: '/tree' },
  {
    path: 'tree',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./tree-view/tree-view')).then(
        (entry) => entry.TreeViewPage,
      ),
    ),
  },
  { path: '**', redirectTo: '/tree' },
]);

assertExhaustiveRouteExceptions(adventTreeRoutes);

type _CanRunTree = CanRun<
  RouteCheckedDI<
    ComponentDepsOf<(typeof import('./tree-view/tree-view'))['TreeViewPage']>,
    never,
    never,
    'component: tree'
  >
>;
