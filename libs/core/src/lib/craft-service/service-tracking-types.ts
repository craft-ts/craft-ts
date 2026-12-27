/**
 * Dependency tracking types: the dependency tree a service collects from what
 * it yields, merged across nodes, and the helpers that read it
 * (`GetServiceDependencies`, `ServiceDependencyMapFromYielded`, …).
 */

import type {
  ConcreteServiceScope,
  Simplify,
  UnionToTuple,
} from '../craft-service.shared';
import type { ServiceTrackedDepsRequest } from '../craft-primitive-gen';
import type { SERVICE_HELPER_DEPENDENCIES } from './service-symbols';
import type {
  DerivedPropertiesTracking,
  ServiceDependencies,
  ExtractTrackedMetadata,
  AnyFactory,
  ServiceCallInputs,
  ServiceProvidedInput,
  ProvideArguments,
  ServiceMetaData,
  FactoryInputs,
  FactoryOutput,
  FactoryYields,
  ServiceTrackingMetadata,
  AnyServiceTrackingMetadata,
  TrackingBrowserBoundary,
  ServiceYieldRequest,
  ServiceAppStartRequest,
} from './service-types';
import type {
  ExposureYield,
  DerivedPropertiesForExposure,
} from './service-exposure-types';

export type GetServiceDependencies<ServiceHelper> =
  ResolveServiceTrackingMetadata<ExtractTrackedMetadata<ServiceHelper>>;

export type GetServiceOutput<ServiceHelper> =
  ExtractTrackedMetadata<ServiceHelper> extends ServiceTrackingMetadata<
    any,
    any,
    infer Output,
    any,
    any,
    any,
    any,
    any
  >
    ? Output
    : never;

export type GetServiceYields<ServiceHelper> =
  ExtractTrackedMetadata<ServiceHelper> extends ServiceTrackingMetadata<
    any,
    infer Scope extends ConcreteServiceScope,
    infer Output,
    any,
    any,
    any,
    any,
    any
  >
    ?
        | ServiceYieldRequest<
            Scope,
            Output,
            ExtractTrackedMetadata<ServiceHelper>
          >
        | (Output extends object ? ExposureYield<Output> : never)
    : never;

type WithServiceNodeFlags<
  Derived,
  BrowserBoundary extends boolean,
  AppStart extends boolean,
  ProviderNeedsArgument extends boolean = false,
> = Simplify<
  {
    browserBoundary: BrowserBoundary;
    appStart: AppStart;
  } & ([Derived] extends [undefined] ? {} : Derived) &
    // Only set when true, so the node of an ordinary service is unchanged.
    (true extends ProviderNeedsArgument ? { providerNeedsArgument: true } : {})
>;

type DependencyProviderNeedsArgument<Node> = Node extends {
  providerNeedsArgument: true;
}
  ? true
  : false;

type DependencyBrowserBoundary<Node> = Node extends {
  browserBoundary: infer BrowserBoundary extends boolean;
}
  ? BrowserBoundary
  : false;

type DependencyAppStart<Node> = Node extends {
  appStart: infer AppStart extends boolean;
}
  ? AppStart
  : false;

type OrBoolean<Left extends boolean, Right extends boolean> = true extends
  | Left
  | Right
  ? true
  : false;

type WholeServiceUsageTracking = {
  usesWholeService: true;
};

type DirectDependencyRequestUnion<Yielded> = Extract<
  Yielded,
  ServiceYieldRequest<any, any, any, any, any>
>;

type AppStartDependencyRequestUnion<Yielded> =
  Extract<Yielded, ServiceAppStartRequest<any>> extends infer Request
    ? Request extends ServiceAppStartRequest<infer AppStartYielded>
      ? Extract<AppStartYielded, ServiceYieldRequest<any, any, any, any, any>>
      : never
    : never;

type DependencyRequestUnion<Yielded> =
  | DirectDependencyRequestUnion<Yielded>
  | AppStartDependencyRequestUnion<Yielded>;

type DependencyRequests<Yielded> = UnionToTuple<
  DependencyRequestUnion<Yielded>
>;

type DependencyMetadata<Request> =
  Request extends ServiceYieldRequest<any, any, infer Metadata, any, any>
    ? Metadata
    : never;

