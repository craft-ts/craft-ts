import { describe, expectTypeOf, it } from 'vitest';
import {
  type ComponentDepsOf,
  type RouteCheckedDI,
  type RouteProvidedNamesOf,
} from '@craft-ts/core';
import type { AppProvidedNames, AppProvidedValues } from '../../../app.config';
import type { demoRoutes } from '../../../app.routes';
import type QpListWithPagination from './qp-list-with-pagination';

type ComponentDeps = ComponentDepsOf<typeof QpListWithPagination>;
type AppAndRouterProviders =
  | AppProvidedNames
  | 'CraftRouter'
  | 'CraftActivatedRoute';
type QueryParamsRoute = Extract<
  (typeof demoRoutes)['_routes'][number],
  { path: 'query-params' }
>;
type QueryParamsRouteProviderNames = RouteProvidedNamesOf<QueryParamsRoute>;

describe('query params route DI', () => {
  it('requires the route-scoped provider used by the pagination component', () => {
    type WithoutRouteProvider = RouteCheckedDI<
      ComponentDeps,
      AppAndRouterProviders,
      AppProvidedValues,
      'path: "query-params"'
    >;
    type WithRouteProvider = RouteCheckedDI<
      ComponentDeps,
      AppAndRouterProviders | QueryParamsRouteProviderNames,
      AppProvidedValues,
      'path: "query-params"'
    >;

    expectTypeOf<QueryParamsRouteProviderNames>().toEqualTypeOf<'RoutePaginationQueryParams'>();
    expectTypeOf<WithoutRouteProvider>().toEqualTypeOf<
      [
        'Missing provider for the RoutePaginationQueryParams service in path: "query-params"',
      ]
    >();
    expectTypeOf<WithRouteProvider>().toEqualTypeOf<true>();
  });
});
