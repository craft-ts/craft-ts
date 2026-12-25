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
  type CanRun,
  type ComponentDepsOf,
  type CraftRouteRegistry,
  type CraftRouteRegistryMismatch,
  type RouteCheckedDI,
  type RouteProvidedNamesOf,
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

type _CheckHomePageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./home-page'))['default']>,
  'CraftRouter',
  never,
  'component: home-page'
>;
type _CanRunHomePage = CanRun<_CheckHomePageDI>;

type _CheckAboutPageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./about-page'))['default']>,
  'CraftRouter',
  never,
  'component: about-page'
>;
type _CanRunAboutPage = CanRun<_CheckAboutPageDI>;

type _CheckServicesPageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./services-page'))['default']>,
  'CraftRouter',
  never,
  'component: services-page'
>;
type _CanRunServicesPage = CanRun<_CheckServicesPageDI>;

type TasksRoute = Extract<
  (typeof appRoutes)['_routes'][number],
  { path: 'tasks' }
>;
type _CheckTasksPageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./tasks/tasks'))['default']>,
  'CraftRouter' | RouteProvidedNamesOf<TasksRoute>,
  never,
  'component: tasks'
>;
type _CanRunTasksPage = CanRun<_CheckTasksPageDI>;

type TaskDetailsRoute = Extract<
  (typeof appRoutes)['_routes'][number],
  { path: 'tasks/:taskId' }
>;
type _CheckTaskDetailsPageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./tasks/task-details'))['default']>,
  'CraftRouter' | RouteProvidedNamesOf<TaskDetailsRoute>,
  never,
  'component: task-details'
>;
type _CanRunTaskDetailsPage = CanRun<_CheckTaskDetailsPageDI>;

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