type NodeDerivedProperties<Node> = Node extends {
  derivedPropertiesUsed: infer Used extends object;
  derivedPropertiesExposed: infer Exposed extends object;
}
  ? DerivedPropertiesTracking<Used, Exposed>
  : undefined;

type MergeDerivedProperties<Left, Right> = [Left] extends [
  DerivedPropertiesTracking<infer LeftUsed, infer LeftExposed>,
]
  ? [Right] extends [
      DerivedPropertiesTracking<infer RightUsed, infer RightExposed>,
    ]
    ? DerivedPropertiesTracking<
        Simplify<LeftUsed & RightUsed>,
        Simplify<LeftExposed & RightExposed>
      >
    : undefined
  : undefined;

type DependencyChildren<Node> = Node extends {
  dependencies: infer Dependencies extends object;
}
  ? Dependencies
  : {};

type DependencyScope<Node> = Node extends { providedIn: infer Scope }
  ? Scope
  : never;

type MergeDependencyNodeMaps<
  Left extends object,
  Right extends object,
> = Simplify<{
  [Name in Extract<keyof Left | keyof Right, string>]: Name extends keyof Left
    ? Name extends keyof Right
      ? MergeDependencyNodes<Left[Name], Right[Name]>
      : Left[Name]
    : Name extends keyof Right
      ? Right[Name]
      : never;
}>;

// See `MergeTrackedDependencyNodes`: an `any` node must not be recursed into.
type MergeDependencyNodes<Left, Right> = 0 extends 1 & Left
  ? Left
  : 0 extends 1 & Right
    ? Right
    : MergeDependencyNodesOf<Left, Right>;

type MergeDependencyNodesOf<Left, Right> = ServiceDependencies<
  DependencyScope<Left> & DependencyScope<Right>,
  MergeDependencyNodeMaps<DependencyChildren<Left>, DependencyChildren<Right>>,
  WithServiceNodeFlags<
    MergeDerivedProperties<
      NodeDerivedProperties<Left>,
      NodeDerivedProperties<Right>
    >,
    DependencyBrowserBoundary<Left> & DependencyBrowserBoundary<Right>,
    OrBoolean<DependencyAppStart<Left>, DependencyAppStart<Right>>,
    OrBoolean<
      DependencyProviderNeedsArgument<Left>,
      DependencyProviderNeedsArgument<Right>
    >
  >
>;

// Dependency maps carried by primitives consumed through `yield*`. A primitive
// generator surfaces its already-built dependency map (keyed by service name) on
// `ServiceTrackedDepsRequest`; these are folded into the host service tree so
// dependencies used only inside loaders/effects are detected.
// An empty dep map has to leave the union BEFORE it is formed: `{} | Map`
// reduces to `{}` (every object type is assignable to it), which would erase
// every sibling map — a service mixing a dependency-free primitive with a
// dependency-carrying one would silently lose the latter.
type TrackedDepMapOf<Request> =
  Request extends ServiceTrackedDepsRequest<infer DepMap>
    ? [DepMap] extends [never]
      ? never
      : [keyof DepMap] extends [never]
        ? never
        : DepMap
    : never;

type AppStartYieldedOf<Request> =
  Request extends ServiceAppStartRequest<infer AppStartYielded>
    ? AppStartYielded
    : never;

type TrackedDepMapUnion<Yielded> =
  | TrackedDepMapOf<Extract<Yielded, ServiceTrackedDepsRequest<any>>>
  | TrackedDepMapOf<
      Extract<
        AppStartYieldedOf<Extract<Yielded, ServiceAppStartRequest<any>>>,
        ServiceTrackedDepsRequest<any>
      >
    >;

type MergeAllDependencyNodeMaps<
  Maps extends object[],
  Accumulator extends object = {},
> = Maps extends [infer First extends object, ...infer Rest extends object[]]
  ? MergeAllDependencyNodeMaps<
      Rest,
      MergeDependencyNodeMaps<Accumulator, First>
    >
  : Accumulator;

type TrackedDepsMapFromYielded<Yielded> = MergeAllDependencyNodeMaps<
  UnionToTuple<TrackedDepMapUnion<Yielded>> extends infer Tuple extends object[]
    ? Tuple
    : []
>;

