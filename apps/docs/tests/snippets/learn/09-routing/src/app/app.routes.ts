import { taskIdParam } from './tasks/task-id';
import { taskFilters } from './tasks/task-filters';
/* oxlint-disable require-yield -- Route exception outcomes are synchronous by design. */
import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  type AssertCraftRouteRegistry,
  type CraftRouteRegistry,
  type CraftRouteRegistryMismatch,
} from '@craft-ts/core';

export const { appRoutes } = craftRoutes('app', [
  craftRoute(
    '',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./home-page')).then(
          (module: typeof import('./home-page')) => module.default,
        ),
      ),
    },
    {},
  ),
  craftRoute(
    'about',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./about-page')).then(
          (module: typeof import('./about-page')) => module.default,
        ),
      ),
    },
    {
      HttpError: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),
  craftRoute(
    'services',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./services-page')).then(
          (module: typeof import('./services-page')) => module.default,
        ),
      ),
    },
    {
      HttpError: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),
  craftRoute(
    'tasks',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./tasks/tasks')).then(
          ({ default: component }) => component,
        ),
      ),
      queryParams: [taskFilters],
    },
    {},
  ),
  craftRoute(
    'tasks/:taskId',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./tasks/task-details')).then(
          ({ default: component }) => component,
        ),
      ),
      pathParams: { taskId: taskIdParam },
    },
    {
      // The page prints this one itself: let it mount.
      TASK_NOT_FOUND: craftExceptionHandler(function* ({ noop }) {
        return noop();
      }),
    },
  ),
]);

assertExhaustiveRouteExceptions(appRoutes);

// The path registry is written out: inferred from the routes, it would be
// circular as soon as a page uses `CraftRouterLink`.
type AppRoutePath = '' | 'about' | 'services' | 'tasks' | 'tasks/:taskId';

type AppRouteRegistry = CraftRouteRegistry<
  AppRoutePath,
  {
    tasks: { queryParams: { show: string } };
    'tasks/:taskId': { pathParams: { taskId: typeof taskIdParam } };
  }
>;

// Fails to compile when the list above and the routes disagree.
type _RouteRegistryMismatches = AssertCraftRouteRegistry<
  CraftRouteRegistryMismatch<AppRouteRegistry, typeof appRoutes.META_PATHS>
>;

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    App: AppRouteRegistry;
  }
}
