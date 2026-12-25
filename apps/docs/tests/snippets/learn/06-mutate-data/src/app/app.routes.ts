/* oxlint-disable require-yield -- Route exception outcomes are synchronous by design. */
import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type RouteCheckedDI,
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
          (module: typeof import('./tasks/tasks')) => module.default,
        ),
      ),
    },
    {},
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

type _CheckTasksPageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./tasks/tasks'))['default']>,
  'CraftRouter',
  never,
  'component: tasks'
>;
type _CanRunTasksPage = CanRun<_CheckTasksPageDI>;

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    App: typeof appRoutes.META_PATHS;
  }
}
