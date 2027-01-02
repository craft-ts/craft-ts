import type {
  CraftNavigateWhenCheck,
  CraftNavigateWhenTable,
} from './craft-navigate-when';
import {
  inject,
  CraftInjector,
  isSignal,
  runInCraftContext,
  type Signal,
} from './host/craft-compat';
import {
  ɵprovideCraftNavigations,
  type CraftAnswerChoice,
  type CraftAnsweredNames,
  type CraftAnsweredNavigationKeys,
  type CraftAnswerYields,
  type CraftAnswersCheck,
  type CraftNavigationsOfDeps,
  type CraftNavigationTable,
  type CraftRefusedTable,
  type CraftTableContext,
  type CraftTableRefusal,
  type CraftParentRouteAnswer,
} from './craft-navigation';
import type { UnionToIntersection } from './craft-service.shared';
import { ɵinjectCraftAppState } from './host/craft-app-state';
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
  ComponentDepsCarrier,
  CRAFT_COMPONENT_EXCEPTIONS,
  ComponentExceptionsCarrier,
  ComponentDepsOf,
  ExtractDeps,
  MissingProvidersFromDepsMap,
  UnknownComponentDependencies,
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
import { executeGeneratorCompatibleFactoryAsync } from './craft-program-runtime';
import type { CraftRouteExceptionHandlerMap } from './craft-guard-runtime';
import type {
  CraftErasedRoutesNeed,
  CraftNeedsCarrier,
  CraftNeedsKey,
  CraftNeedsOf,
  CraftNeedsOfProviders,
  CraftRouteListNeeds,
  CraftRoutesNeed,
  CraftScreenComponentOf,
  CraftScreenContractOf,
  CraftScreenNeed,
} from './app-needs';
import type {
  DepsMap,
  HttpDepsMapFromRequests,
  HttpRequestsFromComponentDeps,
  HttpRequestsFromDepsMap,
} from './http-requests-of-deps';
import {
  CRAFT_ROUTE_META,
  type CraftRouteMeta,
  type CraftSearchMiddleware,
  type CraftRouteStepFactory,
} from './craft-route-meta';
import { CRAFT_ROUTE_SINKS, type CraftRouteSink } from './craft-route-sinks';
import { craftUntilSettled, type ResourceLike } from './craft-until-settled';
import { CRAFT_REGISTRATION_TARGET } from './craft-register-for-runtime';
import { ɵinjectCraftViewTransition } from './craft-view-transition';
import type { ViewTransitionPayloadDef } from './craft-view-transition';
import type {
  CraftExceptionComponentInput,
  CraftPendingComponentInput,
  CraftExceptionHandler,
  CraftExceptionOutcome,
  RouteExceptionUnion,
} from './craft-route-exceptions';
import { getServiceMetaData, ɵcraftValueService } from './craft-service';
import type { ProvidedServiceNames } from './provided-service-names';
import type {
  IsAnyContract,
  NamesMatchingProvidedValues,
} from './provided-value-discharge';
import type {
  SERVICE_HELPER_DEPENDENCIES,
  CompleteServiceDependencyMapFromYielded,
  NamedBrandedServiceProvider,
  ServiceDependencyMapFromYielded,
  ServiceTrackingMetadata,
  ServiceYieldRequest,
} from './craft-service';
import {
  CRAFT_SERVICE_PROVIDER_BRAND,
  type MergeObjectUnion,
  type Simplify,
  type UnionToTuple,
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
import type {
  CraftRouteHead,
  CraftRouteHeadDefinition,
} from './craft-route-head-host';
import { provideCraftSsrPolicy, type CraftSsrPolicy } from './craft-ssr';
import {
  ɵcreatePathParamsPrimitive,
  ɵisPathParamsDefinition,
  ɵprovidePathParamsDefinition,
  type AnyPathParamsDefinition,
  type PathParamsDefinition,
  type PathParamsServiceName,
} from './path-params';
import {
  ɵisQueryParamsDefinition,
  ɵqueryParamsDefinitionInternals,
  type AnyQueryParamsDefinition,
  type QueryParamsDefinition,
} from './query-params';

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
  // A host resolver map has no place on a craft route: a route names the query
  // it waits for with `holdUntil` (see `CraftRouteUxFields`).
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
      : RouteDefinition extends {
            loadComponent: (...args: never[]) => infer Out;
          }
        ? typeof CRAFT_COMPONENT_DEPS extends keyof Awaited<Out>
          ? ComponentDepsOf<Awaited<Out>>
          : {}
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
type RouteGuardedDataServiceName<Path extends string> =
  `${RouteBaseServiceName<Path>}GuardedData`;
type RouteCollectionGuardedDataServiceName<
  Name extends string,
  Path extends string,
> = `${RouteCollectionServiceName<Name>}${RouteGuardedDataServiceName<Path>}`;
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

/** What a guard ends up answering, whatever it is wrapped in. */
export type UnwrapCanActivateReturn<T> =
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

type RouteExceptionOutput<RouteDefinition, Code extends string> = Signal<
  Extract<
    Extract<RouteExceptionUnion<RouteDefinition>, AnyCraftException>,
    { _tag: Code }
  >
>;

// The `queryParams` definitions a route declares, as a union.
type QueryParamsDefinitionUnion<RouteDefinition> = RouteDefinition extends {
  queryParams: infer Definitions extends readonly AnyQueryParamsDefinition[];
}
  ? Definitions[number]
  : never;

// The keys those definitions own, for the typed navigation of the route.
type QueryParamsKeys<RouteDefinition> =
  QueryParamsDefinitionUnion<RouteDefinition> extends infer Definition
    ? Definition extends QueryParamsDefinition<
        infer _Name,
        infer Keys,
        infer _Output,
        infer _Yielded
      >
      ? Keys
      : never
    : never;

// The service names of those definitions: what the route provides to its page.
type QueryParamsServiceNames<RouteDefinition> =
  QueryParamsDefinitionUnion<RouteDefinition> extends infer Definition
    ? Definition extends QueryParamsDefinition<
        infer Name,
        infer _Keys,
        infer _Output,
        infer _Yielded
      >
      ? Name
      : never
    : never;

type QueryParamsYieldHelpers<
  Routes extends readonly AnyCraftRouteDefinition[],
> = [QueryParamsDefinitionUnion<Routes[number]>] extends [never]
  ? {}
  : QueryParamsDefinitionUnion<Routes[number]> extends infer Definition
    ? Definition extends QueryParamsDefinition<
        infer ServiceName,
        infer _Keys,
        infer _Output,
        infer _Yielded
      >
      ? { [Key in ServiceName]: Definition }
      : {}
    : {};

type RoutePathParamsServiceNames<RouteDefinition> =
  RoutePathParamsDefinitions<RouteDefinition>[keyof RoutePathParamsDefinitions<RouteDefinition>] extends infer Definition
    ? Definition extends PathParamsDefinition<
        infer Name,
        infer _Value,
        infer _Encoded,
        infer _Insertions
      >
      ? PathParamsServiceName<Name>
      : never
    : never;

type QueryValue<D, K> = D extends { readonly ɵqueryValues?: infer V }
  ? K extends keyof V
    ? V[K]
    : never
  : never;
type QueryParamsMetaDataField<RouteDefinition> = [
  QueryParamsDefinitionUnion<RouteDefinition>,
] extends [never]
  ? {}
  : {
      queryParams: Simplify<{
        [Key in QueryParamsKeys<RouteDefinition>]:
          | string
          | QueryValue<QueryParamsDefinitionUnion<RouteDefinition>, Key>;
      }>;
    };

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
  ComponentDeps = ComponentDepsMap<RouteDefinition>,
> = {
  [Key in Extract<
    keyof PublicPropertiesMap<ComponentDeps>,
    string
  >]: Key extends keyof RouteProvidedPublicPropertyValuesWithInherited<
    RouteDefinition,
    InheritedPublicProperties
  >
    ? RouteProvidedPublicPropertyValuesWithInherited<
        RouteDefinition,
        InheritedPublicProperties
      >[Key] extends PublicPropertyValue<
        PublicPropertiesMap<ComponentDeps>[Key]
      >
      ? Key
      : never
    : never;
}[Extract<keyof PublicPropertiesMap<ComponentDeps>, string>];

type UnmatchedRoutePublicProperties<
  RouteDefinition,
  InheritedPublicProperties extends object = {},
  ComponentDeps = ComponentDepsMap<RouteDefinition>,
> = Simplify<
  Omit<
    PublicPropertiesMap<ComponentDeps>,
    RouteSatisfiedPublicPropertyNames<
      RouteDefinition,
      InheritedPublicProperties,
      ComponentDeps
    >
  >
>;

type RemainingRoutePublicProperties<
  RouteDefinition,
  InheritedPublicProperties extends object = {},
  ComponentDeps = ComponentDepsMap<RouteDefinition>,
> = UnmatchedRoutePublicProperties<
  RouteDefinition,
  InheritedPublicProperties,
  ComponentDeps
>;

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

// Only the names a provider list proves count (see `ProvidedServiceNames`): a
// conditional or widened list, an unbranded provider, or one whose name widened
// to `string`, takes nothing off the providers a route is still missing.
type RouteProvidedServiceNames<Providers> = ProvidedServiceNames<
  RouteProvidersArray<Providers>
>;

// The services yielded inside callback-form providers (read off each branded
// provider's tracked `Yielded`), surfaced as a dependency map for the cascade.
type RouteProvidersYielded<Providers> =
  RouteProvidersArray<Providers> extends readonly (infer Entry)[]
    ? typeof CRAFT_SERVICE_PROVIDER_BRAND extends keyof Entry
      ? Entry extends {
          readonly [CRAFT_SERVICE_PROVIDER_BRAND]?: { yielded: infer Yielded };
        }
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
  | ([RouteGuardedDataOutput<RouteDefinition>] extends [never]
      ? never
      : RouteCollectionGuardedDataServiceName<
          RouteCollectionName,
          RoutePath<RouteDefinition>
        >)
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

// The generators among what a function returns: a condition may return one on
// one side, and a plain value on the other.
type GeneratorBranches<Result> = Extract<Result, Generator<any, any, any>>;

type IsGeneratorReturn<Result> = [GeneratorBranches<Result>] extends [never]
  ? false
  : true;

type HasGeneratorGuard<RouteDefinition> = true extends
  | IsGeneratorReturn<GuardReturn<GuardOf<RouteDefinition, 'canActivate'>>>
  | IsGeneratorReturn<GuardReturn<GuardOf<RouteDefinition, 'canMatch'>>>
  ? true
  : false;

type GuardDependenciesFromReturn<Result> = [GeneratorBranches<Result>] extends [
  never,
]
  ? {}
  : GeneratorBranches<Result> extends Generator<infer Yielded, any, any>
    ? CompleteServiceDependencyMapFromYielded<Yielded>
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

/** Service dependencies yielded by the answers of a route's navigations. */
type RouteNavigationHandlerDepsMap<RouteDefinition> = RouteDefinition extends {
  handleNavigations: infer Handlers extends object;
}
  ? ServiceDependencyMapFromYielded<
      {
        [Name in keyof Handlers]: CraftAnswerYields<Handlers[Name]>;
      }[keyof Handlers]
    >
  : {};

/** Service dependencies yielded by a route's `navigateWhen`. */
type RouteNavigateWhenDepsMap<RouteDefinition> = RouteDefinition extends {
  navigateWhen: infer Reactions extends object;
}
  ? ServiceDependencyMapFromYielded<
      {
        [Name in keyof Reactions]: CraftAnswerYields<Reactions[Name]>;
      }[keyof Reactions]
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

// Services a route's `head` `yield*`s, exposed like those of `holdUntil`.
type RouteHeadDepsMap<RouteDefinition> = RouteDefinition extends {
  head: CraftRouteHeadDefinition<
    () => Generator<infer Yielded, CraftRouteHead, unknown>
  >;
}
  ? ServiceDependencyMapFromYielded<Yielded>
  : {};

type QueryParamsDepsMap<RouteDefinition> = [
  QueryParamsDefinitionUnion<RouteDefinition>,
] extends [never]
  ? {}
  : Simplify<
      MergeObjectUnion<
        QueryParamsDefinitionUnion<RouteDefinition> extends infer Definition
          ? Definition extends QueryParamsDefinition<
              infer _Name,
              infer _Keys,
              infer Output,
              infer Yielded
            >
            ? QueryParamsDependenciesFromReturn<
                Generator<Yielded, Output, unknown>
              >
            : never
          : never
      >
    >;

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

// Services read by the functions of a route — everything but its page — as a
// union of maps. The one list: the metadata merges it, the quick test of the
// start check reads its members one by one.
type RouteFunctionsDeps<RouteDefinition> =
  | RouteGuardDepsMap<RouteDefinition>
  | RouteHoldUntilDepsMap<RouteDefinition>
  | RouteHeadDepsMap<RouteDefinition>
  | RouteExceptionHandlerDepsMap<RouteDefinition>
  | RouteNavigationHandlerDepsMap<RouteDefinition>
  | RouteNavigateWhenDepsMap<RouteDefinition>
  | QueryParamsDepsMap<RouteDefinition>
  | RouteRedirectToDepsMap<RouteDefinition>
  | RouteProvidersDepsMap<RouteDefinition>;

type RouteFunctionsDepsMap<RouteDefinition> = Simplify<
  MergeObjectUnion<RouteFunctionsDeps<RouteDefinition>>
>;

type RouteDepsMap<RouteDefinition> = Simplify<
  MergeObjectUnion<
    | DepsMap<ComponentDepsMap<RouteDefinition>>
    | RouteFunctionsDepsMap<RouteDefinition>
  >
>;

// What the provider lists of a route prove.
type RouteProviderListNames<RouteDefinition> =
  | RouteProvidedServiceNames<
      RouteDefinition extends { providers: infer Providers } ? Providers : never
    >
  | RouteProvidedServiceNames<
      RouteDefinition extends { providersFn: infer Providers }
        ? Providers
        : never
    >;

// What the route provides to the components it renders, and to its children:
// its auto-provisioned services, the definitions listed in `queryParams` and
// `pathParams` (read by `yield* definition()`), and its own providers. The
// route-base helper names (`<Param>Params`, `Data`, …) are not part of it: they
// only name what the `.withProviders(...)` callback may yield, so a component
// needing a service that merely bears such a name is still missing it. See
// `RouteResolvedDepsMap`.
type RouteSelfProvidedServiceNames<
  RouteDefinition,
  RouteCollectionName extends string,
> =
  | RouteAutoProvidedServiceNames<RouteDefinition, RouteCollectionName>
  | RouteAnsweredNavigationKeys<RouteDefinition>
  | QueryParamsServiceNames<RouteDefinition>
  | RoutePathParamsServiceNames<RouteDefinition>
  | RouteProviderListNames<RouteDefinition>;

/** The navigations a route answers, for its page, its screens and its children. */
type RouteAnsweredNavigationKeys<RouteDefinition> = RouteDefinition extends {
  handleNavigations: infer Handlers extends object;
}
  ? CraftAnsweredNavigationKeys<Handlers>
  : never;

/**
 * The service names one route provides to the components it renders: the
 * definitions it lists in `queryParams` and `pathParams`, and what its
 * `.withProviders(...)` returns. Give it to `RouteCheckedDI` as the available
 * provider names of a hand-written per-route proof:
 *
 * ```ts
 * type Provided = RouteProvidedNamesOf<typeof contactsRoute>;
 * type _Check = RouteCheckedDI<ComponentDepsOf<typeof Page>, AppNames | Provided>;
 * ```
 */
export type RouteProvidedNamesOf<RouteDefinition> =
  | RouteAnsweredNavigationKeys<RouteDefinition>
  | QueryParamsServiceNames<RouteDefinition>
  | RoutePathParamsServiceNames<RouteDefinition>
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
    // Satisfied by the route itself: the helpers of `.withProviders(...)`.
    | RouteSelfProvidedBaseNames<RouteDefinition>
  >
>;

type RouteResolvedMissingProviderMap<
  RouteDefinition,
  RouteCollectionName extends string,
  InheritedServiceNames extends string = never,
> = Simplify<
  StripRouteProvidedDepsMap<
    MissingProviderMap<ComponentDepsMap<RouteDefinition>>,
    | RenderedServiceNames<InheritedServiceNames>
    | RouteSelfProvidedServiceNames<RouteDefinition, RouteCollectionName>
  >
>;

type RouteHttpDepsMap<RouteDefinition> = HttpDepsMapFromRequests<
  | HttpRequestsFromComponentDeps<ComponentDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteGuardDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteHoldUntilDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteHeadDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteExceptionHandlerDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteNavigationHandlerDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<RouteNavigateWhenDepsMap<RouteDefinition>>
  | HttpRequestsFromDepsMap<QueryParamsDepsMap<RouteDefinition>>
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
    : RouteDefinition extends
          | { handleExceptions: object }
          | { handleNavigations: object }
          | { navigateWhen: object }
      ? true
      : RouteDefinition extends
            | { holdUntil: CraftRouteHoldUntil }
            | { head: CraftRouteHeadDefinition }
        ? true
        : HasGeneratorGuard<RouteDefinition> extends true
          ? true
          : [QueryParamsDefinitionUnion<RouteDefinition>] extends [never]
            ? keyof RoutePathParamsDefinitions<RouteDefinition> extends never
              ? HasRedirectToGenerator<RouteDefinition> extends true
                ? true
                : false
              : true
            : true;

export type ResolveCraftRouteComponentDeps<RouteDefinition> = Simplify<
  Omit<
    ComponentDepsMap<RouteDefinition>,
    | 'deps'
    | 'propertiesDeps'
    | 'missingProvider'
    | 'publicProperties'
    | 'childHttpDeps'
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
> = WithRouteFunctionsMissingProviders<
  MergeRouteMissingProviderValues<
    InheritedMissingProviders,
    RouteResolvedMissingProviderMap<
      RouteDefinition,
      RouteCollectionName,
      InheritedServiceNames
    >
  >,
  RouteDefinition,
  RouteCollectionName,
  InheritedServiceNames
>;

// The check reads `missingProvider` when an entry has one, and only then
// ignores `deps`: a page that misses a service must not hide what the guards,
// the head or the navigation answers of its route miss.
type WithRouteFunctionsMissingProviders<
  PageMissingProviders extends object,
  RouteDefinition,
  RouteCollectionName extends string,
  InheritedServiceNames extends string,
> = [keyof PageMissingProviders] extends [never]
  ? {}
  : MergeRouteMissingProviderValues<
      StripRouteProvidedDepsMap<
        MissingProvidersFromDepsMap<RouteFunctionsDepsMap<RouteDefinition>>,
        | InheritedServiceNames
        | RouteSelfProvidedServiceNames<RouteDefinition, RouteCollectionName>
        | RouteSelfProvidedBaseNames<RouteDefinition>
      >,
      PageMissingProviders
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
    | 'deps'
    | 'propertiesDeps'
    | 'missingProvider'
    | 'publicProperties'
    | 'childHttpDeps'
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
  } & QueryParamsMetaDataField<RouteDefinition> &
    RoutePathParamsMetaDataField<RouteDefinition> &
    RouteScreensField<
      RouteDefinition,
      RouteCollectionName,
      InheritedServiceNames,
      InheritedPublicProperties
    > &
    ResolveCraftRouteMetaDataComponentDeps<
      RouteDefinition,
      RouteCollectionName,
      InheritedServiceNames,
      InheritedPublicProperties,
      InheritedMissingProviders,
      InheritedHttpDeps
    >
