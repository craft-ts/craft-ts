import { ɵcraftValueService } from './craft-service';
import type { CraftRouteYieldHelper } from './craft-routes';

/**
 * The route-scoped service behind a `pathParams` or `routeQueryParams`
 * definition: the definition is read with `yield* definition()`, and the route
 * that declares it provides the value it creates for that route.
 */
export interface RouteParamService<Name extends string, Output> {
  /** The generator a page yields: the value the route provided. */
  read: CraftRouteYieldHelper<Name, Output>;
  /** The provider a route adds to its injector, resolving `resolve` lazily. */
  provide(resolve: () => unknown): unknown;
}

export function createRouteParamService<Name extends string, Output>(
  serviceName: Name,
): RouteParamService<Name, Output> {
  const api: object = ɵcraftValueService(
    { name: serviceName, providedIn: 'toProvide' },
    (inputs: { $provided: { resolve: () => unknown } }) =>
      inputs.$provided.resolve(),
  );
  // The helpers the service API generates under its name.
  const read: CraftRouteYieldHelper<Name, Output> = Reflect.get(
    api,
    serviceName,
  );
  const provide: (provided: { resolve: () => unknown }) => unknown =
    Reflect.get(api, `provide${serviceName}`);
  return { read, provide: (resolve) => provide({ resolve }) };
}

export function capitalizeName<Name extends string>(
  name: Name,
): Capitalize<Name> {
  return (name.charAt(0).toUpperCase() + name.slice(1)) as Capitalize<Name>;
}
