import {
  inject,
  CraftInjector,
  isSignal,
  runInCraftContext,
  signal,
  type Signal,
  type WritableSignal,
} from './host/craft-compat';
import {
  firstValueFrom,
  isObservableLike,
  signalChanges,
  type Subscribable,
  type SubscribableValue,
} from './stream-kernel';
import type {
  CraftRouteSnapshot,
  Data,
  CraftGuardResult,
  CraftPartialRouteSnapshot,
  CraftRouteConfig,
  CraftRouterState,
  CraftUrlSegment,
} from './host/craft-router-model';
import type {
  CRAFT_COMPONENT_DEPS,
  ComponentExceptionsCarrier,
  ComponentDepsOf,
  ExtractDeps,
} from './branded-component/branded-component';
import {
  craftException,
  isCraftException,
  type AnyCraftException,
} from './craft-exception';
import {
  GUARD_AWAIT_REQUEST_MARKER,
  isGenerator,
  runCraftGenerator,
} from './craft-generator-runtime';
import type { CraftRouteExceptionHandlerMap } from './craft-guard-runtime';
import type { CraftHttpRequest } from './craft-http-client';
import {
  CRAFT_ROUTE_META,
  type CraftRouteMeta,
  type CraftSearchMiddleware,
  type CraftRouteStepFactory,
} from './craft-route-meta';
import { craftUntilSettled, type ResourceLike } from './craft-until-settled';
import { ɵinjectCraftViewTransition } from './craft-view-transition';
import type { ViewTransitionPayloadDef } from './craft-view-transition';
import type {
  CraftExceptionComponentInput,
  CraftPendingComponentInput,
  CraftExceptionHandler,
  RouteExceptionUnion,
} from './craft-route-exceptions';
import { getServiceMetaData, ɵcraftValueService } from './craft-service';
import type {
  SERVICE_HELPER_DEPENDENCIES,
  BrandedServiceProvider,
  ProvidedServiceNames,
  NamedBrandedServiceProvider,
  CraftServiceApi,
  GetServiceDependencies,
  ServiceDependencyMapFromYielded,
  ServiceTrackingMetadata,
  ServiceYieldRequest,
} from './craft-service';
import {
  CRAFT_SERVICE_PROVIDER_BRAND,
  type MergeObjectUnion,
  type Simplify,
} from './craft-service.shared';
import { provideHostName } from './host-tag';
import {
  loadRouteWithRetry,
  type CraftRouteLazyLoadHelpers,
} from './craft-route-load-error';
import type {
  CraftCompiledRoute,
  CraftMatch,
} from './host/craft-router-runtime';
import { ɵinjectCraftMatch, type CraftUrlTree } from './craft-router-tokens';
import { craftComputed } from './host/craft-signal';
import { CraftNotSettled } from './craft-settled';
import { provideCraftSsrPolicy, type CraftSsrPolicy } from './craft-ssr';
import {
  ɵcreatePathParamsPrimitive,
  ɵisPathParamsDefinition,
  type AnyPathParamsDefinition,
  type PathParamsDefinition,
  type PathParamsRefOf,
} from './path-params';

/** What a route's guard data sink holds before its guards have produced anything. */
const GUARD_DATA_NOT_PRODUCED = Symbol('craft-guard-data-not-produced');

type MaybeAsync<T> = T | Promise<T> | Subscribable<T>;

type CraftHostRouteBase = Omit<
  CraftRouteConfig,
  | 'canActivate'
  | 'canMatch'
  | 'children'
  | 'component'
  | 'data'
  | 'loadChildren'
  | 'loadComponent'
  | 'path'
  | 'providers'
  | 'redirectTo'
  // Craft's `resolve` is a generator factory (see `CraftRouteUxFields`), not
  // a host resolver map. Left in, the two intersect into
  // `Record<string, unknown> & CraftRouteResolve`, which no resolve factory
  // satisfies — and the whole route then stops being a route definition.
  | 'resolve'
>;
type CraftHostRouteProviders = NonNullable<CraftRouteConfig['providers']>;
type CraftHostRouteComponent = NonNullable<CraftRouteConfig['component']>;
type CraftHostLoadComponent = NonNullable<CraftRouteConfig['loadComponent']>;
type CraftLoadComponent = (
  helpers: CraftRouteLazyLoadHelpers,
) => ReturnType<CraftHostLoadComponent>;
type ComponentDepsMap<RouteDefinition> =
  typeof CRAFT_COMPONENT_DEPS extends keyof RouteDefinition
    ? ComponentDepsOf<RouteDefinition>
    : RouteDefinition extends { component: infer Component }
      ? typeof CRAFT_COMPONENT_DEPS extends keyof Component
        ? ComponentDepsOf<Component>
        : {}
      : {};
type DepsMap<ComponentDeps> = ComponentDeps extends {
  deps: infer Deps extends object;
}
  ? Deps
  : {};
type PropertiesDepsMap<ComponentDeps> = ComponentDeps extends {
  propertiesDeps: infer PropertiesDeps extends object;
}
  ? PropertiesDeps
  : {};
type ProvidedMap<ComponentDeps> = ComponentDeps extends {
  provided: infer Provided extends object;
}
  ? Provided
  : {};
type MissingProviderMap<ComponentDeps> = ComponentDeps extends {
  missingProvider: infer MissingProvider extends object;
}
  ? MissingProvider
  : {};

type PublicPropertiesMap<ComponentDeps> = ComponentDeps extends {
  publicProperties: infer PublicProperties extends object;
}
  ? PublicProperties
  : {};
// The value a component input reads. A `craftComponent` input is a yieldable
// reader (`InputValue<T>`, a function returning a generator that returns `T`),
// a signal-style input is a plain getter: both read as `T`. Without the
// generator case no route param or data entry could ever match a
// `craftComponent` input, and every such input was reported as unprovided.
type PublicPropertyValue<Property> = Property extends (
  ...args: any[]
) => infer Value
  ? [Value] extends [Generator<any, infer Result, any>]
    ? Result
    : Value
  : Property;

type RemoveOptionalMarker<Value extends string> = Value extends `${infer Name}?`
  ? Name
  : Value;

type SegmentParamName<Segment extends string> =
  Segment extends `:${infer Param}` ? RemoveOptionalMarker<Param> : never;

type PathParamNames<Path extends string> =
  Path extends `${infer Segment}/${infer Rest}`
    ? SegmentParamName<Segment> | PathParamNames<Rest>
    : SegmentParamName<Path>;

type OptionalPathParamName<Segment extends string> =
  Segment extends `:${infer Name}?` ? Name : never;
type OptionalPathParamNames<Path extends string> =
  Path extends `${infer Segment}/${infer Rest}`
    ? OptionalPathParamName<Segment> | OptionalPathParamNames<Rest>
    : OptionalPathParamName<Path>;
type RequiredPathParamNames<Path extends string> = Exclude<
  PathParamNames<Path>,
  OptionalPathParamNames<Path>
>;

type RouteParamMap<Path extends string> = Simplify<{
  [Key in PathParamNames<Path>]: string;
}>;

type PascalWord<Value extends string> =
  Value extends Uppercase<Value>
    ? Capitalize<Lowercase<Value>>
    : Capitalize<Value>;
type PascalCaseToken<Value extends string> =
  Value extends `${infer Head}-${infer Tail}`
    ? `${PascalWord<Head>}${PascalCaseToken<Tail>}`
    : Value extends `${infer Head}_${infer Tail}`
      ? `${PascalWord<Head>}${PascalCaseToken<Tail>}`
      : PascalWord<Value>;

type SegmentServiceName<Segment extends string> = Segment extends ''
  ? ''
  : Segment extends '**'
    ? 'Wildcard'
    : Segment extends `:${infer Param}`
      ? PascalCaseToken<RemoveOptionalMarker<Param>>
      : PascalCaseToken<Segment>;

type PathServiceName<Path extends string> =
  Path extends `${infer Segment}/${infer Rest}`
    ? `${SegmentServiceName<Segment>}${PathServiceName<Rest>}`
    : SegmentServiceName<Path>;

type RouteBaseServiceName<Path extends string> =
  PathServiceName<Path> extends '' ? 'Root' : PathServiceName<Path>;

type ParamServiceName<ParamName extends string> = PascalCaseToken<ParamName>;
type RouteCollectionServiceName<Name extends string> = PascalCaseToken<Name>;
type RouteParamServiceName<
  Name extends string,
  ParamName extends string,
> = `${RouteCollectionServiceName<Name>}${ParamServiceName<ParamName>}Params`;
type RouteCollectionDataServiceName<
  Name extends string,
  Path extends string,
> = `${RouteCollectionServiceName<Name>}${RouteDataServiceName<Path>}`;
type RouteQueryParamsServiceName<Path extends string> =
  `${RouteBaseServiceName<Path>}QueryParams`;
type RoutePathParamsServiceName<
  Path extends string,
  ParamName extends string,
> = `${RouteBaseServiceName<Path>}${ParamServiceName<ParamName>}PathParams`;
type RouteCollectionQueryParamsServiceName<
  Name extends string,
  Path extends string,
> = `${RouteCollectionServiceName<Name>}${RouteQueryParamsServiceName<Path>}`;
type RouteGuardedDataServiceName<Path extends string> =
  `${RouteBaseServiceName<Path>}GuardedData`;
type RouteCollectionGuardedDataServiceName<
  Name extends string,
  Path extends string,
> = `${RouteCollectionServiceName<Name>}${RouteGuardedDataServiceName<Path>}`;
type RouteResolvedDataServiceName<Path extends string> =
  `${RouteBaseServiceName<Path>}ResolvedData`;
type RouteCollectionResolvedDataServiceName<
  Name extends string,
  Path extends string,
> = `${RouteCollectionServiceName<Name>}${RouteResolvedDataServiceName<Path>}`;
type RouteResolvedDataInjectHelperName<
  Name extends string,
  Path extends string,
> = InjectHelperName<RouteCollectionResolvedDataServiceName<Name, Path>>;
type ExceptionCodeOf<RouteDefinition> = RouteDefinition extends {
  handleExceptions: infer Handlers;
}
  ? Extract<keyof Handlers, string>
  : never;
type RouteExceptionServiceName<
  Path extends string,
  Code extends string,
> = `${RouteBaseServiceName<Path>}${PascalCaseToken<Code>}Exception`;
type RouteCollectionExceptionServiceName<
  Name extends string,
  Path extends string,
  Code extends string,
> = `${RouteCollectionServiceName<Name>}${RouteExceptionServiceName<Path, Code>}`;
type RouteExceptionInjectHelperName<
  Name extends string,
  Path extends string,
  Code extends string,
> = InjectHelperName<RouteCollectionExceptionServiceName<Name, Path, Code>>;
type RouteCollectionExportName<Name extends string> = Uncapitalize<
  RouteCollectionServiceName<Name>
>;
type RoutesExportKey<Name extends string> =
  `${RouteCollectionExportName<Name>}Routes`;
type RouteQueryParamsHelperName<
  Name extends string,
  Path extends string,
> = RouteCollectionQueryParamsServiceName<Name, Path>;
type RouteCollectionPathParamsServiceName<
  Name extends string,
  Path extends string,
  ParamName extends string,
> = `${RouteCollectionServiceName<Name>}${RoutePathParamsServiceName<Path, ParamName>}`;
type RouteViewTransitionServiceName<Path extends string> =
  `${RouteBaseServiceName<Path>}ViewTransition`;
type RouteCollectionViewTransitionServiceName<
  Name extends string,
  Path extends string,
> = `${RouteCollectionServiceName<Name>}${RouteViewTransitionServiceName<Path>}`;
type RouteViewTransitionInjectHelperName<
  Name extends string,
  Path extends string,
> = InjectHelperName<RouteCollectionViewTransitionServiceName<Name, Path>>;

type InjectHelperName<Name extends string> = `inject${Capitalize<Name>}`;
type ProvideHelperName<Name extends string> = `provide${Capitalize<Name>}`;

type ResolveGeneratorResult<Result> =
  Result extends Generator<any, infer Output, unknown> ? Output : Result;

type RouteQueryParamsFactory<Output = unknown, Yielded = never> = () =>
  | Output
  | Generator<Yielded, Output, unknown>;

type RouteRedirectToResult = string | CraftUrlTree;

// A `redirectTo` that can be a plain string, a synchronous/async function (a
// plain redirect function), or a generator factory that `yield*`s
// craftService dependencies before returning the redirect target. The generator
// form is what makes the redirect's service usage trackable for type-safe DI.
type RouteRedirectToFactory<Yielded = never> = (
  redirectData: CraftPartialRouteSnapshot,
) =>
  | MaybeAsync<RouteRedirectToResult>
  | Generator<Yielded, RouteRedirectToResult, unknown>;

type RouteParamsProvider<Path extends string> = (
  params: Signal<RouteParamMap<Path>>,
) => Partial<Record<PathParamNames<Path>, unknown>>;

type ParamsProviderOutput<RouteDefinition> = RouteDefinition extends {
  paramsProvider: (...args: any[]) => infer Output extends object;
}
  ? Output
  : {};

type ParamOutputForRoute<RouteDefinition, ParamName extends string> =
  ParamName extends PathParamNames<RoutePath<RouteDefinition>>
    ? ParamName extends keyof ParamsProviderOutput<RouteDefinition>
      ? ParamsProviderOutput<RouteDefinition>[ParamName]
      : Signal<RouteParamMap<RoutePath<RouteDefinition>>[ParamName]>
    : never;

type ParamOutputForRoutes<
  Routes extends readonly AnyCraftRouteHelperDefinition[],
  ParamName extends string,
> = Routes[number] extends infer RouteDefinition
  ? ParamOutputForRoute<RouteDefinition, ParamName>
  : never;

type RouteDataServiceName<Path extends string> =
  `${RouteBaseServiceName<Path>}Data`;

type RouteDataOutput<RouteDefinition> = RouteDefinition extends {
  data: infer RouteData extends Data;
}
  ? Signal<RouteData>
  : never;

type RouteQueryParamsOutput<RouteDefinition> = RouteDefinition extends {
  queryParams: (...args: any[]) => infer Result;
}
  ? ResolveGeneratorResult<Result>
  : never;

type UnwrapCanActivateReturn<T> =
  T extends Generator<any, infer Output, any>
    ? UnwrapCanActivateReturn<Output>
    : T extends Promise<infer Inner>
      ? UnwrapCanActivateReturn<Inner>
      : T extends Signal<infer Inner>
        ? UnwrapCanActivateReturn<Inner>
        : T extends Subscribable<unknown>
          ? UnwrapCanActivateReturn<SubscribableValue<T>>
          : T;

type ExtractCanActivateGuardData<Guard> = Guard extends (
  ...args: any[]
) => infer Result
  ? Exclude<
      UnwrapCanActivateReturn<Result>,
      CraftGuardResult | AnyCraftException | undefined | null
    >
  : never;