>;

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
 * Compile-time check of a route definition's `holdUntil` field: `unknown` when fine, otherwise an object that names what to write.
 */
type RouteHoldUntilDefinitionCheck<Def> = 'holdUntil' extends keyof Def
  ? [HoldUntilReturnOf<Def>] extends [CraftRouteHoldUntilTarget]
    ? unknown
    : {
        readonly [HOLD_UNTIL_MUST_RETURN_A_QUERY]: '`holdUntil` must return a query (or a list of queries): `holdUntil: function* () { return (yield* MyService()).myQuery; }` — name the query, do not await it.';
      }
  : unknown;

declare const ROUTE_CHILDREN_MUST_BE_COMPILED: unique symbol;

/**
 * Compile-time check of a route definition's `children`: only what a
 * `craftRoutes` compiled (`childRoutes.toRoutes()`) is accepted. A level of
 * routes is a collection; a `craftRoute(...)` written inline is not one, so its
 * guards, `holdUntil` and providers would never run.
 */
type RouteChildrenDefinitionCheck<Def> = Def extends {
  children: infer Children;
}
  ? [Children] extends [readonly { readonly collection: string }[]]
    ? unknown
    : {
        readonly ERROR_inline_route_children_are_not_compiled: "A level of routes is a craftRoutes collection: declare the children in a neighbouring `const { childRoutes } = craftRoutes('child', [craftRoute(...)])` and write `children: childRoutes.toRoutes()`.";
        readonly [ROUTE_CHILDREN_MUST_BE_COMPILED]: true;
      }
  : unknown;