// `provideX` takes an argument exactly when the service declares an input the
// provider supplies (`$provided`, an implementation, a route value).
type ProviderNeedsArgumentOf<ProvidedInput> = [ProvidedInput] extends [never]
  ? false
  : true;

export type ResolveServiceTrackingMetadata<Metadata> =
  Metadata extends ServiceTrackingMetadata<
    infer Name extends string,
    infer Scope extends ConcreteServiceScope,
    infer Output,
    infer Yielded,
    infer Derived,
    infer ProvidedInput,
    infer BrowserBoundary extends boolean,
    infer AppStart extends boolean
  >
    ? ServiceDependencies<
        Scope,
        MergeDependencyNodeMaps<
          BuildDependencyMapFromUnion<DependencyRequestUnion<Yielded>>,
          TrackedDepsMapFromYielded<Yielded>
        >,
        WithServiceNodeFlags<
          Derived,
          BrowserBoundary,
          AppStart,
          ProviderNeedsArgumentOf<ProvidedInput>
        >
      >
    : never;

export type ExtractServiceHelperDependencies<ServiceHelper> =
  ResolveServiceTrackingMetadata<ExtractTrackedMetadata<ServiceHelper>>;

export type ExtractServiceHelperDependencyMap<ServiceHelper> =
  ExtractTrackedMetadata<ServiceHelper> extends ServiceTrackingMetadata<
    infer Name extends string,
    ConcreteServiceScope,
    unknown,
    unknown,
    unknown,
    unknown,
    boolean,
    boolean
  >
    ? {
        [Key in Name]: ExtractServiceHelperDependencies<ServiceHelper>;
      }
    : never;

/**
 * The dependency a value carries because it *is* a service helper — the
 * shortcut `Service.member` handed to a template binding.
 *
 * The carrier is optional, so `extends { [SERVICE_HELPER_DEPENDENCIES]?: … }`
 * alone would match every type and answer with the constraint. The `keyof`
 * guard is what makes the question "does this value carry the brand?".
 */
export type ServiceHelperDependencyMapOf<Value> =
  typeof SERVICE_HELPER_DEPENDENCIES extends keyof Value
    ? ExtractServiceHelperDependencyMap<Value>
    : {};

export type ServiceDependencyMapFromYielded<Yielded> =
  BuildDependencyMapFromUnion<DependencyRequestUnion<Yielded>>;

type DependencyMapFromValue<Value> = Value extends {
  readonly [SERVICE_HELPER_DEPENDENCIES]?: infer Dependencies extends object;
}
  ? Dependencies
  : {};

type DependencyValues<Values> = Values extends object
  ? Values[keyof Values]
  : Values;

type DependencyMapsFromValues<Values> = DependencyMapFromValue<
  DependencyValues<Values>
>;

/**
 * Extracts and merges dependency metadata carried by insertion outputs.
 *
 * `on$` uses this carrier because subscribing to a source is a consumer-side
 * dependency, while emitting a source value is only a producer operation.
 */
export type ServiceDependencyMapFromValues<Values> = MergeAllDependencyNodeMaps<
  [Values] extends [never]
    ? []
    : UnionToTuple<DependencyMapsFromValues<Values>> extends infer Tuple
      ? Tuple extends object[]
        ? Tuple
        : []
      : []
>;

export type MergeServiceDependencyMaps<
  Left extends object,
  Right extends object,
> = MergeDependencyNodeMaps<Left, Right>;

export type ServiceDependencyMapFromYieldedAndValues<Yielded, Values> =
  MergeServiceDependencyMaps<
    ServiceDependencyMapFromYielded<Yielded>,
    ServiceDependencyMapFromValues<Values>
  >;

export type CompleteServiceDependencyMapFromYielded<Yielded> =
  MergeDependencyNodeMaps<
    ServiceDependencyMapFromYielded<Yielded>,
    TrackedDepsMapFromYielded<Yielded>
  >;

type DependencyDefinition<Request> = ResolveServiceTrackingMetadata<
  DependencyMetadata<Request>
>;

// The literal service name a request yields, or `never`: no metadata, or a
// name widened to `string` (raw injector helpers such as `HostTag` match
// `ServiceYieldRequest` without metadata). A `string` key would become an index
// signature and corrupt every other entry of the map.
type LiteralDependencyName<Request> = Request extends unknown
  ? DependencyMetadata<Request> extends ServiceTrackingMetadata<
      infer Name extends string,
      any,
      any,
      any,
      any,
      any,
      any,
      any
    >
    ? string extends Name
      ? never
      : Name
    : never
  : never;