type RouteGuardedDataOutput<RouteDefinition> = RouteDefinition extends {
  canActivate?: infer Guard;
}
  ? [Guard] extends [undefined]
    ? never
    : [ExtractCanActivateGuardData<Guard>] extends [never]
      ? never
      : Signal<ExtractCanActivateGuardData<Guard>>
  : never;

// The resolved data a route's `resolve` step produces (its success value with
// guard-results and exceptions stripped), mirroring `ExtractCanActivateGuardData`.
type ExtractResolveData<Resolve> = Resolve extends (
  ...args: any[]
) => infer Result
  ? Exclude<
      UnwrapCanActivateReturn<Result>,
      CraftGuardResult | AnyCraftException | undefined | null
    >
  : never;

type RouteResolvedDataOutput<RouteDefinition> = RouteDefinition extends {
  resolve?: infer Resolve;
}
  ? [Resolve] extends [undefined]
    ? never
    : [ExtractResolveData<Resolve>] extends [never]
      ? never
      : Signal<ExtractResolveData<Resolve>>
  : never;

type RouteExceptionOutput<RouteDefinition, Code extends string> = Signal<
  Extract<
    Extract<RouteExceptionUnion<RouteDefinition>, AnyCraftException>,
    { _tag: Code }
  >
>;

type RouteQueryParamsStateConfig<RouteDefinition> =
  RouteQueryParamsOutput<RouteDefinition> extends {
    _config: {
      state: infer QueryParamsStateConfig extends object;
    };
  }
    ? QueryParamsStateConfig
    : RouteQueryParamsOutput<RouteDefinition> extends {
          _config: infer QueryParamsStateConfig extends object;
        }
      ? QueryParamsStateConfig
      : {};

type RouteQueryParamsMetaData<RouteDefinition> = Simplify<{
  [Key in Extract<
    keyof RouteQueryParamsStateConfig<RouteDefinition>,
    string
  >]: string;
}>;

type RouteQueryParamsMetaDataField<RouteDefinition> = RouteDefinition extends {
  queryParams: RouteQueryParamsFactory;
}
  ? {
      queryParams: RouteQueryParamsMetaData<RouteDefinition>;
    }
  : {};

// The output of the generated `injectXxxViewTransition()` helper: the declared
// payload narrowed to `T | null` (the `null` = explicit opt-out the nav carries).
// Single inline conditional — kept cheap, the path registry is depth-sensitive.
type RouteViewTransitionOutput<RouteDefinition> = RouteDefinition extends {
  withLoaderViewTransitionImage: ViewTransitionPayloadDef<infer T>;
}
  ? Signal<T | null>
  : never;

// Surfaced into the slim path registry (`META_PATHS`) so the navigation helpers
// can make `viewTransition` a REQUIRED field on links/navigations to a route
// that opted in via `viewTransitionPayload<T>()`. The registry stores the marker
// AS-IS — a cheap pass-through, no narrowing: the app's `app.routes` registry is
// at TypeScript's instantiation-depth ceiling, so this per-route entry must stay
// minimal. craft-router's `ViewTransitionInputForPath` unwraps the marker to the
// declared `T | null` lazily at each navigation call site, instead of for the
// whole registered collection up front.
type RouteViewTransitionMetaDataField<RouteDefinition> =
  RouteDefinition extends {
    withLoaderViewTransitionImage: infer ViewTransition extends object;
  }
    ? { viewTransition: ViewTransition }
    : {};

type RouteDataPublicPropertyNames<RouteDefinition> = RouteDefinition extends {
  data: infer RouteData extends Data;
}
  ? Extract<keyof RouteData, string>
  : never;

type RouteParamPublicPropertyValues<Path extends string> = Simplify<{
  [Key in PathParamNames<Path>]: string;
}>;

type RoutePath<RouteDefinition> = RouteDefinition extends {
  path: infer Path extends string;
}
  ? Path
  : never;

type JoinRoutePaths<
  ParentPath extends string,
  ChildPath extends string,
> = ParentPath extends ''
  ? ChildPath
  : ChildPath extends ''
    ? ParentPath
    : `${ParentPath}/${ChildPath}`;

type MergeRoutePublicPropertyValues<
  ParentPublicProperties extends object,
  CurrentPublicProperties extends object,
> = Simplify<
  Omit<ParentPublicProperties, keyof CurrentPublicProperties> &
    CurrentPublicProperties
>;

type MergeRouteMissingProviderValues<
  ParentMissingProviders extends object,
  CurrentMissingProviders extends object,
> = Simplify<
  Omit<ParentMissingProviders, keyof CurrentMissingProviders> &
    CurrentMissingProviders
>;

type MergeRouteHttpDepValues<
  ParentHttpDeps extends object,
  CurrentHttpDeps extends object,
> = Simplify<Omit<ParentHttpDeps, keyof CurrentHttpDeps> & CurrentHttpDeps>;

type AnyTrackedCraftHttpRequest = CraftHttpRequest<
  string,
  string,
  unknown,
  unknown,
  unknown,
  any
>;

type HttpRequestKey<Request> = Request extends {
  method: infer Method extends string;
  url: infer Url extends string;
}
  ? `${Method} ${Url}`
  : never;

type HttpRequestsFromDerivedProperties<Properties> = Properties extends object
  ? {
      [Key in Extract<
        keyof Properties,
        string
      >]: Properties[Key] extends AnyTrackedCraftHttpRequest
        ? Properties[Key]
        : never;
    }[Extract<keyof Properties, string>]
  : never;

type HttpRequestsFromDependencyValue<Value> = Value extends {
  providedIn: unknown;
  dependencies: infer Dependencies extends object;
}
  ?
      | HttpRequestsFromDerivedProperties<
          Value extends {
            derivedPropertiesUsed: infer Used extends object;
          }
            ? Used
            : {}
        >
      | HttpRequestsFromDerivedProperties<
          Value extends {
            derivedPropertiesExposed: infer Exposed extends object;
          }
            ? Exposed
            : {}
        >
      | HttpRequestsFromDepsMap<Dependencies>
  : Value extends { deps: object } | { propertiesDeps: object }
    ? HttpRequestsFromComponentDeps<Value>
    : never;

type HttpRequestsFromDepsMap<Deps extends object> = {
  [Key in Extract<keyof Deps, string>]: HttpRequestsFromDependencyValue<
    Deps[Key]
  >;
}[Extract<keyof Deps, string>];

type HttpRequestsFromPropertiesDepsMap<PropertiesDeps extends object> = {
  [Key in Extract<
    keyof PropertiesDeps,
    string
  >]: PropertiesDeps[Key] extends object
    ? HttpRequestsFromDepsMap<PropertiesDeps[Key]>
    : never;
}[Extract<keyof PropertiesDeps, string>];

type HttpRequestsFromComponentDeps<ComponentDeps> =
  | HttpRequestsFromDepsMap<DepsMap<ComponentDeps>>
  | HttpRequestsFromPropertiesDepsMap<PropertiesDepsMap<ComponentDeps>>;

type HttpDepsMapFromRequests<Requests> = [Requests] extends [never]
  ? {}
  : Simplify<
      MergeObjectUnion<
        Requests extends AnyTrackedCraftHttpRequest
          ? {
              [Key in HttpRequestKey<Requests>]: Requests;
            }
          : never
      >
    >;

type RouteProvidedPublicPropertyValues<RouteDefinition> = Simplify<
  RouteParamPublicPropertyValues<RoutePath<RouteDefinition>> &
    (RouteDefinition extends { data: infer RouteData extends Data }
      ? RouteData
      : {})
>;

type RouteProvidedPublicPropertyValuesWithInherited<
  RouteDefinition,
  InheritedPublicProperties extends object,
> = MergeRoutePublicPropertyValues<
  InheritedPublicProperties,
  RouteProvidedPublicPropertyValues<RouteDefinition>
>;

type RouteSatisfiedPublicPropertyNames<
  RouteDefinition,
  InheritedPublicProperties extends object = {},
> = {
  [Key in Extract<
    keyof PublicPropertiesMap<ComponentDepsMap<RouteDefinition>>,
    string
  >]: Key extends keyof RouteProvidedPublicPropertyValuesWithInherited<
    RouteDefinition,
    InheritedPublicProperties
  >
    ? RouteProvidedPublicPropertyValuesWithInherited<
        RouteDefinition,
        InheritedPublicProperties
      >[Key] extends PublicPropertyValue<
        PublicPropertiesMap<ComponentDepsMap<RouteDefinition>>[Key]
      >
      ? Key
      : never
    : never;
}[Extract<
  keyof PublicPropertiesMap<ComponentDepsMap<RouteDefinition>>,
  string
>];

type UnmatchedRoutePublicProperties<
  RouteDefinition,
  InheritedPublicProperties extends object = {},
> = Simplify<
  Omit<
    PublicPropertiesMap<ComponentDepsMap<RouteDefinition>>,
    RouteSatisfiedPublicPropertyNames<
      RouteDefinition,
      InheritedPublicProperties
    >
  >
>;

type RemainingRoutePublicProperties<
  RouteDefinition,
  InheritedPublicProperties extends object = {},
> = UnmatchedRoutePublicProperties<RouteDefinition, InheritedPublicProperties>;

type RoutePublicPropertyErrorMessage<InputName extends string> =
  `The input ${InputName} is not matching any route param or data property`;

type MapRoutePublicPropertiesToErrors<
  RouteDefinition,
  InheritedPublicProperties extends object = {},
> = [
  keyof UnmatchedRoutePublicProperties<
    RouteDefinition,
    InheritedPublicProperties
  >,
] extends [never]
  ? {}
  : {
      [Path in RoutePath<RouteDefinition>]: {
        [InputName in Extract<
          keyof UnmatchedRoutePublicProperties<
            RouteDefinition,
            InheritedPublicProperties
          >,
          string
        >]: RoutePublicPropertyErrorMessage<InputName>;
      };
    };

// Resolves the providers array for both the plain-array form and the callback
// form `(helpers) => Providers[]`.
type RouteProvidersArray<Providers> = Providers extends readonly unknown[]
  ? Providers
  : Providers extends (...args: any[]) => infer Result
    ? Result
    : never;

// Only the names a provider proves count (see `ProvidedServiceNames`): an
// unbranded provider, or one whose name widened to `string`, takes nothing off
// the providers a route is still missing.
type RouteProvidedServiceNames<Providers> = ProvidedServiceNames<
  RouteProvidersArray<Providers>
>;

// The services yielded inside callback-form providers (read off each branded
// provider's tracked `Yielded`), surfaced as a dependency map for the cascade.
type RouteProvidersYielded<Providers> =
  RouteProvidersArray<Providers> extends readonly (infer Entry)[]
    ? typeof CRAFT_SERVICE_PROVIDER_BRAND extends keyof Entry
      ? Entry extends BrandedServiceProvider<any, any, any, infer Yielded>
        ? Yielded
        : never
      : never
    : never;

type RouteProvidersDepsMap<RouteDefinition> = RouteDefinition extends {
  providersFn: infer Providers;
}
  ? ServiceDependencyMapFromYielded<RouteProvidersYielded<Providers>>
  : {};

type RouteParamServiceNames<Name extends string, Path extends string> =
  PathParamNames<Path> extends infer ParamName extends string
    ? RouteParamServiceName<Name, ParamName>
    : never;

type RouteAutoProvidedServiceNames<
  RouteDefinition,
  RouteCollectionName extends string,
> =
  | RouteParamServiceNames<RouteCollectionName, RoutePath<RouteDefinition>>
  | (RouteDefinition extends { data: Data }
      ? RouteCollectionDataServiceName<
          RouteCollectionName,
          RoutePath<RouteDefinition>
        >
      : never)
  | (RouteDefinition extends { queryParams: RouteQueryParamsFactory }
      ? RouteCollectionQueryParamsServiceName<
          RouteCollectionName,
          RoutePath<RouteDefinition>
        >
      : never)
  | (keyof RoutePathParamsDefinitions<RouteDefinition> extends infer ParamName extends
      string
      ? RouteCollectionPathParamsServiceName<
          RouteCollectionName,
          RoutePath<RouteDefinition>,
          ParamName
        >
      : never)
  | ([RouteGuardedDataOutput<RouteDefinition>] extends [never]
      ? never
      : RouteCollectionGuardedDataServiceName<
          RouteCollectionName,
          RoutePath<RouteDefinition>
        >)
  | (RouteDefinition extends { resolve: CraftRouteResolve }
      ? RouteCollectionResolvedDataServiceName<
          RouteCollectionName,
          RoutePath<RouteDefinition>
        >
      : never)
  | (ExceptionCodeOf<RouteDefinition> extends infer Code extends string
      ? RouteCollectionExceptionServiceName<
          RouteCollectionName,
          RoutePath<RouteDefinition>,
          Code
        >
      : never);

type StripRouteProvidedDependency<
  Dependency,
  ProvidedNames extends string,
> = Dependency extends {
  dependencies: infer Dependencies extends object;
}
  ? Simplify<
      Omit<Dependency, 'dependencies'> & {
        dependencies: StripRouteProvidedDepsMap<Dependencies, ProvidedNames>;
      }
    >
  : Dependency;

type StripRouteProvidedDepsMap<
  Deps extends object,
  ProvidedNames extends string,
> = Simplify<
  Omit<
    {
      [Name in Extract<keyof Deps, string>]: StripRouteProvidedDependency<
        Deps[Name],
        ProvidedNames
      >;
    },
    ProvidedNames
  >
>;

type CraftRouteCanActivateResult =
  | CraftGuardResult
  | object
  | Promise<CraftGuardResult | object>
  | Subscribable<CraftGuardResult | object | undefined>
  | Signal<CraftGuardResult | object | undefined>;

type CraftRouteCanActivateGuard = (
  route: CraftRouteSnapshot,
  state: CraftRouterState,
) =>
  | CraftRouteCanActivateResult
  | Generator<unknown, CraftRouteCanActivateResult, unknown>;

type CraftRouteCanMatchGuard = (
  route: CraftRouteConfig,
  segments: CraftUrlSegment[],
  currentSnapshot?: CraftPartialRouteSnapshot,
) => CraftGuardResult | Generator<unknown, CraftGuardResult, unknown>;

type GuardOf<
  RouteDefinition,
  GuardName extends 'canActivate' | 'canMatch',
> = RouteDefinition extends {
  [Key in GuardName]?: infer Guard;
}
  ? Guard
  : never;

type GuardReturn<Guard> = Guard extends (...args: any[]) => infer Result
  ? Result
  : never;

type IsGeneratorReturn<Result> = [Result] extends [never]
  ? false
  : [Result] extends [Generator<any, any, any>]
    ? true
    : false;

type HasGeneratorGuard<RouteDefinition> = true extends
  | IsGeneratorReturn<GuardReturn<GuardOf<RouteDefinition, 'canActivate'>>>
  | IsGeneratorReturn<GuardReturn<GuardOf<RouteDefinition, 'canMatch'>>>
  ? true
  : false;