declare const CAN_DEACTIVATE_IS_NEVER_CALLED: unique symbol;

// Distributed over a union of definitions, so one member declaring the key is
// enough. `canDeactivate?: undefined` is the same as leaving it out.
type DeclaredCanDeactivate<Def> = Def extends unknown
  ? 'canDeactivate' extends keyof Def
    ? Exclude<Def['canDeactivate'], undefined>
    : never
  : never;

/**
 * Compile-time refusal of `canDeactivate`: the router has no such step, so the function would never run.
 */
type RouteCanDeactivateDefinitionCheck<Def> = [
  DeclaredCanDeactivate<Def>,
] extends [never]
  ? unknown
  : {
      readonly canDeactivate: '`canDeactivate` does not exist and is never called: hold the page back from inside it with `router.block({ when })`.';
      readonly [CAN_DEACTIVATE_IS_NEVER_CALLED]: true;
    };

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
  /**
   * Holds the route's target back until a query is settled: returns the query
   * (or a list of queries) the target reads, and the outlet mounts the
   * component only once it has a value. A business exception of the query
   * flows into `handleExceptions`.
   */
  holdUntil?: CraftRouteHoldUntil;
  /**
   * Title, description, canonical, alternates and JSON-LD of the page:
   * `head: craftRouteHead(function* () { ... return { title } })`. Evaluated once the page is
   * shown, then followed while the route is active.
   */
  head?: CraftRouteHeadDefinition;
  handleExceptions?: object;
  /**
   * What each named navigation of the page does: `a('back', …)` in the page is
   * `back: () => ({ to: 'home' })` here. The names and their data come from the
   * component. See {@link CraftNavigationHandler}, `historyBack` and
   * `parentRoute`.
   */
  handleNavigations?: CraftNavigationTable;
  /**
   * When the route leaves its page by itself: `orderPaid` returns the page to
   * go to once the order is paid, and `undefined` until then. It fires when a
   * reaction goes from nothing to a destination while the page is on screen,
   * never for what was already true on arrival. The page left is replaced in the
   * history; `replaceUrl: false` keeps it.
   */
  navigateWhen?: CraftNavigateWhenTable;
  pendingComponent?: CraftPendingComponentInput;
  errorComponent?: CraftExceptionComponentInput;
  stayMs?: number;
  blankMs?: number;
  pendingMinMs?: number;
  reactiveGuards?: boolean;
  /**
   * By default a child route's `canActivate` / `holdUntil` start as soon as the
   * parent's guards have passed, in parallel with the parent's own `holdUntil`
   * (the cost of a nested route is the slowest hold, not their sum). Set
   * `true` when this route's guards or hold need what only exists once the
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
      queryParams?: readonly AnyQueryParamsDefinition[];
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
      queryParams?: readonly AnyQueryParamsDefinition[];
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
  queryParams?: readonly AnyQueryParamsDefinition[];
  pathParams?: Record<string, AnyPathParamsDefinition>;
  canActivate?: CraftRouteCanActivateGuard;
  canMatch?: CraftRouteCanMatchGuard;
  holdUntil?: CraftRouteHoldUntil;
  head?: CraftRouteHeadDefinition;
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

// Two definitions of one route cannot own the same key: the URL has one value
// for it. The message names the key and both definitions.
type QueryParamsCollision<
  Definitions extends readonly unknown[],
  Owners extends Record<string, string> = {},
> = Definitions extends readonly [infer Head, ...infer Tail]
  ? Head extends QueryParamsDefinition<
      infer Name,
      infer Keys,
      infer _Output,
      infer _Yielded
    >
    ? Extract<Keys, keyof Owners> extends infer Duplicate extends string
      ? [Duplicate] extends [never]
        ? QueryParamsCollision<Tail, Owners & { [Key in Keys]: Name }>
        : `queryParams: the key "${Duplicate}" is declared by both ${Owners[Duplicate & keyof Owners]} and ${Name}: give one of them another key`
      : never
    : never
  : never;

type QueryParamsDefinitionsCheck<Def> = Def extends {
  queryParams: infer Definitions extends readonly AnyQueryParamsDefinition[];
}
  ? [QueryParamsCollision<Definitions>] extends [never]
    ? unknown
    : { queryParams: QueryParamsCollision<Definitions> }
  : unknown;

type ValidateRoutePathParams<
  Routes extends readonly AnyCraftRouteDefinition[],
> = {
  [Index in keyof Routes]: Routes[Index] extends {
    path: infer Path extends string;
  }
    ? Routes[Index] &
        PathParamsDefinitionCheck<Path, Routes[Index]> &
        QueryParamsDefinitionsCheck<Routes[Index]> &
        RouteChildrenDefinitionCheck<Routes[Index]>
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
  // These route UX fields are part of the contextual constraint too. Leaving
  // them out makes an inline lazy route with path/query definitions infer only
  // the helper-shaped subset of its definition, losing its component target.
  pendingComponent?: CraftPendingComponentInput;
  errorComponent?: CraftExceptionComponentInput;
  // Keeps `to: 'home'` a path instead of a string.
  handleNavigations?: CraftTableContext<CraftNavigationTable[string]>;
  navigateWhen?: CraftTableContext<CraftNavigateWhenTable[string]>;
  stayMs?: number;
  blankMs?: number;
  pendingMinMs?: number;
  reactiveGuards?: boolean;
  resolveAfterParent?: boolean;
  retainSearchParams?: CraftSearchMiddleware['retain'];
  stripSearchParams?: CraftSearchMiddleware['strip'];
  loadComponent?: (helpers: CraftRouteLazyLoadHelpers) => unknown;
  loadChildren?: (helpers: CraftRouteLazyLoadHelpers) => unknown;
  // Without these, a route that has none of the other keys shares nothing with
  // this type, and TypeScript refuses it.
  children?: unknown;
  data?: Data;
  redirectTo?: unknown;
  pathParams?: Record<string, AnyPathParamsDefinition>;
  queryParams?: readonly AnyQueryParamsDefinition[];
  canActivate?: CraftRouteCanActivateGuard;
  canMatch?: CraftRouteCanMatchGuard;
  holdUntil?: CraftRouteHoldUntil;
  head?: CraftRouteHeadDefinition;
};

/**
 * Beside an inline guard, `Def` is still `object` when the literal is first
 * compared: its other fields would be refused as unknown ones.
 */
type AnyRouteField = { readonly [Field: string]: unknown };

/** What the children of a route give to infer from: see {@link NavigationsBelow}. */
type RouteChildrenInput<Children, Loaded> = {
  children?: Children;
  loadChildren?: (...args: never[]) => Loaded;
};

/** What a route's own components give to infer from: see {@link NavigationsOfPage}. */
type RouteScreensInput<Page, Pending, Failed> = {
  component?: Page;
  pendingComponent?: Pending;
  errorComponent?: Failed;
};

/** A screen typed `never`, as a cast makes it, says nothing of its links. */
type NavigationsOfScreen<Input> = [Input] extends [never]
  ? {}
  : [CraftScreenComponentOf<Input>] extends [never]
    ? {}
    : CraftNavigationsOfDeps<ComponentDepsOf<CraftScreenComponentOf<Input>>>;

/** The navigations of the components given to `renderComponent(...)`. */
type NavigationsOfHandlers<Handlers> =
  UnionToIntersection<
    {
      [Code in keyof Handlers]: RenderedByHandler<
        Handlers[Code]
      > extends infer Component
        ? [Component] extends [never]
          ? never
          : CraftNavigationsOfDeps<CraftScreenContractOf<Component>>
        : never;
    }[keyof Handlers]
  > extends infer Navigations extends object
    ? Navigations
    : {};

/** The navigations a route must answer: its page's and its own screens'. */
type NavigationsOfPage<
  Deps,
  Page,
  Pending,
  Failed,
  Handlers = {},
> = CraftNavigationsOfDeps<Deps> &
  NavigationsOfScreen<Page> &
  NavigationsOfScreen<Pending> &
  NavigationsOfScreen<Failed> &
  NavigationsOfHandlers<Handlers>;

/** The navigations the routes of one level leave to the route above them. */
type NavigationsLeftByRoutes<Routes> = UnionToIntersection<
  Routes extends readonly unknown[]
    ? {
        [Index in keyof Routes]: NavigationsLeftByRoute<Routes[Index]>;
      }[number]
    : never
>;

type NavigationsLeftByRoute<Route> = Omit<
  CraftNavigationsOfDeps<ComponentDepsMap<Route>> &
    NavigationsOfScreen<
      Route extends { pendingComponent: infer Pending } ? Pending : never
    > &
    NavigationsOfScreen<
      Route extends { errorComponent: infer Failed } ? Failed : never
    > &
    NavigationsOfHandlers<
      Route extends { handleExceptions: infer Handlers } ? Handlers : {}
    > &
    NavigationsBelow<
      Route extends { children: infer Children } ? Children : never,
      Route extends { loadChildren: (...args: never[]) => infer Loaded }
        ? Loaded
        : never
    >,
  Route extends { handleNavigations: infer Handlers }
    ? CraftAnsweredNames<Handlers>
    : never
>;

/** The navigations the children of a route leave to it: `parentRoute`. */
type NavigationsBelow<Children, Loaded> = [Children, Loaded] extends [
  never,
  never,
]
  ? {}
  : NavigationsLeftByRoutes<
        | RoutesOfNeeds<CompiledChildrenNeeds<{ children: Children }>>
        | RoutesOfNeeds<CompiledChildrenNeeds<{ loadChildren: () => Loaded }>>
        | LoadChildrenRoutes<{ loadChildren: () => Loaded }>
      > extends infer Below extends object
    ? Below
    : {};

type RoutesOfNeeds<Needs> =
  Needs extends CraftRoutesNeed<infer Routes, infer _Name> ? Routes : never;