// The definitions of every request yielding the service `Name`.
type DependencyDefinitionsNamed<
  Requests,
  Name extends string,
> = Requests extends unknown
  ? Name extends LiteralDependencyName<Requests>
    ? DependencyDefinition<Requests>
    : never
  : never;

type MergeDependencyDefinitions<Definitions extends unknown[]> =
  Definitions extends [infer First, ...infer Rest]
    ? Rest extends []
      ? First
      : MergeDependencyNodes<First, MergeDependencyDefinitions<Rest>>
    : never;

/**
 * The dependency map of the services yielded, keyed by name: one mapped type
 * over the union of the requests, with no fold over them.
 *
 * A fold (`UnionToTuple`, then one `MergeDependencyNodeMaps` per request) is
 * quadratic and nests one deferred merge per yielded service: a service
 * yielding about twenty-five services exceeded the instantiation depth
 * (TS2589) once a component read its contract. Here each name is resolved on
 * its own; only a service yielded several times with different tracking (two
 * sets of derived properties) is merged, over its own few definitions.
 */
type BuildDependencyMapFromUnion<Requests> = Simplify<{
  [Name in LiteralDependencyName<Requests>]: UnionToTuple<
    DependencyDefinitionsNamed<Requests, Name>
  > extends infer Definitions extends unknown[]
    ? MergeDependencyDefinitions<Definitions>
    : never;
}>;

type NormalizeWholeServiceUsage<Derived> = [Derived] extends [undefined]
  ? WholeServiceUsageTracking
  : Derived;

type TrackedNodeUsage<Node> = Node extends { usesWholeService: true }
  ? WholeServiceUsageTracking
  : NodeDerivedProperties<Node>;

type MergeTrackedDependencyUsage<Left, Right> =
  Left extends WholeServiceUsageTracking
    ? WholeServiceUsageTracking
    : Right extends WholeServiceUsageTracking
      ? WholeServiceUsageTracking
      : [Left] extends [
            DerivedPropertiesTracking<infer LeftUsed, infer LeftExposed>,
          ]
        ? [Right] extends [
            DerivedPropertiesTracking<infer RightUsed, infer RightExposed>,
          ]
          ? DerivedPropertiesTracking<
              Simplify<LeftUsed & RightUsed>,
              Simplify<LeftExposed & RightExposed>
            >
          : WholeServiceUsageTracking
        : WholeServiceUsageTracking;

// Merging with an `any` node yields `any`: such a node carries nothing to
// merge, and recursing into its dependencies never bottoms out. That was
// harmless while nothing forced the merge, and TS2589 once component contracts
// are computed eagerly at each component boundary (issue #40).
type MergeTrackedDependencyNodes<Left, Right> = 0 extends 1 & Left
  ? Left
  : 0 extends 1 & Right
    ? Right
    : MergeTrackedDependencyNodesOf<Left, Right>;

type MergeTrackedDependencyNodesOf<Left, Right> = Simplify<
  {
    providedIn: DependencyScope<Left> & DependencyScope<Right>;
    dependencies: MergeTrackedDependencyNodeMaps<
      DependencyChildren<Left>,
      DependencyChildren<Right>
    >;
  } & WithServiceNodeFlags<
    MergeTrackedDependencyUsage<
      TrackedNodeUsage<Left>,
      TrackedNodeUsage<Right>
    >,
    DependencyBrowserBoundary<Left> & DependencyBrowserBoundary<Right>,
    OrBoolean<DependencyAppStart<Left>, DependencyAppStart<Right>>,
    OrBoolean<
      DependencyProviderNeedsArgument<Left>,
      DependencyProviderNeedsArgument<Right>
    >
  >
>;

type MergeTrackedDependencyNodeMaps<
  Left extends object,
  Right extends object,
> = Simplify<{
  [Name in Extract<keyof Left | keyof Right, string>]: Name extends keyof Left
    ? Name extends keyof Right
      ? MergeTrackedDependencyNodes<Left[Name], Right[Name]>
      : Left[Name]
    : Name extends keyof Right
      ? Right[Name]
      : never;
}>;

