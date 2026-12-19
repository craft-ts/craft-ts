import type { CraftRouteYieldHelper } from './craft-routes';
import type {
  InsertionOutputs,
  NamedCraftPrimitiveGen,
} from './craft-primitive-gen';
import type { InsertionsQueryParamsFactory } from './query.core';
import {
  queryParams,
  type AnyQueryParamsConfig,
  type QueryParamsNavigationOptions,
  type QueryParamsOutput,
  type QueryParamsToState,
  type QueryParamsTrackedDependencies,
} from './query-params';
import {
  capitalizeName,
  createRouteParamService,
  type RouteParamService,
} from './route-param-service';
import type { Prettify } from './util/util.type';

const ROUTE_QUERY_PARAMS_DEFINITION = Symbol('route-query-params-definition');

/** The service name of `routeQueryParams('contacts', …)`: `ContactsQueryParams`. */
export type RouteQueryParamsServiceName<Name extends string> =
  `${Capitalize<Name>}QueryParams`;

/**
 * The options of a route's query params. A route owns the keys it declares, so
 * the other keys of the URL stay: `queryParamsHandling: ''`, which replaces the
 * whole query string, belongs to a `queryParams` outside any route.
 */
export type RouteQueryParamsOptions = Omit<
  QueryParamsNavigationOptions,
  'queryParamsHandling'
> & {
  queryParamsHandling?: 'merge' | 'preserve';
};

/** What a definition keeps for the route that declares it (type-only parts are optional). */
export interface RouteQueryParamsInternals<
  Keys extends string = string,
  Output = unknown,
  Yielded = never,
> {
  readonly name: string;
  /** Type-only: the keys of the `state` it declares. */
  readonly keys?: Keys;
  /** Type-only: what the page reads. */
  readonly output?: Output;
  /** Type-only: what its insertion `yield*`s. */
  readonly yielded?: Yielded;
  readonly service: RouteParamService<string, unknown>;
  /** Runs the `queryParams` primitive, in the injector of the route. */
  readonly create: () => Generator<unknown, unknown, unknown>;
}

/**
 * What `routeQueryParams(name, config, insertion?)` returns. List it in the
 * `queryParams` array of the route that owns those keys, then read it where the
 * page needs it with `yield* contactsQueryParams()`: the route provides the
 * state it creates for its own URL.
 */
export interface RouteQueryParamsDefinition<
  ServiceName extends string = string,
  Keys extends string = string,
  Output = unknown,
  Yielded = never,
> extends CraftRouteYieldHelper<ServiceName, Output> {
  readonly [ROUTE_QUERY_PARAMS_DEFINITION]: RouteQueryParamsInternals<
    Keys,
    Output,
    Yielded
  >;
}

export type AnyRouteQueryParamsDefinition = RouteQueryParamsDefinition<
  string,
  string,
  unknown,
  unknown
>;

type DefinitionOf<Name extends string, Gen, Keys extends string> =
  Gen extends Generator<infer Yielded, infer Output, infer _Next>
    ? RouteQueryParamsDefinition<
        RouteQueryParamsServiceName<Name>,
        Keys,
        Output,
        Yielded
      >
    : never;

/**
 * Declares the query params of one route. Same signature as `queryParams`,
 * which stays for a URL state that belongs to no route; here the route is the
 * owner: it creates the state for its own URL, types `navigate({ to,
 * queryParams })` with its keys, and a page reads it with
 * `yield* definition()`.
 *
 * ```ts
 * export const contactsQueryParams = routeQueryParams('contacts', {
 *   state: { page: { fallbackValue: 1, codec: pageCodec } },
 * });
 *
 * craftRoute('contacts', { …, queryParams: [contactsQueryParams] });
 * const address = yield* contactsQueryParams(); // in a service of the page
 * ```
 */
export function routeQueryParams<
  const Name extends string,
  QueryParamsType extends Record<string, AnyQueryParamsConfig>,
  QueryParamsState = Prettify<QueryParamsToState<QueryParamsType>>,
>(
  name: Name,
  config: { state: QueryParamsType } & RouteQueryParamsOptions,
): DefinitionOf<
  Name,
  NamedCraftPrimitiveGen<
    Name,
    QueryParamsOutput<QueryParamsType, {}, QueryParamsState>
  >,
  Extract<keyof QueryParamsType, string>
>;
export function routeQueryParams<
  const Name extends string,
  QueryParamsType extends Record<string, AnyQueryParamsConfig>,
  Insertion1Yielded = never,
  QueryParamsState = Prettify<QueryParamsToState<QueryParamsType>>,
>(
  name: Name,
  config: { state: QueryParamsType } & RouteQueryParamsOptions,
  insertion1: InsertionsQueryParamsFactory<
    NoInfer<QueryParamsType>,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  >,
): DefinitionOf<
  Name,
  NamedCraftPrimitiveGen<
    Name,
    QueryParamsOutput<
      QueryParamsType,
      InsertionOutputs<Insertion1Yielded>,
      QueryParamsState,
      QueryParamsTrackedDependencies<
        QueryParamsType,
        Insertion1Yielded,
        InsertionOutputs<Insertion1Yielded>
      >
    >
  >,
  Extract<keyof QueryParamsType, string>
>;
export function routeQueryParams(
  name: string,
  config: { state: object; queryParamsHandling?: string },
  ...insertions: unknown[]
): unknown {
  if (config.queryParamsHandling === '') {
    throw new Error(
      `routeQueryParams("${name}"): queryParamsHandling "" replaces the whole query string, which a route's other query params would lose. Use a queryParams outside a route for it.`,
    );
  }
  const serviceName = `${capitalizeName(name)}QueryParams`;
  const service = createRouteParamService<string, unknown>(serviceName);
  const definition = () => service.read();
  const internals: RouteQueryParamsInternals<string, unknown, unknown> = {
    name,
    service,
    create: () =>
      (queryParams as (...args: unknown[]) => Generator)(
        name,
        config,
        ...insertions,
      ),
  };
  return Object.defineProperty(definition, ROUTE_QUERY_PARAMS_DEFINITION, {
    value: internals,
  });
}

export function ɵisRouteQueryParamsDefinition(
  value: unknown,
): value is AnyRouteQueryParamsDefinition {
  return typeof value === 'function' && ROUTE_QUERY_PARAMS_DEFINITION in value;
}

export function ɵrouteQueryParamsInternals(
  definition: AnyRouteQueryParamsDefinition,
): RouteQueryParamsInternals<string, unknown, unknown> {
  return definition[ROUTE_QUERY_PARAMS_DEFINITION];
}