type GuardServiceDependencies<Output, Yielded> = GetServiceDependencies<
  CraftServiceApi<
    'craftRouteGuard',
    'function',
    {},
    Output,
    ServiceTrackingMetadata<'craftRouteGuard', 'function', Output, Yielded>
  >['CraftRouteGuard']
>;

type GuardDependenciesFromReturn<Result> = [Result] extends [never]
  ? {}
  : [Result] extends [Generator<infer Yielded, infer Output, any>]
    ? GuardServiceDependencies<Output, Yielded> extends {
        dependencies: infer Dependencies extends object;
      }
      ? Dependencies
      : {}
    : {};

type RouteGuardDepsMap<RouteDefinition> = Simplify<
  MergeObjectUnion<
    | GuardDependenciesFromReturn<
        GuardReturn<GuardOf<RouteDefinition, 'canActivate'>>
      >
    | GuardDependenciesFromReturn<
        GuardReturn<GuardOf<RouteDefinition, 'canMatch'>>
      >
  >
>;

type ExceptionHandlerYielded<Handler> = Handler extends (
  ...args: any[]
) => Generator<infer Yielded, any, unknown>
  ? Yielded
  : never;

/** Service dependencies yielded by a route's concrete exception handlers. */
export type RouteExceptionHandlerDepsMap<RouteDefinition> =
  RouteDefinition extends { handleExceptions: infer Handlers extends object }
    ? ServiceDependencyMapFromYielded<
        {
          [Code in keyof Handlers]: ExceptionHandlerYielded<Handlers[Code]>;
        }[keyof Handlers]
      >
    : {};

type QueryParamsDependenciesFromOutput<Output> = Output extends object
  ? ExtractDeps<Output>
  : {};

type QueryParamsDependenciesFromReturn<Result> = [Result] extends [never]
  ? {}
  : Simplify<
      MergeObjectUnion<
        | QueryParamsDependenciesFromOutput<ResolveGeneratorResult<Result>>
        | (Result extends Generator<infer Yielded, any, unknown>
            ? ServiceDependencyMapFromYielded<Yielded>
            : {})
      >
    >;

// Services a route's `holdUntil` `yield*`s, read off the generator's yields (the
// returned query itself carries no dependency: it is already a service output).
type RouteHoldUntilDepsMap<RouteDefinition> = RouteDefinition extends {
  holdUntil: (...args: any[]) => Generator<infer Yielded, any, any>;
}
  ? ServiceDependencyMapFromYielded<Yielded>
  : {};

type RouteQueryParamsDepsMap<RouteDefinition> = RouteDefinition extends {
  queryParams: (...args: any[]) => infer Result;
}
  ? QueryParamsDependenciesFromReturn<Result>
  : {};

// Services a generator `redirectTo` depends on, read off the generator's yields.
// A non-generator `redirectTo` (plain string or plain `RedirectFunction`)
// contributes nothing.
type RedirectToDependenciesFromReturn<Result> = [Result] extends [never]
  ? {}
  : Result extends Generator<infer Yielded, any, unknown>
    ? ServiceDependencyMapFromYielded<Yielded>
    : {};

type RouteRedirectToDepsMap<RouteDefinition> = RouteDefinition extends {
  redirectTo: (...args: any[]) => infer Result;
}
  ? RedirectToDependenciesFromReturn<Result>
  : {};

type RouteDepsMap<RouteDefinition> = Simplify<
  MergeObjectUnion<
    | DepsMap<ComponentDepsMap<RouteDefinition>>
    | RouteGuardDepsMap<RouteDefinition>
    | RouteHoldUntilDepsMap<RouteDefinition>
    | RouteExceptionHandlerDepsMap<RouteDefinition>
    | RouteQueryParamsDepsMap<RouteDefinition>
    | RouteRedirectToDepsMap<RouteDefinition>
    | RouteProvidersDepsMap<RouteDefinition>
  >
>;

type RouteSelfProvidedServiceNames<
  RouteDefinition,
  RouteCollectionName extends string,
> =
  | RouteAutoProvidedServiceNames<RouteDefinition, RouteCollectionName>
  | RouteSelfProvidedBaseNames<RouteDefinition>
  | RouteProvidedServiceNames<
      RouteDefinition extends { providers: infer Providers } ? Providers : never
    >
  | RouteProvidedServiceNames<
      RouteDefinition extends { providersFn: infer Providers }
        ? Providers
        : never
    >;

type RouteResolvedDepsMap<
  RouteDefinition,
  RouteCollectionName extends string,
  InheritedServiceNames extends string = never,
> = Simplify<
  StripRouteProvidedDepsMap<
    RouteDepsMap<RouteDefinition>,
    | InheritedServiceNames
    | RouteSelfProvidedServiceNames<RouteDefinition, RouteCollectionName>
  >
>;

type RouteResolvedMissingProviderMap<
  RouteDefinition,
  RouteCollectionName extends string,
  InheritedServiceNames extends string = never,
> = Simplify<
  StripRouteProvidedDepsMap<
    MissingProviderMap<ComponentDepsMap<RouteDefinition>>,
    | InheritedServiceNames
    | RouteSelfProvidedServiceNames<RouteDefinition, RouteCollectionName>
  >
>;

type RouteHttpDepsMap<RouteDefinition> = HttpDepsMapFromRequests<
  | HttpRequestsFromComponentDeps<ComponentDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteGuardDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteHoldUntilDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteExceptionHandlerDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteQueryParamsDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteRedirectToDepsMap<RouteDefinition>>
>;

type HasRedirectToGenerator<RouteDefinition> = RouteDefinition extends {
  redirectTo: (...args: any[]) => infer Result;
}
  ? IsGeneratorReturn<Result>
  : false;

type ShouldExposeRouteDeps<RouteDefinition> =
  ComponentDepsMap<RouteDefinition> extends { deps: object }
    ? true
    : RouteDefinition extends { handleExceptions: object }
      ? true
      : RouteDefinition extends { holdUntil: CraftRouteHoldUntil }
        ? true
        : HasGeneratorGuard<RouteDefinition> extends true
          ? true
          : RouteDefinition extends { queryParams: RouteQueryParamsFactory }
            ? true
            : keyof RoutePathParamsDefinitions<RouteDefinition> extends never
              ? HasRedirectToGenerator<RouteDefinition> extends true
                ? true
                : false
              : true;

export type ResolveCraftRouteComponentDeps<RouteDefinition> = Simplify<
  Omit<
    ComponentDepsMap<RouteDefinition>,
    'deps' | 'propertiesDeps' | 'missingProvider' | 'publicProperties'
  > &
    (ShouldExposeRouteDeps<RouteDefinition> extends true
      ? {
          deps: RouteResolvedDepsMap<RouteDefinition, string>;
        }
      : {}) &
    ([keyof RouteHttpDepsMap<RouteDefinition>] extends [never]
      ? {}
      : {
          httpDeps: RouteHttpDepsMap<RouteDefinition>;
        }) &
    ([keyof RemainingRoutePublicProperties<RouteDefinition>] extends [never]
      ? {}
      : {
          publicProperties: RemainingRoutePublicProperties<RouteDefinition>;
        })
>;

// The set of missing providers reported for a route's META entry: the inherited
// (parent) context merged with the route's own (target component / guards /
// resolve), later winning on key clash.
type ResolveCraftRouteMetaDataMissingProvider<
  RouteDefinition,
  RouteCollectionName extends string,
  InheritedServiceNames extends string,
  InheritedMissingProviders extends object,
> = MergeRouteMissingProviderValues<
  InheritedMissingProviders,
  RouteResolvedMissingProviderMap<
    RouteDefinition,
    RouteCollectionName,
    InheritedServiceNames
  >
>;

type ResolveCraftRouteMetaDataComponentDeps<
  RouteDefinition,
  RouteCollectionName extends string,
  InheritedServiceNames extends string = never,
  InheritedPublicProperties extends object = {},
  InheritedMissingProviders extends object = {},
  InheritedHttpDeps extends object = {},
> = Simplify<
  Omit<
    ComponentDepsMap<RouteDefinition>,
    'deps' | 'propertiesDeps' | 'missingProvider' | 'publicProperties'
  > &
    (ShouldExposeRouteDeps<RouteDefinition> extends true
      ? {
          deps: RouteResolvedDepsMap<
            RouteDefinition,
            RouteCollectionName,
            InheritedServiceNames
          >;
        }
      : {}) &
    ([
      keyof ResolveCraftRouteMetaDataMissingProvider<
        RouteDefinition,
        RouteCollectionName,
        InheritedServiceNames,
        InheritedMissingProviders
      >,
    ] extends [never]
      ? {}
      : {
          missingProvider: ResolveCraftRouteMetaDataMissingProvider<
            RouteDefinition,
            RouteCollectionName,
            InheritedServiceNames,
            InheritedMissingProviders
          >;
        }) &
    ([
      keyof MergeRouteHttpDepValues<
        InheritedHttpDeps,
        RouteHttpDepsMap<RouteDefinition>
      >,
    ] extends [never]
      ? {}
      : {
          httpDeps: MergeRouteHttpDepValues<
            InheritedHttpDeps,
            RouteHttpDepsMap<RouteDefinition>
          >;
        }) &
    (ComponentDepsMap<RouteDefinition> extends { publicProperties: object }
      ? {
          publicProperties: RemainingRoutePublicProperties<
            RouteDefinition,
            InheritedPublicProperties
          >;
        }
      : {})
>;

type CraftRouteMetaDataEntry<
  RouteDefinition,
  RouteCollectionName extends string,
  ResolvedPath extends string = RoutePath<RouteDefinition>,
  InheritedServiceNames extends string = never,
  InheritedPublicProperties extends object = {},
  InheritedMissingProviders extends object = {},
  InheritedHttpDeps extends object = {},
> = Simplify<
  {
    path: ResolvedPath;
  } & RouteQueryParamsMetaDataField<RouteDefinition> &
    RoutePathParamsMetaDataField<RouteDefinition> &
    ResolveCraftRouteMetaDataComponentDeps<
      RouteDefinition,
      RouteCollectionName,
      InheritedServiceNames,
      InheritedPublicProperties,
      InheritedMissingProviders,
      InheritedHttpDeps
    >
>;

// The optional data step of a route (`craftResolve(...)`), shaped like a guard.
type CraftRouteResolve = (
  route: CraftRouteSnapshot,
  state: CraftRouterState,
) => Generator<unknown, unknown, unknown>;

/**
 * What a route's `holdUntil` names: one query, or a list of queries. Only a
 * resource (`query` / `mutation` / `asyncProcess` ref) is accepted — the route
 * waits for it to settle, it does not run a program or judge its value.
 */
type CraftRouteHoldUntilTarget = ResourceLike | readonly ResourceLike[];

// The hold of a route: shaped like a guard, but it *returns the query* instead
// of awaiting it. The `yield*` carries the DI requests (`yield* SlowReport()`),
// the returned query carries the exceptions (see `RouteExceptionUnion`).
type CraftRouteHoldUntil = (
  route: CraftRouteSnapshot,
  state: CraftRouterState,
) => Generator<unknown, CraftRouteHoldUntilTarget, unknown>;

declare const HOLD_UNTIL_MUST_RETURN_A_QUERY: unique symbol;

type HoldUntilReturnOf<Def> = Def extends {
  holdUntil: (...args: any[]) => Generator<any, infer Target, any>;
}
  ? Target
  : never;

/**
 * Compile-time check of a route definition's `holdUntil` / removed `resolve`
 * fields: `unknown` when fine, otherwise an object that names what to write.
 */
type RouteHoldUntilDefinitionCheck<Def> = 'holdUntil' extends keyof Def
  ? [HoldUntilReturnOf<Def>] extends [CraftRouteHoldUntilTarget]
    ? unknown
    : {
        readonly [HOLD_UNTIL_MUST_RETURN_A_QUERY]: '`holdUntil` must return a query (or a list of queries): `holdUntil: function* () { return (yield* MyService()).myQuery; }` — name the query, do not await it.';
      }
  : unknown;

// Loose runtime type for the merged `handleExceptions` map (the precise, exhaustive
// shape is enforced by `craftRoute()`'s 3-arg overload at the call site, and by
// `assertExhaustiveRouteExceptions` as a safety net for the 2-arg form).
type CraftRouteHandleExceptions = Record<string, CraftExceptionHandler<any>>;
// NOTE: `<any>` (not `<AnyCraftException>`) keeps a route whose handlers are typed
// for *specific* exceptions assignable to `AnyCraftRouteDefinition` (the handler
// param is contravariant), so `craftRoutes` still infers a precise `Routes`.

// Craft-only execution + UX fields shared by every route shape. They are stripped
// from the compiled Craft route (stashed under `CRAFT_ROUTE_META`) and consumed
// by the non-blocking `CraftRouterOutlet`.
type CraftRouteUxFields = {
  resolve?: CraftRouteResolve;
  /**
   * Holds the route's target back until a query is settled: returns the query
   * (or a list of queries) the target reads, and the outlet mounts the
   * component only once it has a value. A business exception of the query
   * flows into `handleExceptions`.
   */
  holdUntil?: CraftRouteHoldUntil;
  handleExceptions?: object;
  pendingComponent?: CraftPendingComponentInput;
  errorComponent?: CraftExceptionComponentInput;
  stayMs?: number;
  blankMs?: number;
  pendingMinMs?: number;
  reactiveGuards?: boolean;
  /**
   * By default a child route's `canActivate` / `resolve` start as soon as the
   * parent's guards have passed, in parallel with the parent's own `resolve`
   * (the cost of a nested route is the slowest resolve, not their sum). Set
   * `true` when this route's guards or resolve need what only exists once the
   * parent is displayed: its resolved data or its component-level providers.
   */
  resolveAfterParent?: boolean;
  /**
   * Search params carried over from the current URL to the links, `navigate`
   * and `createUrlTree` calls that target this route (and its children) when
   * they do not set them: a list of names, or `true` for all of them.
   */
  retainSearchParams?: CraftSearchMiddleware['retain'];
  /**
   * Search params removed from those URLs: a list of names, or `{ name: default }`
   * to drop a param only when it equals its default (`{ page: 1 }`).
   */
  stripSearchParams?: CraftSearchMiddleware['strip'];
  /**
   * Opt this route into the {@link CraftRouterOutletController}-driven view
   * transition by
   * declaring the shared-element payload shape via `viewTransitionPayload<T>()`.
   * It makes a typed `viewTransition: T | null` payload REQUIRED on every
   * `craftRouterLink` / `navigate` targeting this route (surfaced via the slim
   * path registry), exposes a generated `injectXxxViewTransition(): Signal<T |
   * null>` helper, and tells the outlet to skip the `'blank'` phase so a slow
   * chain still morphs the shared element through the pending skeleton.
   */
  withLoaderViewTransitionImage?: ViewTransitionPayloadDef<any>;
};

type RoutePathParamsDefinitions<RouteDefinition> = RouteDefinition extends {
  pathParams: infer Definitions extends object;
}
  ? Definitions
  : {};
