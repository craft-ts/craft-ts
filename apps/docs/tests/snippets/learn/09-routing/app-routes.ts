// #region app-routes
import { loadCraftComponent } from '@craft-ts/component';
import {
  craftRoutes,
  type AssertCraftRouteRegistry,
  type CraftRouteRegistry,
  type CraftRouteRegistryMismatch,
} from '@craft-ts/core';

export const { appRoutes } = craftRoutes('app', [
  {
    path: 'tasks',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./tasks/tasks')).then(
        ({ default: component }) => component,
      ),
    ),
  },
]);

// The path registry the router helpers read. Write the paths out: inferred from
// the routes, the list is circular as soon as a page uses `CraftRouterLink`.
type AppRoutePath = 'tasks';
type AppRouteRegistry = CraftRouteRegistry<AppRoutePath>;

// Fails to compile when the registry and the routes disagree.
type _RouteRegistryMismatches = AssertCraftRouteRegistry<
  CraftRouteRegistryMismatch<AppRouteRegistry, typeof appRoutes.META_PATHS>
>;

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    LearnRoutingRoutes: AppRouteRegistry;
  }
}
// #endregion app-routes
