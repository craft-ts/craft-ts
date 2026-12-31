import { ɵcreateResourceExceptionReplay } from './resource-exception-replay';
import type { RefusesQueryCache, RefusesStaleTime } from './reload-policy';
import {
  createResourceAttemptEvents,
  type ResourceAttemptEvents,
} from './resource-attempt-events';
import {
  assertInCraftContext,
  computed,
  batch as craftBatch,
  DestroyRef,
  inject,
  CraftInjector,
  isSignal,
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
import {
  InsertionsResourcesFactory,
  type PublicResourceInsertions,
  type ResourceReloadSources,
  type RawPhaseReads,
  type PreservePreviousConfig,
  type PreservePreviousValue,
  type PreservedReload,
  type RawPhaseResource,
  type ResourceIdleSources,
} from './query.core';
import {
  executeGeneratorCompatibleFactory,
  GeneratorCompatibleFactory,
  isGenerator,
  isGeneratorFunction,
  runCraftGenerator,
} from './craft-generator-runtime';
import {
  executeGeneratorCompatibleFactoryAsync,
  ɵexecuteReturningShortCircuit,
} from './craft-program-runtime';
import {
  attachCraftSettledValue,
  createYieldableSettledValue,
  CraftNotSettled,
  type CraftSettledSignal,
} from './craft-settled';
import type { ExtractCraftGenExceptions } from './craft-gen';
import type {
  GeneratorCompatibleLoader,
  RejectGeneratorLoaderState,
} from './generator-loader-types';
import { ReadonlySource } from './util/source.type';
import {
  CraftResourceStatus,
  toCraftStatus,
} from './util/craft-resource-status';
import { resourceById, ResourceByIdRef } from './resource-by-id';
import { isSource } from './util/util';
import {
  methodParamsWrapperEqual,
  unwrapMethodParams,
  wrapMethodParams,
} from './util/method-trigger-nonce';
import { MergeObjects } from './util/util.type';
import { craftResource, type CraftResourceOptions } from './craft-resource';
import { preservedResource } from './preserved-resource';
import { CraftResourceRef } from './util/craft-resource-ref';
import {
  AnyCraftException,
  ExtractCraftException,
  InsertMetaInCraftExceptionIfExists,
  StripCraftException,
  isCraftException,
} from './craft-exception';
import {
  ɵinjectCorrelationIdServiceIn,
  ɵcurrentCorrelationId,
} from './correlation-id';
import {
  createLazyNamedPrimitiveGen,
  type CraftPrimitiveGen,
  type InsertionOutputs,
  type PipeableNamedCraftPrimitiveGen,
  type RefuseReservedMembers,
  type ShortcutReservedMemberName,
} from './craft-primitive-gen';
import {
  ɵcreateInsertionInjector,
  ɵexecuteInsertion,
} from './insertion-runtime';
import {
  createSchemaValidationRuntime,
  type CraftSchema,
  type SchemaValidationPolicy,
  type SchemaParseExceptions,
  type SchemaValidationException,
  type ɵDeclaredSchemas,
  type ɵSchemaException,
  type SchemaInput,
  type SchemaOutput,
  useSchemaValidationPolicy,
} from './schema-validation';
import {
  InsertionSnapshotRegistry,
  provideInsertionSnapshotRegistry,
  ɵinjectAppSnapshotRegistry,
  ɵinjectAppSnapshotRegistryIn,
  ɵinjectTakeAppSnapshotIn,
  triggerAndCollectInsertions,
} from './take-app-snapshot';
import {
  createResourceExceptionsRuntime,
  enrichResourceException,
} from './resource-exception';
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
} from './yieldable';
import type { YieldableInvocation } from './yieldable';
import type {
  BrandReactiveProperties,
  YieldableInsertionMethods,
} from './yieldable';
import {
  createYieldableReactiveFacade,
  deepYieldable,
  hasDeepYieldableInsertion,
  isYieldableReactiveValue,
  nameInsertedReactiveValue,
  type YieldableReactiveProperties,
  type DeepYieldableReactiveValue,
} from './reactive-read';
import { craftUse } from './craft-use';
import {
  isCraftResourceMethodStream,
  reportResourceMethodStreamError,
  subscribeCraftResourceMethodStream,
  type CraftResourceMethodStream,
} from './resource-method-stream';

type AsyncProcessConfigProviderNames<Providers> =
  ProvidedServiceNames<Providers>;

type SatisfyDependencies<Deps, SatisfiedNames extends string> = {
  [K in keyof Deps as K extends SatisfiedNames ? never : K]: Deps[K];
};

type AsyncProcessTrackedDependencies<
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
  InsertionsYielded = never,
  Providers = never,
  Insertions = never,
> = [AsyncProcessConfigProviderNames<Providers>] extends [never]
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
      AsyncProcessConfigProviderNames<Providers>
    >;

type AsyncProcessDependenciesMetadata<Dependencies> = [
  keyof Dependencies,
] extends [never]
  ? {}
  : ServiceHelperDependencies<Dependencies>;

const ASYNC_PROCESS_INVALID_YIELD_ERROR_MESSAGE =
  'asyncProcess generators can only yield craftService dependencies or exposed dependency helpers.';
const ASYNC_PROCESS_APP_START_ERROR_MESSAGE =
  'asyncProcess generators do not support onAppStart(...).';

// ! It looks like TS does not handle to expose the ResourceByIdHandler without erasing the () => ... part
/** The `craftException`s a resource-like async process may surface. */
export type ResourceLikeAsyncProcessExceptionUnion<
  AsyncProcessException extends AsyncProcessExceptionConstraints,
> =
  ResourceLikeAsyncProcessExceptions<AsyncProcessException> extends {
    exception: Signal<infer Exception>;
  }
    ? Exclude<Exception, undefined>
    : never;

export type AsyncProcessRef<
  Value,
  ArgParams,
  Params,
  Insertions,
  IsMethod,
  SourceParams,
  GroupIdentifier,
  AsyncProcessExceptions extends
    AsyncProcessExceptionConstraints = AsyncProcessExceptionConstraints,
  Dependencies = {},
  HasSchema extends boolean = false,
  MethodYielded = never,
  Name extends string = string,
> = { readonly events$: ResourceAttemptEvents<Value, Params> } & MergeObjects<
  [
    HasSchema extends true ? { readonly hasSchema: Signal<true> } : {},
    [unknown] extends [GroupIdentifier]
      ? {
          readonly resource: CraftResourceRef<
            Value,
            Params,
            Name,
            ResourceLikeAsyncProcessExceptionUnion<AsyncProcessExceptions>,
            ResourceReloadSources<Name, Insertions>,
            Name
          > &
            RawPhaseResource<Value, Name, Insertions>;
          readonly value: Signal<Value | undefined> &
            RawPhaseReads<Name, Insertions>;
          readonly status: Signal<CraftResourceStatus> &
            RawPhaseReads<Name, Insertions, 'indicator'>;
          readonly isLoading: Signal<boolean> &
            RawPhaseReads<Name, Insertions, 'indicator'>;
          hasValue(): boolean;
          /**
           * The settled read: never `undefined`, never a value while an
           * exception is carried — it suspends instead, and an
           * `asyncStateNode` answers its state.
           */
          readonly settledValue: CraftSettledSignal<
            Exclude<Value, undefined>,
            Name,
            ResourceLikeAsyncProcessExceptionUnion<AsyncProcessExceptions>,
            ResourceReloadSources<Name, Insertions>,
            ResourceIdleSources<Name, Params, 'trigger'>
          >;
        } & ResourceLikeAsyncProcessExceptions<AsyncProcessExceptions>
      : {},
    YieldableInsertionMethods<PublicResourceInsertions<Insertions>>,
    IsMethod extends true
      ? {
          method: (
            args: ArgParams,
          ) => YieldableInvocation<MethodYielded, Params>;
        }
      : IsMethod extends 'params'
        ? {
            readonly resourceParamsSrc: Signal<Params | undefined>;
          }
        : {
            source: ReadonlySource<SourceParams>;
          },
    [unknown] extends [GroupIdentifier]
      ? {}
      : ResourceByIdRef<GroupIdentifier & string, Value, Params> & {
          _resourceById: ResourceByIdRef<
            GroupIdentifier & string,
            Value,
            Params
          >;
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
                hasValue(): boolean;
                readonly settledValue: CraftSettledSignal<
                  Exclude<Value, undefined>,
                  Name,
                  ResourceLikeAsyncProcessExceptionUnion<AsyncProcessExceptions>,
                  ResourceReloadSources<Name, Insertions>,
                  ResourceIdleSources<Name, Params, 'trigger'>
                >;
              } & ResourceLikeAsyncProcessExceptions<
                AsyncProcessExceptions,
                GroupIdentifier
              >)
            | undefined;
          selectOrCreate: (id: GroupIdentifier) => {
            readonly value: Signal<Value | undefined> &
              RawPhaseReads<Name, Insertions>;
            readonly status: Signal<CraftResourceStatus> &
              RawPhaseReads<Name, Insertions, 'indicator'>;
            readonly isLoading: Signal<boolean> &
              RawPhaseReads<Name, Insertions, 'indicator'>;
            hasValue(): boolean;
            readonly settledValue: CraftSettledSignal<
              Exclude<Value, undefined>,
              Name,
              ResourceLikeAsyncProcessExceptionUnion<AsyncProcessExceptions>,
              ResourceReloadSources<Name, Insertions>,
              ResourceIdleSources<Name, Params, 'trigger'>
            >;
          } & ResourceLikeAsyncProcessExceptions<
            AsyncProcessExceptions,
            GroupIdentifier
          >;
        } & ([GroupIdentifier] extends [string]
            ? ResourceByIdLikeAsyncProcessExceptions<
                AsyncProcessExceptions,
                GroupIdentifier
              >
            : {}),
    AsyncProcessDependenciesMetadata<Dependencies>,
  ]