type RoutePathParamsOutput<
  RouteDefinition,
  ParamName extends string,
> = ParamName extends keyof RoutePathParamsDefinitions<RouteDefinition>
  ? PathParamsRefOf<RoutePathParamsDefinitions<RouteDefinition>[ParamName]>
  : never;
type RoutePathParamsMetaData<RouteDefinition> =
  RoutePathParamsDefinitions<RouteDefinition>;
type RoutePathParamsMetaDataField<RouteDefinition> =
  keyof RoutePathParamsDefinitions<RouteDefinition> extends never
    ? {}
    : { pathParams: RoutePathParamsMetaData<RouteDefinition> };

type CraftRouteRuntimeUxFields = CraftRouteUxFields & {
  handleExceptions?: CraftRouteHandleExceptions;
};

type CraftRouteSharedFields<
  Path extends string = string,
  RouteData extends Data = Data,
  Providers extends CraftHostRouteProviders = CraftHostRouteProviders,
> = Simplify<
  CraftHostRouteBase &
    CraftRouteUxFields & {
      canActivate?: CraftRouteCanActivateGuard;
      canMatch?: CraftRouteCanMatchGuard;
      path: Path;
      /** Moved: `craftRoute(path, def).withProviders(helpers => [...])`. */
      providers?: never;
      /** @internal The wiring of the route target (see `loadCraftComponent`). */
      ɵrouteTargetProviders?: CraftHostRouteProviders;
      providersFn?: (helpers: any) => Providers;
      data?: RouteData;
      ssr?: CraftSsrPolicy;
      queryParams?: RouteQueryParamsFactory;
      pathParams?: Record<string, AnyPathParamsDefinition>;
      redirectTo?: string | RouteRedirectToFactory<any>;
      paramsProvider?: [PathParamNames<Path>] extends [never]
        ? never
        : RouteParamsProvider<Path>;
    }
>;

type AnyCraftRouteSharedFields = Simplify<
  CraftHostRouteBase &
    CraftRouteRuntimeUxFields & {
      canActivate?: CraftRouteCanActivateGuard;
      canMatch?: CraftRouteCanMatchGuard;
      path: string;
      providers?: never;
      ɵrouteTargetProviders?: CraftHostRouteProviders;
      providersFn?: (helpers: any) => CraftHostRouteProviders;
      data?: Data;
      ssr?: CraftSsrPolicy;
      queryParams?: RouteQueryParamsFactory;
      pathParams?: Record<string, AnyPathParamsDefinition>;
      redirectTo?: string | RouteRedirectToFactory<any>;
      paramsProvider?: (
        params: Signal<Record<string, string>>,
      ) => Record<string, unknown>;
    }
>;

type AnyCraftRouteHelperDefinition = {
  path: string;
  data?: Data;
  paramsProvider?: (...args: any[]) => Record<string, unknown>;
  queryParams?: RouteQueryParamsFactory;
  pathParams?: Record<string, AnyPathParamsDefinition>;
  canActivate?: CraftRouteCanActivateGuard;
  canMatch?: CraftRouteCanMatchGuard;
  resolve?: CraftRouteResolve;
  holdUntil?: CraftRouteHoldUntil;
  withLoaderViewTransitionImage?: ViewTransitionPayloadDef<any>;
  ssr?: CraftSsrPolicy;
};

type CraftRouteDefinitionInput<Def extends object> =
  'handleExceptions' extends keyof Def ? never : Def;

type PathParamsDefinitionCheck<Path extends string, Def> = Def extends {
  pathParams: infer Definitions extends Record<string, AnyPathParamsDefinition>;
}
  ? Exclude<keyof Definitions, RequiredPathParamNames<Path>> extends never
    ? [keyof Definitions] extends [never]
      ? unknown
      : false extends {
            [Key in keyof Definitions]: Definitions[Key] extends PathParamsDefinition<
              infer Name,
              any,
              any,
              any
            >
              ? [Name] extends [Key]
                ? true
                : false
              : false;
          }[keyof Definitions]
        ? never
        : unknown
    : never
  : unknown;

type ValidateRoutePathParams<
  Routes extends readonly AnyCraftRouteDefinition[],
> = {
  [Index in keyof Routes]: Routes[Index] extends {
    path: infer Path extends string;
  }
    ? Routes[Index] & PathParamsDefinitionCheck<Path, Routes[Index]>
    : Routes[Index];
};

// Constraint (not intersection) carrying the contextual type for the lazy-loader
// callbacks. Used as `Def`'s *constraint* in `craftRoute`, it types the `helpers`
// argument of `loadComponent`/`loadChildren` — so callers no longer annotate it —
// WITHOUT collapsing `Def` inference. Intersecting the same shape into the `def`
// parameter type (the previously-documented dead end) did collapse inference to
// `object` on inline guards; a constraint only supplies contextual types while the
// literal is still inferred into `Def`. Callbacks return `unknown` so every concrete
// route def satisfies it.
type CraftRouteLoaderHelperConstraint = {
  loadComponent?: (helpers: CraftRouteLazyLoadHelpers) => unknown;
  loadChildren?: (helpers: CraftRouteLazyLoadHelpers) => unknown;
  pathParams?: Record<string, AnyPathParamsDefinition>;
  queryParams?: RouteQueryParamsFactory;
  canActivate?: CraftRouteCanActivateGuard;
  canMatch?: CraftRouteCanMatchGuard;
  resolve?: CraftRouteResolve;
  holdUntil?: CraftRouteHoldUntil;
};

type ExceptionCode<Exception> = Exception extends {
  _tag: infer Code extends string;
}
  ? Code
  : never;
type ExceptionHandlerResults<Codes extends string> = Record<
  Codes,
  Generator<
    any,
    import('./craft-route-exceptions').CraftExceptionOutcome,
    unknown
  >
>;
type TypedExceptionHandlers<
  Exception extends AnyCraftException,
  Codes extends ExceptionCode<Exception>,
  Results extends ExceptionHandlerResults<Codes>,
> = {
  [Code in Codes]: CraftExceptionHandler<
    Extract<Exception, { _tag: Code }>,
    Results[Code]
  >;
};
declare const MISSING_EXCEPTION_HANDLERS: unique symbol;
type MissingExceptionHandlers<
  Exception extends AnyCraftException,
  Codes extends string,
> =
  Exclude<ExceptionCode<Exception>, Codes> extends never
    ? unknown
    : {
        readonly [MISSING_EXCEPTION_HANDLERS]: Exclude<
          ExceptionCode<Exception>,
          Codes
        >;
      };

type RouteHelperShape<RouteDefinition> = RouteDefinition extends {
  path: infer Path extends string;
}
  ? Simplify<
      {
        path: Path;
      } & (RouteDefinition extends {
        paramsProvider: infer ParamsProvider extends (
          ...args: any[]
        ) => Record<string, unknown>;
      }
        ? {
            paramsProvider: ParamsProvider;
          }
        : {}) &
        (RouteDefinition extends { data: infer RouteData extends Data }
          ? {
              data: RouteData;
            }
          : {}) &
        (RouteDefinition extends {
          queryParams: infer QueryParams extends RouteQueryParamsFactory;
        }
          ? {
              queryParams: QueryParams;
            }
          : {}) &
        (RouteDefinition extends {
          pathParams: infer PathParams extends Record<
            string,
            AnyPathParamsDefinition
          >;
        }
          ? { pathParams: PathParams }
          : {}) &
        (RouteDefinition extends {
          canActivate: infer Guard extends CraftRouteCanActivateGuard;
        }
          ? { canActivate: Guard }
          : {}) &
        (RouteDefinition extends {
          resolve: infer Resolve extends CraftRouteResolve;
        }
          ? { resolve: Resolve }
          : {}) &
        (RouteDefinition extends {
          holdUntil: infer HoldUntil extends CraftRouteHoldUntil;
        }
          ? { holdUntil: HoldUntil }
          : {}) &
        (RouteDefinition extends {
          handleExceptions: infer Handlers extends object;
        }
          ? { handleExceptions: Handlers }
          : {}) &
        (RouteDefinition extends {
          withLoaderViewTransitionImage: infer ViewTransition extends
            ViewTransitionPayloadDef<any>;
        }
          ? { withLoaderViewTransitionImage: ViewTransition }
          : {})
    >
  : never;

type RoutesHelperShape<Routes extends readonly AnyCraftRouteDefinition[]> = {
  [Index in keyof Routes]: RouteHelperShape<Routes[Index]>;
};

type CraftRouteComponentTarget =
  | {
      component: CraftHostRouteComponent;
      loadComponent?: never;
    }
  | {
      component?: never;
      loadComponent: CraftLoadComponent;
    };

type CraftRouteLoadChildrenCallback<
  Routes extends readonly AnyCraftRouteDefinition[],
  Name extends string = string,
> = (
  helpers: CraftRouteLazyLoadHelpers,
) =>
  | CraftRoutesApp<Routes, Name>
  | Promise<CraftRoutesApp<Routes, Name>>
  | CraftRouteConfig[]
  | Promise<CraftRouteConfig[]>;

type CraftRouteOptionalLoadChildrenTarget<
  ChildRoutes extends
    readonly AnyCraftRouteDefinition[] = readonly AnyCraftRouteDefinition[],
> =
  | {
      loadChildren?: never;
    }
  | {
      loadChildren: CraftRouteLoadChildrenCallback<ChildRoutes>;
    };

type CraftRouteLazyLoaderContext = {
  loadComponent?: CraftLoadComponent;
  loadChildren?: CraftRouteLoadChildrenCallback<
    readonly AnyCraftRouteDefinition[]
  >;
};

export type CraftRouteDefinition<
  Path extends string = string,
  RouteData extends Data = Data,
  Providers extends CraftHostRouteProviders = CraftHostRouteProviders,
  ChildRoutes extends
    readonly AnyCraftRouteDefinition[] = readonly AnyCraftRouteDefinition[],
> = Simplify<
  CraftRouteSharedFields<Path, RouteData, Providers> &
    CraftRouteComponentTarget &
    CraftRouteOptionalLoadChildrenTarget<ChildRoutes>
>;

export type CraftLazyRouteDefinition<
  Path extends string = string,
  ChildRoutes extends
    readonly AnyCraftRouteDefinition[] = readonly AnyCraftRouteDefinition[],
  RouteData extends Data = Data,
  Providers extends CraftHostRouteProviders = CraftHostRouteProviders,
> = Simplify<
  CraftRouteSharedFields<Path, RouteData, Providers> & {
    component?: never;
    loadChildren: CraftRouteLoadChildrenCallback<ChildRoutes>;
    loadComponent?: never;
  }
>;

type AnyCraftComponentRouteDefinition = Simplify<
  AnyCraftRouteSharedFields &
    ComponentExceptionsCarrier<any> &
    CraftRouteComponentTarget &
    (
      | {
          loadChildren?: never;
        }
      | {
          loadChildren: (helpers: CraftRouteLazyLoadHelpers) => unknown;
        }
    )
>;

type AnyCraftLazyRouteDefinition = Simplify<
  AnyCraftRouteSharedFields & {
    component?: never;
    loadChildren: (helpers: CraftRouteLazyLoadHelpers) => unknown;
    loadComponent?: never;
  }
>;

// A redirect-only route: no component, no lazy children, just a `redirectTo`.
// The `redirectTo` may be a generator factory whose `yield*`ed services are
// tracked for type-safe DI.
type AnyCraftRedirectRouteDefinition = Simplify<
  AnyCraftRouteSharedFields & {
    component?: never;
    loadChildren?: never;
    loadComponent?: never;
    redirectTo: string | RouteRedirectToFactory<any>;
  }
>;

export type AnyCraftRouteDefinition =
  | AnyCraftComponentRouteDefinition
  | AnyCraftLazyRouteDefinition
  | AnyCraftRedirectRouteDefinition;

type LoadChildrenRoutes<RouteDefinition> = RouteDefinition extends {
  loadChildren: (...args: any[]) => infer Output;
}
  ? Awaited<Output> extends {
      readonly _routes: infer Routes extends readonly AnyCraftRouteDefinition[];
    }
    ? Routes
    : never
  : never;

type LoadChildrenRouteCollectionName<RouteDefinition> =
  RouteDefinition extends {
    loadChildren: (...args: any[]) => infer Output;
  }
    ? Awaited<Output> extends { readonly name: infer Name extends string }
      ? Name
      : never
    : never;

// ---------------------------------------------------------------------------
// .withParent placement check — assertChildRouteMounts(parentRoutes)
// ---------------------------------------------------------------------------

/**
 * The error surfaced when a `.withParent`-pinned child collection is mounted
 * under the wrong route path. Rendered as a string-literal type so it reads
 * cleanly in the assert failure.
 */
type CraftParentMountMismatch<
  Mount extends string,
  Path extends string,
> = `craftRoutes(...).withParent<ParentRoutes<'${Mount}'>>() must be loadChildren-mounted under the route with path '${Mount}', not '${Path}'`;

/**
 * Per-route check, reading the **raw** `_routes` (not the flattened `META_DATA`,
 * so it never descends into a child already validated in its own file): if a
 * route's `loadChildren` yields a collection **pinned** (via `.withParent`) to a
 * mount path different from this route's own `path`, surface a mismatch error.
 * Unpinned children (`ParentMount` = `string`) and non-lazy routes → `never`.
 */
type ChildRouteMountError<RouteDefinition> =
  'loadChildren' extends keyof RouteDefinition
    ? RouteDefinition extends {
        loadChildren: (...args: any[]) => infer Output;
        path: infer Path extends string;
      }
      ? Awaited<Output> extends CraftRoutesApp<
          readonly AnyCraftRouteDefinition[],
          string,
          infer Mount
        >
        ? string extends Mount
          ? never // unpinned child → mountable anywhere
          : [Mount] extends [Path]
            ? never
            : CraftParentMountMismatch<Mount, Path>
        : never
      : never
    : never;

type CollectChildRouteMountErrors<Routes> = Routes extends readonly unknown[]
  ? { [Index in keyof Routes]: ChildRouteMountError<Routes[Index]> }[number]
  : never;

/**
 * `unknown` when every `.withParent`-pinned child is mounted under its declared
 * path; otherwise the mismatch message(s). Used by {@link assertChildRouteMounts}.
 */
export type AssertChildRouteMounts<RoutesApp> = RoutesApp extends {
  readonly _routes: infer Routes;
}
  ? [Exclude<CollectChildRouteMountErrors<Routes>, never>] extends [never]
    ? unknown
    : {
        ERROR_child_collection_mounted_under_wrong_path: Exclude<
          CollectChildRouteMountErrors<Routes>,
          never
        >;
      }
  : unknown;

/**
 * Asserts (at compile time, in the **parent** collection's file) that every
 * `loadChildren` route mounting a `.withParent`-pinned child uses the path the
 * child declared. A wrong mount makes `routes` un-assignable. Scoped to the
 * parent — child files pay nothing.
 *
 * ```ts
 * export const { demoRoutes } = craftRoutes('demo', [
 *   { path: 'view-transitions', loadChildren: () => import('./vt').then((m) => m.viewTransitionsRoutes) },
 * ]);
 * assertChildRouteMounts(demoRoutes);
 * ```
 */