/** Why a name of the table is not a navigation: nobody asks for it, or nobody sees who does. */
type UnknownAnswer<Def, Name extends string> =
  CraftErasedRoutesNeed extends CompiledChildrenNeeds<Def>
    ? `The links of the child routes are not visible here. Fix: load them from a collection, loadChildren: async () => childRoutes.toRoutes(), with childRoutes from craftRoutes(...)`
    : Def extends { loadComponent: unknown }
      ? typeof CRAFT_COMPONENT_DEPS extends keyof Def
        ? NoLinkNamed<Name>
        : `The links of the page are not visible here. Fix: ...loadCraftComponent(() => import('./page')) instead of loadComponent`
      : NoLinkNamed<Name>;

type NoLinkNamed<Name extends string> =
  `No link of this page, nor of its child routes, is named "${Name}"`;

/** The table each form of the definition holds, `undefined` for one without. */
type RouteTables<Def, Field extends string> = Def extends unknown
  ? Field extends keyof Def
    ? Def[Field]
    : undefined
  : never;

/** Refuses the table that cannot be read, before anything it says is checked. */
type RouteTableCheck<
  Def,
  Field extends string,
  Choice extends string,
  Asked extends PropertyKey,
> = [RouteTables<Def, Field>] extends [undefined]
  ? unknown
  : RouteTableRefusal<Def, Field, Choice, Asked> extends infer Refusal
    ? [Refusal] extends [never]
      ? unknown
      : { [Name in Field]: CraftRefusedTable<Refusal> }
    : never;

type RouteTableRefusal<
  Def,
  Field extends string,
  Choice extends string,
  Asked extends PropertyKey,
> = CraftTableRefusal<RouteTables<Def, Field>, Choice, Asked>;

type AnsweredBy<Handler> = Handler | CraftParentRouteAnswer;

/**
 * What `handleNavigations` must be: one answer per navigation of the page, and,
 * if the route wants to, one per navigation its children left to it.
 */
type RouteNavigationsCheck<Def, Own, Below> = RouteTableCheck<
  Def,
  'handleNavigations',
  CraftAnswerChoice,
  keyof Below
> &
  ([keyof Own] extends [never]
    ? unknown
    : { handleNavigations: { [Name in keyof Own]: AnsweredBy<Own[Name]> } }) &
  ([keyof Below] extends [never]
    ? unknown
    : {
        handleNavigations?: { [Name in keyof Below]?: AnsweredBy<Below[Name]> };
      }) &
  (Def extends { handleNavigations: infer Handlers }
    ? [Exclude<keyof Handlers, keyof Own | keyof Below>] extends [never]
      ? unknown
      : {
          handleNavigations: {
            [Name in Exclude<
              keyof Handlers,
              keyof Own | keyof Below
            >]: UnknownAnswer<Def, Name & string>;
          };
        }
    : unknown) &
  (Def extends { handleNavigations: infer Handlers }
    ? { handleNavigations: CraftAnswersCheck<Handlers> }
    : unknown);

/**
 * What each reaction of `navigateWhen` must be. No link asks for a reaction: an
 * empty table is always refused, it may be a choice TypeScript has reduced.
 */
type RouteNavigateWhenCheck<Def> = RouteTableCheck<
  Def,
  'navigateWhen',
  'leave: () => ok ? … : undefined',
  'leave'
