import { ɵcreateResourceExceptionReplay } from './resource-exception-replay';
import {
  createResourceAttemptEvents,
  type ResourceAttemptEvents,
} from './resource-attempt-events';
import {
  assertInCraftContext,
  batch as craftBatch,
  computed,
  DestroyRef,
  inject,
  CraftInjector,
  isSignal,
  linkedSignal,
  Provider,
  ResourceLoaderParams,
  ResourceOptions,
  ResourceStreamingLoader,
  runInCraftContext,
  Signal,
  signal,
  untracked,
  WritableSignal,
} from './host/craft-compat';
import { ɵoutsideBehaviorProof } from './behavior-proof-recorder';
import { ɵnotifyQueryMethodInvocation } from './query-method-invocation';
import {
  InsertionsResourcesFactory,
  QueryInsertionsFactory,
  InsertionByIdParams,
  GlobalQueryInsertionOutput,
  type ResourceReloadSources,
  type RawPhaseReads,
  type RawPhaseResource,
  type ResourceIdleSources,
  type MutationLinks,
  PerIdentifierQueryInsertionOutput,
  ɵIDENTIFIER_QUERY_INSERTION,
  ɵidentifierQueryFactoriesOf,
  ResourceExceptionConstraints,
} from './query.core';
import {
  executeGeneratorCompatibleFactory,
  isGenerator,
  GeneratorCompatibleFactory,
  isGeneratorFunction,
  runCraftGenerator,
} from './craft-generator-runtime';
import {
  executeGeneratorCompatibleFactoryAsync,
  ɵexecuteReturningShortCircuit,
} from './craft-program-runtime';
import type { ExtractCraftGenExceptions } from './craft-gen';
import type {
  GeneratorCompatibleLoader,
  RejectGeneratorLoaderState,
} from './generator-loader-types';
import {
  attachCraftSettledValue,
  createYieldableSettledValue,
  CraftNotSettled,
  type CraftSettledSignal,
} from './craft-settled';
import {
  resourceById,
  ResourceByIdRef,
  type ResourceByIdSource,
} from './resource-by-id';
import { sameContent } from './util/same-content';
import { ɵWRITABLE_PARAMS_VIEW } from './query-cache-policy';
import { ReadonlySource } from './util/source.type';
import {
  CraftResourceStatus,
  toCraftStatus,
} from './util/craft-resource-status';
import { MergeObjects } from './util/util.type';
import {
  methodParamsWrapperEqual,
  methodParamsSequence,
  unwrapMethodParams,
  wrapMethodParams,
} from './util/method-trigger-nonce';
import { preservedResource } from './preserved-resource';
import { craftResource, type CraftResourceOptions } from './craft-resource';
import type { CraftResourceRef } from './util/craft-resource-ref';
import {
  AnyCraftException,
  ExtractCraftException,
  InsertMetaInCraftExceptionIfExists,
  StripCraftException,
  isCraftException,
} from './craft-exception';
import {
  createResourceExceptionsRuntime,
  enrichResourceException,
} from './resource-exception';
import {
  ɵinjectCorrelationIdServiceIn,
  ɵcurrentCorrelationId,
} from './correlation-id';
import {
  createLazyNamedPrimitiveGen,
  type CraftPrimitiveGen,
  type InsertionOutputs,
  type PipeableNamedCraftPrimitiveGen,
  type RefuseReservedMembersOnName,
  type ShortcutReservedMemberName,
} from './craft-primitive-gen';
import {
  ɵcreateInsertionInjector,
  ɵexecuteInsertion,
} from './insertion-runtime';
import {
  InsertionSnapshotRegistry,
  provideInsertionSnapshotRegistry,
  ɵinjectAppSnapshotRegistry,
  ɵinjectAppSnapshotRegistryIn,
  ɵinjectTakeAppSnapshotIn,
  triggerAndCollectInsertions,
} from './take-app-snapshot';
import type {
  ProvidedServiceNames,
  ServiceHelperDependencies,
  CompleteServiceDependencyMapFromYielded,
  MergeServiceDependencyMaps,
  ServiceDependencyMapFromValues,
} from './craft-service';
import { ɵcreateHostTaggedInjector, ɵHOST_TAG_LIST } from './craft-service';
import { injectFnWrapper } from './fn-wrapper';
import { ɵprovidePrimitiveMethodRuntimeContext } from './primitive-method-runtime-context';
import { ɵregisterCraftReplayMethod } from './craft-method-replay-registry';
import {
  ɵcreatePrimitiveResourceByIdRuntimeContext,
  ɵcreatePrimitiveResourceRuntimeContext,
  ɵobservePrimitiveResourceRuntimeContext,
} from './primitive-resource-runtime-context';
import {
  createYieldableInsertionMethod,
  isCraftMethod,
  isNonYieldableInsertionMethod,
  yieldableInvocation,
  type YieldableInvocation,
} from './yieldable';
import type {
  BrandReactiveProperties,
  YieldableInsertionMethods,
} from './yieldable';
import {
  DEEP_YIELDABLE_VALUE_INSERTION,
  createDeepYieldableReactiveValue,
  createYieldableReactiveFacade,
  deepYieldable,
  hasDeepYieldableInsertion,
  hasDeepYieldableValueInsertion,
  isYieldableReactiveValue,
  nameInsertedReactiveValue,
  type YieldableReactiveValue,
  type YieldableReactiveProperties,
  type YieldableReactiveObject,
  type DeepYieldableReactiveValue,
} from './reactive-read';
import { craftUse } from './craft-use';
import {
  isCraftResourceMethodStream,
  reportResourceMethodStreamError,
  subscribeCraftResourceMethodStream,
  type CraftResourceMethodStream,
} from './resource-method-stream';
import {
  createSchemaValidationRuntime,
  type CraftSchema,
  type SchemaInput,
  type SchemaOutput,
  type SchemaParseExceptions,
  type SchemaValidationException,
  type ɵDeclaredSchemas,
  type ɵSchemaException,
  type SchemaValidationPolicy,
  useSchemaValidationPolicy,
} from './schema-validation';

/** The loader never runs while `params` is `undefined`: the query stays idle. */
type QueryLoaderParams<P> = ResourceLoaderParams<Exclude<P, undefined>>;

type QueryConfigProviderNames<Providers> = ProvidedServiceNames<Providers>;

type SatisfyDependencies<Deps, SatisfiedNames extends string> = {
  [K in keyof Deps as K extends SatisfiedNames ? never : K]: Deps[K];
};

// A reactive params read can start another request without an explicit
// reload() call. A constant params factory has no such yield.
type ReactiveReload<Yielded> = [
  Extract<Yielded, import('./reactive-read').ReactiveReadRequest>,
] extends [never]
  ? {}
  : import('./query.core').ReloadInsertion;

// A plain (non generator) `params` function may read a signal the type cannot
// see, and a `method` runs again on every call: both start a second request
// that keeps the previous value on screen. Two plain shapes are provably
// constant and owe nothing: a function returning a single literal
// (`() => true`, the "fetch once" idiom) and a generator without reactive read
// (judged by what it yields, see `ReactiveReload`).
type IsUnion<T, All = T> = T extends unknown
  ? [All] extends [T]
    ? false
    : true
  : never;
type IsUnitType<T> = [T] extends [never]
  ? false
  : [T] extends [string | number | boolean | bigint | null | undefined]
    ? string extends T
      ? false
      : number extends T
        ? false
        : bigint extends T
          ? false
          : [IsUnion<T>] extends [false]
            ? true
            : false
    : false;
// `{}` (not `unknown`) on purpose: `unknown` would read as « outputs not known »
// in `ResourceReloadSources`.
type PlainParamsReload<ParamsFn> = [ParamsFn] extends [never]
  ? {}
  : NonNullable<ParamsFn> extends (...args: never[]) => infer Result
    ? [Result] extends [Generator<unknown, unknown, unknown>]
      ? {}
      : IsUnitType<Result> extends true
        ? {}
        : import('./query.core').ReloadInsertion
    : {};
type ParamsFnConstraint = (
  ...args: never[]
) => string | number | boolean | bigint | symbol | null | undefined | object;

type MethodReload<ArgParams> = [unknown] extends [ArgParams]
  ? {}
  : import('./query.core').ReloadInsertion;

/** The reload obligation a query config hands to its insertions. */
type QueryReload<ParamsYielded, ArgParams, ParamsFn> =
  ReactiveReload<ParamsYielded> &
    MethodReload<ArgParams> &
    PlainParamsReload<ParamsFn>;

type QueryTrackedDependencies<
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
  InsertionsYielded = never,
  Providers = never,
  Insertions = never,
> = [QueryConfigProviderNames<Providers>] extends [never]
  ? MergeServiceDependencyMaps<
      CompleteServiceDependencyMapFromYielded<
        | ParamsYielded
        | MethodYielded
        | LoaderYielded
        | StreamYielded
        | InsertionsYielded
      >,
      ServiceDependencyMapFromValues<Insertions>
    >
  : SatisfyDependencies<
      MergeServiceDependencyMaps<
        CompleteServiceDependencyMapFromYielded<
          | ParamsYielded
          | MethodYielded
          | LoaderYielded
          | StreamYielded
          | InsertionsYielded
        >,
        ServiceDependencyMapFromValues<Insertions>
      >,
      QueryConfigProviderNames<Providers>
    >;

type QueryDependenciesMetadata<Dependencies> = [keyof Dependencies] extends [
  never,
]
  ? {}
  : ServiceHelperDependencies<Dependencies>;

const QUERY_INVALID_YIELD_ERROR_MESSAGE =
  'query generators can only yield craftService dependencies or exposed dependency helpers.';
const QUERY_APP_START_ERROR_MESSAGE =
  'query generators do not support onAppStart(...).';

/** `providers` moved to `.pipe(withProviders(...))`: a stray key is an error. */
type QueryConfig<
  ResourceState,
  Params,
  ParamsArgs,
  SourceParams,
  GroupIdentifier,
  FromObjectGroupIdentifier extends string,
  FromObjectState,
  FromObjectResourceParams,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
> = QueryConfigBase<
  ResourceState,
  Params,
  ParamsArgs,
  SourceParams,
  GroupIdentifier,
  FromObjectGroupIdentifier,
  FromObjectState,
  FromObjectResourceParams,
  ParamsYielded,
  MethodYielded,
  LoaderYielded,
  StreamYielded
> & {
  readonly providers?: never;
};

type QueryConfigBase<
  ResourceState,
  Params,
  ParamsArgs,
  SourceParams,
  GroupIdentifier,
  FromObjectGroupIdentifier extends string,
  FromObjectState,
  FromObjectResourceParams,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
> = Omit<
  ResourceOptions<NoInfer<ResourceState>, Params>,
  'params' | 'loader' | 'method'
> &
  (
    | {
        /**
         * A reactive function which determines the request to be made. Whenever the request changes, the
         * loader will be triggered to fetch a new value for the resource.
         *
         * If a request function isn't provided, the loader won't rerun unless the resource is reloaded.
         */
        params: GeneratorCompatibleFactory<() => Params, ParamsYielded>;
        loader: GeneratorCompatibleLoader<
          NoInfer<QueryLoaderParams<StripCraftException<Params>>>,
          ResourceState,
          LoaderYielded
        >;
        method?: never;
        fromResourceById?: never;
        stream?: never;
        /**
         * Each the query load, the value will return undefined.
         * To avoid flickering display and also enable to the data to be retrieved from cache, use () => true
         * default value: true
         */
        preservePreviousValue?: () => boolean;
      }
    | {
        /**
         * Used to generate a method in the store, when called will trigger the resource loader/stream.
         *
         * Only support one parameter which can be an object to pass multiple parameters.
         *
         * It also accepts a ReadonlySource<SourceParams> to connect the query params to an external signal source.
         */
        method:
          | GeneratorCompatibleFactory<
              (args: ParamsArgs) => Params,
              MethodYielded
            >
          | ReadonlySource<SourceParams>;
        loader: GeneratorCompatibleLoader<
          QueryLoaderParams<
            NonNullable<
              [unknown] extends [Params]
                ? NoInfer<StripCraftException<SourceParams>>
                : NoInfer<StripCraftException<Params>>
            >
          >,
          ResourceState,
          LoaderYielded
        >;
        params?: never;
        fromResourceById?: never;
        stream?: never;
        preservePreviousValue?: () => boolean;
      }
    | {
        method?: never;
        loader?: never;
        params?: GeneratorCompatibleFactory<() => Params, ParamsYielded>;
        fromResourceById?: never;
        /**
         * Loading function which returns a `Promise` of a signal of the resource's value for a given
         * request, which can change over time as new values are received from a stream.
         */
        stream: GeneratorCompatibleFactory<
          ResourceStreamingLoader<ResourceState, Params>,
          StreamYielded
        >;
        preservePreviousValue?: () => boolean;
      }
    | {
        method: ((args: ParamsArgs) => Params) | ReadonlySource<SourceParams>;
        loader?: never;
        params?: never;
        fromResourceById?: never;
        /**
         * Loading function which returns a `Promise` of a signal of the resource's value for a given
         * request, which can change over time as new values are received from a stream.
         */
        stream: ResourceStreamingLoader<ResourceState, Params>;
        preservePreviousValue?: () => boolean;
      }
    | {
        /**
         * Derive a query from the current resources of an indexed parent query
         * or a raw resource register. `params` projects each available branch.
         */
        fromResourceById: ResourceByIdSource<
          FromObjectGroupIdentifier,
          FromObjectState,
          FromObjectResourceParams
        >;
        /**
         * A reactive function which determines the request to be made. Whenever the request changes, the
         * loader will be triggered to fetch a new value for the resource.
         *
         * If a request function isn't provided, the loader won't rerun unless the resource is reloaded.
         */
        params: GeneratorCompatibleFactory<
          (
            entity: CraftResourceRef<
              NoInfer<FromObjectState>,
              NoInfer<FromObjectResourceParams>
            >,
          ) => Params,
          ParamsYielded
        >;
        loader: GeneratorCompatibleLoader<
          NoInfer<QueryLoaderParams<Params>>,
          ResourceState,
          LoaderYielded
        >;
        method?: never;
        stream?: never;
        /**
         * Each the query load, the value will return undefined.
         * To avoid flickering display and also enable to the data to be retrieved from cache, use () => true
         * default value: true
         */
        preservePreviousValue?: () => boolean;
      }
    | {
        method?: never;
        loader?: never;
        params?: GeneratorCompatibleFactory<() => Params, ParamsYielded>;
        fromResourceById?: never;
        /**
         * Loading function which returns a `Promise` of a signal of the resource's value for a given
         * request, which can change over time as new values are received from a stream.
         */
        stream: GeneratorCompatibleFactory<
          ResourceStreamingLoader<ResourceState, Params>,
          StreamYielded
        >;
        preservePreviousValue?: () => boolean;
      }
  ) & {
    methodSchema?: CraftSchema;
    paramsSchema?: CraftSchema;
    loaderSchema?: CraftSchema;
    schemaValidationPolicy?: SchemaValidationPolicy;
  } & (
    | {
        identifier?: undefined;
        /**
         * Without `identifier`, only a comparison function on a query driven by
         * `params` is accepted: equal params do not reload. A `method` query
         * reloads on each call, and the text modes need an `identifier`; both
         * are refused at construction.
         */
        equalParams?: EqualParams<Params>;
      }
    | {
        /**
         * A unique identifier for the resource, derived from the params.
         * It should be a string that uniquely identifies the resource based on the params.
         */
        identifier: (
          params: NoInfer<NonNullable<StripCraftException<Params>>>,
        ) => GroupIdentifier;
        /**
         * Under the hood, a resource is generated for each new identifier generated when the params source change.
         *
         * If the source change, and their is an existing resource with the same identifier, it will be re-used.
         *
         * In this case, when the source is an object, an existing resource can be retrieved by the matching his record key with identifier function, but as the reference change it will trigger the loading of the resource again.
         *
         * To avoid this, you can use this option to tell how to compare the incoming params with the existing params of the resource.
         * - 'useIdentifier' (default value): will use the identifier function to compare the previous params and the incoming params. This very useful when using pagination.
         * - 'default': will use a strict equality check (===) between the previous params and the incoming params.
         * - (a: Params, b: Params) => boolean: you can provide your own comparison function to compare the previous params and the incoming params. This is useful when you want to compare specific fields of the params.
         *
         * Note: if your params is a primitive (string, number, boolean, etc.), you don't need to use this option since the strict equality check will work as expected.
         *
         * Without `identifier`, only the function form is accepted, on a query
         * driven by `params`.
         */
        equalParams?: EqualParamsOrMode<Params>;
      }
  );