export function assertChildRouteMounts<RoutesApp>(
  routes: RoutesApp & AssertChildRouteMounts<RoutesApp>,
): RoutesApp {
  return routes;
}

type RouteInheritedServiceNames<
  RouteDefinition,
  RouteCollectionName extends string,
  InheritedServiceNames extends string,
> =
  | InheritedServiceNames
  | RouteSelfProvidedServiceNames<RouteDefinition, RouteCollectionName>;

type RouteInheritedPublicProperties<
  RouteDefinition,
  InheritedPublicProperties extends object,
> = MergeRoutePublicPropertyValues<
  InheritedPublicProperties,
  RouteProvidedPublicPropertyValues<RouteDefinition>
>;

type RouteInheritedMissingProviders<
  RouteDefinition,
  RouteCollectionName extends string,
  InheritedServiceNames extends string,
  InheritedMissingProviders extends object,
> = MergeRouteMissingProviderValues<
  InheritedMissingProviders,
  RouteResolvedMissingProviderMap<
    RouteDefinition,
    RouteCollectionName,
    InheritedServiceNames
  >
>;

type RouteInheritedHttpDeps<
  RouteDefinition,
  InheritedHttpDeps extends object,
> = MergeRouteHttpDepValues<
  InheritedHttpDeps,
  RouteHttpDepsMap<RouteDefinition>
>;

/**
 * A route collection plus the context inherited by its routes.
 *
 * META_DATA is flattened depth-first. Keeping pending collections in a queue
 * makes that flattening tail-recursive, so a large app route tree does not
 * exhaust TypeScript's instantiation depth while computing one entry's child
 * metadata.
 */
type CraftRoutesMetaDataWorkItem = readonly [
  readonly AnyCraftRouteDefinition[],
  string,
  string,
  string,
  object,
  object,
  object,
];

type CraftRoutesMetaDataChildWorkItem<
  RouteDefinition extends AnyCraftRouteDefinition,
  Parent extends CraftRoutesMetaDataWorkItem,
> = [LoadChildrenRoutes<RouteDefinition>] extends [never]
  ? readonly []
  : readonly [
      [
        LoadChildrenRoutes<RouteDefinition>,
        LoadChildrenRouteCollectionName<RouteDefinition>,
        JoinRoutePaths<Parent[2], RoutePath<RouteDefinition>>,
        RouteInheritedServiceNames<RouteDefinition, Parent[1], Parent[3]>,
        RouteInheritedPublicProperties<RouteDefinition, Parent[4]>,
        RouteInheritedMissingProviders<
          RouteDefinition,
          Parent[1],
          Parent[3],
          Parent[5]
        >,
        RouteInheritedHttpDeps<RouteDefinition, Parent[6]>,
      ],
    ];

type CraftRoutesMetaDataFromQueue<
  Queue extends readonly CraftRoutesMetaDataWorkItem[],
  Acc extends readonly unknown[] = readonly [],
> = Queue extends readonly [
  infer Head extends CraftRoutesMetaDataWorkItem,
  ...infer Tail extends readonly CraftRoutesMetaDataWorkItem[],
]
  ? number extends Head[0]['length']
    ? CraftRoutesMetaDataFromQueue<
        Tail,
        readonly [
          ...Acc,
          CraftRouteMetaDataEntry<
            Head[0][number],
            Head[1],
            string,
            Head[3],
            Head[4],
            Head[5],
            Head[6]
          >,
        ]
      >
    : Head[0] extends readonly [
          infer Route extends AnyCraftRouteDefinition,
          ...infer Rest extends readonly AnyCraftRouteDefinition[],
        ]
      ? CraftRoutesMetaDataFromQueue<
          readonly [
            ...CraftRoutesMetaDataChildWorkItem<Route, Head>,
            [Rest, Head[1], Head[2], Head[3], Head[4], Head[5], Head[6]],
            ...Tail,
          ],
          readonly [
            ...Acc,
            CraftRouteMetaDataEntry<
              Route,
              Head[1],
              JoinRoutePaths<Head[2], RoutePath<Route>>,
              Head[3],
              Head[4],
              Head[5],
              Head[6]
            >,
          ]
        >
      : CraftRoutesMetaDataFromQueue<Tail, Acc>
  : Acc;

type CraftRoutesMetaDataWithContext<
  Routes extends readonly AnyCraftRouteDefinition[],
  RouteCollectionName extends string,
  ParentPath extends string,
  InheritedServiceNames extends string,
  InheritedPublicProperties extends object,
  InheritedMissingProviders extends object,
  InheritedHttpDeps extends object,
> = CraftRoutesMetaDataFromQueue<
  [
    [
      Routes,
      RouteCollectionName,
      ParentPath,
      InheritedServiceNames,
      InheritedPublicProperties,
      InheritedMissingProviders,
      InheritedHttpDeps,
    ],
  ]
>;

export type CraftRoutesMetaData<
  Routes extends readonly AnyCraftRouteDefinition[],
  Name extends string = string,
> = CraftRoutesMetaDataWithContext<Routes, Name, '', never, {}, {}, {}>;

type StripHelperDependencies<Output> = Output extends {
  readonly [SERVICE_HELPER_DEPENDENCIES]?: unknown;
}
  ? Output extends (...args: infer Args) => infer Result
    ? ((...args: Args) => Result) &
        Omit<Output, typeof SERVICE_HELPER_DEPENDENCIES>
    : Omit<Output, typeof SERVICE_HELPER_DEPENDENCIES>
  : Output;

export type CraftRouteInjectHelper<Name extends string, Output> = {
  (): StripHelperDependencies<Output>;
  readonly [SERVICE_HELPER_DEPENDENCIES]?: ServiceTrackingMetadata<
    Name,
    'toProvide',
    StripHelperDependencies<Output>,
    never,
    undefined,
    { resolve: () => StripHelperDependencies<Output> },
    false
  >;
};

export type CraftRouteYieldHelper<
  Name extends string,
  Output,
> = () => Generator<
  ServiceYieldRequest<
    'toProvide',
    Output,
    ServiceTrackingMetadata<Name, 'toProvide', Output, never>
  >,
  Output,
  unknown
>;

type CraftRouteProvideHelper<Name extends string, Output> = (provided: {
  resolve: () => Output;
}) => NamedBrandedServiceProvider<Name, 'toProvide', Output>;

type CraftRouteValueServiceApi<Name extends string, Output> = {
  [Key in InjectHelperName<Name>]: CraftRouteInjectHelper<Name, Output>;
} & {
  [Key in Name]: CraftRouteYieldHelper<Name, Output>;
} & {
  [Key in ProvideHelperName<Name>]: CraftRouteProvideHelper<Name, Output>;
};

/**
 * Yieldable collection-level helpers for path parameters.
 */
type ParamYieldHelpers<
  Name extends string,
  Routes extends readonly AnyCraftRouteHelperDefinition[],
> = Simplify<
  MergeObjectUnion<
    PathParamNames<Routes[number]['path']> extends infer ParamName extends
      string
      ? {
          [Key in RouteParamServiceName<
            Name,
            ParamName
          >]: CraftRouteYieldHelper<
            RouteParamServiceName<Name, ParamName>,
            ParamOutputForRoutes<Routes, ParamName>
          >;
        }
      : never
  >
>;

type QueryParamsHelpers<
  Name extends string,
  Routes extends readonly AnyCraftRouteHelperDefinition[],
> = Simplify<
  MergeObjectUnion<
    Routes[number] extends infer RouteDefinition
      ? RouteDefinition extends { queryParams: RouteQueryParamsFactory }
        ? {
            [Key in RouteQueryParamsHelperName<
              Name,
              RoutePath<RouteDefinition>
            >]: CraftRouteYieldHelper<
              RouteCollectionQueryParamsServiceName<
                Name,
                RoutePath<RouteDefinition>
              >,
              RouteQueryParamsOutput<RouteDefinition>
            >;
          }
        : never
      : never
  >
>;

type PathParamsHelpers<
  Name extends string,
  Routes extends readonly AnyCraftRouteHelperDefinition[],
> = Simplify<
  MergeObjectUnion<
    Routes[number] extends infer RouteDefinition
      ? RouteDefinition extends { pathParams: infer Definitions extends object }
        ? {
            [ParamName in keyof Definitions &
              string as RouteCollectionPathParamsServiceName<
              Name,
              RoutePath<RouteDefinition>,
              ParamName
            >]: CraftRouteYieldHelper<
              RouteCollectionPathParamsServiceName<
                Name,
                RoutePath<RouteDefinition>,
                ParamName
              >,
              RoutePathParamsOutput<RouteDefinition, ParamName>
            >;
          }
        : never
      : never
  >
>;

// View transitions keep an imperative `injectXxxViewTransition()` helper;
// route-level query params use their yieldable service name.
// This helper generates
// `injectXxxViewTransition(): Signal<T | null>` for every route that declared a
// `viewTransitionPayload<T>()`.
type ViewTransitionInjectHelpers<
  Name extends string,
  Routes extends readonly AnyCraftRouteHelperDefinition[],
> = Simplify<
  MergeObjectUnion<
    Routes[number] extends infer RouteDefinition
      ? RouteDefinition extends {
          withLoaderViewTransitionImage: ViewTransitionPayloadDef<any>;
        }
        ? {
            [Key in RouteViewTransitionInjectHelperName<
              Name,
              RoutePath<RouteDefinition>
            >]: CraftRouteValueServiceApi<
              RouteCollectionViewTransitionServiceName<
                Name,
                RoutePath<RouteDefinition>
              >,
              RouteViewTransitionOutput<RouteDefinition>
            >[RouteViewTransitionInjectHelperName<
              Name,
              RoutePath<RouteDefinition>
            >];
          }
        : never
      : never
  >
>;

type GuardedDataYieldHelpers<
  Name extends string,
  Routes extends readonly AnyCraftRouteHelperDefinition[],
> = Simplify<
  MergeObjectUnion<
    Routes[number] extends infer RouteDefinition
      ? RouteDefinition extends { canActivate: CraftRouteCanActivateGuard }
        ? [RouteGuardedDataOutput<RouteDefinition>] extends [never]
          ? never
          : {
              [Key in RouteCollectionGuardedDataServiceName<
                Name,
                RoutePath<RouteDefinition>
              >]: CraftRouteValueServiceApi<
                RouteCollectionGuardedDataServiceName<
                  Name,
                  RoutePath<RouteDefinition>
                >,
                RouteGuardedDataOutput<RouteDefinition>
              >[RouteCollectionGuardedDataServiceName<
                Name,
                RoutePath<RouteDefinition>
              >];
            }
        : never
      : never
  >
>;

// Mirror of `GuardedDataYieldHelpers` for the `resolve` step: generates
// `injectXxxResolvedData(): Signal<ResolvedData>` for every route with a `resolve`.
type ResolvedDataInjectHelpers<
  Name extends string,
  Routes extends readonly AnyCraftRouteHelperDefinition[],
> = Simplify<
  MergeObjectUnion<
    Routes[number] extends infer RouteDefinition
      ? RouteDefinition extends { resolve: CraftRouteResolve }
        ? [RouteResolvedDataOutput<RouteDefinition>] extends [never]
          ? never
          : {
              [Key in RouteResolvedDataInjectHelperName<
                Name,
                RoutePath<RouteDefinition>
              >]: CraftRouteValueServiceApi<
                RouteCollectionResolvedDataServiceName<
                  Name,
                  RoutePath<RouteDefinition>
                >,
                RouteResolvedDataOutput<RouteDefinition>
              >[RouteResolvedDataInjectHelperName<
                Name,
                RoutePath<RouteDefinition>
              >];
            }
        : never
      : never
  >
>;

type ExceptionInjectHelpers<
  Name extends string,
  Routes extends readonly AnyCraftRouteHelperDefinition[],
> = Simplify<
  MergeObjectUnion<
    Routes[number] extends infer RouteDefinition
      ? RouteDefinition extends { handleExceptions: object }
        ? ExceptionCodeOf<RouteDefinition> extends infer Code extends string
          ? {
              [Key in RouteExceptionInjectHelperName<
                Name,
                RoutePath<RouteDefinition>,
                Code
              >]: CraftRouteValueServiceApi<
                RouteCollectionExceptionServiceName<
                  Name,
                  RoutePath<RouteDefinition>,
                  Code
                >,
                RouteExceptionOutput<RouteDefinition, Code>
              >[RouteExceptionInjectHelperName<
                Name,
                RoutePath<RouteDefinition>,
                Code
              >];
            }
          : never
        : never
      : never
  >
>;

// A route-scoped service generator handed to the `withProviders` callback. It
// yields the route value service identified by `Name`, the route-BASE service name
// (collection-less, e.g. `QueryUserIdGuardedData`), so the enclosing provider
// factory tracks it as a dependency. The cascade strips that base name per route
// via `RouteSelfProvidedBaseNames`; any non-route yield (e.g. a global service)
// keeps its own name and surfaces as a missing provider.
export type CraftRouteHelper<Name extends string, Output> = () => Generator<
  ServiceYieldRequest<
    'toProvide',
    Output,
    ServiceTrackingMetadata<Name, 'toProvide', Output, never>
  >,
  Output,
  unknown
>;

// Route-base (collection-less) param service name, e.g. `UserIdParams`.
type RouteParamBaseServiceName<ParamName extends string> =
  `${ParamServiceName<ParamName>}Params`;

type RouteParamProviderHelpers<RouteDefinition> = {
  [ParamName in PathParamNames<
    RoutePath<RouteDefinition>
  > as `${ParamServiceName<ParamName>}Params`]: CraftRouteHelper<
    RouteParamBaseServiceName<ParamName>,
    ParamOutputForRoute<RouteDefinition, ParamName>
  >;
};

type RouteGuardedDataProviderHelper<RouteDefinition> = [
  RouteGuardedDataOutput<RouteDefinition>,
] extends [never]
  ? {}
  : {
      GuardedData: CraftRouteHelper<
        RouteGuardedDataServiceName<RoutePath<RouteDefinition>>,
        RouteGuardedDataOutput<RouteDefinition>
      >;
    };

type RouteDataProviderHelper<RouteDefinition> = RouteDefinition extends {
  data: Data;
}
  ? {
      Data: CraftRouteHelper<
        RouteDataServiceName<RoutePath<RouteDefinition>>,
        RouteDataOutput<RouteDefinition>
      >;
    }
  : {};

type RouteQueryParamsProviderHelper<RouteDefinition> = RouteDefinition extends {
  queryParams: RouteQueryParamsFactory;
}
  ? {
      QueryParams: CraftRouteHelper<
        RouteQueryParamsServiceName<RoutePath<RouteDefinition>>,
        RouteQueryParamsOutput<RouteDefinition>
      >;
    }
  : {};