> &
  (Def extends { navigateWhen: infer Reactions }
    ? { navigateWhen: CraftNavigateWhenCheck<Reactions> }
    : unknown);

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
          queryParams: infer QueryParams extends
            readonly AnyQueryParamsDefinition[];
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
          holdUntil: infer HoldUntil extends CraftRouteHoldUntil;
        }
          ? { holdUntil: HoldUntil }
          : {}) &
        (RouteDefinition extends {
          head: infer Head extends CraftRouteHeadDefinition;
        }
          ? { head: Head }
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
  | Promise<CraftRouteConfig[]>
  | Generator<
      unknown,
      CraftRoutesApp<Routes, Name> | CraftRouteConfig[],
      never
    >;

/** What `loadChildren` gives, whether it is a function or a generator. */
type LoadedChildren<Output> =
  Output extends Generator<unknown, infer Result, never>
    ? Awaited<Result>
    : Awaited<Output>;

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

// A child that only carries `data`: the component of its parent shows it.
type AnyCraftDataRouteDefinition = Simplify<
  AnyCraftRouteSharedFields & {
    component?: never;
    data: Data;
    loadChildren?: never;
    loadComponent?: never;
    redirectTo?: never;
  }
>;

export type AnyCraftRouteDefinition =
  | AnyCraftComponentRouteDefinition
  | AnyCraftDataRouteDefinition
  | AnyCraftLazyRouteDefinition
  | AnyCraftRedirectRouteDefinition;

/** A route compiled by a `craftRoutes` collection, which names itself on it. */
export type CraftCollectionRoute = CraftCompiledRoute & {
  readonly collection: string;
};

type LoadChildrenRoutes<RouteDefinition> = RouteDefinition extends {
  loadChildren: (...args: any[]) => infer Output;
}
  ? LoadedChildren<Output> extends {
      readonly _routes: infer Routes extends readonly AnyCraftRouteDefinition[];
    }
    ? Routes
    : never
  : never;

type LoadChildrenRouteCollectionName<RouteDefinition> =
  RouteDefinition extends {
    loadChildren: (...args: any[]) => infer Output;
  }
    ? LoadedChildren<Output> extends {
        readonly name: infer Name extends string;
      }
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
      ? LoadedChildren<Output> extends CraftRoutesApp<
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
  | RouteSelfProvidedServiceNames<RouteDefinition, RouteCollectionName>
  | RouteComponentProvidedNames<RouteDefinition>;

/**
 * What the component of a route provides reaches what renders inside it: the
 * pages and screens of the child routes. Their guards, loaders and route
 * providers run outside of it. The mark keeps these names out of everything
 * that reads the inherited names as they are.
 */
type ComponentScopeMark = 'ɵcomponent:';

type RouteComponentProvidedNames<RouteDefinition> =
  ProvidedMap<ComponentDepsMap<RouteDefinition>> extends infer Provided
    ? IsAnyContract<Provided> extends true
      ? never
      : string extends keyof Provided
        ? never
        : `${ComponentScopeMark}${Extract<keyof Provided, string>}`
    : never;

/** The inherited names, as the components rendered under the route read them. */
type RenderedServiceNames<Names extends string> = keyof {
  [Name in Names as Name extends `${ComponentScopeMark}${infer Bare}`
    ? Bare
    : Name]: true;
} &
  string;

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
  ? CompiledChildrenNeeds<RouteDefinition> extends infer Needs
    ? [Needs] extends [never]
      ? readonly []
      : CompiledChildrenWorkItems<UnionToTuple<Needs>, RouteDefinition, Parent>
    : readonly []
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

/** The collections behind `children: x.toRoutes()` or a loader of such a list. */
type CompiledChildrenNeeds<RouteDefinition> = RouteDefinition extends {
  children: infer Children extends readonly unknown[];
}
  ? CraftRouteListNeeds<Children>
  : RouteDefinition extends { loadChildren: (...args: never[]) => infer Output }
    ? LoadedChildren<Output> extends infer Children extends readonly unknown[]
      ? CraftRouteListNeeds<Children>
      : never
    : never;

type CompiledChildrenWorkItems<
  Needs,
  RouteDefinition,
  Parent extends CraftRoutesMetaDataWorkItem,
> = Needs extends readonly [infer Head, ...infer Tail]
  ? Head extends CraftRoutesNeed<
      infer Routes extends readonly AnyCraftRouteDefinition[],
      infer Name
    >
    ? readonly [
        [
          Routes,
          Name,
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
        ...CompiledChildrenWorkItems<Tail, RouteDefinition, Parent>,
      ]
    : CompiledChildrenWorkItems<Tail, RouteDefinition, Parent>
  : readonly [];

/**
 * What a route renders besides its page — pending, error and exception
 * screens — and what of it no type describes. Only a route that has some gets
 * the field.
 */
type RouteScreensField<
  RouteDefinition,
  RouteCollectionName extends string,
  InheritedServiceNames extends string,
  InheritedPublicProperties extends object,
> = [
  RouteScreens<
    RouteDefinition,
    RouteCollectionName,
    InheritedServiceNames,
    InheritedPublicProperties
  >,
] extends [never]
  ? {}
  : {
      screens: RouteScreens<
        RouteDefinition,
        RouteCollectionName,
        InheritedServiceNames,
        InheritedPublicProperties
      >;
    };

type RouteScreens<
  RouteDefinition,
  RouteCollectionName extends string,
  InheritedServiceNames extends string,
  InheritedPublicProperties extends object,
> =
  | (RouteScreenNeeds<RouteDefinition> extends infer Needs
      ? Needs extends CraftScreenNeed<
          infer Component,
          infer Label,
          infer Names extends string
        >
        ? RouteScreen<
            Component,
            Label,
            RouteDefinition,
            RouteCollectionName,
            RenderedServiceNames<InheritedServiceNames> | Names,
            InheritedPublicProperties
          >
        : never
      : never)
  | (RouteDefinition extends { component: object } | { loadComponent: unknown }
      ? ComponentDepsMap<RouteDefinition> extends
          | { deps: unknown }
          | { missingProvider: unknown }
        ? never
        : { label: 'component' } & UnknownComponentDependencies
      : never)
  | (CraftErasedRoutesNeed extends CompiledChildrenNeeds<RouteDefinition>
      ? { label: 'children'; erasedChildren: true }
      : never);

/**
 * Every component a route renders besides its page, with the services the
 * router gives it. The one list the messages and the quick test of the start
 * check both read: a screen added here is seen by both.
 */
type RouteScreenNeeds<RouteDefinition> =
  | (RouteDefinition extends { pendingComponent: infer Input }
      ? CraftScreenNeed<CraftScreenComponentOf<Input>, 'pending component'>
      : never)
  | (RouteDefinition extends { errorComponent: infer Input }
      ? CraftScreenNeed<
          CraftScreenComponentOf<Input>,
          'error component',
          'CraftGlobalError'
        >
      : never)
  // The screens a route provides: `provideRouteLoadErrorComponent(...)`.
  | (RouteDefinition extends {
      providersFn: (...args: never[]) => infer Providers;
    }
      ? Extract<CraftNeedsOfProviders<Providers>, { need: 'screen' }>
      : never)
  | (RouteDefinition extends { handleExceptions: infer Handlers extends object }
      ? {
          [Code in keyof Handlers]: RenderedByHandler<
            Handlers[Code]
          > extends infer Component
            ? [Component] extends [never]
              ? never
              : CraftScreenNeed<
                  Component,
                  `${Extract<Code, string>} ${HandlerScreenKind<Handlers[Code]>}`,
                  'CraftGlobalError'
                >
            : never;
        }[keyof Handlers]
      : never);

/**
 * What a handler's screen is called. A handler whose return type was forgotten
 * (a type argument on `craftExceptionHandler` leaves the other one to its
 * default) is named apart, so the message can say what to correct.
 */
type HandlerScreenKind<Handler> = Handler extends (
  ...args: never[]
) => Generator<infer Yielded, infer Outcome, never>
  ? IsAnyContract<Yielded> extends true
    ? 'screen'
    : unknown extends Yielded
      ? CraftExceptionOutcome extends Outcome
        ? 'exception handler'
        : 'screen'
      : 'screen'
  : 'screen';

/** The components a handler gives to `renderComponent(...)`. */
type RenderedByHandler<Handler> = Handler extends (
  ...args: any[]
) => Generator<unknown, infer Outcome, never>
  ? Outcome extends { kind: 'render' }
    ? CraftNeedsKey extends keyof Outcome
      ? CraftNeedsOf<Outcome>
      : // Built by hand: the component is there, its contract is not.
        unknown
    : never
  : never;

type RouteScreen<
  Component,
  Label extends string,
  RouteDefinition,
  RouteCollectionName extends string,
  AvailableServiceNames extends string,
  InheritedPublicProperties extends object,
> = Component extends unknown
  ? CraftScreenContractOf<Component> extends infer Contract
    ? {
        label: Label;
        missingProvider: Omit<
          MissingProviderMap<Contract>,
          | AvailableServiceNames
          | RouteSelfProvidedServiceNames<RouteDefinition, RouteCollectionName>
          | RouteCollectionViewTransitionServiceName<
              RouteCollectionName,
              RoutePath<RouteDefinition>
            >
        >;
        // The outlet gives a screen the same inputs as the page.
        publicProperties: RemainingRoutePublicProperties<
          RouteDefinition,
          InheritedPublicProperties,
          Contract
        >;
      }
    : never
  : never;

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

// -----------------------------------------------------------------------------
// The start check: which routes may miss something
// -----------------------------------------------------------------------------

/**
 * The metadata of the routes that may miss something, `never` when every route
 * finds what it needs. The start call turns only these into messages.
 *
 * An application is nearly always complete, and `META_DATA` is expensive: it
 * writes, for each route, the whole tree of its dependencies. So each route is
 * first compared by name with what is provided. That quick test may suspect a
 * route that is fine (the full check then says nothing), never the opposite:
 * whatever it cannot read (`any`, an index signature, an unknown contract)
 * makes the route a suspect.
 *
 * The tree is read one level of `loadChildren` at a time, each collection
 * through a mapped type. No list grows from one route to the next, so the cost
 * is the sum of the routes.
 */
export type CraftRoutesSuspectMetaData<
  Routes extends readonly AnyCraftRouteDefinition[],
  Name extends string,
  AppNames extends string,
  Values,
> = SuspectsByLevel<
  CheckedCollection<Routes, [Name, '', never, {}, {}, never]>,
  AppNames,
  Values
>;

/**
 * What a collection inherits: its name, the path, the services, the inputs and
 * the missing providers of its parents, and `true` when there are some of the
 * latter (`never` otherwise).
 */
type CollectionScope = readonly [
  Name: string,
  Path: string,
  Names: string,
  PublicProperties: object,
  Missing: object,
  Open: true,
];

/**
 * The routes stay beside the scope, never in it: each route reads the scope,
 * and TypeScript would visit the whole list again for every one of them.
 */
type CheckedCollection<
  Routes extends readonly AnyCraftRouteDefinition[],
  Scope extends CollectionScope,
> = { routes: Routes; scope: Scope };

type SuspectsByLevel<
  Level,
  AppNames extends string,
  Values,
  Suspects = never,
> = [Level] extends [never]
  ? Suspects
  : SuspectsByLevel<
      ChildCollections<Level, AppNames, Values>,
      AppNames,
      Values,
      Suspects | CollectionSuspects<Level, AppNames, Values>
    >;

type CollectionSuspects<
  Collection,
  AppNames extends string,
  Values,
> = Collection extends {
  routes: infer Routes extends readonly unknown[];
  scope: infer Scope extends CollectionScope;
}
  ? number extends Routes['length']
    ? // A nested list without a fixed length: one entry stands for its routes.
      SuspectMetaData<Routes[number], Scope, string>
    : SuspectOfEachRoute<Routes, Scope, AppNames, Values>[number]
  : never;

type SuspectOfEachRoute<
  Routes extends readonly unknown[],
  Scope extends CollectionScope,
  AppNames extends string,
  Values,
> = {
  [Index in keyof Routes]: RouteIsSuspect<
    Routes[Index],
    Scope,
    AppNames,
    Values
  > extends false
    ? never
    : SuspectMetaData<
        Routes[Index],
        Scope,
        JoinRoutePaths<Scope[1], RoutePath<Routes[Index]>>
      >;
};

type SuspectMetaData<
  RouteDefinition,
  Scope extends CollectionScope,
  Path extends string,
> = CraftRouteMetaDataEntry<
  RouteDefinition,
  Scope[0],
  Path,
  Scope[2],
  Scope[3],
  Scope[4]
> & { rawLoader: IsRawLoader<RouteDefinition> };

/** A page loaded without `loadCraftComponent`: its route does not see its links. */
type IsRawLoader<RouteDefinition> = RouteDefinition extends {
  loadComponent: unknown;
}
  ? typeof CRAFT_COMPONENT_DEPS extends keyof RouteDefinition
    ? false
    : true
  : false;

type RouteIsSuspect<
  RouteDefinition,
  Scope extends CollectionScope,
  AppNames extends string,
  Values,
> = [Scope[5]] extends [never]
  ? NeedsStayOpen<
      RenderedOpenNeeds<RouteDefinition, AppNames | Scope[2], never, Scope[3]>,
      FunctionsOpenNeeds<RouteDefinition, AppNames | Scope[2], never>,
      RouteDefinition,
      Scope,
      AppNames,
      Values
    >
  : true;

/**
 * Whether what the application leaves open stays so once the route's own
 * services are counted: from the cheapest list to the dearest, each read only
 * when something is still open.
 */
type NeedsStayOpen<
  Rendered,
  InFunctions,
  RouteDefinition,
  Scope extends CollectionScope,
  AppNames extends string,
  Values,
> = [Rendered | InFunctions] extends [never]
  ? false
  : [
        Exclude<
          Rendered | InFunctions,
          RouteProviderListNames<RouteDefinition>
        >,
      ] extends [never]
    ? false
    : [
          | Exclude<
              Rendered,
              RouteSelfProvidedServiceNames<RouteDefinition, Scope[0]>
            >
          | Exclude<
              InFunctions,
              | RouteSelfProvidedServiceNames<RouteDefinition, Scope[0]>
              | RouteSelfProvidedBaseNames<RouteDefinition>
            >,
        ] extends [never]
      ? false
      : [Values] extends [never]
        ? true
        : NeedsStayOpenWithValues<
            RouteDefinition,
            Scope,
            | AppNames
            | Scope[2]
            | RouteSelfProvidedServiceNames<RouteDefinition, Scope[0]>,
            Values
          >;

type NeedsStayOpenWithValues<
  RouteDefinition,
  Scope extends CollectionScope,
  Names extends string,
  Values,
> = [
  | RenderedOpenNeeds<RouteDefinition, Names, Values, Scope[3]>
  | FunctionsOpenNeeds<
      RouteDefinition,
      Names | RouteSelfProvidedBaseNames<RouteDefinition>,
      Values
    >,
] extends [never]
  ? false
  : true;

/**
 * What the page, the screens and the children of a route need beyond `Names`:
 * service names, or `true` for an input nothing gives and for what cannot be
 * read. An input is never named: a service of the same name would discharge it.
 */
type RenderedOpenNeeds<
  RouteDefinition,
  Names extends string,
  Values,
  InheritedPublicProperties extends object,
> =
  IsAnyContract<RouteDefinition> extends true
    ? true
    :
        | PageOpenNeeds<
            RouteDefinition,
            ComponentDepsMap<RouteDefinition>,
            Names,
            Values,
            InheritedPublicProperties
          >
        | ([Exclude<keyof RouteDefinition, RouteFieldWithoutNeeds>] extends [
            never,
          ]
            ? never
            : ScreenOpenNeeds<
                RouteScreenNeeds<RouteDefinition>,
                RouteDefinition,
                Names,
                Values,
                InheritedPublicProperties
              >)
        | ([
            Extract<keyof RouteDefinition, 'children' | 'loadChildren'>,
          ] extends [never]
            ? never
            : CraftErasedRoutesNeed extends CompiledChildrenNeeds<RouteDefinition>
              ? true
              : never);

/** What the functions of a route need beyond `Names`, read like above. */
type FunctionsOpenNeeds<RouteDefinition, Names extends string, Values> = [
  Exclude<keyof RouteDefinition, RouteFieldWithoutNeeds>,
] extends [never]
  ? never
  : EachMapOpenNeeds<RouteFunctionsDeps<RouteDefinition>, Names, Values>;

type EachMapOpenNeeds<Maps, Names extends string, Values> =
  IsAnyContract<Maps> extends true
    ? true
    : Maps extends object
      ? [keyof Maps] extends [never]
        ? never
        : MapOpenNeeds<MissingProvidersFromDepsMap<Maps>, Names, Values>
      : never;

/**
 * The route fields that hold neither a function nor a screen. A field missing
 * from this list is read by the check, at worst for nothing: list one here only
 * when nothing in it can need a service.
 */
type RouteFieldWithoutNeeds =
  | 'path'
  | 'title'
  | 'data'
  | 'component'
  | 'loadComponent'
  | 'children'
  | 'loadChildren'
  | 'withProviders'
  | 'ɵrouteTargetProviders'
  | typeof CRAFT_COMPONENT_DEPS
  | typeof CRAFT_COMPONENT_EXCEPTIONS;

type PageOpenNeeds<
  RouteDefinition,
  Contract,
  Names extends string,
  Values,
  InheritedPublicProperties extends object,
> = Contract extends { missingProvider: infer Missing }
  ?
      | MapOpenNeeds<Missing, Names, Values>
      | InputOpenNeeds<RouteDefinition, Contract, InheritedPublicProperties>
  : // No contract: a route without a page, or a page nobody can read.
    [keyof Contract] extends [never]
    ? RouteDefinition extends { component: object } | { loadComponent: unknown }
      ? true
      : never
    : true;

type ScreenOpenNeeds<
  Screens,
  RouteDefinition,
  Names extends string,
  Values,
  InheritedPublicProperties extends object,
> = Screens extends {
  component: infer Component;
  names: infer Given extends string;
}
  ? CraftScreenContractOf<Component> extends infer Contract
    ? Contract extends { missingProvider: infer Missing }
      ?
          | MapOpenNeeds<Missing, Names | Given, Values>
          | InputOpenNeeds<RouteDefinition, Contract, InheritedPublicProperties>
      : true
    : never
  : never;

type InputOpenNeeds<
  RouteDefinition,
  Contract,
  InheritedPublicProperties extends object,
> = [keyof PublicPropertiesMap<Contract>] extends [never]
  ? never
  : [
        Exclude<
          keyof PublicPropertiesMap<Contract>,
          RouteSatisfiedPublicPropertyNames<
            RouteDefinition,
            InheritedPublicProperties,
            Contract
          >
        >,
      ] extends [never]
    ? never
    : true;

/** The entries of a missing-provider map that neither a name nor a value discharges. */
type MapOpenNeeds<Missing, Names extends string, Values> =
  IsAnyContract<Missing> extends true
    ? true
    : string extends keyof Missing
      ? true
      : IsAnyContract<Missing[keyof Missing]> extends true
        ? true
        : [Exclude<keyof Missing, Names>] extends [never]
          ? never
          : [Values] extends [never]
            ? Exclude<keyof Missing, Names>
            : Exclude<
                keyof Missing,
                | Names
                | NamesMatchingProvidedValues<
                    StripRouteProvidedDepsMap<Missing & object, Names>,
                    Values
                  >
              >;

/** The collections the routes of a level load or list, with what they inherit. */
type ChildCollections<Level, AppNames extends string, Values> = Level extends {
  routes: infer Routes extends readonly unknown[];
  scope: infer Scope extends CollectionScope;
}
  ? number extends Routes['length']
    ? never
    : ChildrenOfEachRoute<Routes, Scope, AppNames, Values>[number]
  : never;

type ChildrenOfEachRoute<
  Routes extends readonly unknown[],
  Parent extends CollectionScope,
  AppNames extends string,
  Values,
> = {
  [Index in keyof Routes]: [
    Extract<keyof Routes[Index], 'children' | 'loadChildren'>,
  ] extends [never]
    ? never
    : ChildrenOfRoute<Routes[Index], Parent, AppNames, Values>;
};

type ChildrenOfRoute<
  RouteDefinition,
  Parent extends CollectionScope,
  AppNames extends string,
  Values,
> = (
  [LoadChildrenRoutes<RouteDefinition>] extends [never]
    ? CompiledChildrenNeeds<RouteDefinition>
    : CraftRoutesNeed<
        LoadChildrenRoutes<RouteDefinition>,
        LoadChildrenRouteCollectionName<RouteDefinition>
      >
) extends infer Need
  ? Need extends CraftRoutesNeed<
      infer Routes extends readonly AnyCraftRouteDefinition[],
      infer Name
    >
    ? CheckedCollection<
        Routes,
        ScopeOfChildren<
          RouteDefinition,
          Name,
          Parent,
          RouteInheritedServiceNames<RouteDefinition, Parent[0], Parent[2]>,
          AppNames,
          Values
        >
      >
    : never
  : never;

/**
 * The children repeat what their parent's page misses. An app that provides it
 * leaves nothing to repeat, and the map is not built.
 */
type ScopeOfChildren<
  RouteDefinition,
  Name extends string,
  Parent extends CollectionScope,
  Names extends string,
  AppNames extends string,
  Values,
> = [
  MapOpenNeeds<
    MissingProviderMap<ComponentDepsMap<RouteDefinition>>,
    AppNames | Names,
    Values
  >,
] extends [never]
  ? [
      Name,
      JoinRoutePaths<Parent[1], RoutePath<RouteDefinition>>,
      Names,
      RouteInheritedPublicProperties<RouteDefinition, Parent[3]>,
      Parent[4],
      Parent[5],
    ]
  : [
      Name,
      JoinRoutePaths<Parent[1], RoutePath<RouteDefinition>>,
      Names,
      RouteInheritedPublicProperties<RouteDefinition, Parent[3]>,
      RouteInheritedMissingProviders<
        RouteDefinition,
        Parent[0],
        Parent[2],
        Parent[4]
      >,
      true,
    ];

/** The public metadata: what each route's page needs, without its screens. */
export type CraftRoutesMetaData<
  Routes extends readonly AnyCraftRouteDefinition[],
  Name extends string = string,
> = WithoutScreens<
  CraftRoutesMetaDataWithContext<Routes, Name, '', never, {}, {}, {}>
>;

type WithoutScreens<Meta> = {
  [Index in keyof Meta]: Meta[Index] extends { screens: unknown }
    ? {
        [Key in keyof Meta[Index] as Key extends 'screens'
          ? never
          : Key]: Meta[Index][Key];
      }
    : Meta[Index];
};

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
    ServiceTrackingMetadata<
      Name,
      'toProvide',
      Output,
      never,
      undefined,
      // Its provider takes the value the route resolves.
      { resolve: () => Output }
    >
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
    ServiceTrackingMetadata<
      Name,
      'toProvide',
      Output,
      never,
      undefined,
      // Its provider takes the value the route resolves.
      { resolve: () => Output }
    >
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

// The object handed to a route's `withProviders` callback: route-local short-named
// service helpers for every auto-provisioned token that exists on the route.
type RouteProviderHelpers<RouteDefinition> = Simplify<
  RouteParamProviderHelpers<RouteDefinition> &
    RouteGuardedDataProviderHelper<RouteDefinition> &
    RouteDataProviderHelper<RouteDefinition>
>;

// The route-base service names a route auto-provides (collection-less). Added to
// the cascade strip set so base-named provider yields are recognised as satisfied.
type RouteSelfProvidedBaseNames<RouteDefinition> =
  | (PathParamNames<RoutePath<RouteDefinition>> extends infer ParamName extends
      string
      ? RouteParamBaseServiceName<ParamName>
      : never)
  | (RouteDefinition extends { data: Data }
      ? RouteDataServiceName<RoutePath<RouteDefinition>>
      : never)
  | ([RouteGuardedDataOutput<RouteDefinition>] extends [never]
      ? never
      : RouteGuardedDataServiceName<RoutePath<RouteDefinition>>);

// Builder returned by `craftRoute(path, def)`. `.withProviders(cb)` resolves the route
// type fully before contextually typing `cb`, so the route-scoped helpers are
// fully typed (this is impossible with an inline object-literal callback, where the
// callback parameter cannot depend on the same literal's inferred type).
//
// `const` keeps one type per listed provider: TypeScript would otherwise merge a
// provider that carries a need into a plain one, and the need would be lost.
export type RouteWithProvidersBuilder<RouteDefinition> = RouteDefinition & {
  withProviders: <const Providers extends CraftHostRouteProviders>(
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
  { path: ResolvedPath } & QueryParamsMetaDataField<RouteDefinition> &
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
 * The registry only needs paths and queryParams to validate
 * `navigate({to: ...})`, so this view leaves component dependencies out.
 *
 * It is still inferred from the routes, hence from the pages they load. When one
 * of those pages reads the registry to type itself (`CraftRouterLink` in its
 * template), `App: typeof appRoutes.META_PATHS` is circular (TS7022). Write the
 * paths out in the registry instead, and compare them with this view:
 *
 * ```ts
 * type AppRoutePath = '' | 'about';
 * type AppRouteRegistry = CraftRouteRegistry<AppRoutePath>;
 * type _RouteRegistryMismatches = AssertCraftRouteRegistry<
 *   CraftRouteRegistryMismatch<AppRouteRegistry, typeof appRoutes.META_PATHS>
 * >;
 *
 * declare module '@craft-ts/core' {
 *   interface CraftRouterRoutesRegistry {
 *     App: AppRouteRegistry;
 *   }
 * }
 * ```
 *
 * See {@link CraftRouteRegistry} for routes with `queryParams`, typed path
 * params or a view transition.
 *
 * `META_DATA` stays available on the same `craftRoutes` result for use cases
 * that genuinely need the resolved component dependencies — e.g. e2e tests
 * that mock every endpoint declared on a route.
 */
export type CraftRoutesPathRegistry<
  Routes extends readonly AnyCraftRouteDefinition[],
> = CraftRoutesPathRegistryWithContext<Routes, ''>;

/**
 * A route registry written out from its paths, for when
 * `typeof appRoutes.META_PATHS` would be circular. One entry per path.
 *
 * `Extras` states what an entry holds beyond its path:
 *
 * ```ts
 * type AppRouteRegistry = CraftRouteRegistry<
 *   AppRoutePath,
 *   {
 *     search: { queryParams: { page: string | number } };
 *     'users/:userId': { pathParams: { userId: typeof userIdPathParams } };
 *     photo: { viewTransition: ViewTransitionPayloadDef<{ name: string }> };
 *   }
 * >;
 * ```
 *
 * Give a path declared by several routes with different extras a union of them;
 * a route with none adds nothing to it. Always check the result with
 * {@link CraftRouteRegistryMismatch}.
 */
export type CraftRouteRegistry<
  Paths extends string,
  Extras extends Partial<Record<Paths, object>> = {},
> = readonly {
  [Path in Paths]: Path extends keyof Extras
    ? Simplify<{ path: Path } & Extras[Path]>
    : { path: Path };
}[Paths][];

type IsSameRegistryShape<Left, Right> = [keyof Left, Left] extends [
  keyof Right,
  Right,
]
  ? [keyof Right, Right] extends [keyof Left, Left]
    ? true
    : false
  : false;

type RegistryEntryField<Entry, Field extends string> =
  Entry extends Record<Field, infer Value> ? Value : {};

// The nested comparisons catch an optional key only one side declares.
type IsSameRegistryEntry<Left, Right> = false extends
  | IsSameRegistryShape<Left, Right>
  | IsSameRegistryShape<
      RegistryEntryField<Left, 'queryParams'>,
      RegistryEntryField<Right, 'queryParams'>
    >
  | IsSameRegistryShape<
      RegistryEntryField<Left, 'pathParams'>,
      RegistryEntryField<Right, 'pathParams'>
    >
  ? false
  : true;

type MatchingRegistryEntry<Entry, Candidates> = Candidates extends unknown
  ? IsSameRegistryEntry<Entry, Candidates> extends true
    ? Candidates
    : never
  : never;

type UnmatchedRegistryPaths<Entries, Others> = Entries extends {
  path: infer Path extends string;
}
  ? [MatchingRegistryEntry<Entries, Extract<Others, { path: Path }>>] extends [
      never,
    ]
    ? Path
    : never
  : never;

// A bare entry states nothing to check beyond its path: a lazy mount declares
// one beside the page it loads at that same path.
type UnmatchedDeclaredPaths<Entries, Others> = Entries extends {
  path: infer Path extends string;
}
  ? [keyof Entries] extends ['path']
    ? [Extract<Others, { path: Path }>] extends [never]
      ? Path
      : never
    : UnmatchedRegistryPaths<Entries, Others>
  : never;

/**
 * The paths on which a written-out registry and `META_PATHS` disagree: a path
 * one side lacks, or an entry whose `queryParams`, `pathParams` or
 * `viewTransition` differ. `never` when they match.
 *
 * Every registry entry must be declared by a route. A declared entry holding
 * only its path, such as a lazy mount beside the page it loads, is covered by
 * any registry entry of that path. Keep the entry with the metadata: a union
 * with `{}` would stop links from requiring the `viewTransition`.
 */
export type CraftRouteRegistryMismatch<
  Registry extends readonly { path: string }[],
  Declared extends readonly { path: string }[],
> =
  | UnmatchedRegistryPaths<Registry[number], Declared[number]>
  | UnmatchedDeclaredPaths<Declared[number], Registry[number]>;

/** Fails to compile on a mismatch, naming the faulty paths in the error. */
export type AssertCraftRouteRegistry<Mismatch extends never> = Mismatch;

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
  toRoutes(): (CraftCollectionRoute &
    CraftNeedsCarrier<CraftRoutesNeed<Routes, Name>>)[];
  /**
   * Full per-route metadata — includes `path`, `queryParams`, and the shape
   * derived from the component's dependencies (`deps`, `missingProvider`, `httpDeps`,
   * `publicProperties`). Use it for tooling that needs the full picture, e.g.
   * an e2e test runner that wants to mock every endpoint reachable from a
   * route.
   *
   * **Do not register `typeof X.META_DATA` directly in
   * `CraftRouterRoutesRegistry`** — that creates a cycle in any tracked
   * component whose dependency contract references methods that call the router.
   * See `CraftRoutesPathRegistry` for what to register.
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
> = {
  [Key in RoutesExportKey<Name>]: CraftRoutesApp<Routes, Name, ParentMount>;
} & QueryParamsYieldHelpers<Routes> &
  ParamYieldHelpers<Name, RoutesHelperShape<Routes>> &
  ViewTransitionInjectHelpers<Name, RoutesHelperShape<Routes>> &
  GuardedDataYieldHelpers<Name, RoutesHelperShape<Routes>> &
  ExceptionInjectHelpers<Name, RoutesHelperShape<Routes>>;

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

function toRouteCollectionDataServiceName(
  routeCollectionName: string,
  routePath: string,
): string {
  return `${toRouteCollectionServiceName(routeCollectionName)}${toRouteDataServiceName(routePath)}`;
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
  const matchStep = toCraftRouteStepFactory(routePath, 'canMatch', canMatch);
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
    return matchStep ? yield* matchStep(route, state) : true;
  };
}

function executeQueryParamsFactory(
  _routePath: string,
  factory: () => Generator<unknown, unknown, unknown>,
): unknown {
  const injector = inject(CraftInjector);

  return runInCraftContext(injector, () => {
    const result = factory();

    if (!isGenerator(result)) {
      return result;
    }

    return runCraftGenerator({
      iterator: result,
      injector,
      hostScope: 'function',
      invalidYieldErrorMessage: ROUTE_QUERY_PARAMS_INVALID_YIELD_ERROR_MESSAGE,
      multipleAppStartErrorMessage: ROUTE_QUERY_PARAMS_APP_START_ERROR_MESSAGE,
      onAppStartNotSupportedErrorMessage:
        ROUTE_QUERY_PARAMS_APP_START_ERROR_MESSAGE,
    }).value;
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
 * Wires the providers of a route array a `loadChildren` returns, when it is not
 * a `craftRoutes` result (plain route configs, or `craftRoute(...)` builders):
 * the wiring of its lazy target and what its `.withProviders(...)` lists
 * become the route's `providers`. This is the only remaining caller: an inline
 * `children` is refused by {@link assertCompiledChildren}.
 */
function compileInlineChild(child: unknown): unknown {
  if (typeof child !== 'object' || child === null) return child;
  const {
    providers: compiledProviders,
    ɵrouteTargetProviders: routeTargetProviders,
    providersFn,
    ...rest
  } = child as {
    providers?: readonly unknown[];
    ɵrouteTargetProviders?: readonly unknown[];
    providersFn?: (helpers: Record<string, unknown>) => readonly unknown[];
    children?: unknown;
  } & Record<string, unknown>;
  assertCompiledChildren(String(rest['path']), rest['children']);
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
    ...(providers.length > 0 ? { providers } : {}),
  };
}

/**
 * A redirection is resolved while the URL is matched, before any guard can run:
 * the route is never activated, so its steps would be dropped without a word.
 */
function assertUnguardedRedirect(route: AnyCraftRouteDefinition): void {
  if (route.redirectTo === undefined) return;
  const steps = (['canMatch', 'canActivate', 'holdUntil'] as const).filter(
    (step) => route[step] !== undefined,
  );
  if (steps.length === 0) return;
  throw new Error(
    `Route "${route.path}" declares redirectTo with ${steps.join(', ')}: the redirection is applied before a guard can run. Guard the route it leads to, or remove redirectTo and answer the redirection from canActivate.`,
  );
}

/**
 * A level of routes is a `craftRoutes` collection: `children` holds what
 * `childRoutes.toRoutes()` compiled (it names its collection), nothing else.
 * A route written inline has no collection, so its guard, `holdUntil`, path
 * params and providers would be dropped without a word: refuse it instead.
 */
function assertCompiledChildren(routePath: string, children: unknown): void {
  if (children === undefined) return;
  if (!Array.isArray(children)) {
    throw new Error(
      `Route "${routePath}" children must be an array of compiled routes: \`children: childRoutes.toRoutes()\`.`,
    );
  }
  for (const child of children) {
    const collection = (child as { collection?: unknown } | null)?.collection;
    if (typeof collection !== 'string') {
      const childPath = (child as { path?: unknown } | null)?.path;
      throw new Error(
        `Route "${routePath}" declares the child route "${String(childPath)}" inline in \`children\`: it is not part of a craftRoutes collection, so its guards, holdUntil and providers would never run. Declare it in a neighbouring \`craftRoutes\` and write \`children: childRoutes.toRoutes()\`.`,
      );
    }
  }
}

// A step that is not a function cannot run: dropping it would leave the route
// open, so the collection refuses it.
function assertRouteStep(
  routePath: string,
  step: 'canActivate' | 'canMatch' | 'holdUntil',
  value: unknown,
): asserts value is (...args: unknown[]) => unknown {
  if (typeof value !== 'function') {
    throw new Error(
      `Route "${routePath}": ${step} must be a function that the route calls, such as \`${step}: function* () { ... }\`. Anything else, the result of a call included, would never run.`,
    );
  }
}

function toCraftRouteStepFactory(
  routePath: string,
  guardName: 'canActivate' | 'canMatch',
  factory: unknown,
): CraftRouteStepFactory | undefined {
  if (factory === undefined) {
    return undefined;
  }
  assertRouteStep(routePath, guardName, factory);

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

// A bare generator would never run: the engine that reads it comes with
// `craftRouteHead`. A function `title` was never written either.
function assertRouteHead(
  routePath: string,
  head: CraftRouteHeadDefinition | undefined,
  title: unknown,
): void {
  const refused =
    head && !head.ɵengine
      ? 'wrap head in craftRouteHead()'
      : typeof title === 'function' && 'title must be a string, or use head';
  if (refused) {
    throw new Error(`Route "${routePath}": ${refused}.`);
  }
}

// A Craft component is a function too: it would be called as the lazy form and
// give no screen.
function assertPendingComponent(routePath: string, value: unknown): void {
  const target = (
    value as
      | { [CRAFT_REGISTRATION_TARGET]?: { kind: string; name: string } }
      | undefined
  )?.[CRAFT_REGISTRATION_TARGET];
  if (target?.kind === 'component') {
    throw new Error(
      `Route "${routePath}": pendingComponent takes craftRouteTarget(${target.name}) or a lazy import, \`() => import('./screen')\`. A bare component would never show.`,
    );
  }
}

// `holdUntil` names the query the target needs; the chain waits on it here. The
// generator is delegated to so its yields (DI requests) reach the driver, then
// every named query is settled — a business exception short-circuits to the
// route's `handleExceptions`, exactly like a `craftUntilSettled` in a guard.
function toHoldUntilStepFactory(
  routePath: string,
  holdUntil: CraftRouteHoldUntil | undefined,
): CraftRouteStepFactory | undefined {
  if (holdUntil === undefined) {
    return undefined;
  }
  assertRouteStep(routePath, 'holdUntil', holdUntil);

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

/**
 * `import()` gives the same collection to every application of the process:
 * it is compiled once. A collection built inside `loadChildren` is a new
 * object each time: it is compiled for the application that asked.
 */
const compiledLazyCollections = new WeakMap<object, CraftCompiledRoute[]>();

/** Compiled routes can also be loaded by hand, outside an application. */
function currentInjector(): CraftInjector | null {
  try {
    return inject(CraftInjector);
  } catch {
    return null;
  }
}

/** A generator reads services and waits for a query before it gives the routes. */
async function runLoadChildren(
  loadChildren: AnyCraftLazyRouteDefinition['loadChildren'],
  helpers: CraftRouteLazyLoadHelpers,
  injector: CraftInjector | null,
  route: string,
): Promise<unknown> {
  if (!injector) {
    const loaded = loadChildren(helpers);
    if (!isGenerator(loaded)) return loaded;
    throw new Error(
      'A loadChildren generator needs the injector of an application: let the router load these routes.',
    );
  }
  const settled = await executeGeneratorCompatibleFactoryAsync({
    factory: loadChildren,
    thisArg: undefined,
    getInjector: () => injector,
    args: [helpers],
    route,
    invalidYieldErrorMessage:
      'loadChildren can only yield craftService dependencies, exposed dependency helpers, or a craftUntilSettled/craftUntilDefined await request.',
  });
  if (settled.kind !== 'done') throw settled.exception;
  return settled.value;
}

function createLoadChildren(
  routePath: string,
  loadChildren: AnyCraftLazyRouteDefinition['loadChildren'],
): NonNullable<CraftCompiledRoute['loadChildren']> {
  return () => {
    const injector = currentInjector();
    return loadRouteWithRetry(
      (helpers) => runLoadChildren(loadChildren, helpers, injector, routePath),
      'children',
      routePath,
    ).then((childRoutes) => {
      if (isCraftRoutesApp(childRoutes)) {
        let compiled = compiledLazyCollections.get(childRoutes);
        if (!compiled) {
          compiled = childRoutes.toRoutes();
          compiledLazyCollections.set(childRoutes, compiled);
        }
        return compiled;
      }

      if (Array.isArray(childRoutes)) {
        return childRoutes.map(compileInlineChild) as CraftCompiledRoute[];
      }

      throw new Error(
        `Route "${routePath}" loadChildren must return a craftRoutes routes object or a Craft compiled route array.`,
      );
    });
  };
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
// inference for an inline `canActivate`/`holdUntil` generator — the reachable exception
// union collapses and `handleExceptions` stops being exhaustiveness-checked. So the
// 3-arg form keeps annotating `helpers` explicitly
// (`loadComponent: ({ withRetry }: CraftRouteLazyLoadHelpers) => ...`). The 2-arg form
// has no such generators to infer, so it can carry the loader constraint (below) and
// type `helpers` for free.

// 3-arg form: the route's guards/holdUntil can throw — handlers are exhaustive over the
// reachable codes.
export function craftRoute<
  const Path extends string,
  const Def extends
    | object
    | {
        handleNavigations?: CraftTableContext<CraftNavigationTable[string]>;
        navigateWhen?: CraftTableContext<CraftNavigateWhenTable[string]>;
      },
  const Codes extends ExceptionCode<
    Extract<RouteExceptionUnion<Def>, AnyCraftException>
  > = ExceptionCode<Extract<RouteExceptionUnion<Def>, AnyCraftException>>,
  const Handlers extends object = TypedExceptionHandlers<
    Extract<RouteExceptionUnion<Def>, AnyCraftException>,
    Codes,
    ExceptionHandlerResults<Codes>
  >,
  Deps extends object = {},
  Children = never,
  Loaded = never,
  Page = never,
  Pending = never,
  Failed = never,
>(
  path: Path,
  def: CraftRouteDefinitionInput<Def> &
    PathParamsDefinitionCheck<Path, Def> &
    QueryParamsDefinitionsCheck<Def> &
    RouteHoldUntilDefinitionCheck<Def> &
    RouteCanDeactivateDefinitionCheck<Def> &
    RouteChildrenDefinitionCheck<Def> &
    ComponentDepsCarrier<Deps> &
    RouteChildrenInput<Children, Loaded> &
    RouteScreensInput<Page, Pending, Failed> &
    AnyRouteField &
    RouteNavigationsCheck<
      Def,
      NavigationsOfPage<Deps, Page, Pending, Failed, Handlers>,
      NavigationsBelow<Children, Loaded>
    > &
    RouteNavigateWhenCheck<Def>,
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
  Deps extends object = {},
  Children = never,
  Loaded = never,
  Page = never,
  Pending = never,
  Failed = never,
>(
  path: Path,
  def: CraftRouteDefinitionInput<Def> &
    PathParamsDefinitionCheck<Path, Def> &
    QueryParamsDefinitionsCheck<Def> &
    RouteHoldUntilDefinitionCheck<Def> &
    RouteCanDeactivateDefinitionCheck<Def> &
    RouteChildrenDefinitionCheck<Def> &
    ComponentDepsCarrier<Deps> &
    RouteChildrenInput<Children, Loaded> &
    RouteScreensInput<Page, Pending, Failed> &
    RouteNavigationsCheck<
      Def,
      NavigationsOfPage<Deps, Page, Pending, Failed>,
      NavigationsBelow<Children, Loaded>
    > &
    RouteNavigateWhenCheck<Def>,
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
  const queryParamsHelperNames = new Set<string>();

  for (const route of routes) {
    assertRouteHead(route.path, route.head, route.title);
    for (const definition of route.queryParams ?? []) {
      if (!ɵisQueryParamsDefinition(definition)) {
        throw new Error(
          `Route "${route.path}" queryParams must list definitions made with queryParams().`,
        );
      }
      const { name, queryParamsHandling } =
        ɵqueryParamsDefinitionInternals(definition);
      if (queryParamsHandling === '') {
        throw new Error(
          `queryParams("${name}"): queryParamsHandling "" replaces the whole query string and cannot be listed on route "${route.path}". Use queryParamsHandling: "merge" or "preserve" for a route definition.`,
        );
      }
      const serviceName = `${name.charAt(0).toUpperCase()}${name.slice(1)}QueryParams`;
      if (queryParamsHelperNames.has(serviceName)) {
        throw new Error(
          `craftRoutes("${routeCollectionName}"): duplicate queryParams helper "${serviceName}". Give each definition a unique name.`,
        );
      }
      queryParamsHelperNames.add(serviceName);
      registerRouteValueService(serviceName);
      helpers[serviceName] = definition;
    }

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
    toRoutes: () =>
      routes.map((route, index) =>
        toCraftRoute(route, index),
      ) as CraftCollectionRoute[],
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
    assertUnguardedRedirect(route);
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

    // The definitions the route lists are read by `yield* definition()`: the
    // route provides, in its own injector, what each one creates for its URL.
    for (const definition of route.queryParams ?? []) {
      if (!ɵisQueryParamsDefinition(definition)) {
        throw new Error(
          `Route "${route.path}" queryParams must list definitions made with queryParams().`,
        );
      }
      const { create, service } = ɵqueryParamsDefinitionInternals(definition);
      autoProviders.push(
        service.provide(() => executeQueryParamsFactory(route.path, create)),
      );
    }

    for (const [paramName, definition] of Object.entries(
      route.pathParams ?? {},
    )) {
      if (!ɵisPathParamsDefinition(definition)) {
        throw new Error(
          `Route "${route.path}" pathParams.${paramName} must be created with pathParams().`,
        );
      }
      autoProviders.push(
        ɵprovidePathParamsDefinition(definition, () =>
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

    let guardDataSink: CraftRouteSink | null = null;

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
        const sink: CraftRouteSink = { initial: GUARD_DATA_NOT_PRODUCED };
        guardDataSink = sink;
        autoProviders.push(
          provideRouteValueService(guardDataServiceName, routeService, () => {
            const produced = ɵinjectCraftAppState(CRAFT_ROUTE_SINKS)(sink);
            return craftComputed(() => {
              const data = produced();
              if (data === GUARD_DATA_NOT_PRODUCED) {
                throw new CraftNotSettled(guardDataServiceName);
              }
              return data;
            });
          }),
        );
      }
    }

    const exceptionSinks: Record<string, CraftRouteSink> = {};
    for (const code of Object.keys(route.handleExceptions ?? {})) {
      const serviceName = toRouteCollectionExceptionServiceName(
        routeCollectionName,
        route.path,
        code,
      );
      const routeService = routeValueServices.get(serviceName);
      if (!routeService) continue;

      const sink: CraftRouteSink = { initial: null };
      exceptionSinks[code] = sink;
      autoProviders.push(
        provideRouteValueService(serviceName, routeService, () =>
          ɵinjectCraftAppState(CRAFT_ROUTE_SINKS)(sink),
        ),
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
      holdUntil,
      head,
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
      handleNavigations,
      navigateWhen,
      ...hostRoute
    } = route;
    assertPendingComponent(route.path, pendingComponent);
    const factoryProviders = providersFn
      ? providersFn(buildRouteProviderHelpers(route))
      : [];
    const resolvedRouteProviders = [
      ...(route.ssr ? [provideCraftSsrPolicy(route.ssr)] : []),
      ...(handleNavigations
        ? [ɵprovideCraftNavigations(() => handleNavigations)]
        : []),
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
      !!_queryParams?.length ||
      canActivate !== undefined ||
      canMatch !== undefined ||
      holdUntil !== undefined ||
      head !== undefined ||
      navigateWhen !== undefined ||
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
          parsesOnly: canMatch === undefined,
          guard: toCraftRouteStepFactory(
            route.path,
            'canActivate',
            canActivate,
          ),
          holdUntil: toHoldUntilStepFactory(route.path, holdUntil),
          head,
          navigateWhen,
          handleExceptions: (handleExceptions ??
            {}) as CraftRouteExceptionHandlerMap,
          pathParams: route.pathParams as
            | Record<string, AnyPathParamsDefinition>
            | undefined,
          queryState: Object.fromEntries(
            (_queryParams ?? []).flatMap((d) =>
              Object.entries(ɵqueryParamsDefinitionInternals(d).state),
            ),
          ),
          guardDataSink,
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

    assertCompiledChildren(
      route.path,
      (hostRoute as { children?: unknown }).children,
    );
    return {
      ...hostRoute,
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
      ...(factoryProviders.length > 0 || handleNavigations
        ? { ɵownProviders: true }
        : {}),
      // A route with no steps has no meta, yet its page can fail to render.
      ...(errorComponent && !craftMeta
        ? { ɵerrorComponent: errorComponent }
        : {}),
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
