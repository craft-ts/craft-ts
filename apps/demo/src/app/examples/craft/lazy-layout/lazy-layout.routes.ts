import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftRoutes,
  type ParentRoutes,
} from '@craft-ts/core';

export const { lazyLayoutRoutes } = craftRoutes('lazyLayout', [
  {
    path: 'users/:userId',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./lazy-layout-child')).then(
        ({ default: component }) => component,
      ),
    ),
  },
]).withParent<ParentRoutes<'craft/lazy-layout/:teamId'>>();
assertExhaustiveRouteExceptions(lazyLayoutRoutes);