type RoutePathParamsProviderHelpers<RouteDefinition> = {
  [ParamName in keyof RoutePathParamsDefinitions<RouteDefinition> &
    string as `${ParamServiceName<ParamName>}PathParams`]: CraftRouteHelper<
    RoutePathParamsServiceName<RoutePath<RouteDefinition>, ParamName>,
    RoutePathParamsOutput<RouteDefinition, ParamName>
  >;
};

// The object handed to a route's `withProviders` callback: route-local short-named
// service helpers for every auto-provisioned token that exists on the route.
type RouteProviderHelpers<RouteDefinition> = Simplify<
  RouteParamProviderHelpers<RouteDefinition> &
    RoutePathParamsProviderHelpers<RouteDefinition> &
    RouteGuardedDataProviderHelper<RouteDefinition> &
    RouteDataProviderHelper<RouteDefinition> &
    RouteQueryParamsProviderHelper<RouteDefinition>
>;

// The route-base service names a route auto-provides (collection-less). Added to
// the cascade strip set so base-named provider yields are recognised as satisfied.
type RouteSelfProvidedBaseNames<RouteDefinition> =
  | (PathParamNames<RoutePath<RouteDefinition>> extends infer ParamName extends
      string
      ? RouteParamBaseServiceName<ParamName>
      : never)
  | (keyof RoutePathParamsDefinitions<RouteDefinition> extends infer ParamName extends
      string
      ? RoutePathParamsServiceName<RoutePath<RouteDefinition>, ParamName>
      : never)
  | (RouteDefinition extends { data: Data }
      ? RouteDataServiceName<RoutePath<RouteDefinition>>
      : never)
  | (RouteDefinition extends { queryParams: RouteQueryParamsFactory }
      ? RouteQueryParamsServiceName<RoutePath<RouteDefinition>>
      : never)
  | ([RouteGuardedDataOutput<RouteDefinition>] extends [never]
      ? never
      : RouteGuardedDataServiceName<RoutePath<RouteDefinition>>);

// Builder returned by `craftRoute(path, def)`. `.withProviders(cb)` resolves the route
// type fully before contextually typing `cb`, so the route-scoped helpers are
// fully typed (this is impossible with an inline object-literal callback, where the
// callback parameter cannot depend on the same literal's inferred type).
export type RouteWithProvidersBuilder<RouteDefinition> = RouteDefinition & {
  withProviders: <Providers extends CraftHostRouteProviders>(
    factory: (helpers: RouteProviderHelpers<RouteDefinition>) => Providers,
  ) => Simplify<
    RouteDefinition & {
      providersFn: (
        helpers: RouteProviderHelpers<RouteDefinition>,
      ) => Providers;
    }
  >;
};

type CraftRoutePathRegistryEntry<
  RouteDefinition,
  ResolvedPath extends string,
> = Simplify<
  { path: ResolvedPath } & RouteQueryParamsMetaDataField<RouteDefinition> &
    RoutePathParamsMetaDataField<RouteDefinition> &
    RouteViewTransitionMetaDataField<RouteDefinition>
>;

type FlattenLoadChildrenPathRegistry<
  RouteDefinition,
  ParentPath extends string,
> = [LoadChildrenRoutes<RouteDefinition>] extends [never]
  ? readonly []
  : CraftRoutesPathRegistryWithContext<
      LoadChildrenRoutes<RouteDefinition>,
      ParentPath
    >;

type FlattenCraftRoutePathRegistryEntry<
  RouteDefinition extends AnyCraftRouteDefinition,
  ParentPath extends string = '',
> = readonly [
  CraftRoutePathRegistryEntry<
    RouteDefinition,
    JoinRoutePaths<ParentPath, RoutePath<RouteDefinition>>
  >,
  ...FlattenLoadChildrenPathRegistry<
    RouteDefinition,
    JoinRoutePaths<ParentPath, RoutePath<RouteDefinition>>
  >,
];

type CraftRoutesPathRegistryWithContext<
  Routes extends readonly AnyCraftRouteDefinition[],
  ParentPath extends string,
  Acc extends readonly unknown[] = readonly [],
> = number extends Routes['length']
  ? readonly [...Acc, ...CraftRoutePathRegistryEntry<Routes[number], string>[]]
  : Routes extends readonly [
        infer Head extends AnyCraftRouteDefinition,
        ...infer Tail extends readonly AnyCraftRouteDefinition[],
      ]
    ? CraftRoutesPathRegistryWithContext<
        Tail,
        ParentPath,
        readonly [
          ...Acc,
          ...FlattenCraftRoutePathRegistryEntry<Head, ParentPath>,
        ]
      >
    : Acc;

/**
 * Slim view over a routes collection: only `path` (and `queryParams` when
 * declared). Excludes the fields derived from component dependencies on purpose — that's what
 * `META_DATA` is for.
 *
 * Nested children loaded via `loadChildren` are flattened with their joined
 * parent path (e.g. `'craft/lazy-layout/:teamId/users/:userId'`), mirroring
 * how `CraftRoutesMetaData` resolves paths.
 *
 * Use this in the `CraftRouterRoutesRegistry` augmentation. The registry only
 * needs paths and queryParams to validate `navigate({to: ...})`. Including
 * component dependencies would create a self-referencing cycle whenever a registered
 * component's body calls back into the router (its dependency contract would feed
 * back into the type that resolves `NavigableRoutePath`).
 *
 * `META_DATA` stays available on the same `craftRoutes` result for use cases
 * that genuinely need the resolved component dependencies — e.g. e2e tests
 * that mock every endpoint declared on a route.
 */
export type CraftRoutesPathRegistry<
  Routes extends readonly AnyCraftRouteDefinition[],
> = CraftRoutesPathRegistryWithContext<Routes, ''>;

export type CraftRoutesApp<
  Routes extends
    readonly AnyCraftRouteDefinition[] = readonly AnyCraftRouteDefinition[],
  Name extends string = string,
  /**
   * The parent mount path this child collection is **pinned** to via
   * `.withParent<ParentRoutes<'path'>>()`. Defaults to `string` = *unpinned*
   * (assignable to any `loadChildren`, backward compatible). When set to a
   * literal, the `loadChildren` slot only accepts it under a route whose `path`
   * matches — see `ValidateRouteParentMount`.
   */
  ParentMount extends string = string,
> = {
  readonly name: Name;
  /**
   * @internal phantom carrying the pinned parent mount path (`.withParent`).
   * Do not use at runtime.
   */
  readonly __craftParentMount?: ParentMount;
  /** @internal phantom property for fast type inference — do not use at runtime */
  readonly _routes: Routes;
  toRoutes(): CraftCompiledRoute[];
  /**
   * Full per-route metadata — includes `path`, `queryParams`, and the shape
   * derived from the component's dependencies (`deps`, `missingProvider`, `httpDeps`,
   * `publicProperties`). Use it for tooling that needs the full picture, e.g.
   * an e2e test runner that wants to mock every endpoint reachable from a
   * route.
   *
   * **Do not register `typeof X.META_DATA` directly in
   * `CraftRouterRoutesRegistry`** — that creates a cycle in any tracked
   * component whose dependency contract references methods that call the router. Use
   * `META_PATHS` for the registry instead.
   */
  readonly META_DATA: CraftRoutesMetaData<Routes, Name>;
  /**
   * Slim per-route view (path + queryParams only) intended for the
   * `CraftRouterRoutesRegistry` augmentation. Same array as `META_DATA` at
   * runtime — only the type view differs.
   */
  readonly META_PATHS: CraftRoutesPathRegistry<Routes>;
};

/**
 * Type-only marker naming the parent mount path a child collection is pinned to,
 * passed to `.withParent<ParentRoutes<'admin'>>()`. Carries no runtime value —
 * it only threads the mount path into the collection's `ParentMount` brand so a
 * `loadChildren` slot can require the child be mounted under that exact route.
 */
export type ParentRoutes<Mount extends string> = {
  readonly __craftParentMount: Mount;
};

type ParentMountOf<P> = P extends ParentRoutes<infer Mount> ? Mount : string;

export type CraftRoutesPublicPropertiesErrors<
  Routes extends readonly AnyCraftRouteDefinition[],
> = Simplify<
  MergeObjectUnion<
    Routes[number] extends infer RouteDefinition
      ? RouteDefinition extends AnyCraftRouteDefinition
        ? MapRoutePublicPropertiesToErrors<RouteDefinition>
        : never
      : never
  >
>;

type CraftRoutesSuccessResult<
  Routes extends readonly AnyCraftRouteDefinition[],
  Name extends string = string,
  ParentMount extends string = string,
> = Simplify<
  {
    [Key in RoutesExportKey<Name>]: CraftRoutesApp<Routes, Name, ParentMount>;
  } & ParamYieldHelpers<Name, RoutesHelperShape<Routes>> &
    QueryParamsHelpers<Name, RoutesHelperShape<Routes>> &
    PathParamsHelpers<Name, RoutesHelperShape<Routes>> &
    ViewTransitionInjectHelpers<Name, RoutesHelperShape<Routes>> &
    GuardedDataYieldHelpers<Name, RoutesHelperShape<Routes>> &
    ResolvedDataInjectHelpers<Name, RoutesHelperShape<Routes>> &
    ExceptionInjectHelpers<Name, RoutesHelperShape<Routes>>
>;

export type CraftRoutesResult<
  Routes extends readonly AnyCraftRouteDefinition[],
  Name extends string = string,
> = CraftRoutesSuccessResult<Routes, Name> & {
  /**
   * Pin this collection to a parent mount path so its `loadChildren` slot only
   * accepts it under that exact route — type-only, returns the same object at
   * runtime. Pass the target via `ParentRoutes<'path'>`:
   *
   * ```ts
   * export const { fooRoutes } = craftRoutes('foo', [...])
   *   .withParent<ParentRoutes<'admin'>>();
   * ```
   */
  withParent<Parent extends ParentRoutes<string>>(): CraftRoutesSuccessResult<
    Routes,
    Name,
    ParentMountOf<Parent>
  >;
};

type AnyRouteValueServiceApi = CraftRouteValueServiceApi<string, unknown>;

function createRouteValueService<Name extends string, Output>(
  name: Name,
): CraftRouteValueServiceApi<Name, Output> {
  return ɵcraftValueService(
    { name, providedIn: 'toProvide' },
    (inputs: { $provided: { resolve: () => Output } }) =>
      inputs.$provided.resolve(),
  ) as CraftRouteValueServiceApi<Name, Output>;
}

function extractRouteParamNames(path: string): string[] {
  return path
    .split('/')
    .filter((segment) => segment.startsWith(':'))
    .map((segment) => segment.slice(1).replace(/\?$/, ''));
}

function toPascalCase(value: string): string {
  return value
    .replace(/^:/, '')
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((segment) => {
      const rest =
        segment === segment.toUpperCase()
          ? segment.slice(1).toLowerCase()
          : segment.slice(1);
      return segment[0].toUpperCase() + rest;
    })
    .join('');
}

function uncapitalize(value: string): string {
  return value ? value.charAt(0).toLowerCase() + value.slice(1) : value;
}

function toParamServiceName(paramName: string): string {
  return toPascalCase(paramName);
}

function toRouteParamServiceName(
  routeCollectionName: string,
  paramName: string,
): string {
  return `${toRouteCollectionServiceName(routeCollectionName)}${toParamServiceName(paramName)}Params`;
}

function toRouteBaseServiceName(path: string): string {
  const name = path
    .split('/')
    .filter(Boolean)
    .map((segment) => (segment === '**' ? 'Wildcard' : toPascalCase(segment)))
    .join('');

  return name || 'Root';
}

function toRouteDataServiceName(path: string): string {
  return `${toRouteBaseServiceName(path)}Data`;
}

function toRouteQueryParamsServiceName(path: string): string {
  return `${toRouteBaseServiceName(path)}QueryParams`;
}

function toRouteCollectionDataServiceName(
  routeCollectionName: string,
  routePath: string,
): string {
  return `${toRouteCollectionServiceName(routeCollectionName)}${toRouteDataServiceName(routePath)}`;
}

function toRouteCollectionQueryParamsServiceName(
  routeCollectionName: string,
  routePath: string,
): string {
  return `${toRouteCollectionServiceName(routeCollectionName)}${toRouteQueryParamsServiceName(routePath)}`;
}

function toRouteCollectionPathParamsServiceName(
  routeCollectionName: string,
  routePath: string,
  paramName: string,
): string {
  return `${toRouteCollectionServiceName(routeCollectionName)}${toRouteBaseServiceName(routePath)}${toParamServiceName(paramName)}PathParams`;
}

function toRouteViewTransitionServiceName(path: string): string {
  return `${toRouteBaseServiceName(path)}ViewTransition`;
}

function toRouteCollectionViewTransitionServiceName(
  routeCollectionName: string,
  routePath: string,
): string {
  return `${toRouteCollectionServiceName(routeCollectionName)}${toRouteViewTransitionServiceName(routePath)}`;
}

function toViewTransitionInjectHelperName(
  routeCollectionName: string,
  routePath: string,
): string {
  return `inject${toRouteCollectionViewTransitionServiceName(routeCollectionName, routePath)}`;
}

function toRouteCollectionExportName(name: string): string {
  return `${uncapitalize(toRouteCollectionServiceName(name))}Routes`;
}

function toRouteCollectionServiceName(name: string): string {
  const normalizedName = toPascalCase(name);

  return normalizedName || 'Routes';
}

function toRouteGuardedDataServiceName(path: string): string {
  return `${toRouteBaseServiceName(path)}GuardedData`;
}

function toRouteCollectionGuardedDataServiceName(
  routeCollectionName: string,
  routePath: string,
): string {
  return `${toRouteCollectionServiceName(routeCollectionName)}${toRouteGuardedDataServiceName(routePath)}`;
}

function toRouteResolvedDataServiceName(path: string): string {
  return `${toRouteBaseServiceName(path)}ResolvedData`;
}

function toRouteCollectionResolvedDataServiceName(
  routeCollectionName: string,
  routePath: string,
): string {
  return `${toRouteCollectionServiceName(routeCollectionName)}${toRouteResolvedDataServiceName(routePath)}`;
}

function toResolvedDataInjectHelperName(
  routeCollectionName: string,
  routePath: string,
): string {
  return `inject${toRouteCollectionResolvedDataServiceName(routeCollectionName, routePath)}`;
}

function toRouteCollectionExceptionServiceName(
  routeCollectionName: string,
  routePath: string,
  code: string,
): string {
  return `${toRouteCollectionServiceName(routeCollectionName)}${toRouteBaseServiceName(routePath)}${toPascalCase(code)}Exception`;
}

function toExceptionInjectHelperName(
  routeCollectionName: string,
  routePath: string,
  code: string,
): string {
  return `inject${toRouteCollectionExceptionServiceName(routeCollectionName, routePath, code)}`;
}