>;

/** `providers` moved to `.pipe(withProviders(...))`: a stray key is an error. */
type AsyncProcessConfig<
  ResourceState,
  Params,
  ParamsArgs,
  SourceParams,
  GroupIdentifier,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
> = AsyncProcessConfigBase<
  ResourceState,
  Params,
  ParamsArgs,
  SourceParams,
  GroupIdentifier,
  ParamsYielded,
  MethodYielded,
  LoaderYielded,
  StreamYielded
> & {
  readonly providers?: never;
};

type AsyncProcessConfigBase<
  ResourceState,
  Params,
  ParamsArgs,
  SourceParams,
  GroupIdentifier,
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
         * Used to generate a method in the store, when called will trigger the resource loader/stream.
         *
         * Only support one parameter which can be an object to pass multiple parameters.
         */
        method:
          | GeneratorCompatibleFactory<
              (args: ParamsArgs) => Params,
              MethodYielded
            >
          | ReadonlySource<SourceParams>
          | CraftResourceMethodStream<Params, MethodYielded>;
        /**
         * A unique identifier for the resource, derived from the params.
         * It should be a string that uniquely identifies the resource based on the params.
         */
        identifier?: (
          params: NoInfer<NonNullable<StripCraftException<Params>>>,
        ) => GroupIdentifier;
        loader: GeneratorCompatibleLoader<
          ResourceLoaderParams<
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
        stream?: never;
        preservePreviousValue?: () => boolean;
      }
    | {
        method:
          | GeneratorCompatibleFactory<
              (args: ParamsArgs) => Params,
              MethodYielded
            >
          | ReadonlySource<SourceParams>
          | CraftResourceMethodStream<Params, MethodYielded>;
        loader?: never;
        identifier?: (
          params: NoInfer<NonNullable<StripCraftException<Params>>>,
        ) => GroupIdentifier;
        /**
         * Loading function which returns a `Promise` of a signal of the resource's value for a given
         * request, which can change over time as new values are received from a stream.
         */
        stream: GeneratorCompatibleFactory<
          ResourceStreamingLoader<
            ResourceState,
            ResourceLoaderParams<
              NonNullable<
                [unknown] extends [Params]
                  ? NoInfer<StripCraftException<SourceParams>>
                  : NoInfer<StripCraftException<Params>>
              >
            >
          >,
          StreamYielded
        >;
        params?: never;
        preservePreviousValue?: () => boolean;
      }
    | {
        /**
         * A reactive function which determines the request to be made. Whenever the request changes, the
         * loader will be triggered to fetch a new value for the resource.
         */
        params: GeneratorCompatibleFactory<() => Params, ParamsYielded>;
        /**
         * A unique identifier for the resource, derived from the params.
         * It should be a string that uniquely identifies the resource based on the params.
         */
        identifier?: (
          params: NoInfer<NonNullable<StripCraftException<Params>>>,
        ) => GroupIdentifier;
        loader: GeneratorCompatibleLoader<
          ResourceLoaderParams<
            NonNullable<NoInfer<StripCraftException<Params>>>
          >,
          ResourceState,
          LoaderYielded
        >;
        method?: never;
        stream?: never;
        preservePreviousValue?: () => boolean;
      }
  ) & {
    methodSchema?: CraftSchema;
    paramsSchema?: CraftSchema;
    loaderSchema?: CraftSchema;
    schemaValidationPolicy?: SchemaValidationPolicy;
  };

export type AsyncProcessExceptionConstraints = {
  params: AnyCraftException;
  loader: AnyCraftException;
};

export type ResourceLikeAsyncProcessExceptions<
  AsyncProcessException extends
    AsyncProcessExceptionConstraints = AsyncProcessExceptionConstraints,
  GroupIdentifier = unknown,
> = {
  hasException: Signal<boolean>;
  exception: Signal<
    | InsertMetaInCraftExceptionIfExists<
        AsyncProcessException['params'],
        'params',
        GroupIdentifier
      >
    | InsertMetaInCraftExceptionIfExists<
        AsyncProcessException['loader'],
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
            AsyncProcessException['params'],
            'params',
            GroupIdentifier
          >
        | InsertMetaInCraftExceptionIfExists<
            AsyncProcessException['loader'],
            'loader',
            GroupIdentifier
          >
      )[];
      params?: InsertMetaInCraftExceptionIfExists<
        AsyncProcessException['params'],
        'params',
        unknown
      >;
      loader?: InsertMetaInCraftExceptionIfExists<
        AsyncProcessException['loader'],
        'loader',
        GroupIdentifier
      >;
    },
    'exceptions'
  > &
    (AsyncProcessException extends { parse: infer Parse }
      ? { parse: Parse }
      : {});
};

export type ResourceByIdLikeAsyncProcessExceptions<
  AsyncProcessException extends
    AsyncProcessExceptionConstraints = AsyncProcessExceptionConstraints,
  GroupIdentifier extends string = string,
> = {
  hasException: Signal<boolean>;
  /** Deep reader: `exceptions.loader`, `exceptions.params`, and `exceptions.list`. */
  exceptions: DeepYieldableReactiveValue<
    {
      list: (
        | InsertMetaInCraftExceptionIfExists<
            AsyncProcessException['params'],
            'params',
            unknown
          >
        | InsertMetaInCraftExceptionIfExists<
            AsyncProcessException['loader'],
            'loader',
            GroupIdentifier
          >
      )[];
      params?: InsertMetaInCraftExceptionIfExists<
        AsyncProcessException['params'],
        'params',
        unknown
      >;
      loader: Partial<
        Record<
          GroupIdentifier,
          InsertMetaInCraftExceptionIfExists<
            AsyncProcessException['loader'],
            'loader',
            GroupIdentifier
          >
        >
      >;
    },
    'exceptions'
  > &
    (AsyncProcessException extends { parse: infer Parse }
      ? { parse: Parse }
      : {});
};

export type AsyncProcessOutput<
  State extends object | undefined,
  Params,
  ArgParams,
  SourceParams,
  GroupIdentifier,
  Insertions,
  AsyncProcessExceptions extends AsyncProcessExceptionConstraints,
  Dependencies = {},
  HasSchema extends boolean = false,
  MethodYielded = never,
  Name extends string = string,
> = YieldableReactiveProperties<
  AsyncProcessRef<
    StripCraftException<State>,
    ArgParams,
    StripCraftException<Params>,
    BrandReactiveProperties<Insertions>,
    [unknown] extends [ArgParams]
      ? [unknown] extends [SourceParams]
        ? 'params'
        : false
      : true, // ! force to method to have one arg minimum, we can not compare SourceParams type, because it also infer Params
    SourceParams,
    GroupIdentifier,
    AsyncProcessExceptions,
    Dependencies,
    HasSchema,
    MethodYielded,
    Name
  >