type ResolveTrackedDependencyMetadata<Metadata> =
  Metadata extends ServiceTrackingMetadata<
    infer Name extends string,
    infer Scope extends ConcreteServiceScope,
    infer Output,
    infer Yielded,
    infer Derived,
    infer ProvidedInput,
    infer BrowserBoundary extends boolean,
    infer AppStart extends boolean
  >
    ? Simplify<
        {
          providedIn: Scope;
          dependencies: BuildTrackedDependencyMap<DependencyRequests<Yielded>>;
        } & WithServiceNodeFlags<
          NormalizeWholeServiceUsage<Derived>,
          BrowserBoundary,
          AppStart,
          ProviderNeedsArgumentOf<ProvidedInput>
        >
      >
    : never;

type TrackedDependencyRecord<Request> =
  DependencyMetadata<Request> extends ServiceTrackingMetadata<
    infer Name extends string,
    any,
    any,
    any,
    any,
    any,
    any,
    any
  >
    ? {
        [Key in Name]: ResolveTrackedDependencyMetadata<
          DependencyMetadata<Request>
        >;
      }
    : {};

type BuildTrackedDependencyMap<
  Requests extends unknown[],
  Accumulator extends object = {},
> = Requests extends [infer First, ...infer Rest]
  ? BuildTrackedDependencyMap<
      Rest,
      MergeTrackedDependencyNodeMaps<
        Accumulator,
        TrackedDependencyRecord<First>
      >
    >
  : Simplify<Accumulator>;

export type FlattenTrackedDependencyNodeMapFromTracking<Tracking> =
  Tracking extends ServiceTrackingMetadata<
    any,
    any,
    any,
    infer Yielded,
    any,
    any,
    any,
    any
  >
    ? BuildFlattenedTrackedDependencyNodeMap<DependencyRequests<Yielded>>
    : {};

type BuildFlattenedTrackedDependencyNodeMap<
  Requests extends unknown[],
  Accumulator extends object = {},
> = Requests extends [infer First, ...infer Rest]
  ? BuildFlattenedTrackedDependencyNodeMap<
      Rest,
      MergeTrackedDependencyNodeMaps<
        MergeTrackedDependencyNodeMaps<
          Accumulator,
          TrackedDependencyRecord<First>
        >,
        FlattenTrackedDependencyNodeMapFromTracking<DependencyMetadata<First>>
      >
    >
  : Simplify<Accumulator>;

export type ServiceHelperMetadata<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Factory extends AnyFactory,
  BrowserBoundary extends boolean = false,
  AppStart extends boolean = false,
  Output = FactoryOutput<Factory>,
> = ServiceTrackingMetadata<
  Name,
  Scope,
  Output,
  FactoryYields<Factory>,
  undefined,
  ServiceProvidedInput<FactoryInputs<Factory>>,
  BrowserBoundary,
  AppStart
>;

export type WithDerivedProperties<
  Metadata extends AnyServiceTrackingMetadata,
  Exposed extends object,
  Yielded,
> =
  Metadata extends ServiceTrackingMetadata<
    infer Name extends string,
    infer Scope extends ConcreteServiceScope,
    infer Output,
    infer ChildYielded,
    any,
    infer ProvidedInput,
    infer BrowserBoundary extends boolean,
    infer AppStart extends boolean
  >
    ? ServiceTrackingMetadata<
        Name,
        Scope,
        Output,
        ChildYielded,
        DerivedPropertiesForExposure<Exposed, Yielded>,
        ProvidedInput,
        BrowserBoundary,
        AppStart
      >
    : never;

export type ServiceRuntimeMetaDefinition<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
  AppStart extends boolean = false,
  ProvidedInput = ServiceProvidedInput<Inputs>,
  ProvideArgs extends unknown[] = ProvideArguments<ProvidedInput>,
> = ServiceMetaData<
  Name,
  Scope,
  ServiceCallInputs<Scope, Inputs>,
  Output,
  ResolveServiceTrackingMetadata<Metadata>,
  (...args: any[]) => unknown,
  Metadata,
  ProvidedInput,
  ProvideArgs,
  TrackingBrowserBoundary<Metadata>,
  AppStart
>;