function injectRouteParamsSignal(
  routePath: string,
): Signal<Record<string, string>> {
  const matchSignal = ɵinjectCraftMatch() as Signal<CraftMatch | null>;
  const names = extractRouteParamNames(routePath);
  let last: Record<string, string> = pickParams(matchSignal(), names);
  return craftComputed(() => {
    const match = matchSignal();
    if (!match) {
      return last;
    }
    last = pickParams(match, names);
    return last;
  }) as unknown as Signal<Record<string, string>>;
}

function pickParams(
  match: CraftMatch | null,
  names: readonly string[],
): Record<string, string> {
  if (!match) {
    return {};
  }
  if (names.length === 0) {
    return { ...match.params };
  }
  const params: Record<string, string> = {};
  for (const name of names) {
    const value = match.params[name];
    if (value !== undefined) {
      params[name] = value;
    }
  }
  return params;
}

function injectRouteDataSignal<RouteData extends Data>(
  routePath: string,
): Signal<RouteData> {
  const matchSignal = ɵinjectCraftMatch() as Signal<CraftMatch | null>;
  let last = (matchSignal()?.routes.find((route) => route.path === routePath)
    ?.data ?? {}) as RouteData;
  return craftComputed(() => {
    const match = matchSignal();
    const route = match?.routes.find(
      (candidate) => candidate.path === routePath,
    );
    if (route) {
      last = (route.data ?? {}) as RouteData;
    }
    return last;
  }) as unknown as Signal<RouteData>;
}

const ROUTE_QUERY_PARAMS_INVALID_YIELD_ERROR_MESSAGE =
  'route queryParams generators can only yield craftService dependencies or exposed dependency helpers.';
const ROUTE_QUERY_PARAMS_APP_START_ERROR_MESSAGE =
  'route queryParams generators do not support onAppStart(...).';

function createPathParamsParseStep(
  routePath: string,
  definitions: Record<string, AnyPathParamsDefinition>,
  canMatch?: CraftRouteCanMatchGuard,
): CraftRouteStepFactory {
  return function* (route, state) {
    for (const [paramName, definition] of Object.entries(definitions)) {
      const codec = definition.config.codec;
      if (!codec) continue;
      const rawValue = route.params[paramName];
      if (rawValue === undefined) continue;
      try {
        const decoded = codec.decode(rawValue);
        if (isCraftException(decoded)) {
          if (definition.config.fallbackValue !== undefined) continue;
          return {
            ...decoded,
            scope: 'parse',
            identifier: paramName,
            [decoded._tag]: decoded.payload,
          };
        }
      } catch (error) {
        if (definition.config.fallbackValue !== undefined) continue;
        return craftException(
          {
            _tag: 'PathParamDecodeError',
            scope: 'parse',
            identifier: paramName,
          },
          { name: paramName, value: rawValue, error },
        );
      }
    }
    if (!canMatch) return true;
    return yield* settlePublicGuardValue(
      routePath,
      'canMatch',
      (
        canMatch as unknown as (
          route: CraftRouteSnapshot,
          state: CraftRouterState,
        ) => unknown
      )(route, state),
    );
  };
}

function executeRouteQueryParamsFactory<Output>(
  _routePath: string,
  factory: RouteQueryParamsFactory<Output>,
): Output {
  const injector = inject(CraftInjector);

  return runInCraftContext(injector, () => {
    const result = factory();

    if (!isGenerator(result)) {
      return result as Output;
    }

    return runCraftGenerator({
      iterator: result,
      injector,
      hostScope: 'function',
      invalidYieldErrorMessage: ROUTE_QUERY_PARAMS_INVALID_YIELD_ERROR_MESSAGE,
      multipleAppStartErrorMessage: ROUTE_QUERY_PARAMS_APP_START_ERROR_MESSAGE,
      onAppStartNotSupportedErrorMessage:
        ROUTE_QUERY_PARAMS_APP_START_ERROR_MESSAGE,
    }).value as Output;
  });
}

function executeRoutePathParamsPrimitive<Output>(
  name: string,
  config: AnyPathParamsDefinition['config'],
  insertion?: AnyPathParamsDefinition['insertion'],
): Output {
  const injector = inject(CraftInjector);
  return runInCraftContext(injector, () => {
    const primitive = ɵcreatePathParamsPrimitive(name, config, insertion);
    return runCraftGenerator({
      iterator: primitive,
      injector,
      hostScope: 'function',
      invalidYieldErrorMessage:
        'pathParams generators can only yield craftService dependencies or exposed dependency helpers.',
      multipleAppStartErrorMessage:
        'pathParams generators do not support onAppStart(...).',
      onAppStartNotSupportedErrorMessage:
        'pathParams generators do not support onAppStart(...).',
    }).value as Output;
  });
}

/**
 * A route written inline under `children` is not part of the collection: it is
 * not compiled with the collection's route services, but its provider wiring
 * is the same as everywhere else. The wiring of its lazy target and what its
 * `.withProviders(...)` lists become the host route's `providers`; a callback
 * written for a nested route reads no collection helper.
 */
function compileInlineChild(child: unknown): unknown {
  if (typeof child !== 'object' || child === null) return child;
  const {
    providers: compiledProviders,
    ɵrouteTargetProviders: routeTargetProviders,
    providersFn,
    children,
    ...rest
  } = child as {
    providers?: readonly unknown[];
    ɵrouteTargetProviders?: readonly unknown[];
    providersFn?: (helpers: Record<string, unknown>) => readonly unknown[];
    children?: unknown;
  } & Record<string, unknown>;
  // A route that is already compiled (`childRoutes.toRoutes()`) carries its
  // real `providers`: they are kept as they are, then what a builder adds.
  const factoryProviders = providersFn ? providersFn({}) : [];
  const providers = [
    ...(Array.isArray(compiledProviders) ? compiledProviders : []),
    ...(routeTargetProviders ?? []),
    ...factoryProviders,
  ];
  return {
    ...rest,
    // Marks user providers apart from the wiring: see `ɵownProviders` in host/craft-router-runtime.ts.
    ...(factoryProviders.length > 0 ? { ɵownProviders: true } : {}),
    ...(Array.isArray(children)
      ? { children: children.map(compileInlineChild) }
      : {}),
    ...(providers.length > 0 ? { providers } : {}),
  };
}

function toCraftRouteStepFactory(
  routePath: string,
  guardName: 'canActivate' | 'canMatch',
  factory: unknown,
): CraftRouteStepFactory | undefined {
  if (typeof factory !== 'function') {
    return undefined;
  }

  return function* (route, state) {
    const result = factory(route, state);
    if (isGenerator(result)) {
      return yield* settlePublicGuardValue(routePath, guardName, yield* result);
    }
    return yield* settlePublicGuardValue(routePath, guardName, result);
  };
}

function isResourceLike(value: unknown): value is ResourceLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    'value' in value &&
    'hasException' in value &&
    'exceptions' in value
  );
}

// `holdUntil` names the query the target needs; the chain waits on it here. The
// generator is delegated to so its yields (DI requests) reach the driver, then
// every named query is settled — a business exception short-circuits to the
// route's `handleExceptions`, exactly like a `craftUntilSettled` in a guard.
function toHoldUntilStepFactory(
  routePath: string,
  holdUntil: CraftRouteHoldUntil | undefined,
): CraftRouteStepFactory | undefined {
  if (typeof holdUntil !== 'function') {
    return undefined;
  }

  return function* (route, state) {
    const target: unknown = yield* holdUntil(route, state);
    const resources: readonly unknown[] = Array.isArray(target)
      ? target
      : [target];

    for (const resource of resources) {
      if (!isResourceLike(resource)) {
        throw new Error(
          `Route "${routePath}" holdUntil must return a query (or a list of queries), e.g. \`holdUntil: function* () { return (yield* MyService()).myQuery; }\`.`,
        );
      }
      yield* craftUntilSettled(resource);
    }
  };
}

function* settlePublicGuardValue(
  routePath: string,
  guardName: 'canActivate' | 'canMatch',
  value: unknown,
): Generator<unknown, unknown, unknown> {
  if (value === undefined) {
    throw new Error(
      `Route "${routePath}" ${guardName} guard must not synchronously return undefined.`,
    );
  }

  if (isSignal(value)) {
    return yield {
      [GUARD_AWAIT_REQUEST_MARKER]: true,
      kind: 'promise',
      value: firstValueFrom(signalChanges(value), (next) => next !== undefined),
    };
  }

  if (isObservableLike(value)) {
    return yield {
      [GUARD_AWAIT_REQUEST_MARKER]: true,
      kind: 'promise',
      value: firstValueFrom(value, (next) => next !== undefined),
    };
  }

  if (value instanceof Promise) {
    return yield {
      [GUARD_AWAIT_REQUEST_MARKER]: true,
      kind: 'promise',
      value,
    };
  }

  return value;
}

function provideRouteValueService(
  serviceName: string,
  serviceApi: AnyRouteValueServiceApi,
  resolve: () => unknown,
): NamedBrandedServiceProvider<string, 'toProvide'> {
  const provideKey = `provide${serviceName}` as ProvideHelperName<string>;
  const provideHelper = serviceApi[provideKey];

  if (typeof provideHelper !== 'function') {
    throw new Error(`Route service "${serviceName}" is missing its provider.`);
  }

  return (
    provideHelper as (provided: {
      resolve: () => unknown;
    }) => NamedBrandedServiceProvider<string, 'toProvide'>
  )({ resolve });
}

function hasRouteLoadChildren(
  route: AnyCraftRouteDefinition,
): route is AnyCraftRouteDefinition & {
  loadChildren: (...args: any[]) => unknown;
} {
  return 'loadChildren' in route && typeof route.loadChildren === 'function';
}

function isCraftRoutesApp(value: unknown): value is CraftRoutesApp {
  return (
    typeof value === 'object' &&
    value !== null &&
    'toRoutes' in value &&
    typeof value.toRoutes === 'function' &&
    'META_DATA' in value
  );
}

function createLoadChildren(
  routePath: string,
  loadChildren: AnyCraftLazyRouteDefinition['loadChildren'],
): NonNullable<CraftCompiledRoute['loadChildren']> {
  return () =>
    loadRouteWithRetry(
      (helpers) => Promise.resolve(loadChildren(helpers)),
      'children',
      routePath,
    ).then((childRoutes) => {
      if (isCraftRoutesApp(childRoutes)) {
        return childRoutes.toRoutes();
      }

      if (Array.isArray(childRoutes)) {
        return childRoutes.map(compileInlineChild) as CraftCompiledRoute[];
      }

      throw new Error(
        `Route "${routePath}" loadChildren must return a craftRoutes routes object or a Craft compiled route array.`,
      );
    });
}

function createLoadComponent(
  routePath: string,
  loadComponent: CraftLoadComponent,
): CraftHostLoadComponent {
  return () =>
    loadRouteWithRetry(
      async (helpers) => {
        const result = loadComponent(helpers);
        return isObservableLike(result) ? firstValueFrom(result) : await result;
      },
      'component',
      routePath,
    );
}

// Authors a single route with fully-typed, route-scoped provider helpers.
// `craftRoute('query/:userId', { canActivate, ... }).withProviders(({ GuardedData }) => [...])`
// — the `.withProviders` callback receives service generators for the route's
// auto-provisioned tokens (guarded data, path params, query params, data), so a
// route-level provider can be built from them with full dependency tracking.
//
// Exception handlers are passed as a SEPARATE third argument (not a `def` field) so
// `Def` — and thus the union of codes reachable from `canActivate` / `canMatch` /
// `resolve` — is inferred from `def` *before* the handlers are contextually typed.
// A self-referential `def` field, or a conditional rest parameter, both collapse the
// union to `never` (the contextual type is needed before inference completes, or — for
// the rest tuple — an inline guard generator defers `Def` past the arity check).
// Two fixed-arity overloads sidestep both: the 3-arg form types the handlers exhaustively
// (full key autocomplete, rejects missing/extra codes, per-code `exception`/`payload`),
// the 2-arg form is for routes that throw no `craftException`s. A route that DOES throw
// but is authored with the 2-arg form is still caught after inference by
// {@link assertExhaustiveRouteExceptions} (the 2-arg return type carries no
// `handleExceptions`, so the reachable codes show up as unhandled).

// NOTE: the 3-arg `def` stays constrained to bare `object`. Narrowing its constraint
// (or intersecting the loader context into the `def` parameter) perturbs `Def`
// inference for an inline `canActivate`/`resolve` generator — the reachable exception
// union collapses and `handleExceptions` stops being exhaustiveness-checked. So the
// 3-arg form keeps annotating `helpers` explicitly
// (`loadComponent: ({ withRetry }: CraftRouteLazyLoadHelpers) => ...`). The 2-arg form
// has no such generators to infer, so it can carry the loader constraint (below) and
// type `helpers` for free.

// 3-arg form: the route's guards/resolve can throw — handlers are exhaustive over the
// reachable codes.
export function craftRoute<
  const Path extends string,
  const Def extends object,
  const Codes extends ExceptionCode<
    Extract<RouteExceptionUnion<Def>, AnyCraftException>
  > = ExceptionCode<Extract<RouteExceptionUnion<Def>, AnyCraftException>>,
  const Handlers extends object = TypedExceptionHandlers<
    Extract<RouteExceptionUnion<Def>, AnyCraftException>,
    Codes,
    ExceptionHandlerResults<Codes>
  >,
>(
  path: Path,
  def: CraftRouteDefinitionInput<Def> &
    PathParamsDefinitionCheck<Path, Def> &
    RouteHoldUntilDefinitionCheck<Def>,
  handlers: TypedExceptionHandlers<
    Extract<RouteExceptionUnion<Def>, AnyCraftException>,
    Codes,
    ExceptionHandlerResults<Codes>
  > &
    Handlers &
    MissingExceptionHandlers<
      Extract<RouteExceptionUnion<Def>, AnyCraftException>,
      Codes
    >,
): RouteWithProvidersBuilder<
  Simplify<
    Def & {
      path: Path;
      handleExceptions: Handlers;
    }
  >
>;
// 2-arg form: the route throws no `craftException`s, so no handlers are needed.
export function craftRoute<
  const Path extends string,
  const Def extends CraftRouteLoaderHelperConstraint,
>(
  path: Path,
  def: CraftRouteDefinitionInput<Def> &
    PathParamsDefinitionCheck<Path, Def> &
    RouteHoldUntilDefinitionCheck<Def>,
): RouteWithProvidersBuilder<Simplify<Def & { path: Path }>>;
export function craftRoute(
  path: string,
  def: object,
  handlers?: Record<string, any>,
): RouteWithProvidersBuilder<Record<string, unknown>> {
  const routeDefinition = {
    ...def,
    ...(handlers ? { handleExceptions: handlers } : {}),
    path,
  };

  Object.defineProperty(routeDefinition, 'withProviders', {
    value: (factory: (helpers: Record<string, unknown>) => unknown) => ({
      ...routeDefinition,
      providersFn: factory,
    }),
    enumerable: false,
  });

  return routeDefinition as unknown as RouteWithProvidersBuilder<
    Record<string, unknown>
  >;
}