export type ResourceLikeExceptions<
  QueryException extends ResourceExceptionConstraints,
  GroupIdentifier = unknown,
> = {
  hasException: Signal<boolean>;
  exception: Signal<
    | InsertMetaInCraftExceptionIfExists<
        QueryException['params'],
        'params',
        unknown
      >
    | InsertMetaInCraftExceptionIfExists<
        QueryException['loader'],
        'loader',
        GroupIdentifier
      >
    | undefined
  >;
  /** Deep reader: `exceptions.loader`, `exceptions.params`, and `exceptions.list`. */
  exceptions: DeepYieldableReactiveValue<
    {
      list: (
        | InsertMetaInCraftExceptionIfExists<
            QueryException['params'],
            'params',
            unknown
          >
        | InsertMetaInCraftExceptionIfExists<
            QueryException['loader'],
            'loader',
            GroupIdentifier
          >
      )[];
      params?: InsertMetaInCraftExceptionIfExists<
        QueryException['params'],
        'params',
        unknown
      >;
      loader?: InsertMetaInCraftExceptionIfExists<
        QueryException['loader'],
        'loader',
        GroupIdentifier
      >;
    },
    'exceptions'
  > &
    (QueryException extends { parse: infer Parse } ? { parse: Parse } : {});
};

export type ResourceByIdLikeExceptions<
  QueryException extends ResourceExceptionConstraints,
  GroupIdentifier extends string,
> = {
  hasException: Signal<boolean>;
  /** Deep reader: `exceptions.loader`, `exceptions.params`, and `exceptions.list`. */
  exceptions: DeepYieldableReactiveValue<
    {
      list: (
        | InsertMetaInCraftExceptionIfExists<
            QueryException['params'],
            'params',
            unknown
          >
        | InsertMetaInCraftExceptionIfExists<
            QueryException['loader'],
            'loader',
            GroupIdentifier
          >
      )[];
      params?: InsertMetaInCraftExceptionIfExists<
        QueryException['params'],
        'params',
        unknown
      >;
      loader: Partial<
        Record<
          GroupIdentifier,
          InsertMetaInCraftExceptionIfExists<
            QueryException['loader'],
            'loader',
            GroupIdentifier
          >
        >
      >;
    },
    'exceptions'
  > &
    (QueryException extends { parse: infer Parse } ? { parse: Parse } : {});
};

/**
 * The `craftException`s a resource-like ref may surface, read back from the
 * `exception` signal built by {@link ResourceLikeExceptions} rather than
 * rebuilt — the meta-insertion rules stay in one place.
 */
export type ResourceLikeExceptionUnion<
  QueryException extends ResourceExceptionConstraints,
  GroupIdentifier = unknown,
> =
  ResourceLikeExceptions<
    QueryException,
    GroupIdentifier
  >['exception'] extends Signal<infer Exception>
    ? Exclude<Exception, undefined>
    : never;

export type ResourceLikeQueryRef<
  Value,
  Params,
  IsMethod,
  ArgParams,
  SourceParams,
  Insertions,
  QueryException extends ResourceExceptionConstraints,
  Dependencies = {},
  HasSchema extends boolean = false,
  MethodYielded = never,
  Name extends string = string,
> = (HasSchema extends true ? { readonly hasSchema: Signal<true> } : {}) & {
  type: 'resourceLike';
  kind: 'query';
  readonly events$: ResourceAttemptEvents<Value, Params>;
} & (HasSchema extends true
    ? {
        set(value: Value): void;
        update(updateFn: (current: Value) => Value): void;
      }
    : {}) &
  MergeObjects<
    [
      {
        // `reload` is deliberately absent: it is a private write of the
        // insertion context, published (or not) by an insertion. `cancelLoading`
        // remains available on the query itself.
        readonly resource: Omit<
          CraftResourceRef<
            Value,
            Params,
            Name,
            ResourceLikeExceptionUnion<QueryException>,
            ResourceReloadSources<Name, Insertions>,
            ResourceIdleSources<Name, Params, 'query', IsMethod>
          >,
          'reload'
        > & {
          readonly settledValue: MutationLinks<Insertions>;
        } & RawPhaseResource<Value, Name, Insertions>;
        readonly value: Signal<Value | undefined> &
          RawPhaseReads<Name, Insertions>;
        readonly status: Signal<CraftResourceStatus> &
          RawPhaseReads<Name, Insertions, 'indicator'>;
        readonly isLoading: Signal<boolean> &
          RawPhaseReads<Name, Insertions, 'indicator'>;
        /** Cancels this query instance's active load and restores its prior state. */
        cancelLoading(): boolean;
        hasValue(): boolean;
        /**
         * The settled read: never `undefined`, never a value while an exception
         * is carried — it suspends instead, and an `asyncStateNode` answers its
         * state. The primitive's declared name is the source it names.
         */
        readonly settledValue: CraftSettledSignal<
          Exclude<Value, undefined>,
          Name,
          ResourceLikeExceptionUnion<QueryException>,
          ResourceReloadSources<Name, Insertions>,
          ResourceIdleSources<Name, Params, 'query', IsMethod>
        > &
          MutationLinks<Insertions>;
      },
      {
        readonly resourceParamsSrc: WritableSignal<NoInfer<Params>>;
      },
      IsMethod extends true
        ? {
            call: (
              args: ArgParams,
            ) => YieldableInvocation<MethodYielded, Params>;
          }
        : {
            source: ReadonlySource<SourceParams>;
          },
      YieldableInsertionMethods<
        BrandReactiveProperties<GlobalQueryInsertionOutput<Insertions>>
      >,
      ResourceLikeExceptions<QueryException>,
      {
        [key in `~InternalType`]: 'Used to avoid TS type erasure';
      },
      QueryDependenciesMetadata<Dependencies>,
    ]
  >;

export type ResourceByIdLikeQueryRef<
  Value,
  Params,
  IsMethod,
  ArgParams,
  SourceParams,
  Insertions,
  GroupIdentifier,
  QueryException extends ResourceExceptionConstraints,
  Dependencies = {},
  HasSchema extends boolean = false,
  MethodYielded = never,
  Name extends string = string,
> = (HasSchema extends true ? { readonly hasSchema: Signal<true> } : {}) & {
  type: 'resourceByGroupLike';
  kind: 'query';
  readonly events$: ResourceAttemptEvents<Value, Params>;
  readonly resourceParamsSrc: WritableSignal<NoInfer<Params>>;
} & {
  _resourceById: ResourceByIdRef<GroupIdentifier & string, Value, Params>;
  /**
   * Get the associated resource by id
   *
   * Only added to help TS inference (TS cannot infer ResourceByIdHandler without erasing the signal getter, () => ResourceByIdRef<...>) )
   *
   * return the associated resource or undefined if not existing
   */
  select: (id: GroupIdentifier) =>
    | ({
        readonly value: Signal<Value | undefined> &
          RawPhaseReads<Name, Insertions>;
        readonly status: Signal<CraftResourceStatus> &
          RawPhaseReads<Name, Insertions, 'indicator'>;
        readonly isLoading: Signal<boolean> &
          RawPhaseReads<Name, Insertions, 'indicator'>;
        /** Cancels this query instance's active load and restores its prior state. */
        cancelLoading(): boolean;
        hasValue(): boolean;
        readonly settledValue: CraftSettledSignal<
          Exclude<Value, undefined>,
          Name,
          ResourceLikeExceptionUnion<QueryException, GroupIdentifier>,
          ResourceReloadSources<Name, Insertions>,
          ResourceIdleSources<Name, Params, 'query', IsMethod>
        > &
          MutationLinks<Insertions>;
      } & ResourceLikeExceptions<QueryException, GroupIdentifier> &
        YieldableInsertionMethods<
          BrandReactiveProperties<PerIdentifierQueryInsertionOutput<Insertions>>
        >) // todo exception params should be display outside
    | undefined;
  /**
   * Get the associated resource by id, creating an idle resource when it does
   * not exist yet.
   */
  selectOrCreate: (id: GroupIdentifier) => {
    readonly value: Signal<Value | undefined> & RawPhaseReads<Name, Insertions>;
    readonly status: Signal<CraftResourceStatus> &
      RawPhaseReads<Name, Insertions, 'indicator'>;
    readonly isLoading: Signal<boolean> &
      RawPhaseReads<Name, Insertions, 'indicator'>;
    /** Cancels this query instance's active load and restores its prior state. */
    cancelLoading(): boolean;
    hasValue(): boolean;
    readonly settledValue: CraftSettledSignal<
      Exclude<Value, undefined>,
      Name,
      ResourceLikeExceptionUnion<QueryException, GroupIdentifier>,
      ResourceReloadSources<Name, Insertions>,
      Name
    > &
      MutationLinks<Insertions>;
  } & ResourceLikeExceptions<QueryException, GroupIdentifier> &
    YieldableInsertionMethods<
      BrandReactiveProperties<PerIdentifierQueryInsertionOutput<Insertions>>
    >;
} & MergeObjects<
    [
      YieldableInsertionMethods<
        BrandReactiveProperties<GlobalQueryInsertionOutput<Insertions>>
      >,
      IsMethod extends true
        ? {
            call: (
              args: ArgParams,
            ) => YieldableInvocation<MethodYielded, Params>;
          }
        : {
            source: ReadonlySource<SourceParams>;
          },
      ResourceByIdRef<GroupIdentifier & string, Value, Params>,
      [GroupIdentifier] extends [string]
        ? ResourceByIdLikeExceptions<QueryException, GroupIdentifier>
        : {},
      QueryDependenciesMetadata<Dependencies>,
    ]
  >;

export type QueryRef<
  Value,
  Params,
  ArgParams,
  Insertions,
  IsMethod,
  SourceParams,
  GroupIdentifier,
  QueryExceptions extends ResourceExceptionConstraints,
  Dependencies = {},
  HasSchema extends boolean = false,
  MethodYielded = never,
  Name extends string = string,
> = [unknown] extends [GroupIdentifier]
  ? ResourceLikeQueryRef<
      Value,
      Params,
      IsMethod,
      ArgParams,
      SourceParams,
      Insertions,
      QueryExceptions,
      Dependencies,
      HasSchema,
      MethodYielded,
      Name
    >
  : ResourceByIdLikeQueryRef<
      Value,
      Params,
      IsMethod,
      ArgParams,
      SourceParams,
      Insertions,
      GroupIdentifier,
      QueryExceptions,
      Dependencies,
      HasSchema,
      MethodYielded,
      Name
    >;

type HasDeepYieldableValueInsertion<Insertions> = Insertions extends {
  readonly [DEEP_YIELDABLE_VALUE_INSERTION]: true;
}
  ? true
  : false;

type DeepYieldableSelectedResource<Selected, State> = Selected extends undefined
  ? undefined
  : Selected extends object
    ? Omit<YieldableReactiveProperties<Selected>, 'value'> & {
        readonly value: DeepYieldableReactiveValue<State | undefined, 'value'>;
      }
    : Selected;

type DeepYieldableSelectionMethod<Method, State> = Method extends (
  ...args: infer Args
) => infer Result
  ? (...args: Args) => DeepYieldableSelectedResource<Result, State>
  : Method;

type QueryOutputWithDeepYieldableValue<
  BaseRef,
  State,
  GroupIdentifier,
  Insertions,
> =
  HasDeepYieldableValueInsertion<Insertions> extends true
    ? [unknown] extends [GroupIdentifier]
      ? Omit<YieldableReactiveObject<BaseRef>, 'value'> & {
          readonly value: DeepYieldableReactiveValue<
            State | undefined,
            'value'
          >;
        }
      : BaseRef extends {
            select: infer Select;
            selectOrCreate: infer SelectOrCreate;
          }
        ? Omit<
            YieldableReactiveObject<BaseRef>,
            'select' | 'selectOrCreate'
          > & {
            readonly select: DeepYieldableSelectionMethod<Select, State>;
            readonly selectOrCreate: DeepYieldableSelectionMethod<
              SelectOrCreate,
              State
            >;
          }
        : YieldableReactiveObject<BaseRef>
    : YieldableReactiveObject<BaseRef>;

export type QueryOutput<
  State,
  Params,
  ArgParams,
  SourceParams,
  GroupIdentifier,
  Insertions,
  QueryExceptions extends ResourceExceptionConstraints,
  Dependencies = {},
  HasSchema extends boolean = false,
  MethodYielded = never,
  Name extends string = string,
> = QueryOutputWithDeepYieldableValue<
  QueryRef<
    State,
    Params,
    ArgParams,
    [unknown] extends [ArgParams]
      ? Insertions
      : Insertions & import('./query.core').ReloadInsertion,
    [unknown] extends [ArgParams] ? false : true, // ! force to method to have one arg minimum, we can not compare SourceParams type, because it also infer Params
    SourceParams,
    GroupIdentifier,
    QueryExceptions,
    Dependencies,
    HasSchema,
    MethodYielded,
    Name
  >,
  State,
  GroupIdentifier,
  Insertions
>;

/** Params an `equalParams` compares: defined, and never an exception. */
type ComparedParams<Params> = NoInfer<NonNullable<StripCraftException<Params>>>;

/**
 * A comparison given as `equalParams`. The signature is the same with and
 * without `identifier`, and in the overloads that take any other key: TypeScript
 * types the arguments of an arrow function from the config only when every
 * candidate agrees, else they are implicit `any`. `identifierFn` exists only
 * with an `identifier`; a function that declares it without one is refused at
 * construction.
 */
type EqualParams<Params> = (
  a: ComparedParams<Params>,
  b: ComparedParams<Params>,
  identifierFn: (params: ComparedParams<Params>) => unknown,
) => boolean;

/** `equalParams` where an `identifier` is or may be declared. */
type EqualParamsOrMode<Params> =
  | 'default'
  | 'useIdentifier'
  | EqualParams<Params>;

type SchemaQueryConfig<
  MethodSchema extends CraftSchema,
  ParamsSchema extends CraftSchema,
  LoaderSchema extends CraftSchema,
> = {
  methodSchema: MethodSchema;
  paramsSchema: ParamsSchema;
  loaderSchema: LoaderSchema;
  method: (args: SchemaOutput<MethodSchema>) => SchemaInput<ParamsSchema>;
  loader: (
    param: QueryLoaderParams<SchemaOutput<ParamsSchema>>,
  ) => Promise<SchemaInput<LoaderSchema>> | SchemaInput<LoaderSchema>;
  equalParams?: EqualParamsOrMode<SchemaOutput<ParamsSchema>>;
  [key: string]: unknown;
};

/**
 * Rejects, at the type level, an insertion whose yields carry no
 * per-identifier marker (see `insertByIdentifierQuery`), so the overload below
 * only matches identifier insertions and the pipes that contain one.
 */
type RequireIdentifierQueryInsertion<InsertionYielded> =
  InsertionOutputs<InsertionYielded> extends {
    readonly [ɵIDENTIFIER_QUERY_INSERTION]: unknown;
  }
    ? unknown
    : { readonly ɵrequiresIdentifierQueryInsertion: never };

/**
 * What the overloads written for a generator loader leave to the others: an
 * `identifier` (the result is a query by identifier) and the schema stages
 * (the result validates and carries parse exceptions).
 */