>;

type SchemaAsyncProcessConfig<
  MethodSchema extends CraftSchema,
  ParamsSchema extends CraftSchema,
  LoaderSchema extends CraftSchema,
> = {
  methodSchema: MethodSchema;
  paramsSchema: ParamsSchema;
  loaderSchema: LoaderSchema;
  method: (args: SchemaOutput<MethodSchema>) => SchemaInput<ParamsSchema>;
  loader: (
    param: ResourceLoaderParams<SchemaOutput<ParamsSchema>>,
  ) => Promise<SchemaInput<LoaderSchema>> | SchemaInput<LoaderSchema>;
  providers?: never;
  [key: string]: unknown;
};

export function asyncProcess<
  Name extends string,
  Params,
  State extends object | undefined,
  MethodYielded = never,
  LoaderYielded = never,
  GroupIdentifier = unknown,
  MethodSchema extends CraftSchema = never,
  ParamsSchema extends CraftSchema = never,
  LoaderSchema extends CraftSchema = never,
  Exceptions extends AsyncProcessExceptionConstraints = {
    params:
      | ExtractCraftException<Params>
      | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>
      | ɵSchemaException<MethodSchema | ParamsSchema>;
    loader:
      | ExtractCraftException<State>
      | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
      | ɵSchemaException<LoaderSchema>;
  },
>(
  name: Name,
  config: Omit<
    ResourceOptions<NoInfer<State>, Params>,
    'params' | 'loader' | 'method'
  > & {
    method: CraftResourceMethodStream<Params, MethodYielded>;
    loader: GeneratorCompatibleLoader<
      ResourceLoaderParams<NonNullable<StripCraftException<Params>>>,
      State,
      LoaderYielded
    >;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<Params>>>,
    ) => GroupIdentifier;
    paramsSchema?: CraftSchema;
    loaderSchema?: CraftSchema;
    params?: never;
    stream?: never;
    providers?: never;
    [key: string]: unknown;
  } & ɵDeclaredSchemas<MethodSchema, ParamsSchema, LoaderSchema>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
    StripCraftException<Awaited<State>>,
    StripCraftException<Params>,
    Params,
    unknown,
    GroupIdentifier,
    {},
    Exceptions,
    AsyncProcessTrackedDependencies<
      never,
      MethodYielded,
      LoaderYielded,
      never,
      never,
      never
    >,
    false,
    MethodYielded,
    Name
  >
>;

export function asyncProcess<
  Name extends string,
  Params,
  State extends object | undefined,
  MethodYielded = never,
  LoaderYielded = never,
  GroupIdentifier = unknown,
  InsertionYielded = never,
  MethodSchema extends CraftSchema = never,
  ParamsSchema extends CraftSchema = never,
  LoaderSchema extends CraftSchema = never,
  Exceptions extends AsyncProcessExceptionConstraints = {
    params:
      | ExtractCraftException<Params>
      | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>
      | ɵSchemaException<MethodSchema | ParamsSchema>;
    loader:
      | ExtractCraftException<State>
      | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
      | ɵSchemaException<LoaderSchema>;
  },
>(
  name: Name,
  config: Omit<
    ResourceOptions<NoInfer<State>, Params>,
    'params' | 'loader' | 'method'
  > & {
    method: CraftResourceMethodStream<Params, MethodYielded>;
    loader: GeneratorCompatibleLoader<
      ResourceLoaderParams<NonNullable<StripCraftException<Params>>>,
      State,
      LoaderYielded
    >;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<Params>>>,
    ) => GroupIdentifier;
    paramsSchema?: CraftSchema;
    loaderSchema?: CraftSchema;
    params?: never;
    stream?: never;
    providers?: never;
    [key: string]: unknown;
  } & ɵDeclaredSchemas<MethodSchema, ParamsSchema, LoaderSchema>,
  insertion: InsertionsResourcesFactory<
    GroupIdentifier,
    NoInfer<StripCraftException<Awaited<State>>>,
    NoInfer<StripCraftException<Params>>,
    NoInfer<Exceptions>,
    InsertionOutputs<InsertionYielded>,
    {},
    InsertionYielded,
    Name,
    Name,
    RefusesStaleTime & RefusesQueryCache
  > &
    RefuseReservedMembers<InsertionYielded, ShortcutReservedMemberName>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
    StripCraftException<Awaited<State>>,
    StripCraftException<Params>,
    Params,
    unknown,
    GroupIdentifier,
    InsertionOutputs<InsertionYielded>,
    Exceptions,
    AsyncProcessTrackedDependencies<
      never,
      MethodYielded,
      LoaderYielded,
      never,
      InsertionYielded,
      never,
      InsertionOutputs<InsertionYielded>
    >,
    false,
    MethodYielded,
    Name
  >
>;

/**
 * The schema forms below come in pairs: a generator loader, then a loader
 * that returns its state. A loader that returns a promise or a value does not
 * match the first and reaches the second.
 */