export function craftRoutes<
  const Name extends string,
  const Routes extends readonly AnyCraftRouteDefinition[],
>(
  routeCollectionName: Name,
  routes: ValidateRoutePathParams<Routes>,
): CraftRoutesResult<Routes, Name> {
  const routeValueServices = new Map<string, AnyRouteValueServiceApi>();
  const helpers: Record<string, unknown> = {};
  const routesExportKey = toRouteCollectionExportName(routeCollectionName);

  for (const route of routes) {
    for (const paramName of extractRouteParamNames(route.path)) {
      const serviceName = toRouteParamServiceName(
        routeCollectionName,
        paramName,
      );
      registerRouteValueService(serviceName, serviceName, 'yield');
    }

    if (route.data !== undefined) {
      registerRouteValueService(
        toRouteCollectionDataServiceName(routeCollectionName, route.path),
      );
    }

    if (route.queryParams !== undefined) {
      registerRouteValueService(
        toRouteCollectionQueryParamsServiceName(
          routeCollectionName,
          route.path,
        ),
        toRouteCollectionQueryParamsServiceName(
          routeCollectionName,
          route.path,
        ),
        'yield',
      );
    }

    for (const paramName of Object.keys(route.pathParams ?? {})) {
      const serviceName = toRouteCollectionPathParamsServiceName(
        routeCollectionName,
        route.path,
        paramName,
      );
      registerRouteValueService(serviceName, serviceName, 'yield');
    }

    if (route.withLoaderViewTransitionImage !== undefined) {
      registerRouteValueService(
        toRouteCollectionViewTransitionServiceName(
          routeCollectionName,
          route.path,
        ),
        toViewTransitionInjectHelperName(routeCollectionName, route.path),
      );
    }

    if (route.canActivate !== undefined) {
      const serviceName = toRouteCollectionGuardedDataServiceName(
        routeCollectionName,
        route.path,
      );
      registerRouteValueService(serviceName, serviceName, 'yield');
    }

    if (route.resolve !== undefined) {
      registerRouteValueService(
        toRouteCollectionResolvedDataServiceName(
          routeCollectionName,
          route.path,
        ),
        toResolvedDataInjectHelperName(routeCollectionName, route.path),
      );
    }

    for (const code of Object.keys(route.handleExceptions ?? {})) {
      registerRouteValueService(
        toRouteCollectionExceptionServiceName(
          routeCollectionName,
          route.path,
          code,
        ),
        toExceptionInjectHelperName(routeCollectionName, route.path, code),
      );
    }
  }

  const META_DATA = routes.map((route) => {
    return {
      path: route.path,
      ...(route.pathParams ? { pathParams: route.pathParams } : {}),
    };
  }) as unknown as CraftRoutesMetaData<Routes, Name>;

  const craftedRoutes: CraftRoutesApp<Routes, Name> = {
    name: routeCollectionName,
    _routes: [] as unknown as Routes,
    toRoutes: () => routes.map((route, index) => toCraftRoute(route, index)),
    META_DATA,
    META_PATHS: META_DATA as unknown as CraftRoutesPathRegistry<Routes>,
  };

  const result = {
    [routesExportKey]: craftedRoutes,
    ...helpers,
  } as Record<string, unknown>;

  // `.withParent<ParentRoutes<'path'>>()` is type-only: it re-brands the result
  // (pinning the child to a mount path) but returns the very same object.
  result['withParent'] = () => result;

  return result as CraftRoutesResult<Routes, Name>;

  function registerRouteValueService(
    serviceName: string,
    helperName?: string,
    helperKind: 'inject' | 'yield' = 'inject',
  ): void {
    const serviceApi =
      routeValueServices.get(serviceName) ??
      createRouteValueService(serviceName);
    routeValueServices.set(serviceName, serviceApi);

    if (helperName) {
      if (helpers[helperName]) {
        return;
      }
      helpers[helperName] =
        helperKind === 'yield'
          ? (serviceApi as Record<string, unknown>)[serviceName]
          : getServiceMetaData(
              (serviceApi as Record<string, unknown>)[serviceName],
            ).inject;
    }
  }

  function toCraftRoute(
    route: AnyCraftRouteDefinition,
    routeIndex: number,
  ): CraftCompiledRoute {
    // A local accumulator, not the route contract: it is built up here and
    // only ever handed out as a fresh readonly array below.
    const autoProviders: unknown[] = [provideHostName('route:' + route.path)];

    for (const paramName of extractRouteParamNames(route.path)) {
      const serviceName = toRouteParamServiceName(
        routeCollectionName,
        paramName,
      );
      const routeService = routeValueServices.get(serviceName);

      if (!routeService) {
        continue;
      }

      autoProviders.push(
        provideRouteValueService(serviceName, routeService, () => {
          const paramsSignal = injectRouteParamsSignal(route.path);
          const paramsProvider = route.paramsProvider as
            | ((
                params: Signal<Record<string, string>>,
              ) => Record<string, unknown>)
            | undefined;
          const providedParams = paramsProvider?.(paramsSignal);

          if (providedParams && paramName in providedParams) {
            return providedParams[paramName];
          }

          return craftComputed(() => paramsSignal()[paramName]);
        }),
      );
    }

    if (route.data !== undefined) {
      const serviceName = toRouteCollectionDataServiceName(
        routeCollectionName,
        route.path,
      );
      const routeService = routeValueServices.get(serviceName);

      if (routeService) {
        autoProviders.push(
          provideRouteValueService(serviceName, routeService, () =>
            injectRouteDataSignal(route.path),
          ),
        );
      }
    }

    if (route.queryParams !== undefined) {
      const queryParamsFactory = route.queryParams;
      const serviceName = toRouteCollectionQueryParamsServiceName(
        routeCollectionName,
        route.path,
      );
      const routeService = routeValueServices.get(serviceName);

      if (routeService) {
        autoProviders.push(
          provideRouteValueService(serviceName, routeService, () =>
            executeRouteQueryParamsFactory(route.path, queryParamsFactory),
          ),
        );
      }
    }

    for (const [paramName, definition] of Object.entries(
      route.pathParams ?? {},
    )) {
      const serviceName = toRouteCollectionPathParamsServiceName(
        routeCollectionName,
        route.path,
        paramName,
      );
      const routeService = routeValueServices.get(serviceName);
      if (!routeService) continue;
      if (!ɵisPathParamsDefinition(definition)) {
        throw new Error(
          `Route "${route.path}" pathParams.${paramName} must be created with pathParams().`,
        );
      }
      autoProviders.push(
        provideRouteValueService(serviceName, routeService, () =>
          executeRoutePathParamsPrimitive(
            definition.name,
            definition.config,
            definition.insertion,
          ),
        ),
      );
    }

    if (route.withLoaderViewTransitionImage !== undefined) {
      const serviceName = toRouteCollectionViewTransitionServiceName(
        routeCollectionName,
        route.path,
      );
      const routeService = routeValueServices.get(serviceName);

      if (routeService) {
        // The typed route service is a thin re-export of the single global
        // view-transition sink the outlet publishes into; the generated helper
        // narrows it to the route's declared `Signal<T | null>`.
        autoProviders.push(
          provideRouteValueService(serviceName, routeService, () =>
            ɵinjectCraftViewTransition(),
          ),
        );
      }
    }

    let guardDataSignal: WritableSignal<unknown> | null = null;

    if (route.canActivate !== undefined) {
      const guardDataServiceName = toRouteCollectionGuardedDataServiceName(
        routeCollectionName,
        route.path,
      );
      const routeService = routeValueServices.get(guardDataServiceName);

      if (routeService) {
        // Until the guards have produced it the data is not a value: reading it
        // is a read that cannot settle yet, never `undefined`, nor what an
        // earlier activation left behind (the sink is overwritten by each).
        const sink = signal<unknown>(GUARD_DATA_NOT_PRODUCED);
        guardDataSignal = sink;
        const produced = craftComputed(() => {
          const data = sink();
          if (data === GUARD_DATA_NOT_PRODUCED) {
            throw new CraftNotSettled(guardDataServiceName);
          }
          return data;
        });

        autoProviders.push(
          provideRouteValueService(
            guardDataServiceName,
            routeService,
            () => produced,
          ),
        );
      }
    }

    let resolveDataSignal: WritableSignal<unknown> | null = null;

    if (route.resolve !== undefined) {
      const resolvedDataServiceName = toRouteCollectionResolvedDataServiceName(
        routeCollectionName,
        route.path,
      );
      const routeService = routeValueServices.get(resolvedDataServiceName);

      if (routeService) {
        resolveDataSignal = signal<unknown>(undefined);
        const capturedSignal = resolveDataSignal;

        autoProviders.push(
          provideRouteValueService(
            resolvedDataServiceName,
            routeService,
            () => capturedSignal,
          ),
        );
      }
    }

    const exceptionSinks: Record<string, WritableSignal<unknown | null>> = {};
    for (const code of Object.keys(route.handleExceptions ?? {})) {
      const serviceName = toRouteCollectionExceptionServiceName(
        routeCollectionName,
        route.path,
        code,
      );
      const routeService = routeValueServices.get(serviceName);
      if (!routeService) continue;

      const sink = signal<unknown | null>(null);
      exceptionSinks[code] = sink;
      autoProviders.push(
        provideRouteValueService(serviceName, routeService, () => sink),
      );
    }

    const {
      canActivate,
      canMatch,
      data: routeData,
      loadChildren,
      loadComponent,
      paramsProvider: _paramsProvider,
      providers: _providers,
      ɵrouteTargetProviders: routeTargetProviders,
      providersFn,
      queryParams: _queryParams,
      pathParams: _pathParams,
      redirectTo,
      resolve,
      holdUntil,
      handleExceptions,
      pendingComponent,
      errorComponent,
      stayMs,
      blankMs,
      pendingMinMs,
      reactiveGuards,
      resolveAfterParent,
      retainSearchParams,
      stripSearchParams,
      withLoaderViewTransitionImage,
      ...hostRoute
    } = route;
    const factoryProviders = providersFn
      ? providersFn(buildRouteProviderHelpers(route))
      : [];
    const resolvedRouteProviders = [
      ...(route.ssr ? [provideCraftSsrPolicy(route.ssr)] : []),
      ...(routeTargetProviders ?? []),
      ...factoryProviders,
    ];
    const wrappedLoadChildren =
      loadChildren && hasRouteLoadChildren(route)
        ? createLoadChildren(route.path, loadChildren)
        : undefined;
    const wrappedLoadComponent =
      loadComponent !== undefined
        ? createLoadComponent(route.path, loadComponent)
        : undefined;

    const hasCraftChain =
      canActivate !== undefined ||
      canMatch !== undefined ||
      resolve !== undefined ||
      holdUntil !== undefined ||
      retainSearchParams !== undefined ||
      stripSearchParams !== undefined ||
      Object.keys(route.pathParams ?? {}).length > 0;

    const craftMeta: CraftRouteMeta | undefined = hasCraftChain
      ? {
          match:
            Object.keys(route.pathParams ?? {}).length > 0
              ? createPathParamsParseStep(
                  route.path,
                  route.pathParams as Record<string, AnyPathParamsDefinition>,
                  canMatch,
                )
              : toCraftRouteStepFactory(route.path, 'canMatch', canMatch),
          guard: toCraftRouteStepFactory(
            route.path,
            'canActivate',
            canActivate,
          ),
          resolve: resolve as unknown as CraftRouteMeta['resolve'],
          holdUntil: toHoldUntilStepFactory(route.path, holdUntil),
          handleExceptions: (handleExceptions ??
            {}) as CraftRouteExceptionHandlerMap,
          pathParams: route.pathParams as
            | Record<string, AnyPathParamsDefinition>
            | undefined,
          guardDataSink: guardDataSignal,
          resolveDataSink: resolveDataSignal,
          exceptionSinks,
          pendingComponent,
          errorComponent,
          stayMs,
          blankMs,
          pendingMinMs,
          reactiveGuards: reactiveGuards ?? true,
          resolveAfterParent: resolveAfterParent === true,
          ...(retainSearchParams !== undefined ||
          stripSearchParams !== undefined
            ? {
                searchMiddleware: {
                  retain: retainSearchParams,
                  strip: stripSearchParams,
                },
              }
            : {}),
          withLoaderViewTransitionImage:
            withLoaderViewTransitionImage !== undefined,
        }
      : undefined;

    const mergedData =
      craftMeta !== undefined
        ? { ...(routeData ?? {}), [CRAFT_ROUTE_META]: craftMeta }
        : routeData;

    const inlineChildren = (hostRoute as { children?: unknown }).children;
    return {
      ...hostRoute,
      ...(Array.isArray(inlineChildren)
        ? { children: inlineChildren.map(compileInlineChild) }
        : {}),
      collection: routeCollectionName,
      ...(mergedData !== undefined ? { data: mergedData } : {}),
      ...(redirectTo !== undefined ? { redirectTo } : {}),
      loadChildren: wrappedLoadChildren,
      ...(wrappedLoadComponent !== undefined
        ? { loadComponent: wrappedLoadComponent }
        : {}),
      providers:
        autoProviders.length > 0 || resolvedRouteProviders.length
          ? [...autoProviders, ...resolvedRouteProviders]
          : undefined,
      // Marks user providers apart from the wiring: see `ɵownProviders` in host/craft-router-runtime.ts.
      ...(factoryProviders.length > 0 ? { ɵownProviders: true } : {}),
    } as CraftCompiledRoute;
  }

  function buildRouteProviderHelpers(
    route: AnyCraftRouteDefinition,
  ): Record<string, unknown> {
    const helpers: Record<string, unknown> = {};

    const addHelper = (helperKey: string, serviceName: string): void => {
      const routeService = routeValueServices.get(serviceName);
      if (routeService) {
        helpers[helperKey] = (routeService as Record<string, unknown>)[
          serviceName
        ];
      }
    };

    for (const paramName of extractRouteParamNames(route.path)) {
      addHelper(
        `${toParamServiceName(paramName)}Params`,
        toRouteParamServiceName(routeCollectionName, paramName),
      );
    }

    if (route.data !== undefined) {
      addHelper(
        'Data',
        toRouteCollectionDataServiceName(routeCollectionName, route.path),
      );
    }

    if (route.queryParams !== undefined) {
      addHelper(
        'QueryParams',
        toRouteCollectionQueryParamsServiceName(
          routeCollectionName,
          route.path,
        ),
      );
    }

    for (const paramName of Object.keys(route.pathParams ?? {})) {
      addHelper(
        `${toParamServiceName(paramName)}PathParams`,
        toRouteCollectionPathParamsServiceName(
          routeCollectionName,
          route.path,
          paramName,
        ),
      );
    }

    if (route.canActivate !== undefined) {
      addHelper(
        'GuardedData',
        toRouteCollectionGuardedDataServiceName(
          routeCollectionName,
          route.path,
        ),
      );
    }

    return helpers;
  }
}