type NoIdentifierNorSchema = {
  identifier?: never;
  methodSchema?: never;
  paramsSchema?: never;
  loaderSchema?: never;
};

/**
 * The schema forms below come in pairs: a loader that returns its state, and
 * a generator loader. The generator one is declared first; a loader that
 * returns a promise or a value does not match it and reaches the other.
 */
export function query<
  Name extends string,
  MethodSchema extends CraftSchema,
  ParamsSchema extends CraftSchema,
  LoaderSchema extends CraftSchema,
  LoaderState extends SchemaInput<LoaderSchema> | AnyCraftException,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    methodSchema: MethodSchema;
    paramsSchema: ParamsSchema;
    loaderSchema: LoaderSchema;
    method: (args: SchemaOutput<MethodSchema>) => SchemaInput<ParamsSchema>;
    equalParams?: EqualParamsOrMode<SchemaOutput<ParamsSchema>>;
    loader: (
      param: QueryLoaderParams<SchemaOutput<ParamsSchema>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    SchemaOutput<LoaderSchema>,
    SchemaOutput<ParamsSchema>,
    SchemaInput<MethodSchema>,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    {},
    ResourceExceptionConstraints & {
      params: SchemaValidationException;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
        | SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    QueryTrackedDependencies<never, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  MethodSchema extends CraftSchema,
  ParamsSchema extends CraftSchema,
  LoaderSchema extends CraftSchema,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: SchemaQueryConfig<MethodSchema, ParamsSchema, LoaderSchema> & {
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    SchemaOutput<LoaderSchema>,
    SchemaOutput<ParamsSchema>,
    SchemaInput<MethodSchema>,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    {},
    {
      params: SchemaValidationException;
      loader: SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    {},
    true,
    never,
    Name
  >
>;

/**
 * Declared next to the all-schemas overload, and BEFORE the generator ones, on
 * purpose: overload resolution stops at the first match, and the generator
 * overloads accept a `method` of any shape. Declared after them, this one was
 * never reached, so `methodSchema` stopped contextually typing its `method`
 * argument and both `method`'s parameter and the loader's `params` silently
 * fell back to `unknown`.
 */
export function query<
  Name extends string,
  MethodSchema extends CraftSchema,
  Params,
  LoaderState extends object | undefined,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    methodSchema: MethodSchema;
    method: (args: SchemaOutput<MethodSchema>) => Params;
    equalParams?: EqualParamsOrMode<StripCraftException<Params>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<Params>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<Params>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<LoaderState>>,
    StripCraftException<Params>,
    SchemaInput<MethodSchema>,
    StripCraftException<Params>,
    GroupIdentifier,
    {},
    ResourceExceptionConstraints & {
      params: ExtractCraftException<Params> | SchemaValidationException;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
      parse: SchemaParseExceptions;
    },
    QueryTrackedDependencies<never, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  MethodSchema extends CraftSchema,
  Params,
  State extends object | undefined,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    methodSchema: MethodSchema;
    method: (args: SchemaOutput<MethodSchema>) => Params;
    equalParams?: EqualParamsOrMode<Params>;
    loader: (param: QueryLoaderParams<Params>) => Promise<State> | State;
    identifier?: (params: NoInfer<NonNullable<Params>>) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  } & RejectGeneratorLoaderState<NoInfer<State>>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    State,
    Params,
    SchemaInput<MethodSchema>,
    Params,
    GroupIdentifier,
    {},
    {
      params: SchemaValidationException;
      loader: never;
      parse: SchemaParseExceptions;
    },
    {},
    true,
    never,
    Name
  >
>;

/**
 * Generator-returning loaders need a dedicated overload. Without it, a
 * generator is structurally an object and can be inferred as the resource
 * state by one of the legacy overloads; its yielded exception markers would
 * then disappear from the query's exception contract.
 */
export function query<
  Name extends string,
  QueryState extends object | undefined,
  QueryParams,
  ParamsYielded = never,
  LoaderYielded = never,
>(
  name: Name,
  queryConfig: {
    params: () => QueryParams | Generator<ParamsYielded, QueryParams, unknown>;
    equalParams?: EqualParams<StripCraftException<QueryParams>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<QueryParams>>,
    ) => Generator<LoaderYielded, QueryState, unknown>;
    providers?: never;
    [key: string]: unknown;
  } & NoIdentifierNorSchema,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<QueryState>>,
    StripCraftException<QueryParams>,
    unknown,
    StripCraftException<QueryParams>,
    unknown,
    ReactiveReload<ParamsYielded>,
    ResourceExceptionConstraints & {
      params:
        | ExtractCraftException<QueryParams>
        | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>;
      loader:
        | ExtractCraftException<Awaited<QueryState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
    },
    QueryTrackedDependencies<ParamsYielded, never, LoaderYielded>,
    false,
    never,
    Name
  >
>;

/**
 * A generator `method` needs its own overload for the same reason a generator
 * `params` does: `GeneratorCompatibleFactory` places a naked `Params` beside
 * the generator in a union, so the generator itself is inferred as the params
 * type and the loader then receives a service request where it expects the
 * value the method returned.
 */
export function query<
  Name extends string,
  QueryState extends object | undefined,
  QueryParams,
  QueryArgsParams,
  MethodYielded = never,
  LoaderYielded = never,
>(
  name: Name,
  queryConfig: {
    method: (
      args: QueryArgsParams,
    ) => Generator<MethodYielded, QueryParams, unknown>;
    equalParams?: EqualParamsOrMode<StripCraftException<QueryParams>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<QueryParams>>,
    ) => Generator<LoaderYielded, QueryState, unknown>;
    providers?: never;
    [key: string]: unknown;
  } & NoIdentifierNorSchema,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<QueryState>>,
    StripCraftException<QueryParams>,
    QueryArgsParams,
    StripCraftException<QueryParams>,
    unknown,
    {},
    ResourceExceptionConstraints & {
      params:
        | ExtractCraftException<QueryParams>
        | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>;
      loader:
        | ExtractCraftException<Awaited<QueryState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
    },
    QueryTrackedDependencies<never, MethodYielded, LoaderYielded>,
    false,
    MethodYielded,
    Name
  >
>;

export function query<
  Name extends string,
  QueryState extends object | undefined,
  QueryParams,
  QueryArgsParams,
  LoaderYielded = never,
>(
  name: Name,
  queryConfig: {
    method: (args: QueryArgsParams) => QueryParams;
    equalParams?: EqualParamsOrMode<StripCraftException<QueryParams>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<QueryParams>>,
    ) => Generator<LoaderYielded, QueryState, unknown>;
    providers?: never;
    [key: string]: unknown;
  } & NoIdentifierNorSchema,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<QueryState>>,
    StripCraftException<QueryParams>,
    QueryArgsParams,
    StripCraftException<QueryParams>,
    unknown,
    {},
    ResourceExceptionConstraints & {
      params: ExtractCraftException<QueryParams>;
      loader:
        | ExtractCraftException<Awaited<QueryState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
    },
    QueryTrackedDependencies<never, never, LoaderYielded>,
    false,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  ParamsSchema extends CraftSchema,
  LoaderState extends object | undefined,
  ParamsYielded = never,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    paramsSchema: ParamsSchema;
    params:
      | ((...args: never[]) => unknown)
      | (() => Generator<ParamsYielded, unknown, unknown>);
    equalParams?: EqualParamsOrMode<SchemaOutput<ParamsSchema>>;
    loader: (
      param: QueryLoaderParams<SchemaOutput<ParamsSchema>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<LoaderState>>,
    SchemaOutput<ParamsSchema>,
    unknown,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    ReactiveReload<ParamsYielded>,
    ResourceExceptionConstraints & {
      params:
        | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>
        | SchemaValidationException;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
      parse: SchemaParseExceptions;
    },
    QueryTrackedDependencies<ParamsYielded, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  ParamsSchema extends CraftSchema,
  ParamsState extends object | undefined,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    paramsSchema: ParamsSchema;
    params: (...args: never[]) => unknown;
    equalParams?: EqualParamsOrMode<SchemaOutput<ParamsSchema>>;
    loader: (
      param: QueryLoaderParams<SchemaOutput<ParamsSchema>>,
    ) => Promise<ParamsState> | ParamsState;
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  } & RejectGeneratorLoaderState<NoInfer<ParamsState>>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    ParamsState,
    SchemaOutput<ParamsSchema>,
    unknown,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    {},
    {
      params: SchemaValidationException;
      loader: never;
      parse: SchemaParseExceptions;
    },
    {},
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  LoaderSchema extends CraftSchema,
  LoaderParams,
  LoaderState extends SchemaInput<LoaderSchema> | AnyCraftException,
  ParamsYielded = never,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    loaderSchema: LoaderSchema;
    params: () =>
      | LoaderParams
      | Generator<ParamsYielded, LoaderParams, unknown>;
    equalParams?: EqualParamsOrMode<StripCraftException<LoaderParams>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<LoaderParams>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<LoaderParams>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    SchemaOutput<LoaderSchema>,
    StripCraftException<LoaderParams>,
    unknown,
    StripCraftException<LoaderParams>,
    GroupIdentifier,
    ReactiveReload<ParamsYielded>,
    ResourceExceptionConstraints & {
      params:
        | ExtractCraftException<LoaderParams>
        | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
        | SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    QueryTrackedDependencies<ParamsYielded, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  LoaderSchema extends CraftSchema,
  LoaderParams,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    loaderSchema: LoaderSchema;
    params: () => LoaderParams;
    equalParams?: EqualParamsOrMode<LoaderParams>;
    loader: (
      param: QueryLoaderParams<LoaderParams>,
    ) => Promise<SchemaInput<LoaderSchema>> | SchemaInput<LoaderSchema>;
    identifier?: (
      params: NoInfer<NonNullable<LoaderParams>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    SchemaOutput<LoaderSchema>,
    LoaderParams,
    unknown,
    LoaderParams,
    GroupIdentifier,
    {},
    {
      params: never;
      loader: SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    {},
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  LoaderSchema extends CraftSchema,
  LoaderParams,
  LoaderArgs,
  LoaderState extends SchemaInput<LoaderSchema> | AnyCraftException,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    loaderSchema: LoaderSchema;
    method: (args: LoaderArgs) => LoaderParams;
    equalParams?: EqualParamsOrMode<StripCraftException<LoaderParams>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<LoaderParams>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<LoaderParams>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    SchemaOutput<LoaderSchema>,
    StripCraftException<LoaderParams>,
    LoaderArgs,
    StripCraftException<LoaderParams>,
    GroupIdentifier,
    {},
    ResourceExceptionConstraints & {
      params: ExtractCraftException<LoaderParams>;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
        | SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    QueryTrackedDependencies<never, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  QueryState extends object | undefined,
  QueryParams,
  QueryArgsParams,
  SourceParams,
  GroupIdentifier,
  FromObjectGroupIdentifier extends string,
  FromObjectState,
  FromObjectResourceParams,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
  ParamsFn extends ParamsFnConstraint = never,
  MethodSchema extends CraftSchema = never,
  ParamsSchema extends CraftSchema = never,
  LoaderSchema extends CraftSchema = never,
  Exceptions extends ResourceExceptionConstraints = {
    params:
      | ExtractCraftException<QueryParams>
      | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>
      | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>
      | ɵSchemaException<MethodSchema | ParamsSchema>;
    loader:
      | ExtractCraftException<QueryState>
      | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
      | ɵSchemaException<LoaderSchema>;
  },
>(
  name: Name,
  queryConfig: QueryConfig<
    QueryState,
    QueryParams,
    QueryArgsParams,
    SourceParams,
    GroupIdentifier,
    FromObjectGroupIdentifier,
    FromObjectState,
    FromObjectResourceParams,
    ParamsYielded,
    MethodYielded,
    LoaderYielded,
    StreamYielded
  > & { readonly params: ParamsFn; readonly method?: never } & ɵDeclaredSchemas<
      MethodSchema,
      ParamsSchema,
      LoaderSchema
    >,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<QueryState>,
    StripCraftException<QueryParams>,
    QueryArgsParams,
    StripCraftException<QueryParams>,
    GroupIdentifier,
    QueryReload<ParamsYielded, QueryArgsParams, ParamsFn>,
    Exceptions,
    QueryTrackedDependencies<
      ParamsYielded,
      MethodYielded,
      LoaderYielded,
      StreamYielded,
      never,
      never
    >,
    false,
    MethodYielded,
    Name
  >
>;
export function query<
  const Name extends string,
  QueryState extends object | undefined,
  QueryParams,
  QueryArgsParams,
  SourceParams,
  GroupIdentifier,
  FromObjectGroupIdentifier extends string,
  FromObjectState,
  FromObjectResourceParams,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
  Insertion1Yielded = never,
  ParamsFn extends ParamsFnConstraint = never,
  MethodSchema extends CraftSchema = never,
  ParamsSchema extends CraftSchema = never,
  LoaderSchema extends CraftSchema = never,
  Exceptions extends ResourceExceptionConstraints = {
    params:
      | ExtractCraftException<QueryParams>
      | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>
      | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>
      | ɵSchemaException<MethodSchema | ParamsSchema>;
    loader:
      | ExtractCraftException<QueryState>
      | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
      | ɵSchemaException<LoaderSchema>;
  },
>(
  name: Name &
    RefuseReservedMembersOnName<Insertion1Yielded, ShortcutReservedMemberName>,
  queryConfig: QueryConfig<
    QueryState,
    QueryParams,
    QueryArgsParams,
    SourceParams,
    GroupIdentifier,
    FromObjectGroupIdentifier,
    FromObjectState,
    FromObjectResourceParams,
    ParamsYielded,
    MethodYielded,
    LoaderYielded,
    StreamYielded
  > & { readonly params: ParamsFn; readonly method?: never } & ɵDeclaredSchemas<
      MethodSchema,
      ParamsSchema,
      LoaderSchema
    >,
  insertion1: QueryInsertionsFactory<
    NoInfer<GroupIdentifier>,
    NoInfer<StripCraftException<QueryState>>,
    NoInfer<StripCraftException<QueryParams>>,
    NoInfer<Exceptions>,
    InsertionOutputs<Insertion1Yielded>,
    QueryReload<ParamsYielded, QueryArgsParams, ParamsFn>,
    Insertion1Yielded,
    Name
  >,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<QueryState>,
    StripCraftException<QueryParams>,
    QueryArgsParams,
    StripCraftException<QueryParams>,
    GroupIdentifier,
    InsertionOutputs<Insertion1Yielded> &
      QueryReload<ParamsYielded, QueryArgsParams, ParamsFn>,
    Exceptions,
    QueryTrackedDependencies<
      ParamsYielded,
      MethodYielded,
      LoaderYielded,
      StreamYielded,
      Insertion1Yielded,
      never,
      InsertionOutputs<Insertion1Yielded>
    >,
    false,
    MethodYielded,
    Name
  >
>;
export function query<
  Name extends string,
  MethodSchema extends CraftSchema,
  ParamsSchema extends CraftSchema,
  LoaderSchema extends CraftSchema,
  LoaderState extends SchemaInput<LoaderSchema> | AnyCraftException,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    methodSchema: MethodSchema;
    paramsSchema: ParamsSchema;
    loaderSchema: LoaderSchema;
    method: (args: SchemaOutput<MethodSchema>) => SchemaInput<ParamsSchema>;
    equalParams?: EqualParamsOrMode<SchemaOutput<ParamsSchema>>;
    loader: (
      param: QueryLoaderParams<SchemaOutput<ParamsSchema>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    SchemaOutput<LoaderSchema>,
    SchemaOutput<ParamsSchema>,
    SchemaInput<MethodSchema>,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    {},
    ResourceExceptionConstraints & {
      params: SchemaValidationException;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
        | SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    QueryTrackedDependencies<never, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  MethodSchema extends CraftSchema,
  ParamsSchema extends CraftSchema,
  LoaderSchema extends CraftSchema,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: SchemaQueryConfig<MethodSchema, ParamsSchema, LoaderSchema> & {
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    SchemaOutput<LoaderSchema>,
    SchemaOutput<ParamsSchema>,
    SchemaInput<MethodSchema>,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    {},
    {
      params: SchemaValidationException;
      loader: SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    {},
    true,
    never,
    Name
  >
>;

/**
 * Declared next to the all-schemas overload, and BEFORE the generator ones, on
 * purpose: overload resolution stops at the first match, and the generator
 * overloads accept a `method` of any shape. Declared after them, this one was
 * never reached, so `methodSchema` stopped contextually typing its `method`
 * argument and both `method`'s parameter and the loader's `params` silently
 * fell back to `unknown`.
 */
export function query<
  Name extends string,
  MethodSchema extends CraftSchema,
  Params,
  LoaderState extends object | undefined,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    methodSchema: MethodSchema;
    method: (args: SchemaOutput<MethodSchema>) => Params;
    equalParams?: EqualParamsOrMode<StripCraftException<Params>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<Params>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<Params>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<LoaderState>>,
    StripCraftException<Params>,
    SchemaInput<MethodSchema>,
    StripCraftException<Params>,
    GroupIdentifier,
    {},
    ResourceExceptionConstraints & {
      params: ExtractCraftException<Params> | SchemaValidationException;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
      parse: SchemaParseExceptions;
    },
    QueryTrackedDependencies<never, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  MethodSchema extends CraftSchema,
  Params,
  State extends object | undefined,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    methodSchema: MethodSchema;
    method: (args: SchemaOutput<MethodSchema>) => Params;
    equalParams?: EqualParamsOrMode<Params>;
    loader: (param: QueryLoaderParams<Params>) => Promise<State> | State;
    identifier?: (params: NoInfer<NonNullable<Params>>) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  } & RejectGeneratorLoaderState<NoInfer<State>>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    State,
    Params,
    SchemaInput<MethodSchema>,
    Params,
    GroupIdentifier,
    {},
    {
      params: SchemaValidationException;
      loader: never;
      parse: SchemaParseExceptions;
    },
    {},
    true,
    never,
    Name
  >
>;

/**
 * Generator-returning loaders need a dedicated overload. Without it, a
 * generator is structurally an object and can be inferred as the resource
 * state by one of the legacy overloads; its yielded exception markers would
 * then disappear from the query's exception contract.
 */
export function query<
  Name extends string,
  QueryState extends object | undefined,
  QueryParams,
  ParamsYielded = never,
  LoaderYielded = never,
>(
  name: Name,
  queryConfig: {
    params: () => QueryParams | Generator<ParamsYielded, QueryParams, unknown>;
    equalParams?: EqualParams<StripCraftException<QueryParams>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<QueryParams>>,
    ) => Generator<LoaderYielded, QueryState, unknown>;
    providers?: never;
    [key: string]: unknown;
  } & NoIdentifierNorSchema,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<QueryState>>,
    StripCraftException<QueryParams>,
    unknown,
    StripCraftException<QueryParams>,
    unknown,
    ReactiveReload<ParamsYielded>,
    ResourceExceptionConstraints & {
      params:
        | ExtractCraftException<QueryParams>
        | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>;
      loader:
        | ExtractCraftException<Awaited<QueryState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
    },
    QueryTrackedDependencies<ParamsYielded, never, LoaderYielded>,
    false,
    never,
    Name
  >
>;

/**
 * A generator `method` needs its own overload for the same reason a generator
 * `params` does: `GeneratorCompatibleFactory` places a naked `Params` beside
 * the generator in a union, so the generator itself is inferred as the params
 * type and the loader then receives a service request where it expects the
 * value the method returned.
 */
export function query<
  Name extends string,
  QueryState extends object | undefined,
  QueryParams,
  QueryArgsParams,
  MethodYielded = never,
  LoaderYielded = never,
>(
  name: Name,
  queryConfig: {
    method: (
      args: QueryArgsParams,
    ) => Generator<MethodYielded, QueryParams, unknown>;
    equalParams?: EqualParamsOrMode<StripCraftException<QueryParams>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<QueryParams>>,
    ) => Generator<LoaderYielded, QueryState, unknown>;
    providers?: never;
    [key: string]: unknown;
  } & NoIdentifierNorSchema,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<QueryState>>,
    StripCraftException<QueryParams>,
    QueryArgsParams,
    StripCraftException<QueryParams>,
    unknown,
    {},
    ResourceExceptionConstraints & {
      params:
        | ExtractCraftException<QueryParams>
        | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>;
      loader:
        | ExtractCraftException<Awaited<QueryState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
    },
    QueryTrackedDependencies<never, MethodYielded, LoaderYielded>,
    false,
    MethodYielded,
    Name
  >
>;

export function query<
  Name extends string,
  QueryState extends object | undefined,
  QueryParams,
  QueryArgsParams,
  LoaderYielded = never,
>(
  name: Name,
  queryConfig: {
    method: (args: QueryArgsParams) => QueryParams;
    equalParams?: EqualParamsOrMode<StripCraftException<QueryParams>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<QueryParams>>,
    ) => Generator<LoaderYielded, QueryState, unknown>;
    providers?: never;
    [key: string]: unknown;
  } & NoIdentifierNorSchema,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<QueryState>>,
    StripCraftException<QueryParams>,
    QueryArgsParams,
    StripCraftException<QueryParams>,
    unknown,
    {},
    ResourceExceptionConstraints & {
      params: ExtractCraftException<QueryParams>;
      loader:
        | ExtractCraftException<Awaited<QueryState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
    },
    QueryTrackedDependencies<never, never, LoaderYielded>,
    false,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  ParamsSchema extends CraftSchema,
  LoaderState extends object | undefined,
  ParamsYielded = never,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    paramsSchema: ParamsSchema;
    params:
      | ((...args: never[]) => unknown)
      | (() => Generator<ParamsYielded, unknown, unknown>);
    equalParams?: EqualParamsOrMode<SchemaOutput<ParamsSchema>>;
    loader: (
      param: QueryLoaderParams<SchemaOutput<ParamsSchema>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<LoaderState>>,
    SchemaOutput<ParamsSchema>,
    unknown,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    ReactiveReload<ParamsYielded>,
    ResourceExceptionConstraints & {
      params:
        | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>
        | SchemaValidationException;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
      parse: SchemaParseExceptions;
    },
    QueryTrackedDependencies<ParamsYielded, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  ParamsSchema extends CraftSchema,
  ParamsState extends object | undefined,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    paramsSchema: ParamsSchema;
    params: (...args: never[]) => unknown;
    equalParams?: EqualParamsOrMode<SchemaOutput<ParamsSchema>>;
    loader: (
      param: QueryLoaderParams<SchemaOutput<ParamsSchema>>,
    ) => Promise<ParamsState> | ParamsState;
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  } & RejectGeneratorLoaderState<NoInfer<ParamsState>>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    ParamsState,
    SchemaOutput<ParamsSchema>,
    unknown,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    {},
    {
      params: SchemaValidationException;
      loader: never;
      parse: SchemaParseExceptions;
    },
    {},
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  LoaderSchema extends CraftSchema,
  LoaderParams,
  LoaderState extends SchemaInput<LoaderSchema> | AnyCraftException,
  ParamsYielded = never,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    loaderSchema: LoaderSchema;
    params: () =>
      | LoaderParams
      | Generator<ParamsYielded, LoaderParams, unknown>;
    equalParams?: EqualParamsOrMode<StripCraftException<LoaderParams>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<LoaderParams>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<LoaderParams>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    SchemaOutput<LoaderSchema>,
    StripCraftException<LoaderParams>,
    unknown,
    StripCraftException<LoaderParams>,
    GroupIdentifier,
    ReactiveReload<ParamsYielded>,
    ResourceExceptionConstraints & {
      params:
        | ExtractCraftException<LoaderParams>
        | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
        | SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    QueryTrackedDependencies<ParamsYielded, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  LoaderSchema extends CraftSchema,
  LoaderParams,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    loaderSchema: LoaderSchema;
    params: () => LoaderParams;
    equalParams?: EqualParamsOrMode<LoaderParams>;
    loader: (
      param: QueryLoaderParams<LoaderParams>,
    ) => Promise<SchemaInput<LoaderSchema>> | SchemaInput<LoaderSchema>;
    identifier?: (
      params: NoInfer<NonNullable<LoaderParams>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    SchemaOutput<LoaderSchema>,
    LoaderParams,
    unknown,
    LoaderParams,
    GroupIdentifier,
    {},
    {
      params: never;
      loader: SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    {},
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  LoaderSchema extends CraftSchema,
  LoaderParams,
  LoaderArgs,
  LoaderState extends SchemaInput<LoaderSchema> | AnyCraftException,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: {
    loaderSchema: LoaderSchema;
    method: (args: LoaderArgs) => LoaderParams;
    equalParams?: EqualParamsOrMode<StripCraftException<LoaderParams>>;
    loader: (
      param: QueryLoaderParams<StripCraftException<LoaderParams>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<LoaderParams>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    SchemaOutput<LoaderSchema>,
    StripCraftException<LoaderParams>,
    LoaderArgs,
    StripCraftException<LoaderParams>,
    GroupIdentifier,
    {},
    ResourceExceptionConstraints & {
      params: ExtractCraftException<LoaderParams>;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
        | SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    QueryTrackedDependencies<never, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function query<
  Name extends string,
  QueryState extends object | undefined,
  QueryParams,
  QueryArgsParams,
  SourceParams,
  GroupIdentifier,
  FromObjectGroupIdentifier extends string,
  FromObjectState,
  FromObjectResourceParams,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
  MethodSchema extends CraftSchema = never,
  ParamsSchema extends CraftSchema = never,
  LoaderSchema extends CraftSchema = never,
  Exceptions extends ResourceExceptionConstraints = {
    params:
      | ExtractCraftException<QueryParams>
      | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>
      | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>
      | ɵSchemaException<MethodSchema | ParamsSchema>;
    loader:
      | ExtractCraftException<QueryState>
      | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
      | ɵSchemaException<LoaderSchema>;
  },
>(
  name: Name,
  queryConfig: QueryConfig<
    QueryState,
    QueryParams,
    QueryArgsParams,
    SourceParams,
    GroupIdentifier,
    FromObjectGroupIdentifier,
    FromObjectState,
    FromObjectResourceParams,
    ParamsYielded,
    MethodYielded,
    LoaderYielded,
    StreamYielded
  > &
    ɵDeclaredSchemas<MethodSchema, ParamsSchema, LoaderSchema>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<QueryState>,
    StripCraftException<QueryParams>,
    QueryArgsParams,
    StripCraftException<QueryParams>,
    GroupIdentifier,
    QueryReload<ParamsYielded, QueryArgsParams, never>,
    Exceptions,
    QueryTrackedDependencies<
      ParamsYielded,
      MethodYielded,
      LoaderYielded,
      StreamYielded,
      never,
      never
    >,
    false,
    MethodYielded,
    Name
  >
>;
export function query<
  const Name extends string,
  QueryState extends object | undefined,
  QueryParams,
  QueryArgsParams,
  SourceParams,
  GroupIdentifier,
  FromObjectGroupIdentifier extends string,
  FromObjectState,
  FromObjectResourceParams,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
  Insertion1Yielded = never,
  MethodSchema extends CraftSchema = never,
  ParamsSchema extends CraftSchema = never,
  LoaderSchema extends CraftSchema = never,
  Exceptions extends ResourceExceptionConstraints = {
    params:
      | ExtractCraftException<QueryParams>
      | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>
      | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>
      | ɵSchemaException<MethodSchema | ParamsSchema>;
    loader:
      | ExtractCraftException<QueryState>
      | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
      | ɵSchemaException<LoaderSchema>;
  },
>(
  name: Name &
    RefuseReservedMembersOnName<Insertion1Yielded, ShortcutReservedMemberName>,
  queryConfig: QueryConfig<
    QueryState,
    QueryParams,
    QueryArgsParams,
    SourceParams,
    GroupIdentifier,
    FromObjectGroupIdentifier,
    FromObjectState,
    FromObjectResourceParams,
    ParamsYielded,
    MethodYielded,
    LoaderYielded,
    StreamYielded
  > &
    ɵDeclaredSchemas<MethodSchema, ParamsSchema, LoaderSchema>,
  insertion1: QueryInsertionsFactory<
    NoInfer<GroupIdentifier>,
    NoInfer<StripCraftException<QueryState>>,
    NoInfer<StripCraftException<QueryParams>>,
    NoInfer<Exceptions>,
    InsertionOutputs<Insertion1Yielded>,
    QueryReload<ParamsYielded, QueryArgsParams, never>,
    Insertion1Yielded,
    Name
  >,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<QueryState>,
    StripCraftException<QueryParams>,
    QueryArgsParams,
    StripCraftException<QueryParams>,
    GroupIdentifier,
    InsertionOutputs<Insertion1Yielded> &
      QueryReload<ParamsYielded, QueryArgsParams, never>,
    Exceptions,
    QueryTrackedDependencies<
      ParamsYielded,
      MethodYielded,
      LoaderYielded,
      StreamYielded,
      Insertion1Yielded,
      never,
      InsertionOutputs<Insertion1Yielded>
    >,
    false,
    MethodYielded,
    Name
  >
>;
/**
 * Creates a reactive query manager that handles data fetching with automatic state tracking.
 *
 * This function manages query state by:
 * - Executing asynchronous fetch operations (loader or stream) automatically when params change
 * - Tracking operation status (idle, loading, resolved, exception)
 * - Providing reactive signals for value, status, exceptions, and loading state
 * - Supporting both params-based automatic execution and method-based manual triggers
 * - Optionally enabling parallel query execution by grouping instances with an identifier
 * - Caching and reusing query results based on params
 *
 * @remarks
 * **Important:** This function must be called within an injection context.
 *
 * **Query Modes:**
 * - **Params-based (automatic):** Define a `params` function. The query executes automatically when params change.
 * - **Method-based (manual):** Define a `method` function that returns params. Call `call()` to trigger execution.
 * - **Source-based (reactive):** Bind to a `ReadonlySource` for automatic execution when the source changes.
 * - **Resource-based (derived):** Bind to another `ResourceByIdRef` using `fromResourceById` to create derived queries.
 *
 * **With Identifier:**
 * When an `identifier` function is provided, queries are grouped by ID enabling parallel execution and individual result tracking.
 * Use `select(id)` to access individual query instances.
 * Use `selectOrCreate(id)` to access an instance, creating it when it does not exist yet.
 *
 * **Canceling a load:**
 * `cancelLoading()` aborts the active request and restores the state captured
 * immediately before that load started. It does not start another load, unlike
 * `reload()`. With no previous value, a first load returns to `idle`; when a
 * resolved or local value existed before loading, that value remains and the
 * status returns to `resolved` or `local` according to its origin. The loader's
 * `abortSignal` is aborted and an active stream is stopped. For queries with an
 * `identifier`, call `select(id).cancelLoading()` to cancel only that instance.
 * It is an explicit gesture on one key: it cancels and never loads. To cancel
 * the key you leave and load it again when you come back, compose the query with
 * `insertCancelOnLeave()`.
 *
 * An aborted generator loader is **never resumed**: neither the code after
 * `yield*` nor a `finally` runs, so reading `abortSignal.aborted` there is dead
 * code. Pass the signal to the SDK, or release what the loader acquired from a
 * listener registered before the first await:
 * `abortSignal.addEventListener('abort', () => void request.then(release, () => undefined), { once: true })`.
 * This is specific to `query`: the loader of a retriggered `mutation` or
 * `asyncProcess` run is resumed.
 *
 * **Caching & Performance:**
 * - A `query` keeps its previous value while it reloads: `preservePreviousValue` is on by default
 *   (a `mutation` and an `asyncProcess` default to off). Return `false` to drop the value
 * - Use `equalParams` to control when a query re-executes based on params comparison (without `identifier`: a function, on a query driven by `params`; by default those are compared by content)
 *
 * @param name - The query name. Used for host tagging and reactive branding
 *   (`const userQuery = yield* query('userQuery', config)`) and as the
 *   injector host tag (`query:userQuery`), so the query is precisely locatable
 *   in snapshots and logs.
 * @param config - Configuration object containing:
 *   - `params`: Function that returns params for automatic execution, or undefined for method-based queries
 *   - `method`: Function that takes args and returns params for manual execution, or a `ReadonlySource` for reactive execution
 *   - `loader`: Generator function that performs the query and returns the result
 *   - `stream` (optional): Async function that returns a signal for streaming results
 *   - `identifier` (optional): Function to derive a unique ID from params for grouping queries
 *   - `fromResourceById` (optional): Bind to another ResourceByIdRef for derived queries
 *   - `preservePreviousValue` (optional): Function returning boolean to keep previous value while reloading (default: true)
 *   - `equalParams` (optional): Controls params comparison ('useIdentifier' (default) | 'default' | custom function). Without `identifier`, only a custom function is accepted, on a query driven by `params`; without it, params equal by content do not reload
 *   - Additional ResourceOptions like `equal`, `injector`, etc.
 * @param insertion1 - Optional single insertion factory to add custom methods, computed values or side effects to the query.
 *   The insertion receives a context with resource signals (`state`, `exceptions`, `hasException`, `resource`) and mutators (`set`, `update`, `patch`, `reload`, `cancelLoading`). These methods stay private to insertions unless an insertion publishes them.
 *   To attach several insertions, compose them with `insertQueryPipe`:
 *   `query('name', config, insertQueryPipe(insertion1, insertion2))` —
 *   each member then also sees the previous members' outputs on `context.insertions`.
 * @returns A single-use primitive generator resolving to a query reference
 *   object with:
 *   - `value`: Signal containing the query result (undefined if not yet executed)
 *   - `status`: Signal with the craft status ('idle' | 'loading' | 'reloading' | 'resolved' | 'local' | 'exception')
 *   - `exception`: Signal with the primary `craftException` (or undefined)
 *   - `exceptions`: Signal with the captured exceptions (`list` / `params` / `loader`)
 *   - `hasException()`: Signal indicating whether an exception is captured
 *   - `isLoading`: Signal indicating if the query is currently executing
 *   - `cancelLoading()`: Aborts the active load and restores the value/status from before it began. It does not start another load. With an identifier, use it on the selected instance.
 *   - `hasValue()`: Method to check if a value is available
 *   - `call(args)`: Method to trigger the query manually (only for method-based queries)
 *   - `source`: The connected source (only for source-based queries)
 *   - `select(id)`: Method to access a specific query instance by ID (only when identifier is provided); call `select(id).cancelLoading()` to cancel that instance
 *   - `selectOrCreate(id)`: Method to access or create a specific query instance (only when identifier is provided)
 *   - `resourceParamsSrc`: The underlying params signal
 *   - Custom methods from insertions
 *
 *   Consume it with `yield*` inside a generator host (craftService factory,
 *   craftGen, …) or with `craftUse(...)` elsewhere (typically a component field).
 *
 * @example
 * Basic params-based automatic query
 * ```ts
 * const userIdSignal = signal('user-123');
 *
 * const userQuery = craftUse(query('userQuery', {
 *   params: () => userIdSignal(),
 *   loader: function* ({ params }) {
 *     return yield* CraftHttpClient.get(({ response }) => ({
 *       url: `/api/users/${params}`,
 *       success: response<{ id: string; name: string }>(),
 *     }));
 *   },
 * }));
 *
 * // Query executes automatically when created and when userIdSignal changes
 * console.log(userQuery.status()); // 'loading'
 * // After completion
 * console.log(userQuery.value()); // { id: 'user-123', name: '...' }
 * console.log(userQuery.status()); // 'resolved'
 *
 * // Changing the signal triggers a new query
 * userIdSignal.set('user-456');
 * ```
 *
 * @example
 * Method-based manual query
 * ```ts
 * const searchQuery = craftUse(query('searchQuery', {
 *   method: (searchTerm: string) => ({ term: searchTerm }),
 *   loader: function* ({ params }) {
 *     return yield* CraftHttpClient.get(({ response }) => ({
 *       url: `/api/search?q=${params.term}`,
 *       success: response<Array<{ id: string; title: string }>>(),
 *     }));
 *   },
 * }));
 *
 * // Query doesn't execute automatically
 * console.log(searchQuery.status()); // 'idle'
 *
 * // Manually trigger the query
 * searchQuery.call('craft');
 * console.log(searchQuery.status()); // 'loading'
 * ```
 *
 * @example
 * Business exceptions with `craftException`
 * ```ts
 * import { craftException, query } from '@craft-ts/core';
 *
 * const userQuery = craftUse(query('userQuery', {
 *   method: (value: string) =>
 *     value.length < 3
 *       ? craftException(
 *           { code: 'SEARCH_TERM_TOO_SHORT' },
 *           { min: 3, received: value.length },
 *         )
 *       : value,
 *   loader: function* ({ params }) {
 *     return params === 'forbidden'
 *       ? craftException(
 *           { code: 'USER_ACCESS_FORBIDDEN' },
 *           { id: params },
 *         )
 *       : { id: params, name: 'John Doe' };
 *   },
 * }));
 *
 * userQuery.call('ab');
 * console.log(userQuery.hasException()); // true
 * console.log(userQuery.exceptions().params?.SEARCH_TERM_TOO_SHORT);
 *
 * userQuery.call('forbidden');
 * console.log(userQuery.exceptions().loader?.USER_ACCESS_FORBIDDEN);
 * ```
 *
 * @example
 * Query with identifier for parallel execution
 * ```ts
 * const userDetailsQuery = craftUse(query('userDetailsQuery', {
 *   params: () => currentUserId(),
 *   identifier: (userId) => userId,
 *   loader: function* ({ params }) {
 *     return yield* CraftHttpClient.get(({ response }) => ({
 *       url: `/api/users/${params}`,
 *       success: response<{ id: string; name: string }>(),
 *     }));
 *   },
 * }));
 *
 * // Multiple users can be queried in parallel
 * // Each has its own state tracked by identifier
 * const user1 = userDetailsQuery.select('user-1');
 * const user2 = userDetailsQuery.select('user-2');
 *
 * console.log(user1?.status()); // 'resolved'
 * console.log(user1?.value()); // { id: 'user-1', ... }
 * console.log(user2?.status()); // 'loading'
 * ```
 *
 * @example
 * With custom methods via insertions
 * ```ts
 * const todosQuery = craftUse(query(
 *   'todosQuery',
 *   {
 *     params: () => ({ completed: showCompleted() }),
 *     loader: function* ({ params }) {
 *       return yield* CraftHttpClient.get(({ response }) => ({
 *         url: `/api/todos?completed=${params.completed}`,
 *         success: response<Array<{ id: string; completed: boolean }>>(),
 *       }));
 *     },
 *   },
 *   function* ({ value, isLoading }) {
 *     yield* craftComputed('count', () => value()?.length ?? 0);
 *     yield* craftComputed('isEmpty', () => !isLoading() && value()?.length === 0);
 *   },
 * ));
 *
 * console.log(todosQuery.count()); // Custom computed from insertion
 * console.log(todosQuery.isEmpty()); // true/false
 * ```
 *
 * @example
 * Streaming query
 * ```ts
 * const liveDataQuery = craftUse(query('liveDataQuery', {
 *   params: () => ({ channel: currentChannel() }),
 *   stream: async ({ params }) => {
 *     const response = await fetch(`/api/stream/${params.channel}`);
 *
 *     // Return a signal that updates as stream data arrives
 *     const resultSignal = signal([]);
 *     const reader = response.body?.getReader();
 *     // ... process stream and update resultSignal
 *     return resultSignal;
 *   },
 * }));
 *
 * // value() updates continuously as stream data arrives
 * ```
 *
 * @example
 * Derived query from another ResourceByIdRef
 * ```ts
 * // First query fetches basic user data
 * const usersQuery = craftUse(query('usersQuery', {
 *   params: () => currentUserId(),
 *   identifier: (userId) => userId,
 *   loader: function* ({ params }) {
 *     return yield* CraftHttpClient.get(({ response }) => ({
 *       url: `/api/users/${params}`,
 *       success: response<{ id: string; name: string }>(),
 *     }));
 *   },
 * }));
 *
 * // Derived query enriches user data with additional info
 * const enrichedUsersQuery = craftUse(query('enrichedUsersQuery', {
 *   fromResourceById: usersQuery,
 *   params: ({ value, status }) => {
 *     // Only process when source is resolved
 *     return status() === 'resolved' ? value() : undefined;
 *   },
 *   identifier: (user) => user.id,
 *   loader: function* ({ params }) {
 *     const details = yield* CraftHttpClient.get(({ response }) => ({
 *       url: `/api/users/${params.id}/details`,
 *       success: response<{ bio: string }>(),
 *     }));
 *     return { ...params, ...details };
 *   },
 * }));
 *
 * // Derived query executes automatically when usersQuery resolves
 * const enrichedUser = enrichedUsersQuery.select('user-123');
 * console.log(enrichedUser?.value()); // { ...userData, ...details }
 * ```
 */

export function query<
  Name extends string,
  Params,
  State extends object | undefined,
  MethodStreamYielded = never,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  queryConfig: Omit<
    ResourceOptions<NoInfer<State>, Params>,
    'params' | 'loader' | 'method'
  > & {
    method: CraftResourceMethodStream<Params, MethodStreamYielded>;
    loader: GeneratorCompatibleLoader<
      QueryLoaderParams<StripCraftException<Params>>,
      State,
      LoaderYielded
    >;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<Params>>>,
    ) => GroupIdentifier;
    equalParams?: EqualParamsOrMode<Params>;
    params?: never;
    stream?: never;
    fromResourceById?: never;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<State>>,
    StripCraftException<Params>,
    Params,
    Params,
    GroupIdentifier,
    {},
    ResourceExceptionConstraints & {
      params:
        | ExtractCraftException<Params>
        | Extract<
            ExtractCraftGenExceptions<MethodStreamYielded>,
            AnyCraftException
          >;
      loader:
        | ExtractCraftException<Awaited<State>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
    },
    QueryTrackedDependencies<
      never,
      MethodStreamYielded,
      LoaderYielded,
      never,
      never,
      never,
      never
    >,
    false,
    MethodStreamYielded,
    Name
  >
>;

export function query<
  Name extends string,
  Params,
  State extends object | undefined,
  MethodStreamYielded = never,
  LoaderYielded = never,
  GroupIdentifier = unknown,
  InsertionYielded = never,
>(
  name: Name &
    RefuseReservedMembersOnName<InsertionYielded, ShortcutReservedMemberName>,
  queryConfig: Omit<
    ResourceOptions<NoInfer<State>, Params>,
    'params' | 'loader' | 'method'
  > & {
    method: CraftResourceMethodStream<Params, MethodStreamYielded>;
    loader: GeneratorCompatibleLoader<
      QueryLoaderParams<StripCraftException<Params>>,
      State,
      LoaderYielded
    >;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<Params>>>,
    ) => GroupIdentifier;
    equalParams?: EqualParamsOrMode<Params>;
    params?: never;
    stream?: never;
    fromResourceById?: never;
    providers?: never;
    [key: string]: unknown;
  },
  insertion: QueryInsertionsFactory<
    GroupIdentifier,
    NoInfer<StripCraftException<Awaited<State>>>,
    NoInfer<StripCraftException<Params>>,
    NoInfer<
      ResourceExceptionConstraints & {
        params:
          | ExtractCraftException<Params>
          | Extract<
              ExtractCraftGenExceptions<MethodStreamYielded>,
              AnyCraftException
            >;
        loader:
          | ExtractCraftException<Awaited<State>>
          | Extract<
              ExtractCraftGenExceptions<LoaderYielded>,
              AnyCraftException
            >;
      }
    >,
    InsertionOutputs<InsertionYielded>,
    import('./query.core').ReloadInsertion,
    InsertionYielded,
    Name,
    Name
  >,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<Awaited<State>>,
    StripCraftException<Params>,
    Params,
    Params,
    GroupIdentifier,
    InsertionOutputs<InsertionYielded>,
    ResourceExceptionConstraints & {
      params:
        | ExtractCraftException<Params>
        | Extract<
            ExtractCraftGenExceptions<MethodStreamYielded>,
            AnyCraftException
          >;
      loader:
        | ExtractCraftException<Awaited<State>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
    },
    QueryTrackedDependencies<
      never,
      MethodStreamYielded,
      LoaderYielded,
      never,
      InsertionYielded,
      never,
      InsertionOutputs<InsertionYielded>
    >,
    false,
    MethodStreamYielded,
    Name
  >
>;

/**
 * Params based query overload for an insertion that carries per-identifier
 * outputs: an `insertByIdentifierQuery(...)` insertion, or a pipe that
 * contains one.
 */
export function query<
  Name extends string,
  Params,
  State extends object | undefined,
  GroupIdentifier extends string,
  InsertionYielded = never,
>(
  name: Name &
    RefuseReservedMembersOnName<InsertionYielded, ShortcutReservedMemberName>,
  queryConfig: Omit<
    ResourceOptions<NoInfer<State>, Params>,
    'params' | 'loader' | 'method'
  > & {
    params: () => Params;
    identifier: (params: NonNullable<Params>) => GroupIdentifier;
    equalParams?: EqualParamsOrMode<Params>;
    loader: (param: QueryLoaderParams<Params>) => Promise<State> | State;
    providers?: never;
    [key: string]: unknown;
  },
  insertion: ((
    // oxlint-disable-next-line @typescript-eslint/no-explicit-any
    context: any,
  ) => Generator<InsertionYielded, void, unknown>) &
    NoInfer<RequireIdentifierQueryInsertion<InsertionYielded>>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  QueryOutput<
    StripCraftException<State>,
    StripCraftException<Params>,
    unknown,
    StripCraftException<Params>,
    GroupIdentifier,
    InsertionOutputs<InsertionYielded>,
    ResourceExceptionConstraints,
    {},
    false,
    never,
    Name
  >
>;

export function query(
  name: string,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  queryConfig: any,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  ...insertions: any[]
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  return createLazyNamedPrimitiveGen(name, (scopeProviders) =>
    createQueryRef(name, queryConfig, scopeProviders, ...insertions),
  );
}

function createQueryRef<
  QueryState extends object | undefined,
  QueryParams,
  QueryArgsParams,
  SourceParams,
  GroupIdentifier,
  FromObjectGroupIdentifier extends string,
  FromObjectState,
  FromObjectResourceParams,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
>(
  name: string,
  queryConfig: QueryConfig<
    QueryState,
    QueryParams,
    QueryArgsParams,
    SourceParams,
    GroupIdentifier,
    FromObjectGroupIdentifier,
    FromObjectState,
    FromObjectResourceParams,
    ParamsYielded,
    MethodYielded,
    LoaderYielded,
    StreamYielded
  >,
  scopeProviders: readonly Provider[],
  ...insertions: any[]
): QueryOutput<
  StripCraftException<QueryState>,
  StripCraftException<QueryParams>,
  QueryArgsParams,
  StripCraftException<QueryParams>,
  GroupIdentifier,
  {},
  ResourceExceptionConstraints,
  {},
  false,
  MethodYielded
> {
  const insertionSnapshotRegistry = new InsertionSnapshotRegistry();
  const queryExtraProviders = [
    provideInsertionSnapshotRegistry(insertionSnapshotRegistry),
    ...scopeProviders,
  ];
  let injector: CraftInjector | undefined;
  if (
    [
      queryConfig.params,
      queryConfig.method,
      queryConfig.loader,
      queryConfig.stream,
      ...insertions,
    ].some((value) => isGeneratorFunction(value))
  ) {
    assertInCraftContext(query);
    injector = ɵcreateHostTaggedInjector(
      inject(CraftInjector),
      `query:${name}`,
      queryExtraProviders,
    );
  } else {
    // Capture the injector eagerly whenever `query()` is constructed inside an
    // injection context (the normal case: a component field initializer or a
    // craft-service factory). The resource's reactive `params`/`loader`
    // computeds may FIRST run while driven from OUTSIDE an injection context —
    // e.g. a non-blocking route guard awaiting the resource via
    // `craftUntilSettled(...)`, which subscribes outside one. Without an eagerly
    // captured injector, `getInjector()` below would fall back to the (absent)
    // ambient context and throw.
    //
    // There is no `isInInjectionContext` on the Craft injector, so probe by
    // attempting `inject(CraftInjector)` and fall back to the lazy `getInjector()`
    // if `query()` was genuinely constructed out of context.
    try {
      injector = ɵcreateHostTaggedInjector(
        inject(CraftInjector),
        `query:${name}`,
        queryExtraProviders,
      );
    } catch {
      injector = undefined;
    }
  }

  const getInjector = () => {
    if (!injector) {
      assertInCraftContext(query);
      injector = ɵcreateHostTaggedInjector(
        inject(CraftInjector),
        `query:${name}`,
        queryExtraProviders,
      );
    }

    return injector;
  };

  const hasMethodFn =
    typeof queryConfig.method === 'function' && !isSignal(queryConfig.method);
  const methodStream = isCraftResourceMethodStream(queryConfig.method)
    ? queryConfig.method
    : undefined;
  const hasMethodTrigger = hasMethodFn || !!methodStream;
  const queryMethodParamsSignal = signal<QueryParams | undefined>(undefined);
  const queryResourceParamsFnSignal =
    queryConfig.params ?? queryMethodParamsSignal;

  // Incremented on every explicit call() so the resource request always changes,
  // forcing the loader to re-run even when the method returns the same value or
  // `undefined`. Starts at 0 = "never called" to preserve idle.
  const methodTriggerSeq = signal(0);
  const methodInvocationHostTags = new Map<number, readonly string[]>();

  const isConnectedToSource = isSignal(queryConfig.method);
  const isUsingIdentifier = 'identifier' in queryConfig;
  const groupless = queryConfig as { equalParams?: unknown };
  const grouplessEqualParams = isUsingIdentifier
    ? undefined
    : groupless.equalParams;
  if (
    grouplessEqualParams !== undefined &&
    (hasMethodTrigger ||
      typeof grouplessEqualParams !== 'function' ||
      grouplessEqualParams.length > 2)
  ) {
    throw new Error(
      `query('${name}'): this equalParams requires an identifier. A method query reloads on each call, and the text modes compare groups: without identifier, only a function of two params on a query driven by \`params\` is accepted.`,
    );
  }
  // Filled while the root insertions run: an `insertByIdentifierQuery(...)`
  // insertion yields its per-identifier factories as a request, relayed by
  // whatever composes it (`yield*`, `craftPipe`, typed pipes). Selected
  // resources are only decorated once the query is created, so they see
  // every factory.
  const identifierInsertionFactories: ((context: unknown) => unknown)[] = [];
  const collectIdentifierInsertionFactories = (yielded: unknown) => {
    const factories = ɵidentifierQueryFactoriesOf(yielded);
    if (factories) {
      identifierInsertionFactories.push(
        ...(factories as readonly ((context: unknown) => unknown)[]),
      );
    }
  };

  const methodParamsException = signal<AnyCraftException | undefined>(
    undefined,
  );
  const schemaParseExceptions = signal<Record<string, AnyCraftException>>({});
  const configuredSchemas = {
    method: queryConfig.methodSchema as CraftSchema | undefined,
    params: queryConfig.paramsSchema as CraftSchema | undefined,
    loader: queryConfig.loaderSchema as CraftSchema | undefined,
  };
  const hasConfiguredSchema = Object.values(configuredSchemas).some(Boolean);
  const setSchemaException = (
    stage: string,
    exception: AnyCraftException | undefined,
  ) => {
    untracked(() => {
      schemaParseExceptions.update((current) => {
        const next = { ...current };
        if (exception) next[stage] = exception;
        else delete next[stage];
        return next;
      });
    });
  };
  const schemaPolicy = useSchemaValidationPolicy(
    getInjector(),
    queryConfig.schemaValidationPolicy as SchemaValidationPolicy | undefined,
  );
  const schemaValidation = {
    method: createSchemaValidationRuntime({
      schema: configuredSchemas.method,
      primitive: 'query',
      name,
      policy: schemaPolicy,
      setException: setSchemaException,
    }),
    params: createSchemaValidationRuntime({
      schema: configuredSchemas.params,
      primitive: 'query',
      name,
      policy: schemaPolicy,
      setException: setSchemaException,
    }),
    loader: createSchemaValidationRuntime({
      schema: configuredSchemas.loader,
      primitive: 'query',
      name,
      policy: schemaPolicy,
      setException: setSchemaException,
    }),
  };
  const schemaParse = computed(() => {
    const values = schemaParseExceptions();
    return {
      ...(values['method'] ? { method: values['method'] } : {}),
      ...(values['params'] ? { params: values['params'] } : {}),
      ...(values['loader'] ? { loader: values['loader'] } : {}),
    };
  });

  const getIdentifierFromParams = (params: unknown): string | undefined => {
    if (
      !isUsingIdentifier ||
      !('identifier' in queryConfig) ||
      !queryConfig.identifier
    ) {
      return undefined;
    }

    if (params === undefined || params === null) {
      return undefined;
    }

    return queryConfig.identifier(params as any) as string;
  };

  const sanitizeParamsResult = (value: QueryParams | undefined) => {
    if (isCraftException(value)) {
      return undefined;
    }

    return value;
  };

  const reactiveParamsException = computed(() => {
    if (hasMethodTrigger) {
      return undefined;
    }
    const schemaParamsException = schemaParseExceptions()['params'];
    if (schemaParamsException) {
      return enrichResourceException(schemaParamsException, {
        scope: 'params',
      });
    }

    if (isConnectedToSource && queryConfig.method) {
      const sourceValue = (
        queryConfig.method as unknown as Signal<QueryParams | undefined>
      )();
      return isCraftException(sourceValue)
        ? enrichResourceException(sourceValue, { scope: 'params' })
        : undefined;
    }

    if (
      'params' in queryConfig &&
      queryConfig.params &&
      !('fromResourceById' in queryConfig && queryConfig.fromResourceById)
    ) {
      const paramsValue = ɵoutsideBehaviorProof(() =>
        ɵexecuteReturningShortCircuit({
          factory: queryConfig.params as () => QueryParams,
          thisArg: undefined,
          getInjector,
          args: [],
          invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
          multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
          onAppStartNotSupportedErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
        }),
      );
      return isCraftException(paramsValue)
        ? enrichResourceException(paramsValue, { scope: 'params' })
        : undefined;
    }

    return undefined;
  });

  const paramsException = computed(() => {
    return hasMethodTrigger
      ? methodParamsException()
      : reactiveParamsException();
  });

  const {
    setLoaderException,
    exceptions,
    hasException,
    createSelectExceptions,
    createSelectHasException,
  } = createResourceExceptionsRuntime({
    isUsingIdentifier,
    paramsException,
  });

  const evaluateParams =
    'params' in queryConfig && queryConfig.params
      ? (...args: unknown[]) => {
          const value = ɵoutsideBehaviorProof(() =>
            ɵexecuteReturningShortCircuit({
              factory: queryConfig.params as (
                ...args: unknown[]
              ) => QueryParams,
              thisArg: undefined,
              getInjector,
              args,
              invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
              multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
              onAppStartNotSupportedErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
            }),
          ) as QueryParams;
          if (!configuredSchemas.params || isCraftException(value)) {
            return sanitizeParamsResult(value);
          }
          const parsed = schemaValidation.params.parseSync<QueryParams>(
            value,
            'params',
            'params',
          );
          return parsed.accepted ? parsed.value : undefined;
        }
      : undefined;
  const wrappedParamsFn = evaluateParams as typeof queryConfig.params;

  // Params an insertion cannot write get a writable view on demand, see
  // `ɵWRITABLE_PARAMS_VIEW`. Until then they are read as they are.
  const paramsView = signal<Signal<unknown> | undefined>(undefined);
  const writableViewOfParams = (paramsFn: () => unknown) => () => {
    const view = linkedSignal({
      source: computed(paramsFn, { equal: sameContent }),
      computation: (params) => params,
    });
    paramsView.set(view);
    return view;
  };
  const viewableParamsFn =
    evaluateParams && isUsingIdentifier
      ? Object.assign(
          (...args: unknown[]) => {
            const view = paramsView();
            return view ? view() : evaluateParams(...args);
          },
          {
            [ɵWRITABLE_PARAMS_VIEW]: writableViewOfParams(evaluateParams),
          },
        )
      : undefined;

  // `resourceParamsSrc` is typed as the writable signal the query was given:
  // when `params` is a writable signal, the wrapper keeps its writes, so an
  // insertion can write the params (`insertCumulativePages`' `extend`).
  const writableParams = (queryConfig as { params?: unknown }).params;
  const paramsFn = isWritableSignalLike(writableParams)
    ? wrappedParamsFn &&
      Object.assign(wrappedParamsFn, {
        set: writableParams.set,
        update: writableParams.update,
      })
    : (viewableParamsFn ?? wrappedParamsFn);

  const wrappedSourceParams =
    isConnectedToSource && queryConfig.method
      ? ((() =>
          (() => {
            const value = sanitizeParamsResult(
              (
                queryConfig.method as unknown as Signal<QueryParams | undefined>
              )(),
            );
            if (!configuredSchemas.params || isCraftException(value)) {
              return value;
            }
            const parsed = schemaValidation.params.parseSync<QueryParams>(
              value,
              'params',
              'source',
            );
            return parsed.accepted ? parsed.value : undefined;
          })()) as Signal<QueryParams | undefined>)
      : undefined;

  const attempts = createResourceAttemptEvents<QueryState>();
  const exceptionReplay = ɵcreateResourceExceptionReplay({
    setLoaderException,
    setParamsException: (exception) => methodParamsException.set(exception),
    target: () => resourceTarget,
    currentException: () => exceptions().list[0],
  });
  const wrappedLoader =
    'loader' in queryConfig && queryConfig.loader
      ? ((async (param: QueryLoaderParams<QueryParams>) => {
          const injector = getInjector();
          const correlationSvc = ɵinjectCorrelationIdServiceIn(injector);
          const operationId = ɵcurrentCorrelationId(correlationSvc) ?? null;
          if (operationId) correlationSvc?.startOperation(operationId);

          // Unwrap the method-trigger nonce so the user loader and identifier logic
          // only ever see plain params (no-op for source / params-fn / byId modes).
          const rawParams = unwrapMethodParams(param.params);
          const methodSequence =
            methodParamsSequence(param.params) ?? methodTriggerSeq();
          const invocationHostTags =
            methodSequence === 0
              ? undefined
              : methodInvocationHostTags.get(methodSequence);
          const loaderParam = { ...param, params: rawParams } as typeof param;
          setLoaderException(undefined, getIdentifierFromParams(rawParams));
          const noteException = exceptionReplay.attempt();

          try {
            const executeLoader = () =>
              executeGeneratorCompatibleFactoryAsync({
                factory: queryConfig.loader as unknown as (
                  param: QueryLoaderParams<QueryParams>,
                ) => Promise<QueryState>,
                thisArg: undefined,
                getInjector,
                args: [loaderParam],
                invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
                appStartNotSupportedErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
                // Query reloads cancel temporal awaits from the superseded load.
                abortSignal: loaderParam.abortSignal,
              });
            // A method-triggered query proves the call once its resource load
            // settles. Suppress the loader factory's immediate FnWrapper step:
            // it would count pending or subsequently cancelled work as success.
            const step = await (invocationHostTags
              ? ɵoutsideBehaviorProof(executeLoader)
              : executeLoader());

            if (step.kind === 'shortCircuit') {
              attempts.noteFailure(param.abortSignal, step.exception);
              const exceptionId = getIdentifierFromParams(rawParams);
              noteException(
                enrichResourceException(step.exception, {
                  scope: 'loader',
                  identifier: exceptionId,
                }),
                exceptionId,
              );
              if (!param.abortSignal.aborted && invocationHostTags)
                ɵnotifyQueryMethodInvocation({
                  hostTags: invocationHostTags,
                  ...(operationId ? { correlationId: operationId } : {}),
                  outcome: 'failed',
                  exception: step.exception._tag,
                });
              return undefined as QueryState;
            }

            const result = step.value;

            if (isCraftException(result)) {
              attempts.noteFailure(param.abortSignal, result);
              const exceptionId = getIdentifierFromParams(rawParams);
              noteException(
                enrichResourceException(result, {
                  scope: 'loader',
                  identifier: exceptionId,
                }),
                exceptionId,
              );
              if (!param.abortSignal.aborted && invocationHostTags)
                ɵnotifyQueryMethodInvocation({
                  hostTags: invocationHostTags,
                  ...(operationId ? { correlationId: operationId } : {}),
                  outcome: 'failed',
                  exception: result._tag,
                });
              return undefined as QueryState;
            }

            let validatedResult = result as QueryState;
            if (configuredSchemas.loader) {
              const parsed =
                await schemaValidation.loader.parseAsync<QueryState>(
                  result,
                  'loader',
                  'loader',
                  getIdentifierFromParams(rawParams),
                );
              if (!parsed.accepted) {
                attempts.noteFailure(param.abortSignal, parsed.exception);
                const exceptionId = getIdentifierFromParams(rawParams);
                noteException(
                  enrichResourceException(parsed.exception, {
                    scope: 'loader',
                    identifier: exceptionId,
                  }),
                  exceptionId,
                );
                if (!param.abortSignal.aborted && invocationHostTags)
                  ɵnotifyQueryMethodInvocation({
                    hostTags: invocationHostTags,
                    ...(operationId ? { correlationId: operationId } : {}),
                    outcome: 'failed',
                    exception: parsed.exception._tag,
                  });
                return undefined as QueryState;
              }
              validatedResult = parsed.value;
            }

            const successId = getIdentifierFromParams(rawParams);
            noteException(undefined, successId);
            if (!param.abortSignal.aborted && invocationHostTags)
              ɵnotifyQueryMethodInvocation({
                hostTags: invocationHostTags,
                ...(operationId ? { correlationId: operationId } : {}),
                outcome: 'succeeded',
              });
            return validatedResult;
          } catch (error) {
            if (param.abortSignal.aborted) {
              return undefined as QueryState;
            }
            if (invocationHostTags)
              ɵnotifyQueryMethodInvocation({
                hostTags: invocationHostTags,
                ...(operationId ? { correlationId: operationId } : {}),
                outcome: 'failed',
                exception:
                  typeof (error as { _tag?: unknown } | null)?._tag === 'string'
                    ? (error as { _tag: string })._tag
                    : error instanceof Error
                      ? error.name
                      : 'unknown',
              });
            if (!isCraftException(error)) {
              ɵinjectTakeAppSnapshotIn(injector)?.();
            }
            throw error;
          } finally {
            if (operationId) correlationSvc?.endOperation(operationId);
            if (methodSequence !== 0)
              methodInvocationHostTags.delete(methodSequence);
          }
        }) as unknown as typeof queryConfig.loader)
      : undefined;

  const wrappedStream =
    'stream' in queryConfig && queryConfig.stream
      ? (((...args: unknown[]) => {
          const result = executeGeneratorCompatibleFactory({
            factory: queryConfig.stream as (...args: unknown[]) => unknown,
            thisArg: undefined,
            getInjector,
            args,
            invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
            multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
            onAppStartNotSupportedErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
          });
          // A refused stream item is reported like a refused loader result, for
          // the request (and the identifier) this stream belongs to.
          const streamId = configuredSchemas.loader
            ? getIdentifierFromParams(
                unwrapMethodParams((args[0] as { params: unknown }).params),
              )
            : undefined;
          const reportRefusedItem = (
            exception: AnyCraftException | undefined,
          ) => {
            untracked(() =>
              setLoaderException(
                exception &&
                  enrichResourceException(exception, {
                    scope: 'loader',
                    identifier: streamId,
                  }),
                streamId,
              ),
            );
          };
          if (configuredSchemas.loader) reportRefusedItem(undefined);
          const wrapStreamSignal = (streamSignal: unknown) => {
            if (!configuredSchemas.loader || !isSignal(streamSignal)) {
              return streamSignal;
            }
            let lastValue: unknown;
            return computed(() => {
              const streamItem = (streamSignal as Signal<unknown>)();
              if (
                streamItem &&
                typeof streamItem === 'object' &&
                'error' in streamItem
              ) {
                reportRefusedItem(undefined);
                return streamItem;
              }
              const rawValue =
                streamItem &&
                typeof streamItem === 'object' &&
                'value' in streamItem
                  ? streamItem.value
                  : streamItem;
              const parsed = schemaValidation.loader.parseSync<unknown>(
                rawValue,
                'loader',
                'stream',
              );
              reportRefusedItem(parsed.accepted ? undefined : parsed.exception);
              if (!parsed.accepted) {
                return lastValue === undefined
                  ? undefined
                  : { value: lastValue };
              }
              lastValue = parsed.value;
              return { value: lastValue };
            });
          };
          if (
            result &&
            typeof (result as Promise<unknown>).then === 'function'
          ) {
            return Promise.resolve(result).then(wrapStreamSignal);
          }
          return wrapStreamSignal(result);
        }) as typeof queryConfig.stream)
      : undefined;

  const resourceParamsSrc = isConnectedToSource
    ? (wrappedSourceParams as typeof queryConfig.method)
    : (paramsFn ?? queryResourceParamsFnSignal);

  // Method-based, non-grouped: feed the resource a nonce-tagged request so every
  // explicit call() re-runs the loader (even for identical / `undefined` params),
  // while `resourceParamsSrc` stays the raw signal for all public consumers.
  const methodTaggedParams = computed(() => {
    const seq = methodTriggerSeq();
    if (seq === 0) return undefined; // idle until the first call
    // In method mode this is always the plain signal (no params fn), but its union
    // type includes the fromResourceById params function — narrow with a cast.
    return wrapMethodParams(
      (queryResourceParamsFnSignal as Signal<QueryParams | undefined>)(),
      seq,
    );
  });
  const paramsAreEvents = hasMethodTrigger || isConnectedToSource;
  const nonGroupedParams = hasMethodTrigger
    ? (methodTaggedParams as unknown as typeof resourceParamsSrc)
    : resourceParamsSrc;
  // A call or a source emission is an event: it loads each time. `params`
  // describe what to show: rebuilt with the same content, they ask for nothing
  // new, and a loader that writes a state they read does not start itself again.
  const sameParams =
    grouplessEqualParams ?? (paramsAreEvents ? undefined : sameContent);
  const nonGroupedEqual = hasMethodTrigger
    ? methodParamsWrapperEqual(
        (queryConfig as { equal?: (a: any, b: any) => boolean }).equal,
      )
    : (queryConfig as { equal?: (a: any, b: any) => boolean }).equal;

  const resourceTarget = isUsingIdentifier
    ? resourceById<
        QueryState,
        QueryParams,
        GroupIdentifier & string,
        string,
        unknown,
        unknown
      >({
        ...queryConfig,
        ssrSourceName: name,
        params: resourceParamsSrc,
        ɵparamsAreEvents: paramsAreEvents,
        loader: wrappedLoader,
        attempts,
        stream: wrappedStream,
        identifier: queryConfig.identifier,
        equalParams: queryConfig.equalParams ?? 'useIdentifier',
      } as any)
    : !queryConfig.preservePreviousValue || queryConfig.preservePreviousValue()
      ? preservedResource<QueryState, QueryParams>({
          ...queryConfig,
          ssrSourceName: name,
          params: nonGroupedParams,
          ɵparamsAreEvents: paramsAreEvents,
          sameParams,
          onParamsIdle: () => setLoaderException(undefined),
          equal: nonGroupedEqual,
          loader: wrappedLoader,
          attempts,
          stream: wrappedStream,
        } as CraftResourceOptions<any, any>)
      : craftResource<QueryState, QueryParams>({
          ...queryConfig,
          ssrSourceName: name,
          params: nonGroupedParams,
          ɵparamsAreEvents: paramsAreEvents,
          sameParams,
          onParamsIdle: () => setLoaderException(undefined),
          equal: nonGroupedEqual,
          loader: wrappedLoader,
          attempts,
          stream: wrappedStream,
        } as CraftResourceOptions<any, any>);

  if (configuredSchemas.loader) {
    const target = resourceTarget as any;
    const originalResourceSet = target.set.bind(target);
    const originalResourceUpdate = target.update.bind(target);
    target.set = (value: unknown) => {
      const parsed = schemaValidation.loader.parseSync<unknown>(
        value,
        'loader',
        'set',
      );
      if (parsed.accepted) originalResourceSet(parsed.value);
    };
    target.update = (updateFn: (current: unknown) => unknown) =>
      originalResourceUpdate((current: unknown) => {
        const parsed = schemaValidation.loader.parseSync<unknown>(
          updateFn(current),
          'loader',
          'update',
        );
        return parsed.accepted ? parsed.value : current;
      });
  }

  runInCraftContext(getInjector(), () =>
    ɵobservePrimitiveResourceRuntimeContext(
      isUsingIdentifier
        ? ɵcreatePrimitiveResourceByIdRuntimeContext(
            'query',
            resourceTarget as any,
          )
        : ɵcreatePrimitiveResourceRuntimeContext(
            'query',
            resourceTarget as any,
            exceptionReplay,
          ),
      name,
      attempts.events,
    ),
  );

  // Capture the raw resource status BEFORE `Object.assign` overrides
  // `resourceTarget.status` with the craft computed below (otherwise the craft
  // status computed would read itself and form a computation cycle).
  const rawResourceStatus = (
    resourceTarget as unknown as CraftResourceRef<QueryState, QueryParams>
  ).status;
  const publicExceptions = hasConfiguredSchema
    ? computed(() => ({ ...exceptions(), parse: schemaParse() }))
    : exceptions;

  const identifierInsertionResults = new WeakMap<object, object>();
  const applyIdentifierInsertions = (
    selectedResource: CraftResourceRef<QueryState, QueryParams>,
    id: GroupIdentifier,
  ): CraftResourceRef<QueryState, QueryParams> => {
    if (!identifierInsertionFactories.length) return selectedResource;
    const cached = identifierInsertionResults.get(selectedResource as object);
    if (cached) {
      Object.assign(selectedResource, cached);
      return selectedResource;
    }

    const insertionOutputs: Record<string, unknown> = {};
    const selectedMethodRuntimeContext = {
      state: selectedResource.state,
      set: selectedResource.set,
      update: selectedResource.update,
      patch: (patchFn: (current: any) => object) =>
        selectedResource.update((current: any) => ({
          ...current,
          ...patchFn(current),
        })),
    } as Parameters<typeof ɵprovidePrimitiveMethodRuntimeContext>[1];
    for (const factory of identifierInsertionFactories) {
      const insertionInjector = ɵcreateInsertionInjector(
        getInjector(),
        (method) =>
          ɵprovidePrimitiveMethodRuntimeContext(
            'query',
            selectedMethodRuntimeContext,
            method,
          ),
      );
      const rawResult = ɵoutsideBehaviorProof(() =>
        ɵexecuteInsertion(
          factory as (context: unknown) => unknown,
          [
            {
              id,
              params: selectedResource.paramSrc,
              resource: createYieldableReactiveFacade(selectedResource, {
                name: 'resource',
                primitive: 'query',
                path: `${name}.select.${String(id)}.resource`,
              }),
              insertions: insertionOutputs,
            },
          ],
          insertionInjector,
          {
            owner: `query("${name}").select("${String(id)}")`,
            invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
            multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
            onAppStartNotSupportedErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
          },
          getInjector(),
        ),
      );
      const wrappedResult = Object.entries(rawResult).reduce(
        (wrappedAcc, [key, value]) => {
          if (isCraftMethod(value)) {
            wrappedAcc[key] = createYieldableInsertionMethod(
              value as (...args: unknown[]) => unknown,
              {
                injector: insertionInjector,
                invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
                multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
                onAppStartNotSupportedErrorMessage:
                  QUERY_APP_START_ERROR_MESSAGE,
              },
            );
            return wrappedAcc;
          }
          if (
            typeof value === 'function' &&
            !isSignal(value) &&
            !isYieldableReactiveValue(value) &&
            !isNonYieldableInsertionMethod(value)
          ) {
            const methodInjector = ɵcreateHostTaggedInjector(
              getInjector(),
              `method:${key}`,
              [
                ɵprovidePrimitiveMethodRuntimeContext(
                  'query',
                  selectedMethodRuntimeContext,
                  value as (...args: never[]) => unknown,
                ),
              ],
            );
            const wrappedFn = runInCraftContext(methodInjector, () =>
              injectFnWrapper()(value as (...args: unknown[]) => unknown),
            );
            const exposedMethod = createYieldableInsertionMethod(wrappedFn, {
              injector: methodInjector,
              invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
              multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
              onAppStartNotSupportedErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
            });
            ɵregisterCraftReplayMethod(methodInjector, (_receiver, args) => {
              const result = runInCraftContext(methodInjector, () =>
                exposedMethod(...args),
              );
              return isGenerator(result)
                ? runCraftGenerator({
                    iterator: result,
                    injector: methodInjector,
                    hostScope: 'function',
                    invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
                    multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
                    onAppStartNotSupportedErrorMessage:
                      QUERY_APP_START_ERROR_MESSAGE,
                  }).value
                : result;
            });
            wrappedAcc[key] = exposedMethod;
          } else {
            const namedValue = nameInsertedReactiveValue(
              value,
              key,
              'query',
              `${name}.select.${String(id)}.${key}`,
            );
            wrappedAcc[key] = createYieldableReactiveFacade(namedValue, {
              name: key,
              primitive: 'query',
              insertion: key,
              path: `${name}.select.${String(id)}.${key}`,
            });
          }
          return wrappedAcc;
        },
        {} as Record<string, unknown>,
      );
      Object.assign(insertionOutputs, wrappedResult);
    }
    identifierInsertionResults.set(
      selectedResource as object,
      insertionOutputs,
    );
    Object.assign(selectedResource, insertionOutputs);
    return selectedResource;
  };

  const queryOutputWithoutInsertions = Object.assign(
    resourceTarget,
    { events$: attempts.events },
    // byId is used to helps TS to correctly infer the resourceByGroup
    isUsingIdentifier
      ? {
          /**
           * Only added to help TS inference (TS cannot infer ResourceByIdHandler without erasing the signal getter, () => ResourceByIdRef<...>) )
           */
          _resourceById: resourceTarget as ResourceByIdRef<
            GroupIdentifier & string,
            QueryState,
            QueryParams
          >,
          select: (id: GroupIdentifier) => {
            const selectExceptions = createSelectExceptions(
              id as unknown as string,
            );
            const selectHasException = createSelectHasException(
              id as unknown as string,
            );

            return computed(() => {
              const list = (
                resourceTarget as ResourceByIdRef<
                  GroupIdentifier & string,
                  QueryState,
                  QueryParams
                >
              )();
              //@ts-expect-error GroupIdentifier & string is not recognized correctly
              const resource = list[id];
              if (!resource) {
                return undefined;
              }

              const rawSelectStatus = resource.status;
              const result = Object.assign(resource, {
                status: computed(() =>
                  toCraftStatus(rawSelectStatus(), selectHasException()),
                ),
                exception: computed(() => selectExceptions().list[0]),
                hasException: selectHasException,
                hasSchema: signal(hasConfiguredSchema),
                exceptions: hasConfiguredSchema
                  ? computed(() => ({
                      ...selectExceptions(),
                      parse: schemaParse(),
                    }))
                  : selectExceptions,
              });
              attachCraftSettledValue(name, result, 'query');
              return applyIdentifierInsertions(result, id);
            })();
          },
          selectOrCreate: (id: GroupIdentifier) => {
            const selected = (
              resourceTarget as ResourceByIdRef<
                GroupIdentifier & string,
                QueryState,
                QueryParams
              >
            ).addById(id as GroupIdentifier & string);

            const selectExceptions = createSelectExceptions(
              id as unknown as string,
            );
            const selectHasException = createSelectHasException(
              id as unknown as string,
            );
            const rawSelectStatus = selected.status;
            const result = Object.assign(selected, {
              status: computed(() =>
                toCraftStatus(rawSelectStatus(), selectHasException()),
              ),
              exception: computed(() => selectExceptions().list[0]),
              hasException: selectHasException,
              hasSchema: signal(hasConfiguredSchema),
              exceptions: hasConfiguredSchema
                ? computed(() => ({
                    ...selectExceptions(),
                    parse: schemaParse(),
                  }))
                : selectExceptions,
            });
            attachCraftSettledValue(name, result, 'query');
            return applyIdentifierInsertions(result, id);
          },
        }
      : {},
    {
      ...(isUsingIdentifier
        ? {}
        : {
            status: computed(() =>
              toCraftStatus(rawResourceStatus(), hasException()),
            ),
            exception: computed(() => exceptions().list[0]),
          }),
      hasException,
      hasSchema: signal(hasConfiguredSchema),
      exceptions: publicExceptions,
      resourceParamsSrc: resourceParamsSrc as WritableSignal<
        QueryParams | undefined
      >,
      call: !hasMethodTrigger
        ? undefined
        : (arg: QueryArgsParams) => {
            if (methodStream) {
              let paramsResult = arg as unknown as QueryParams;
              if (configuredSchemas.params) {
                const parsed = schemaValidation.params.parseSync<QueryParams>(
                  arg,
                  'params',
                  'method',
                );
                if (!parsed.accepted) {
                  methodParamsException.set(
                    enrichResourceException(parsed.exception, {
                      scope: 'params',
                    }),
                  );
                  return yieldableInvocation<MethodYielded, QueryParams>(
                    parsed.exception as QueryParams,
                  );
                }
                paramsResult = parsed.value;
              }
              methodParamsException.set(undefined);
              const nextSequence = untracked(() => methodTriggerSeq()) + 1;
              methodInvocationHostTags.set(
                nextSequence,
                getInjector().get(ɵHOST_TAG_LIST),
              );
              if (isUsingIdentifier) {
                const id = queryConfig.identifier?.(
                  paramsResult as NonNullable<StripCraftException<QueryParams>>,
                );
                (
                  resourceTarget as ResourceByIdRef<
                    GroupIdentifier & string,
                    QueryState,
                    QueryParams
                  >
                ).addById(id as GroupIdentifier & string);
              }
              craftBatch(() => {
                queryMethodParamsSignal.set(paramsResult);
                methodTriggerSeq.set(nextSequence);
              });
              return yieldableInvocation<MethodYielded, QueryParams>(
                paramsResult,
              );
            }
            let methodArg: unknown = arg;
            if (configuredSchemas.method) {
              const parsedMethod = schemaValidation.method.parseSync<unknown>(
                arg,
                'method',
                'method',
              );
              if (!parsedMethod.accepted) {
                methodParamsException.set(
                  enrichResourceException(parsedMethod.exception, {
                    scope: 'params',
                  }),
                );
                return yieldableInvocation<MethodYielded, QueryParams>(
                  parsedMethod.exception as QueryParams,
                );
              }
              methodArg = parsedMethod.value;
            }
            const result = ɵoutsideBehaviorProof(() =>
              ɵexecuteReturningShortCircuit({
                factory: queryConfig.method as unknown as (
                  args: QueryArgsParams,
                ) => QueryParams,
                thisArg: undefined,
                getInjector,
                args: [methodArg as QueryArgsParams],
                invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
                multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
                onAppStartNotSupportedErrorMessage:
                  QUERY_APP_START_ERROR_MESSAGE,
              }),
            );

            if (isCraftException(result)) {
              methodParamsException.set(
                enrichResourceException(result, { scope: 'params' }),
              );
              return yieldableInvocation<MethodYielded, QueryParams>(
                result as QueryParams,
              );
            }

            let paramsResult = result as QueryParams;
            if (configuredSchemas.params) {
              const parsedParams =
                schemaValidation.params.parseSync<QueryParams>(
                  result,
                  'params',
                  'method',
                );
              if (!parsedParams.accepted) {
                methodParamsException.set(
                  enrichResourceException(parsedParams.exception, {
                    scope: 'params',
                  }),
                );
                return yieldableInvocation<MethodYielded, QueryParams>(
                  parsedParams.exception as QueryParams,
                );
              }
              paramsResult = parsedParams.value;
            }

            if (methodParamsException()) methodParamsException.set(undefined);
            const nextSequence = untracked(() => methodTriggerSeq()) + 1;
            methodInvocationHostTags.set(
              nextSequence,
              getInjector().get(ɵHOST_TAG_LIST),
            );

            if (isUsingIdentifier) {
              const id = queryConfig.identifier?.(paramsResult as any);
              (
                resourceTarget as ResourceByIdRef<
                  GroupIdentifier & string,
                  QueryState,
                  QueryParams
                >
              ).addById(id as GroupIdentifier & string);
            }
            // One change for the resource: written one after the other, the
            // params and the trigger start two loads, the first one aborted.
            craftBatch(() => {
              //@ts-expect-error exposed method params cannot use the from-resource entity callback shape
              queryResourceParamsFnSignal.set(paramsResult as QueryParams);
              methodTriggerSeq.set(nextSequence);
            });
            return yieldableInvocation<MethodYielded, QueryParams>(
              paramsResult,
            );
          },
    },
  );

  if (!isUsingIdentifier) {
    attachCraftSettledValue(name, queryOutputWithoutInsertions, 'query');
  }

  // Captured before the reactive facade wraps the resource and before the
  // insertions are merged onto it: an insertion that publishes its own
  // `reload` overwrites `resourceTarget.reload`, and the private `reload`
  // must keep reaching the real one. Grouped (by-id) resources have no single
  // request to re-run.
  const resourceReloadFn = (
    resourceTarget as { reload?: () => boolean }
  ).reload?.bind(resourceTarget);
  const rawResourceReload = (): boolean => resourceReloadFn?.() ?? false;
  const rawResourceCancelLoading = (id?: GroupIdentifier): boolean => {
    if (isUsingIdentifier) {
      if (id == null) return false;
      const selected = (
        resourceTarget as ResourceByIdRef<
          GroupIdentifier & string,
          QueryState,
          QueryParams
        >
      )()[id as GroupIdentifier & string];
      return selected?.cancelLoading() ?? false;
    }
    return (
      resourceTarget as CraftResourceRef<QueryState, QueryParams>
    ).cancelLoading();
  };

  const publicQueryContext = createYieldableReactiveFacade(
    queryOutputWithoutInsertions,
    { name, primitive: 'query', path: name },
  ) as any;

  const insertionSettledState = isUsingIdentifier
    ? createYieldableSettledValue(
        computed(() => {
          const params = craftUse(
            publicQueryContext.resourceParamsSrc(),
          ) as any;
          if (params == null) throw new CraftNotSettled(name, 'idle');
          const id = queryConfig.identifier?.(params);
          if (id == null) throw new CraftNotSettled(name, 'idle');
          const selected = publicQueryContext.select(id);
          if (!selected) throw new CraftNotSettled(name, 'idle');
          return craftUse(selected.settledValue());
        }),
        {
          primitive: 'query',
          insertion: 'settledState',
          path: `${name}.settledState`,
        },
      )
    : createYieldableSettledValue(
        computed(() => craftUse(publicQueryContext.settledValue())),
        {
          primitive: 'query',
          insertion: 'settledState',
          path: `${name}.settledState`,
        },
      );

  const rootMethodRuntimeContext = {
    state: resourceTarget.state,
    set: resourceTarget.set,
    update: resourceTarget.update,
    patch: (patchFn: (current: any) => object) =>
      resourceTarget.update((current: any) => ({
        ...current,
        ...patchFn(current),
      })),
  } as Parameters<typeof ɵprovidePrimitiveMethodRuntimeContext>[1];
  const insertionsResult = (
    insertions as InsertionsResourcesFactory<
      NoInfer<GroupIdentifier>,
      NoInfer<StripCraftException<QueryState>>,
      NoInfer<StripCraftException<QueryParams>>,
      ResourceExceptionConstraints,
      {},
      {}
    >[]
  )?.reduce(
    (acc, insert) => {
      const insertionInjector = ɵcreateInsertionInjector(
        getInjector(),
        (method) =>
          ɵprovidePrimitiveMethodRuntimeContext(
            'query',
            rootMethodRuntimeContext,
            method,
          ),
      );
      const rawResult = ɵoutsideBehaviorProof(() =>
        ɵexecuteInsertion(
          insert as (context: unknown) => unknown,
          [
            {
              ...(isUsingIdentifier
                ? {
                    resourceById: createYieldableReactiveFacade(
                      resourceTarget,
                      {
                        name: 'resourceById',
                        primitive: 'query',
                        path: `${name}.resourceById`,
                      },
                    ),
                    identifier: queryConfig.identifier,
                  }
                : { resource: publicQueryContext }),
              resourceParamsSrc: publicQueryContext.resourceParamsSrc,
              hasException: publicQueryContext.hasException,
              exceptions: publicQueryContext.exceptions,
              insertions: acc as {},
              state: publicQueryContext.state,
              settledState: insertionSettledState,
              set: (nextState: any) =>
                yieldableInvocation(resourceTarget.set(nextState)),
              update: (updateFn: (currentState: any) => any) =>
                yieldableInvocation(resourceTarget.update(updateFn)),
              patch: (patchFn: (currentState: any) => Partial<any>) =>
                yieldableInvocation(
                  resourceTarget.update((current: any) => ({
                    ...current,
                    ...patchFn(current),
                  })),
                ),
              reload: () => yieldableInvocation(rawResourceReload()),
              cancelLoading: isUsingIdentifier
                ? (id: GroupIdentifier) =>
                    yieldableInvocation(rawResourceCancelLoading(id))
                : () => yieldableInvocation(rawResourceCancelLoading()),
              events$: attempts.events,
              __primitiveKind: 'query',
            } as any,
          ],
          insertionInjector,
          {
            owner: `query("${name}")`,
            invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
            multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
            onAppStartNotSupportedErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
          },
          getInjector(),
          collectIdentifierInsertionFactories,
        ),
      );
      const wrappedResult = Object.entries(rawResult).reduce(
        (wrappedAcc, [key, value]) => {
          if (isCraftMethod(value)) {
            // A craftMethod yielded by the insertion already owns its
            // `method:<name>` injector and replay registration; only its
            // result becomes a yieldable invocation.
            wrappedAcc[key] = createYieldableInsertionMethod(
              value as (...args: unknown[]) => unknown,
              {
                injector: insertionInjector,
                invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
                multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
                onAppStartNotSupportedErrorMessage:
                  QUERY_APP_START_ERROR_MESSAGE,
              },
            );
            return wrappedAcc;
          }
          if (
            typeof value === 'function' &&
            !isSignal(value) &&
            !isYieldableReactiveValue(value) &&
            !isNonYieldableInsertionMethod(value)
          ) {
            const injector = getInjector();
            const methodInjector = ɵcreateHostTaggedInjector(
              injector,
              `method:${key}`,
              [
                ɵprovidePrimitiveMethodRuntimeContext(
                  'query',
                  rootMethodRuntimeContext,
                  value as (...args: never[]) => unknown,
                ),
              ],
            );
            const wrappedFn = runInCraftContext(methodInjector, () =>
              injectFnWrapper()(value as (...args: unknown[]) => unknown),
            );
            const exposedMethod = createYieldableInsertionMethod(wrappedFn, {
              injector: methodInjector,
              invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
              multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
              onAppStartNotSupportedErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
            });
            ɵregisterCraftReplayMethod(methodInjector, (_receiver, args) => {
              const result = runInCraftContext(methodInjector, () =>
                exposedMethod(...args),
              );
              return isGenerator(result)
                ? runCraftGenerator({
                    iterator: result,
                    injector: methodInjector,
                    hostScope: 'function',
                    invalidYieldErrorMessage: QUERY_INVALID_YIELD_ERROR_MESSAGE,
                    multipleAppStartErrorMessage: QUERY_APP_START_ERROR_MESSAGE,
                    onAppStartNotSupportedErrorMessage:
                      QUERY_APP_START_ERROR_MESSAGE,
                  }).value
                : result;
            });
            wrappedAcc[key] = exposedMethod;
          } else {
            const namedValue = nameInsertedReactiveValue(
              value,
              key,
              'query',
              `${name}.${key}`,
            );
            wrappedAcc[key] = createYieldableReactiveFacade(namedValue, {
              name: key,
              primitive: 'query',
              insertion: key,
              path: `${name}.${key}`,
            });
          }
          return wrappedAcc;
        },
        {} as Record<string, unknown>,
      );
      return { ...acc, ...wrappedResult };
    },
    {} as Record<string, unknown>,
  );

  const snapshotRegistry = injector
    ? ɵinjectAppSnapshotRegistryIn(injector)
    : (() => {
        try {
          return ɵinjectAppSnapshotRegistry();
        } catch {
          return null;
        }
      })();

  const hostTagList: readonly string[] = injector
    ? (injector.get(ɵHOST_TAG_LIST, null) ?? [])
    : (() => {
        try {
          return inject(ɵHOST_TAG_LIST, { optional: true }) ?? [];
        } catch {
          return [];
        }
      })();

  const destroyRefQuery = injector
    ? injector.get(DestroyRef, null)
    : (() => {
        try {
          return inject(DestroyRef, { optional: true });
        } catch {
          return null;
        }
      })();

  if (snapshotRegistry && destroyRefQuery) {
    snapshotRegistry.registerSnapshotReader(
      'query',
      hostTagList,
      () => {
        const insertionSnapshots = triggerAndCollectInsertions(
          insertionSnapshotRegistry,
        );
        let stateSnapshot: unknown;
        try {
          if (isUsingIdentifier) {
            const byId = (resourceTarget as any)();
            stateSnapshot = {
              params: (resourceParamsSrc as any)?.(),
              resources: Object.entries(byId ?? {}).reduce(
                (acc, [id, res]: [string, any]) => {
                  acc[id] = res?.state?.();
                  return acc;
                },
                {} as Record<string, unknown>,
              ),
              ...(insertionSnapshots ? { insertions: insertionSnapshots } : {}),
            };
          } else {
            const resourceState = (resourceTarget as any).state();
            stateSnapshot = {
              params: (resourceParamsSrc as any)?.(),
              ...resourceState,
              ...(insertionSnapshots ? { insertions: insertionSnapshots } : {}),
            };
          }
        } catch (error) {
          stateSnapshot = {
            error: error instanceof Error ? error.message : String(error),
          };
        }
        return stateSnapshot;
      },
      destroyRefQuery,
    );
  }

  const queryOutput = Object.assign(
    queryOutputWithoutInsertions,
    insertionsResult,
  );
  if (!('resource' in queryOutput)) {
    Object.defineProperty(queryOutput, 'resource', {
      value: queryOutput,
      enumerable: false,
      configurable: true,
    });
  }
  if (hasDeepYieldableValueInsertion(insertions)) {
    if (!isUsingIdentifier) {
      Object.defineProperty(queryOutput, 'value', {
        value: createDeepYieldableReactiveValue(
          (resourceTarget as CraftResourceRef<QueryState, QueryParams>)
            .value as Signal<QueryState | undefined>,
          'value',
          {
            primitive: 'query',
            insertion: 'value',
            path: `${name}.value`,
          },
        ),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else {
      const wrapSelected = (selected: unknown, id: unknown): unknown => {
        if (!selected || typeof selected !== 'object') return selected;
        const selectedResource = selected as {
          value: Signal<QueryState | undefined>;
        };
        return Object.defineProperty(
          { ...(selected as Record<string, unknown>) },
          'value',
          {
            value: createDeepYieldableReactiveValue(
              selectedResource.value,
              'value',
              {
                primitive: 'query',
                insertion: 'value',
                path: `${name}.select.${String(id)}.value`,
              },
            ),
            enumerable: true,
            configurable: true,
            writable: true,
          },
        );
      };
      const select = queryOutput.select as (id: unknown) => unknown;
      const selectOrCreate = queryOutput.selectOrCreate as (
        id: unknown,
      ) => unknown;
      Object.defineProperties(queryOutput, {
        select: {
          value: (id: unknown) => wrapSelected(select(id), id),
          enumerable: true,
          configurable: true,
          writable: true,
        },
        selectOrCreate: {
          value: (id: unknown) => wrapSelected(selectOrCreate(id), id),
          enumerable: true,
          configurable: true,
          writable: true,
        },
      });
    }
  }
  if (methodStream) {
    subscribeCraftResourceMethodStream(methodStream, getInjector(), {
      next: (value) => {
        if (isCraftException(value)) {
          methodParamsException.set(
            enrichResourceException(value, { scope: 'params' }),
          );
          return;
        }
        let paramsResult = value as unknown as QueryParams;
        if (configuredSchemas.params) {
          const parsed = schemaValidation.params.parseSync<QueryParams>(
            value,
            'params',
            'stream',
          );
          if (!parsed.accepted) {
            methodParamsException.set(
              enrichResourceException(parsed.exception, { scope: 'params' }),
            );
            return;
          }
          paramsResult = parsed.value;
        }
        methodParamsException.set(undefined);
        if (isUsingIdentifier) {
          const id = queryConfig.identifier?.(
            paramsResult as NonNullable<StripCraftException<QueryParams>>,
          );
          (
            resourceTarget as ResourceByIdRef<
              GroupIdentifier & string,
              QueryState,
              QueryParams
            >
          ).addById(id as GroupIdentifier & string);
        }
        craftBatch(() => {
          queryMethodParamsSignal.set(paramsResult);
          methodTriggerSeq.update((n) => n + 1);
        });
      },
      exception: (exception) => {
        if (isCraftException(exception)) {
          methodParamsException.set(
            enrichResourceException(exception, { scope: 'params' }),
          );
        } else {
          reportResourceMethodStreamError(getInjector(), exception);
        }
      },
      error: (error) => reportResourceMethodStreamError(getInjector(), error),
    });
  }
  const publicQuery = createYieldableReactiveFacade(queryOutput, {
    name,
    primitive: 'query',
    path: name,
  });
  return (hasDeepYieldableInsertion(insertions)
    ? deepYieldable(publicQuery)
    : publicQuery) as unknown as QueryOutput<
    StripCraftException<QueryState>,
    StripCraftException<QueryParams>,
    QueryArgsParams,
    StripCraftException<QueryParams>,
    GroupIdentifier,
    {},
    ResourceExceptionConstraints
  >;
}

function isWritableSignalLike(value: unknown): value is {
  readonly set: (value: unknown) => void;
  readonly update: (update: (value: unknown) => unknown) => void;
} {
  return (
    typeof value === 'function' &&
    'set' in value &&
    typeof value.set === 'function' &&
    'update' in value &&
    typeof value.update === 'function'
  );
}