export function asyncProcess<
  Name extends string,
  MethodSchema extends CraftSchema,
  ParamsSchema extends CraftSchema,
  LoaderSchema extends CraftSchema,
  LoaderState extends SchemaInput<LoaderSchema> | AnyCraftException,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  config: {
    methodSchema: MethodSchema;
    paramsSchema: ParamsSchema;
    loaderSchema: LoaderSchema;
    method: (args: SchemaOutput<MethodSchema>) => SchemaInput<ParamsSchema>;
    loader: (
      param: ResourceLoaderParams<SchemaOutput<ParamsSchema>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
    SchemaOutput<LoaderSchema>,
    SchemaOutput<ParamsSchema>,
    SchemaInput<MethodSchema>,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    {},
    {
      params: SchemaValidationException;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
        | SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    AsyncProcessTrackedDependencies<never, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function asyncProcess<
  Name extends string,
  MethodSchema extends CraftSchema,
  ParamsSchema extends CraftSchema,
  LoaderSchema extends CraftSchema,
  GroupIdentifier = unknown,
>(
  name: Name,
  config: SchemaAsyncProcessConfig<MethodSchema, ParamsSchema, LoaderSchema> & {
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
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

export function asyncProcess<
  Name extends string,
  MethodSchema extends CraftSchema,
  Params,
  LoaderState extends object | undefined,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  config: {
    methodSchema: MethodSchema;
    method: (args: SchemaOutput<MethodSchema>) => Params;
    loader: (
      param: ResourceLoaderParams<StripCraftException<Params>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<Params>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
    StripCraftException<Awaited<LoaderState>>,
    StripCraftException<Params>,
    SchemaInput<MethodSchema>,
    StripCraftException<Params>,
    GroupIdentifier,
    {},
    {
      params: ExtractCraftException<Params> | SchemaValidationException;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
      parse: SchemaParseExceptions;
    },
    AsyncProcessTrackedDependencies<never, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function asyncProcess<
  Name extends string,
  MethodSchema extends CraftSchema,
  Params,
  State extends object | undefined,
  GroupIdentifier = unknown,
>(
  name: Name,
  config: {
    methodSchema: MethodSchema;
    method: (args: SchemaOutput<MethodSchema>) => Params;
    loader: (param: ResourceLoaderParams<Params>) => Promise<State> | State;
    identifier?: (params: NoInfer<NonNullable<Params>>) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  } & RejectGeneratorLoaderState<NoInfer<State>>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
    State,
    Params,
    SchemaInput<MethodSchema>,
    Params,
    GroupIdentifier,
    {},
    {
      params: ExtractCraftException<Params> | SchemaValidationException;
      loader: ExtractCraftException<Awaited<State>>;
      parse: SchemaParseExceptions;
    },
    {},
    true,
    never,
    Name
  >
>;

export function asyncProcess<
  Name extends string,
  ParamsSchema extends CraftSchema,
  LoaderState extends object | undefined,
  ParamsYielded = never,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  config: {
    paramsSchema: ParamsSchema;
    params: () =>
      | SchemaInput<ParamsSchema>
      | Generator<ParamsYielded, SchemaInput<ParamsSchema>, unknown>;
    loader: (
      param: ResourceLoaderParams<SchemaOutput<ParamsSchema>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
    StripCraftException<Awaited<LoaderState>>,
    SchemaOutput<ParamsSchema>,
    unknown,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    {},
    {
      params:
        | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>
        | SchemaValidationException;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
      parse: SchemaParseExceptions;
    },
    AsyncProcessTrackedDependencies<ParamsYielded, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function asyncProcess<
  Name extends string,
  ParamsSchema extends CraftSchema,
  ParamsState extends object | undefined,
  GroupIdentifier = unknown,
>(
  name: Name,
  config: {
    paramsSchema: ParamsSchema;
    params: () => SchemaInput<ParamsSchema>;
    loader: (
      param: ResourceLoaderParams<SchemaOutput<ParamsSchema>>,
    ) => Promise<ParamsState> | ParamsState;
    identifier?: (
      params: NoInfer<NonNullable<SchemaOutput<ParamsSchema>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  } & RejectGeneratorLoaderState<NoInfer<ParamsState>>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
    ParamsState,
    SchemaOutput<ParamsSchema>,
    unknown,
    SchemaOutput<ParamsSchema>,
    GroupIdentifier,
    {},
    {
      params: SchemaValidationException;
      loader: ExtractCraftException<Awaited<ParamsState>>;
      parse: SchemaParseExceptions;
    },
    {},
    true,
    never,
    Name
  >
>;

export function asyncProcess<
  Name extends string,
  LoaderSchema extends CraftSchema,
  LoaderParams,
  LoaderState extends SchemaInput<LoaderSchema> | AnyCraftException,
  ParamsYielded = never,
  LoaderYielded = never,
  GroupIdentifier = unknown,
>(
  name: Name,
  config: {
    loaderSchema: LoaderSchema;
    params: () =>
      | LoaderParams
      | Generator<ParamsYielded, LoaderParams, unknown>;
    loader: (
      param: ResourceLoaderParams<StripCraftException<LoaderParams>>,
    ) => Generator<LoaderYielded, LoaderState, unknown>;
    identifier?: (
      params: NoInfer<NonNullable<StripCraftException<LoaderParams>>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
    SchemaOutput<LoaderSchema>,
    StripCraftException<LoaderParams>,
    unknown,
    StripCraftException<LoaderParams>,
    GroupIdentifier,
    {},
    {
      params:
        | ExtractCraftException<LoaderParams>
        | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>;
      loader:
        | ExtractCraftException<Awaited<LoaderState>>
        | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
        | SchemaValidationException;
      parse: SchemaParseExceptions;
    },
    AsyncProcessTrackedDependencies<ParamsYielded, never, LoaderYielded>,
    true,
    never,
    Name
  >
>;

export function asyncProcess<
  Name extends string,
  LoaderSchema extends CraftSchema,
  LoaderParams,
  GroupIdentifier = unknown,
>(
  name: Name,
  config: {
    loaderSchema: LoaderSchema;
    params: () => LoaderParams;
    loader: (
      param: ResourceLoaderParams<LoaderParams>,
    ) => Promise<SchemaInput<LoaderSchema>> | SchemaInput<LoaderSchema>;
    identifier?: (
      params: NoInfer<NonNullable<LoaderParams>>,
    ) => GroupIdentifier;
    providers?: never;
    [key: string]: unknown;
  },
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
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

/**
 * Creates an async method that manages asynchronous operations with automatic state tracking.
 *
 * This function creates a reactive async operation by:
 * - Managing loading, resolved, exception, and idle states automatically
 * - Supporting both method-based (manual) and source-based (automatic) triggering
 * - Enabling parallel execution with identifiers
 * - Providing signals for value, status, exceptions, and loading state
 * - Supporting streaming data with progressive updates
 * - Enabling custom insertions for extending functionality
 *
 * @remarks
 * **Trigger Patterns:**
 * - **Method-based**: Explicit `method` function returns params, called manually
 * - **Source-based**: `method` bound to a source or a stream (`toChanges(reader)`), triggers automatically
 *
 * **Use Cases:**
 * - **Debounced operations**: Search, validation with delay
 * - **Background tasks**: Processing without blocking UI
 * - **Polling**: Periodic data updates
 *
 * **State Management:**
 * - `idle`: Initial state, no operation started
 * - `loading`: Operation in progress
 * - `resolved`: Operation completed successfully
 * - `exception`: A `craftException` was returned by the method/loader (technical
 *   errors are left to throw and are not part of the craft status)
 *
 * **Identifier Usage:**
 * - Without identifier: Single global state for the async method
 * - With identifier: Multiple parallel instances with independent states
 *
 * **Insertions:**
 * - Extend functionality with custom insertions
 * - Examples: persistence, caching, retry logic
 * - Insertions receive access to resource state and params
 *
 * @template AsyncProcesstate - The type of data returned by the async operation
 * @template AsyncProcessParams - The type of params passed to the loader
 * @template AsyncProcessArgsParams - The type of arguments for the method function
 * @template SourceParams - The type emitted by the source (for source-based methods)
 * @template GroupIdentifier - The type of identifier for parallel execution
 *
 * @param name - The async process name. Used to key the returned record
 *   (`const loadUser = yield* asyncProcess('loadUser', config)`) and as the
 *   injector host tag (`asyncProcess:loadUser`), so the primitive is precisely
 *   locatable in snapshots and logs.
 * @param AsyncProcessConfig - Configuration object:
 *   - `method`: Function returning params OR source for automatic triggering
 *   - `loader`: Generator function that performs the operation (mutually exclusive with `stream`)
 *   - `stream`: Streaming loader for progressive updates (mutually exclusive with `loader`)
 *   - `identifier`: Optional function to derive unique ID for parallel execution
 *   - `preservePreviousValue`: Optional function returning whether to keep the previous value while loading (default: false)
 *
 * @returns A single-use primitive generator resolving to an async method
 *   reference with:
 *   - `value`: Signal containing the result (or undefined)
 *   - `status`: Signal with the craft state ('idle' | 'loading' | 'reloading' | 'resolved' | 'local' | 'exception')
 *   - `exception`: Signal with the primary `craftException` (or undefined)
 *   - `exceptions`: Signal with the captured exceptions (`list` / `params` / `loader`)
 *   - `hasException()`: Signal indicating whether an exception is captured
 *   - `isLoading`: Signal for loading state
 *   - `hasValue()`: Function to check if value exists
 *   - `method`: (method-based only) Function to trigger the operation
 *   - `source`: (source-based only) Readonly source for automatic triggering
 *   - `select(id)`: (with identifier) Access individual instance by ID
 *   - `selectOrCreate(id)`: (with identifier) Access or create an individual instance
 *
 *   Consume it with `yield*` inside a generator host (craftService factory,
 *   craftGen, …) or with `craftUse(...)` elsewhere (typically a component field).
 *
 * @example
 * Basic method-based async method
 * ```ts
 * const delay = craftUse(asyncProcess('delay', {
 *   method: (delay: number) => delay,
 *   loader: async ({ params }) => {
 *     await new Promise(resolve => setTimeout(resolve, 500)); // Simulate delay
 *     return 'done';
 *   },
 * }));
 *
 * // Trigger manually
 * delay.method(500);
 *
 * // Track state
 * console.log(delay.status()); // 'loading'
 * console.log(delay.isLoading()); // true
 *
 * // After completion
 * console.log(delay.status()); // 'resolved'
 * console.log(delay.value()); // 'done'
 * console.log(delay.hasValue()); // true
 * ```
 *
 * @example
 * Source-based async method for automatic execution
 * ```ts
 * const delaySource = source<number>();
 *
 * const delay = craftUse(asyncProcess('delay', {
 *   method: computedSource(delaySource, (term) => term),
 *   loader: async ({ params }) => {
 *     // Debounce at source level
 *     await new Promise(resolve => setTimeout(resolve, 300));
 *     return 'done';
 *   },
 * }));
 *
 * // Triggers automatically when source emits
 * delaySource.set(500);
 * // -> delay executes automatically
 *
 * // No manual method, only source
 * console.log(delay.source); // ReadonlySource<number>
 * console.log(delay.status()); // Current state
 * ```
 *
 * @example
 * Business exceptions with `craftException`
 * ```ts
 * import { asyncProcess, craftException } from '@craft-ts/core';
 *
 * const loadUser = craftUse(asyncProcess('loadUser', {
 *   method: (value: string) =>
 *     value.length < 3
 *       ? craftException(
 *           { code: 'SEARCH_TERM_TOO_SHORT' },
 *           { min: 3, received: value.length },
 *         )
 *       : value,
 *   loader: async ({ params }) =>
 *     params === 'blocked'
 *       ? craftException(
 *           { code: 'USER_ACCESS_FORBIDDEN' },
 *           { id: params },
 *         )
 *       : { id: params, name: 'John Doe' },
 * }));
 *
 * loadUser.method('ab');
 * console.log(loadUser.hasException()); // true
 * console.log(loadUser.exceptions().params?.SEARCH_TERM_TOO_SHORT);
 *
 * loadUser.method('blocked');
 * console.log(loadUser.exceptions().loader?.USER_ACCESS_FORBIDDEN);
 * ```
 *
 * @example
 * Async method with identifier for parallel operations
 * ```ts
 * const delayById = craftUse(asyncProcess('delayById', {
 *   method: (id: string) => id,
 *   identifier: (id) => id,
 *   loader: async () => {
 *     await new Promise(resolve => setTimeout(resolve, 300));
 *     return 'done'; // Simulate delay
 *   },
 * }));
 *
 * delayById.method('id1');
 * delayById.method('id2');
 * delayById.method('id3');
 *
 * // Access individual states
 * const delay1 = delayById.select('id1');
 * console.log(delay1?.status()); // 'loading' or 'resolved'
 * console.log(delay1?.value()); // 'done'
 *
 * const delay2 = delayById.select('id2');
 * console.log(delay2?.status()); // Independent state
 * ```
 *
 * @example
 * Calling async js native API
 * ```ts
 * const shareContent = craftUse(asyncProcess('shareContent', {
 *   method: (payload: { title: string, url: string }) => payload,
 *   loader: async ({ params }) => {
 *      return navigator.share(params);
 *   },
 * }, function* ({ resource }) {
 *   yield* craftComputed('isMenuOpen', () => resource.status() === 'loading');
 * }));
 *
 * // Trigger shareContent
 * shareContent.method({ title: 'Hello AI!', url: 'https://example.com' });
 * shareContent.isMenuOpen(); // true while loading
 *
 * ```
 */
export function asyncProcess<
  Name extends string,
  AsyncProcesstate extends object | undefined,
  AsyncProcessParams,
  AsyncProcessArgsParams,
  SourceParams,
  GroupIdentifier,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
  Preserve extends PreservePreviousValue = undefined,
  MethodSchema extends CraftSchema = never,
  ParamsSchema extends CraftSchema = never,
  LoaderSchema extends CraftSchema = never,
  Exceptions extends AsyncProcessExceptionConstraints = {
    params:
      | ExtractCraftException<AsyncProcessParams>
      | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>
      | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>
      | ɵSchemaException<MethodSchema | ParamsSchema>;
    loader:
      | ExtractCraftException<AsyncProcesstate>
      | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
      | ɵSchemaException<LoaderSchema>;
  },
>(
  name: Name,
  AsyncProcessConfig: AsyncProcessConfig<
    AsyncProcesstate,
    AsyncProcessParams,
    AsyncProcessArgsParams,
    SourceParams,
    GroupIdentifier,
    ParamsYielded,
    MethodYielded,
    LoaderYielded,
    StreamYielded
  > &
    PreservePreviousConfig<Preserve> &
    ɵDeclaredSchemas<MethodSchema, ParamsSchema, LoaderSchema>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
    StripCraftException<AsyncProcesstate>,
    StripCraftException<AsyncProcessParams>,
    AsyncProcessArgsParams,
    SourceParams,
    GroupIdentifier,
    PreservedReload<Preserve>,
    Exceptions,
    AsyncProcessTrackedDependencies<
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
export function asyncProcess<
  Name extends string,
  AsyncProcesstate extends object | undefined,
  AsyncProcessParams,
  AsyncProcessArgsParams,
  SourceParams,
  GroupIdentifier,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
  Preserve extends PreservePreviousValue = undefined,
  Insertion1Yielded = never,
  MethodSchema extends CraftSchema = never,
  ParamsSchema extends CraftSchema = never,
  LoaderSchema extends CraftSchema = never,
  Exceptions extends AsyncProcessExceptionConstraints = {
    params:
      | ExtractCraftException<AsyncProcessParams>
      | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>
      | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>
      | ɵSchemaException<MethodSchema | ParamsSchema>;
    loader:
      | ExtractCraftException<AsyncProcesstate>
      | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>
      | ɵSchemaException<LoaderSchema>;
  },
>(
  name: Name,
  AsyncProcessConfig: AsyncProcessConfig<
    AsyncProcesstate,
    AsyncProcessParams,
    AsyncProcessArgsParams,
    SourceParams,
    GroupIdentifier,
    ParamsYielded,
    MethodYielded,
    LoaderYielded,
    StreamYielded
  > &
    PreservePreviousConfig<Preserve> &
    ɵDeclaredSchemas<MethodSchema, ParamsSchema, LoaderSchema>,
  insertion1: InsertionsResourcesFactory<
    NoInfer<GroupIdentifier>,
    NoInfer<StripCraftException<AsyncProcesstate>>,
    NoInfer<StripCraftException<AsyncProcessParams>>,
    NoInfer<Exceptions>,
    InsertionOutputs<Insertion1Yielded>,
    PreservedReload<Preserve>,
    Insertion1Yielded,
    Name,
    Name,
    // Only the `params` form reloads on its own.
    [unknown] extends [NoInfer<AsyncProcessArgsParams>]
      ? [unknown] extends [NoInfer<SourceParams>]
        ? RefusesQueryCache
        : RefusesStaleTime & RefusesQueryCache
      : RefusesStaleTime & RefusesQueryCache
  > &
    RefuseReservedMembers<Insertion1Yielded, ShortcutReservedMemberName>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  AsyncProcessOutput<
    StripCraftException<AsyncProcesstate>,
    StripCraftException<AsyncProcessParams>,
    AsyncProcessArgsParams,
    SourceParams,
    GroupIdentifier,
    InsertionOutputs<Insertion1Yielded> & PreservedReload<Preserve>,
    Exceptions,
    AsyncProcessTrackedDependencies<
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

export function asyncProcess(
  name: string,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  AsyncProcessConfig: any,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  ...insertions: any[]
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  return createLazyNamedPrimitiveGen(name, (scopeProviders) =>
    createAsyncProcessRef(
      name,
      AsyncProcessConfig,
      scopeProviders,
      ...insertions,
    ),
  );
}

function createAsyncProcessRef<
  AsyncProcesstate extends object | undefined,
  AsyncProcessParams,
  AsyncProcessArgsParams,
  SourceParams,
  GroupIdentifier,
  ParamsYielded = never,
  MethodYielded = never,
  LoaderYielded = never,
  StreamYielded = never,
  Exceptions extends AsyncProcessExceptionConstraints = {
    params:
      | ExtractCraftException<AsyncProcessParams>
      | Extract<ExtractCraftGenExceptions<ParamsYielded>, AnyCraftException>
      | Extract<ExtractCraftGenExceptions<MethodYielded>, AnyCraftException>;
    loader:
      | ExtractCraftException<AsyncProcesstate>
      | Extract<ExtractCraftGenExceptions<LoaderYielded>, AnyCraftException>;
  },
>(
  name: string,
  AsyncProcessConfig: AsyncProcessConfig<
    AsyncProcesstate,
    AsyncProcessParams,
    AsyncProcessArgsParams,
    SourceParams,
    GroupIdentifier,
    ParamsYielded,
    MethodYielded,
    LoaderYielded,
    StreamYielded
  >,
  scopeProviders: readonly Provider[],
  ...insertions: any[]
): AsyncProcessOutput<
  AsyncProcesstate,
  AsyncProcessParams,
  AsyncProcessArgsParams,
  SourceParams,
  GroupIdentifier,
  {},
  Exceptions,
  {},
  false,
  MethodYielded
> {
  const insertionSnapshotRegistry = new InsertionSnapshotRegistry();
  const asyncExtraProviders = [
    provideInsertionSnapshotRegistry(insertionSnapshotRegistry),
    ...scopeProviders,
  ];
  let injector: CraftInjector | undefined;
  if (
    [
      'params' in AsyncProcessConfig ? AsyncProcessConfig.params : undefined,
      'method' in AsyncProcessConfig ? AsyncProcessConfig.method : undefined,
      'loader' in AsyncProcessConfig ? AsyncProcessConfig.loader : undefined,
      'stream' in AsyncProcessConfig ? AsyncProcessConfig.stream : undefined,
      ...insertions,
    ].some((value) => isGeneratorFunction(value))
  ) {
    assertInCraftContext(asyncProcess);
    injector = ɵcreateHostTaggedInjector(
      inject(CraftInjector),
      `asyncProcess:${name}`,
      asyncExtraProviders,
    );
  }

  const getInjector = () => {
    if (!injector) {
      assertInCraftContext(asyncProcess);
      injector = ɵcreateHostTaggedInjector(
        inject(CraftInjector),
        `asyncProcess:${name}`,
        asyncExtraProviders,
      );
    }

    return injector;
  };

  const AsyncProcessResourceParamsFnSignal = signal<
    AsyncProcessParams | undefined
  >(undefined);

  // Incremented on every explicit method call so the resource request always
  // changes, forcing the loader to re-run even when the method returns the same
  // value or `undefined`. Starts at 0 = "never called" to preserve idle.
  const methodTriggerSeq = signal(0);

  const hasParamsFn =
    'params' in AsyncProcessConfig &&
    typeof AsyncProcessConfig.params === 'function';
  // A reactive source read as a signal (`signalSource`, `computedSource`…).
  // A `source$` is a stream: it goes through `methodStream` below.
  const isConnectedToSource =
    !hasParamsFn &&
    isSource(AsyncProcessConfig.method) &&
    typeof AsyncProcessConfig.method === 'function';
  const hasMethodFn =
    !hasParamsFn &&
    typeof AsyncProcessConfig.method === 'function' &&
    !isSignal(AsyncProcessConfig.method);
  const methodStream = isCraftResourceMethodStream(AsyncProcessConfig.method)
    ? AsyncProcessConfig.method
    : undefined;
  const hasMethodTrigger = hasMethodFn || !!methodStream;

  const isUsingIdentifier = 'identifier' in AsyncProcessConfig;

  const methodParamsException = signal<AnyCraftException | undefined>(
    undefined,
  );
  const schemaParseExceptions = signal<Record<string, AnyCraftException>>({});
  const configuredSchemas = {
    method: AsyncProcessConfig.methodSchema as CraftSchema | undefined,
    params: AsyncProcessConfig.paramsSchema as CraftSchema | undefined,
    loader: AsyncProcessConfig.loaderSchema as CraftSchema | undefined,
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
    AsyncProcessConfig.schemaValidationPolicy as
      | SchemaValidationPolicy
      | undefined,
  );
  const schemaValidation = {
    method: createSchemaValidationRuntime({
      schema: configuredSchemas.method,
      primitive: 'asyncProcess',
      name,
      policy: schemaPolicy,
      setException: setSchemaException,
    }),
    params: createSchemaValidationRuntime({
      schema: configuredSchemas.params,
      primitive: 'asyncProcess',
      name,
      policy: schemaPolicy,
      setException: setSchemaException,
    }),
    loader: createSchemaValidationRuntime({
      schema: configuredSchemas.loader,
      primitive: 'asyncProcess',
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
    if (!isUsingIdentifier || !('identifier' in AsyncProcessConfig)) {
      return undefined;
    }

    if (params === undefined || params === null) {
      return undefined;
    }

    return AsyncProcessConfig.identifier?.(params as any) as string | undefined;
  };

  const sanitizeParamsResult = (value: AsyncProcessParams | undefined) => {
    if (isCraftException(value)) {
      return undefined;
    }

    return value;
  };

  const reactiveParamsException = computed(() => {
    if (hasMethodFn) {
      return undefined;
    }
    const schemaParamsException = schemaParseExceptions()['params'];
    if (schemaParamsException) {
      return enrichResourceException(schemaParamsException, {
        scope: 'params',
      });
    }

    if (hasParamsFn) {
      const paramsValue = ɵoutsideBehaviorProof(() =>
        ɵexecuteReturningShortCircuit({
          factory: (AsyncProcessConfig as { params: () => AsyncProcessParams })
            .params,
          thisArg: undefined,
          getInjector,
          args: [],
          invalidYieldErrorMessage: ASYNC_PROCESS_INVALID_YIELD_ERROR_MESSAGE,
          multipleAppStartErrorMessage: ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
          onAppStartNotSupportedErrorMessage:
            ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
        }),
      );
      return isCraftException(paramsValue)
        ? enrichResourceException(paramsValue, { scope: 'params' })
        : undefined;
    }

    if (isConnectedToSource) {
      const sourceValue = (
        AsyncProcessConfig.method as unknown as Signal<
          AsyncProcessParams | undefined
        >
      )();
      return isCraftException(sourceValue)
        ? enrichResourceException(sourceValue, { scope: 'params' })
        : undefined;
    }

    return undefined;
  });

  const paramsException = computed(() => {
    return hasMethodFn ? methodParamsException() : reactiveParamsException();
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

  const wrappedSourceParams = isConnectedToSource
    ? ((() => {
        const value = sanitizeParamsResult(
          (
            AsyncProcessConfig.method as unknown as Signal<
              AsyncProcessParams | undefined
            >
          )(),
        );
        if (!configuredSchemas.params || isCraftException(value)) return value;
        const parsed = schemaValidation.params.parseSync<AsyncProcessParams>(
          value,
          'params',
          'source',
        );
        return parsed.accepted ? parsed.value : undefined;
      }) as Signal<AsyncProcessParams | undefined>)
    : undefined;

  const wrappedParamsFn = hasParamsFn
    ? ((() => {
        const value = ɵoutsideBehaviorProof(() =>
          ɵexecuteReturningShortCircuit({
            factory: (
              AsyncProcessConfig as {
                params: () => AsyncProcessParams;
              }
            ).params,
            thisArg: undefined,
            getInjector,
            args: [],
            invalidYieldErrorMessage: ASYNC_PROCESS_INVALID_YIELD_ERROR_MESSAGE,
            multipleAppStartErrorMessage: ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
            onAppStartNotSupportedErrorMessage:
              ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
          }),
        ) as AsyncProcessParams;
        if (!configuredSchemas.params || isCraftException(value)) {
          return sanitizeParamsResult(value);
        }
        const parsed = schemaValidation.params.parseSync<AsyncProcessParams>(
          value,
          'params',
          'params',
        );
        return parsed.accepted ? parsed.value : undefined;
      }) as () => AsyncProcessParams | undefined)
    : undefined;

  const attempts = createResourceAttemptEvents<AsyncProcesstate>();
  const exceptionReplay = ɵcreateResourceExceptionReplay({
    setLoaderException,
    setParamsException: (exception) => methodParamsException.set(exception),
    target: () => resourceTarget,
    currentException: () => exceptions().list[0],
  });
  const wrappedLoader =
    'loader' in AsyncProcessConfig && AsyncProcessConfig.loader
      ? ((async (param: ResourceLoaderParams<any>) => {
          const injector = getInjector();
          const correlationSvc = ɵinjectCorrelationIdServiceIn(injector);
          const operationId = ɵcurrentCorrelationId(correlationSvc) ?? null;
          if (operationId) correlationSvc?.startOperation(operationId);

          // Unwrap the method-trigger nonce so the user loader and identifier logic
          // only ever see plain params (no-op for source / params-fn / byId modes).
          const rawParams = unwrapMethodParams(param.params);
          const loaderParam = { ...param, params: rawParams };
          setLoaderException(undefined, getIdentifierFromParams(rawParams));
          const noteException = exceptionReplay.attempt();

          try {
            const step = await executeGeneratorCompatibleFactoryAsync({
              factory: AsyncProcessConfig.loader as unknown as (
                param: ResourceLoaderParams<any>,
              ) => Promise<any>,
              thisArg: undefined,
              getInjector,
              args: [loaderParam],
              invalidYieldErrorMessage:
                ASYNC_PROCESS_INVALID_YIELD_ERROR_MESSAGE,
              appStartNotSupportedErrorMessage:
                ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
              // A superseded run stops at its craftSleep (a debounce runs
              // once); the work it awaits still completes.
              sleepSignal: param.abortSignal,
            });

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
              return undefined;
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
              return undefined;
            }

            let validatedResult = result;
            if (configuredSchemas.loader) {
              const parsed = await schemaValidation.loader.parseAsync<any>(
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
                return undefined;
              }
              validatedResult = parsed.value;
            }

            const successId = getIdentifierFromParams(rawParams);
            noteException(undefined, successId);
            return validatedResult;
          } catch (error) {
            if (!isCraftException(error)) {
              ɵinjectTakeAppSnapshotIn(injector)?.();
            }
            throw error;
          } finally {
            if (operationId) correlationSvc?.endOperation(operationId);
          }
        }) as unknown as typeof AsyncProcessConfig.loader)
      : undefined;

  const wrappedStream =
    'stream' in AsyncProcessConfig && AsyncProcessConfig.stream
      ? (((...args: unknown[]) => {
          const result = executeGeneratorCompatibleFactory({
            factory: AsyncProcessConfig.stream as (
              ...args: unknown[]
            ) => unknown,
            thisArg: undefined,
            getInjector,
            args,
            invalidYieldErrorMessage: ASYNC_PROCESS_INVALID_YIELD_ERROR_MESSAGE,
            multipleAppStartErrorMessage: ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
            onAppStartNotSupportedErrorMessage:
              ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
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
        }) as typeof AsyncProcessConfig.stream)
      : undefined;

  const resourceParamsSrc = isConnectedToSource
    ? (wrappedSourceParams as typeof AsyncProcessConfig.method)
    : hasParamsFn
      ? wrappedParamsFn
      : AsyncProcessResourceParamsFnSignal;

  // Method-based, non-grouped: feed the resource a nonce-tagged request so every
  // explicit call re-runs the loader (even for identical / `undefined` params),
  // while `resourceParamsSrc` stays the raw signal for all public consumers.
  const usesMethodParamsSignal =
    !isConnectedToSource && !hasParamsFn && hasMethodTrigger;
  const methodTaggedParams = computed(() => {
    const seq = methodTriggerSeq();
    if (seq === 0) return undefined; // idle until the first call
    return wrapMethodParams(AsyncProcessResourceParamsFnSignal(), seq);
  });

  const asyncProcessResourceOptions = {
    ...AsyncProcessConfig,
    params: usesMethodParamsSignal
      ? (methodTaggedParams as unknown as typeof resourceParamsSrc)
      : resourceParamsSrc,
    equal: usesMethodParamsSignal
      ? methodParamsWrapperEqual(
          (AsyncProcessConfig as { equal?: (a: any, b: any) => boolean }).equal,
        )
      : (AsyncProcessConfig as { equal?: (a: any, b: any) => boolean }).equal,
    ɵparamsAreEvents: hasMethodTrigger || isConnectedToSource,
    loader: wrappedLoader,
    attempts,
    stream: wrappedStream,
  } as CraftResourceOptions<any, any>;

  const resourceTarget = isUsingIdentifier
    ? resourceById<
        AsyncProcesstate,
        AsyncProcessParams,
        GroupIdentifier & string,
        string,
        unknown,
        unknown
      >({
        ...AsyncProcessConfig,
        params: resourceParamsSrc,
        ɵparamsAreEvents: hasMethodTrigger || isConnectedToSource,
        loader: wrappedLoader,
        attempts,
        stream: wrappedStream,
        identifier: AsyncProcessConfig.identifier,
      } as any)
    : AsyncProcessConfig.preservePreviousValue?.()
      ? preservedResource<AsyncProcesstate, AsyncProcessParams>(
          asyncProcessResourceOptions,
        )
      : craftResource<AsyncProcesstate, AsyncProcessParams>(
          asyncProcessResourceOptions,
        );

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
            'asyncProcess',
            resourceTarget as any,
          )
        : ɵcreatePrimitiveResourceRuntimeContext(
            'asyncProcess',
            resourceTarget as any,
            exceptionReplay,
          ),
      name,
      attempts.events,
    ),
  );

  // Capture the raw resource status before `Object.assign` overrides
  // `resourceTarget.status` with the craft computed (avoids a computation cycle).
  const rawResourceStatus = (
    resourceTarget as CraftResourceRef<AsyncProcesstate, AsyncProcessParams>
  ).status;
  const publicExceptions = hasConfiguredSchema
    ? computed(() => ({ ...exceptions(), parse: schemaParse() }))
    : exceptions;

  const asyncOutput = Object.assign(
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
            AsyncProcesstate,
            AsyncProcessParams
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
                  AsyncProcesstate,
                  AsyncProcessParams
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
              attachCraftSettledValue(name, result, 'asyncProcess');
              return result;
            })();
          },
          selectOrCreate: (id: GroupIdentifier) => {
            const selected = (
              resourceTarget as ResourceByIdRef<
                GroupIdentifier & string,
                AsyncProcesstate,
                AsyncProcessParams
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
            attachCraftSettledValue(name, result, 'asyncProcess');
            return result;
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
      ...(hasParamsFn
        ? { resourceParamsSrc }
        : {
            method: isSignal(AsyncProcessConfig.method)
              ? undefined
              : (arg: AsyncProcessArgsParams) => {
                  if (methodStream) {
                    let paramsResult = arg as unknown as AsyncProcessParams;
                    if (configuredSchemas.params) {
                      const parsed =
                        schemaValidation.params.parseSync<AsyncProcessParams>(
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
                        return yieldableInvocation<
                          MethodYielded,
                          AsyncProcessParams
                        >(parsed.exception as AsyncProcessParams);
                      }
                      paramsResult = parsed.value;
                    }
                    methodParamsException.set(undefined);
                    craftBatch(() => {
                      methodTriggerSeq.update((n) => n + 1);
                      AsyncProcessResourceParamsFnSignal.set(paramsResult);
                    });
                    if (isUsingIdentifier) {
                      const id = AsyncProcessConfig.identifier?.(
                        paramsResult as NonNullable<
                          StripCraftException<AsyncProcessParams>
                        >,
                      );
                      (
                        resourceTarget as ResourceByIdRef<
                          GroupIdentifier & string,
                          AsyncProcesstate,
                          AsyncProcessParams
                        >
                      ).addById(id as GroupIdentifier & string);
                    }
                    return yieldableInvocation<
                      MethodYielded,
                      AsyncProcessParams
                    >(paramsResult);
                  }
                  let methodArg: unknown = arg;
                  if (configuredSchemas.method) {
                    const parsedMethod =
                      schemaValidation.method.parseSync<unknown>(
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
                      return yieldableInvocation<
                        MethodYielded,
                        AsyncProcessParams
                      >(parsedMethod.exception as AsyncProcessParams);
                    }
                    methodArg = parsedMethod.value;
                  }
                  const result = ɵoutsideBehaviorProof(() =>
                    ɵexecuteReturningShortCircuit({
                      factory: (
                        AsyncProcessConfig as {
                          method: (
                            args: AsyncProcessArgsParams,
                          ) => AsyncProcessParams;
                        }
                      ).method,
                      thisArg: undefined,
                      getInjector,
                      args: [methodArg as AsyncProcessArgsParams],
                      invalidYieldErrorMessage:
                        ASYNC_PROCESS_INVALID_YIELD_ERROR_MESSAGE,
                      multipleAppStartErrorMessage:
                        ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
                      onAppStartNotSupportedErrorMessage:
                        ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
                    }),
                  );
                  if (isCraftException(result)) {
                    methodParamsException.set(
                      enrichResourceException(result, { scope: 'params' }),
                    );
                    return yieldableInvocation<
                      MethodYielded,
                      AsyncProcessParams
                    >(result as AsyncProcessParams);
                  }

                  let paramsResult = result as AsyncProcessParams;
                  if (configuredSchemas.params) {
                    const parsedParams =
                      schemaValidation.params.parseSync<AsyncProcessParams>(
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
                      return yieldableInvocation<
                        MethodYielded,
                        AsyncProcessParams
                      >(parsedParams.exception as AsyncProcessParams);
                    }
                    paramsResult = parsedParams.value;
                  }

                  if (methodParamsException()) {
                    methodParamsException.set(undefined);
                  }

                  if (isUsingIdentifier) {
                    const id = AsyncProcessConfig.identifier?.(arg as any);
                    (
                      resourceTarget as ResourceByIdRef<
                        GroupIdentifier & string,
                        AsyncProcesstate,
                        AsyncProcessParams
                      >
                    ).addById(id as GroupIdentifier & string);
                  }
                  // These two signals form one method request. Publish them as
                  // one batch so the resource watch cannot start the loader
                  // once for the nonce and once again for the params.
                  craftBatch(() => {
                    methodTriggerSeq.update((n) => n + 1);
                    AsyncProcessResourceParamsFnSignal.set(paramsResult);
                  });
                  return yieldableInvocation<MethodYielded, AsyncProcessParams>(
                    paramsResult,
                  );
                },
          }),
    },
  ) as unknown as AsyncProcessOutput<
    AsyncProcesstate,
    AsyncProcessParams,
    AsyncProcessArgsParams,
    SourceParams,
    GroupIdentifier,
    {},
    Exceptions,
    {},
    false,
    MethodYielded
  >;

  if (!isUsingIdentifier) {
    attachCraftSettledValue(name, asyncOutput as object, 'asyncProcess');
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
        let paramsResult = value as unknown as AsyncProcessParams;
        if (configuredSchemas.params) {
          const parsed = schemaValidation.params.parseSync<AsyncProcessParams>(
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
        craftBatch(() => {
          methodTriggerSeq.update((n) => n + 1);
          AsyncProcessResourceParamsFnSignal.set(paramsResult);
        });
        if (isUsingIdentifier) {
          const id = AsyncProcessConfig.identifier?.(
            paramsResult as NonNullable<
              StripCraftException<AsyncProcessParams>
            >,
          );
          (
            resourceTarget as ResourceByIdRef<
              GroupIdentifier & string,
              AsyncProcesstate,
              AsyncProcessParams
            >
          ).addById(id as GroupIdentifier & string);
        }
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

  const publicAsyncContext = createYieldableReactiveFacade(asyncOutput, {
    name,
    primitive: 'asyncProcess',
    path: name,
  }) as any;

  const insertionSettledState = isUsingIdentifier
    ? createYieldableSettledValue(
        computed(() => {
          const params = craftUse(
            publicAsyncContext.resourceParamsSrc(),
          ) as any;
          if (params == null) throw new CraftNotSettled(name, 'idle');
          const id = AsyncProcessConfig.identifier?.(params);
          if (id == null) throw new CraftNotSettled(name, 'idle');
          const selected = publicAsyncContext.select(id);
          if (!selected) throw new CraftNotSettled(name, 'idle');
          return craftUse(selected.settledValue());
        }),
        {
          primitive: 'asyncProcess',
          insertion: 'settledState',
          path: `${name}.settledState`,
        },
      )
    : createYieldableSettledValue(
        computed(() => craftUse(publicAsyncContext.settledValue())),
        {
          primitive: 'asyncProcess',
          insertion: 'settledState',
          path: `${name}.settledState`,
        },
      );

  // The insertion context type (shared with `query`) promises `reload` and
  // `cancelLoading`. Captured before the insertions are merged onto the
  // resource: an insertion that publishes its own `reload` or `cancelLoading`
  // must not shadow the real one for the insertions after it.
  const resourceReloadFn = (
    resourceTarget as { reload?: () => boolean }
  ).reload?.bind(resourceTarget);
  const rawResourceReload = (): boolean => resourceReloadFn?.() ?? false;
  const resourceCancelLoadingFn = (
    resourceTarget as { cancelLoading?: () => boolean }
  ).cancelLoading?.bind(resourceTarget);
  const rawResourceCancelLoading = (id?: GroupIdentifier): boolean => {
    if (isUsingIdentifier) {
      if (id == null) return false;
      const selected = (
        resourceTarget as ResourceByIdRef<
          GroupIdentifier & string,
          AsyncProcesstate,
          AsyncProcessParams
        >
      )()[id as GroupIdentifier & string];
      return selected?.cancelLoading() ?? false;
    }
    return resourceCancelLoadingFn?.() ?? false;
  };

  const asyncProcessMethodRuntimeContext = {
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
      NoInfer<StripCraftException<AsyncProcesstate>>,
      NoInfer<StripCraftException<AsyncProcessParams>>,
      AsyncProcessExceptionConstraints,
      {},
      {}
    >[]
  )?.reduce(
    (acc, insert) => {
      const insertionInjector = ɵcreateInsertionInjector(
        getInjector(),
        (method) =>
          ɵprovidePrimitiveMethodRuntimeContext(
            'asyncProcess',
            asyncProcessMethodRuntimeContext,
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
                        primitive: 'asyncProcess',
                        path: `${name}.resourceById`,
                      },
                    ),
                  }
                : { resource: publicAsyncContext }),
              resourceParamsSrc: createYieldableReactiveFacade(
                resourceParamsSrc,
                {
                  name: 'resourceParamsSrc',
                  primitive: 'asyncProcess',
                  path: `${name}.resourceParamsSrc`,
                },
              ),
              hasException: publicAsyncContext.hasException,
              exceptions: publicAsyncContext.exceptions,
              insertions: acc as {},
              state: createYieldableReactiveFacade(resourceTarget.state, {
                name: 'state',
                primitive: 'asyncProcess',
                path: `${name}.state`,
              }),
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
              __primitiveKind: 'asyncProcess',
              __hasParams: hasParamsFn,
            } as any,
          ],
          insertionInjector,
          {
            owner: `asyncProcess("${name}")`,
            invalidYieldErrorMessage: ASYNC_PROCESS_INVALID_YIELD_ERROR_MESSAGE,
            multipleAppStartErrorMessage: ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
            onAppStartNotSupportedErrorMessage:
              ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
          },
          getInjector(),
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
                invalidYieldErrorMessage:
                  ASYNC_PROCESS_INVALID_YIELD_ERROR_MESSAGE,
                multipleAppStartErrorMessage:
                  ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
                onAppStartNotSupportedErrorMessage:
                  ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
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
                  'asyncProcess',
                  asyncProcessMethodRuntimeContext,
                  value as (...args: never[]) => unknown,
                ),
              ],
            );
            const wrappedFn = runInCraftContext(methodInjector, () =>
              injectFnWrapper()(value as (...args: unknown[]) => unknown),
            );
            const exposedMethod = createYieldableInsertionMethod(wrappedFn, {
              injector: methodInjector,
              invalidYieldErrorMessage:
                ASYNC_PROCESS_INVALID_YIELD_ERROR_MESSAGE,
              multipleAppStartErrorMessage:
                ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
              onAppStartNotSupportedErrorMessage:
                ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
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
                    invalidYieldErrorMessage:
                      ASYNC_PROCESS_INVALID_YIELD_ERROR_MESSAGE,
                    multipleAppStartErrorMessage:
                      ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
                    onAppStartNotSupportedErrorMessage:
                      ASYNC_PROCESS_APP_START_ERROR_MESSAGE,
                  }).value
                : result;
            });
            wrappedAcc[key] = exposedMethod;
          } else {
            const namedValue = nameInsertedReactiveValue(
              value,
              key,
              'asyncProcess',
              `${name}.${key}`,
            );
            wrappedAcc[key] = createYieldableReactiveFacade(namedValue, {
              name: key,
              primitive: 'asyncProcess',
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

  Object.assign(asyncOutput, insertionsResult);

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

  const destroyRefAsync = injector
    ? injector.get(DestroyRef, null)
    : (() => {
        try {
          return inject(DestroyRef, { optional: true });
        } catch {
          return null;
        }
      })();

  if (snapshotRegistry && destroyRefAsync) {
    snapshotRegistry.registerSnapshotReader(
      'asyncProcess',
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
              params: AsyncProcessResourceParamsFnSignal(),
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
            const resourceState = (asyncOutput as any).state();
            stateSnapshot = {
              params: AsyncProcessResourceParamsFnSignal(),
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
      destroyRefAsync,
    );
  }

  if (!('resource' in asyncOutput)) {
    Object.defineProperty(asyncOutput, 'resource', {
      value: asyncOutput,
      enumerable: false,
      configurable: true,
    });
  }
  const publicAsyncProcess = createYieldableReactiveFacade(asyncOutput, {
    name,
    primitive: 'asyncProcess',
    path: name,
  });
  return (
    hasDeepYieldableInsertion(insertions)
      ? deepYieldable(publicAsyncProcess)
      : publicAsyncProcess
  ) as typeof asyncOutput;
}
