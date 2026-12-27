import type {
  REFUSES_PERSISTED,
  REFUSES_QUERY_CACHE,
  REFUSES_STALE_TIME,
  RefusesPersisted,
  RefusesQueryCache,
  RefusesStaleTime,
} from './reload-policy';
import type { ResourceAttemptEvents } from './resource-attempt-events';
import { Signal, WritableSignal } from './host/craft-compat';
import type { CraftResourceStatus } from './util/craft-resource-status';
import {
  FilterQueryById,
  PatchMutationQuery,
  QueryAndMutationRecordConstraints,
  ReloadQueriesConfig,
  type ResolvedMutationPayload,
} from './util/types/shared.type';
import { ResourceByIdRef } from './resource-by-id';
import { MergeObjects } from './util//types/util.type';
import {
  ResourceByIdLikeMutationRef,
  ResourceLikeMutationRef,
} from './mutation';
import { CraftResourceRef } from './util/craft-resource-ref';
import { QueryParamsExceptions, QueryParamsToState } from './query-params';
import { Prettify } from './util/util.type';
import { InsertMetaInCraftExceptionIfExists } from './craft-exception';
import type {
  YieldableInsertionMethods,
  YieldableInvocation,
  YIELDABLE_METHOD,
} from './yieldable';
import type {
  DeepYieldableReactiveValue,
  RawReactiveProperties,
  YieldableReactiveProperties,
  YieldableReactiveSignal,
  YieldableReactiveValue,
} from './reactive-read';
import type {
  CraftPhaseReadBrand,
  CraftSettledYieldableValue,
} from './craft-settled';
import type { CraftInsertionMarkerRequest } from './craft-primitive-gen';
import { SERVICE_TRACKED_DEPS_REQUEST_MARKER } from './craft-generator-markers';

/** Type-only: travels through InsertionOutputs and composed insertion pipes. */
declare const RELOAD_INSERTION: unique symbol;
export interface ReloadInsertion {
  readonly [RELOAD_INSERTION]: true;
}
export type ReloadInsertionRequest =
  CraftInsertionMarkerRequest<ReloadInsertion>;

// Intersecting insertion outputs merges the keys of this private map. Keep
// mutation activity separate from a query's own (possibly later) refresh.
declare const MUTATION_ACTIVITY: unique symbol;
export type MutationActivityRequest<
  Name extends string,
  Codes extends string,
> = [Name] extends [never]
  ? never
  : string extends Name
    ? never
    : CraftInsertionMarkerRequest<{
        readonly [MUTATION_ACTIVITY]: Readonly<Record<Name, Codes>>;
      }>;
export type MutationOrigins<Outputs> = Outputs extends {
  readonly [MUTATION_ACTIVITY]: infer Names;
}
  ? {
      [Name in keyof Names & string]:
        | { readonly mutation: Name }
        | ([Names[Name]] extends [never]
            ? never
            : { readonly write: Name; readonly failure: Names[Name] });
    }[keyof Names & string]
  : never;
export type MutationLinks<Outputs> = [MutationOrigins<Outputs>] extends [never]
  ? unknown
  : { readonly __craftSettledOrigins__: MutationOrigins<Outputs> };

// Only the insertion context's own reload write carries this phantom yield.
// A method named `reload` or another boolean write (cancelLoading) is not proof.
declare const RELOAD_WRITE: unique symbol;
export interface ReloadWrite<Name extends string> {
  readonly [RELOAD_WRITE]: Name;
}
type PublishedReloadNames<Member> = Member extends (...args: any[]) => any
  ? RawReactiveProperties<Member> extends {
      readonly [YIELDABLE_METHOD]: { readonly yielded?: infer Yields };
    }
    ? 0 extends 1 & Yields
      ? never
      : Extract<Yields, ReloadWrite<string>>[typeof RELOAD_WRITE]
    : never
  : never;

export type ResourceReloadSources<Name extends string, Outputs> = 0 extends 1 &
  Outputs
  ? never
  : string extends Name
    ? // An unnamed context (a pipe) must accept the reload sources of the
      // query that will host it.
      string
    : [unknown] extends [Outputs]
      ? // An insertion that does not know what precedes it (its `Previous` is
        // not inferable) accepts whatever the query it joins reloads.
        string
      : Outputs extends ReloadInsertion
        ? Name
        : Extract<Name, PublishedReloadNames<Outputs[keyof Outputs]>>;

/** What a `preservePreviousValue` option may be. */
export type PreservePreviousValue = (() => boolean) | undefined;

/** Lets a config's `preservePreviousValue` be inferred as written (`() => true`). */
export type PreservePreviousConfig<Preserve extends PreservePreviousValue> = {
  readonly preservePreviousValue?: Preserve;
};

/**
 * A resource that declares `preservePreviousValue` may keep its previous value
 * while it runs again, so that second run shows the old value and needs its
 * own UX decision (`reloading`, `busy` or `noFeedback`). The return of the
 * function is not inspected: TypeScript widens `() => false` to
 * `() => boolean`, so any declaration counts. Drop the option to get the
 * default (the value is dropped, the second run is a plain `loading`).
 */
export type PreservedReload<Preserve> = [Preserve] extends [undefined]
  ? {}
  : ReloadInsertion;

/**
 * The brand of a raw `value` / `status` / `isLoading` read of a resource.
 *
 * `value` reads the resource's **data**. `status` and `isLoading` read its
 * **phase** (`'indicator'`): displayed in a visible property they already show
 * that phase, so they carry the obligation without being data.
 */
export type RawPhaseReads<
  Name extends string,
  Outputs,
  Kind extends 'data' | 'indicator' = 'data',
> = CraftPhaseReadBrand<
  Name,
  ResourceReloadSources<Name, Outputs>,
  Kind extends 'indicator' ? never : Name
>;

/** The phase-exposing members of a resource's `resource` handle, branded like the ref's own. */
export type RawPhaseResource<Value, Name extends string, Outputs> = {
  readonly value: Signal<Value | undefined> & RawPhaseReads<Name, Outputs>;
  readonly status: Signal<CraftResourceStatus> &
    RawPhaseReads<Name, Outputs, 'indicator'>;
  readonly isLoading: Signal<boolean> &
    RawPhaseReads<Name, Outputs, 'indicator'>;
};

/**
 * The sources whose settled read may suspend because the resource has not
 * started: a query whose `params` can resolve to `undefined`, or one that only
 * runs when its method is called. A mutation or an async process is idle until
 * it is triggered, whatever its params.
 */
export type ResourceIdleSources<
  Name extends string,
  Params,
  Kind extends 'query' | 'trigger' = 'query',
  IsMethod = false,
> = Kind extends 'trigger'
  ? Name
  : IsMethod extends true
    ? Name
    : undefined extends Params
      ? Name
      : never;

// Preserve the reload obligation before the mutation's method projection
// strips the private invocation yields.
export type MutationInsertionMethods<
  Name extends string,
  Outputs,
> = YieldableInsertionMethods<Outputs> &
  ([ResourceReloadSources<Name, Outputs>] extends [never]
    ? unknown
    : ReloadInsertion);

export type PublicResourceInsertions<Outputs> = Outputs extends
  | ReloadInsertion
  | { readonly [MUTATION_ACTIVITY]: unknown }
  ? Omit<Outputs, typeof RELOAD_INSERTION | typeof MUTATION_ACTIVITY>
  : Outputs;

/** @internal Marks outputs and factories that belong to one query identifier. */
export const ɵIDENTIFIER_QUERY_INSERTION = Symbol.for(
  'craft.identifier-query-insertion',
);

type IdentifierQueryInsertionFactories = readonly ((
  context: IdentifierQueryInsertionContext<any, any, any>,
) => Generator<unknown, void, unknown>)[];

/**
 * @internal The request an `insertByIdentifierQuery(...)` insertion yields at
 * the query root: it carries the per-identifier factories. Every driver
 * treats it as a dependency-free tracked request (a no-op) and relays it —
 * `craftPipe`, `craftPrivate`, a plain `yield*` delegation — so the query
 * receives it whichever way the insertion is composed, and collects its
 * factories while running its root insertion.
 */
export function ɵidentifierQueryInsertionRequest(
  factories: IdentifierQueryInsertionFactories,
): object {
  return {
    [SERVICE_TRACKED_DEPS_REQUEST_MARKER]: true,
    providedIn: 'global',
    resolve: () => undefined,
    [ɵIDENTIFIER_QUERY_INSERTION]: { factories },
  };
}

/** @internal The factories carried by {@link ɵidentifierQueryInsertionRequest}. */
export function ɵidentifierQueryFactoriesOf(
  yielded: unknown,
): IdentifierQueryInsertionFactories | undefined {
  if (typeof yielded !== 'object' || yielded === null) return undefined;
  if (!(ɵIDENTIFIER_QUERY_INSERTION in yielded)) return undefined;
  return (
    yielded as {
      [ɵIDENTIFIER_QUERY_INSERTION]: {
        factories: IdentifierQueryInsertionFactories;
      };
    }
  )[ɵIDENTIFIER_QUERY_INSERTION].factories;
}

export type IdentifierQueryInsertionOutput<Outputs> = {
  readonly [ɵIDENTIFIER_QUERY_INSERTION]: Outputs;
};

export type GlobalQueryInsertionOutput<Outputs> = Outputs extends {
  readonly [ɵIDENTIFIER_QUERY_INSERTION]: infer PerIdentifierOutputs;
}
  ? Omit<
      Outputs,
      | typeof ɵIDENTIFIER_QUERY_INSERTION
      | typeof RELOAD_INSERTION
      | typeof MUTATION_ACTIVITY
      | keyof PerIdentifierOutputs
    >
  : Omit<
      Outputs,
      | typeof ɵIDENTIFIER_QUERY_INSERTION
      | typeof RELOAD_INSERTION
      | typeof MUTATION_ACTIVITY
    >;

export type PerIdentifierQueryInsertionOutput<Outputs> = Outputs extends {
  readonly [ɵIDENTIFIER_QUERY_INSERTION]: infer PerIdentifierOutputs;
}
  ? PerIdentifierOutputs
  : {};

export type IdentifierQueryInsertionContext<
  GroupIdentifier extends string = string,
  ResourceState extends object | undefined = any,
  ResourceParams = any,
> = {
  /** Identifier used to select this resource. */
  id: GroupIdentifier;
  /** Current params signal for this resource instance. */
  params: Signal<ResourceParams | undefined>;
  /** Resource ref belonging only to this identifier. */
  resource: CraftResourceRef<ResourceState, ResourceParams>;
};

/**
 * A query insertion whose outputs belong to each selected resource. At the
 * query root it only yields its per-identifier factories (see
 * {@link ɵidentifierQueryInsertionRequest}), typed as the identifier marker
 * (see {@link IdentifierQueryInsertionOutput}); the query runs them once per
 * selected resource. Because that request is relayed like any dependency, the
 * insertion composes freely: passed directly, delegated with `yield*`, or
 * inside `craftPipe` / `insertQueryPipe`. The `ɵIDENTIFIER_QUERY_INSERTION`
 * property only feeds type inference.
 */
export type IdentifierQueryInsertionFactory<
  GroupIdentifier extends string,
  ResourceState extends object | undefined,
  ResourceParams,
  Outputs,
> = ((
  context: InsertionByIdParams<any, any, any, any, any, any>,
) => Generator<
  CraftInsertionMarkerRequest<IdentifierQueryInsertionOutput<Outputs>>,
  void,
  unknown
>) & {
  readonly [ɵIDENTIFIER_QUERY_INSERTION]: {
    readonly factories: readonly ((
      context: IdentifierQueryInsertionContext<
        GroupIdentifier,
        ResourceState,
        ResourceParams
      >,
    ) => Generator<unknown, void, unknown>)[];
  };
};

export type QueryParamsNavigationOptions =
  import('./query-params').QueryParamsNavigationOptions;

export type MutationResourceRefHelper<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
> = ResourceLikeMutationRef<
  QueryAndMutationRecord['mutation']['state'],
  QueryAndMutationRecord['mutation']['params'],
  QueryAndMutationRecord['mutation']['isMethod'],
  QueryAndMutationRecord['mutation']['args'],
  QueryAndMutationRecord['mutation']['sourceParams'],
  QueryAndMutationRecord['mutation']['insertions'],
  QueryAndMutationRecord['mutation']['exceptions']
>;

export type MutationResourceByIdRefHelper<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
> = ResourceByIdLikeMutationRef<
  QueryAndMutationRecord['mutation']['state'],
  QueryAndMutationRecord['mutation']['params'],
  QueryAndMutationRecord['mutation']['isMethod'],
  QueryAndMutationRecord['mutation']['args'],
  QueryAndMutationRecord['mutation']['sourceParams'],
  QueryAndMutationRecord['mutation']['insertions'],
  QueryAndMutationRecord['mutation']['groupIdentifier'],
  QueryAndMutationRecord['mutation']['exceptions']
>;

type UpdateData<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
> = MergeObjects<
  [
    {
      queryResource: CraftResourceRef<
        QueryAndMutationRecord['query']['state'],
        QueryAndMutationRecord['query']['params']
      >;
      mutationResource: CraftResourceRef<
        NoInfer<QueryAndMutationRecord['mutation']['state']>,
        NoInfer<QueryAndMutationRecord['mutation']['params']>
      >;
      mutationParams: NoInfer<QueryAndMutationRecord['mutation']['params']>;
    },
    QueryAndMutationRecord['query']['isGroupedResource'] extends true
      ? {
          queryIdentifier: QueryAndMutationRecord['query']['groupIdentifier'];
          queryResources: ResourceByIdRef<
            string,
            QueryAndMutationRecord['query']['state'],
            QueryAndMutationRecord['query']['params']
          >;
        }
      : {},
    QueryAndMutationRecord['mutation']['groupIdentifier'] extends
      | string
      | number
      ? {
          mutationIdentifier: QueryAndMutationRecord['mutation']['groupIdentifier'];
          mutationResources: ResourceByIdRef<
            string,
            QueryAndMutationRecord['mutation']['state'],
            QueryAndMutationRecord['mutation']['params']
          >;
        }
      : {},
  ]
>;

export type QueryDeclarativeEffect<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
> = MergeObjects<
  [
    {
      /**
       * Run when the mutation is in loading state.
       */
      optimisticUpdate?: (
        data: UpdateData<QueryAndMutationRecord>,
      ) => QueryAndMutationRecord['query']['state'];
      /**
       * Run with the published result of a successful mutation attempt.
       */
      update?: (
        data: UpdateData<QueryAndMutationRecord> &
          ResolvedMutationPayload<QueryAndMutationRecord>,
      ) => QueryAndMutationRecord['query']['state'];
      reload?: ReloadQueriesConfig<QueryAndMutationRecord>;
      /**
       * Run when the mutation is in loading state.
       * Will patch the query specific state with the mutation data.
       * If the query is loading, it will not patch.
       * If the mutation data is not compatible with the query state, it will not patch.
       * Be careful! If the mutation is already in a loading state, trigger the mutation again will cancelled the previous mutation loader and will patch with the new value.
       */
      optimisticPatch?: PatchMutationQuery<QueryAndMutationRecord>;
      /**
       * Run with the published result of a successful mutation attempt.
       * Will patch the query specific state with the mutation data.
       * If the query is loading, it will not patch.
       * If the mutation data is not compatible with the query state, it will not patch.
       * Be careful! If the mutation is already in a loading state, trigger the mutation again will cancelled the previous mutation loader and will patch with the new value.
       */
      patch?: PatchMutationQuery<
        QueryAndMutationRecord,
        ResolvedMutationPayload<QueryAndMutationRecord>
      >;
    },
    QueryAndMutationRecord['mutation']['isGroupedResource'] extends true
      ? {
          filter: FilterQueryById<QueryAndMutationRecord>;
        }
      : QueryAndMutationRecord['query']['isGroupedResource'] extends true
        ? {
            filter: FilterQueryById<QueryAndMutationRecord>;
          }
        : {},
  ]
>;

export type ResourceExceptionConstraints = {
  params: unknown;
  loader: unknown;
};

/**
 * A mutation exposed to insertion factories.
 *
 * The authored contract is an invocation consumed with `yield*`. The
 * synchronous mutation itself remains internal to the primitive runtime; the
 * returned invocation is what insertion methods expose to callers.
 */
export type YieldableInsertionWrite<Args extends unknown[], Result> = {
  (...args: Args): YieldableInvocation<never, Result>;
};

/**
 * What a resource context says about the insertions it refuses. It is a
 * parameter of the context, never an intersection with it: TypeScript infers
 * the exception codes of a generic insertion by matching the context alias, and
 * an intersection has none, so the codes would silently widen to `unknown`.
 * A context without a brand must be assignable to a branded one and back, which
 * only `any` allows: `unknown` breaks the insertions shared between primitives.
 */
type BrandOf<ContextBrand, Key extends symbol> = Key extends keyof ContextBrand
  ? ContextBrand[Key]
  : any;

export type InsertionParams<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  PreviousInsertionsOutputs,
  PrimitiveName extends string = string,
  Idle extends string = PrimitiveName,
  ContextBrand = unknown,
> = {
  readonly [REFUSES_STALE_TIME]?: BrandOf<
    ContextBrand,
    typeof REFUSES_STALE_TIME
  >;
  readonly [REFUSES_QUERY_CACHE]?: BrandOf<
    ContextBrand,
    typeof REFUSES_QUERY_CACHE
  >;
  readonly [REFUSES_PERSISTED]?: BrandOf<
    ContextBrand,
    typeof REFUSES_PERSISTED
  >;
  readonly events$: ResourceAttemptEvents<ResourceState, ResourceParams>;
  test: ResourceState;
  state: YieldableReactiveValue<ResourceState, 'state'>;
  settledState: CraftSettledYieldableValue<
    NonNullable<ResourceState>,
    PrimitiveName,
    Exceptions['params'] | Exceptions['loader'],
    ResourceReloadSources<PrimitiveName, PreviousInsertionsOutputs>,
    Idle,
    string extends PrimitiveName
      ? never
      : MutationOrigins<PreviousInsertionsOutputs>
  >;
  set: YieldableInsertionWrite<[newState: ResourceState], ResourceState>;
  update: YieldableInsertionWrite<
    [updateFn: (currentState: ResourceState) => ResourceState],
    ResourceState
  >;
  patch: YieldableInsertionWrite<
    [patchFn: (currentState: ResourceState) => Partial<ResourceState>],
    ResourceState
  >;
  /**
   * Re-runs the loader with the params in force. Resolves to `false` when
   * there is nothing to reload (no request yet, or the resource is destroyed).
   *
   * Private to insertions on purpose: the primitive does not expose `reload`
   * publicly. An insertion that wants a public reload publishes it itself,
   * `yield* craftMethod('refresh', () => reload())`. The delegated write
   * also tells the settled reader that this resource can be reloaded.
   */
  reload: () => YieldableInvocation<ReloadWrite<PrimitiveName>, boolean>;
  /** Cancels this query's active load without starting another one. */
  cancelLoading: YieldableInsertionWrite<[], boolean>;
  insertions: keyof PublicResourceInsertions<PreviousInsertionsOutputs> extends
    | string
    | symbol
    ? YieldableInsertionMethods<
        PublicResourceInsertions<PreviousInsertionsOutputs>
      >
    : never;
  resource: Omit<
    YieldableReactiveProperties<
      Omit<
        CraftResourceRef<
          ResourceState,
          ResourceParams,
          PrimitiveName,
          Exceptions['params'] | Exceptions['loader']
        >,
        'settledValue'
      >
    >,
    'settledValue'
  > & {
    readonly settledValue: CraftSettledYieldableValue<
      NonNullable<ResourceState>,
      PrimitiveName,
      Exceptions['params'] | Exceptions['loader'],
      ResourceReloadSources<PrimitiveName, PreviousInsertionsOutputs>,
      Idle,
      string extends PrimitiveName
        ? never
        : MutationOrigins<PreviousInsertionsOutputs>
    >;
  };
  resourceParamsSrc: YieldableReactiveSignal<
    WritableSignal<ResourceParams | undefined>,
    'resourceParamsSrc'
  >;
  hasException: YieldableReactiveValue<boolean, 'hasException'>;
  exceptions: DeepYieldableReactiveValue<
    {
      list: (
        | InsertMetaInCraftExceptionIfExists<
            Exceptions['params'],
            'params',
            unknown
          >
        | InsertMetaInCraftExceptionIfExists<
            Exceptions['loader'],
            'loader',
            unknown
          >
      )[];
      params?: InsertMetaInCraftExceptionIfExists<
        Exceptions['params'],
        'params',
        unknown
      >;
      loader?: InsertMetaInCraftExceptionIfExists<
        Exceptions['loader'],
        'loader',
        unknown
      >;
    },
    'exceptions'
  >;
  // 👇 Keeps optional insertion dependencies from widening the query contract.
  resourceById: never;
  identifier: never;
};

export type InsertionsFactory<
  ResourceState extends object | undefined,
  ResourceParams,
  InsertsOutputs,
  Exceptions extends ResourceExceptionConstraints,
  PreviousInsertionsOutputs = {},
  Yielded = never,
  PrimitiveName extends string = string,
> = (
  context: InsertionParams<
    ResourceState,
    ResourceParams,
    Exceptions,
    PreviousInsertionsOutputs,
    PrimitiveName
  >,
) => Generator<Yielded, void, unknown>;

export type InsertionByIdParams<
  GroupIdentifier extends string,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  PreviousInsertionsOutputs,
  PrimitiveName extends string = string,
  Idle extends string = PrimitiveName,
  ContextBrand = unknown,
> = {
  readonly [REFUSES_STALE_TIME]?: BrandOf<
    ContextBrand,
    typeof REFUSES_STALE_TIME
  >;
  readonly [REFUSES_QUERY_CACHE]?: BrandOf<
    ContextBrand,
    typeof REFUSES_QUERY_CACHE
  >;
  readonly [REFUSES_PERSISTED]?: BrandOf<
    ContextBrand,
    typeof REFUSES_PERSISTED
  >;
  readonly events$: ResourceAttemptEvents<ResourceState, ResourceParams>;
  state: YieldableReactiveValue<ResourceState, 'state'>;
  settledState: CraftSettledYieldableValue<
    NonNullable<ResourceState>,
    PrimitiveName,
    Exceptions['params'] | Exceptions['loader'],
    ResourceReloadSources<PrimitiveName, PreviousInsertionsOutputs>,
    Idle,
    string extends PrimitiveName
      ? never
      : MutationOrigins<PreviousInsertionsOutputs>
  >;
  set: YieldableInsertionWrite<[newState: ResourceState], ResourceState>;
  update: YieldableInsertionWrite<
    [updateFn: (currentState: ResourceState) => ResourceState],
    ResourceState
  >;
  patch: YieldableInsertionWrite<
    [patchFn: (currentState: ResourceState) => Partial<ResourceState>],
    ResourceState
  >;
  insertions: keyof PublicResourceInsertions<PreviousInsertionsOutputs> extends
    | string
    | symbol
    ? YieldableInsertionMethods<
        PublicResourceInsertions<PreviousInsertionsOutputs>
      >
    : never;
  resourceById: YieldableReactiveSignal<
    ResourceByIdRef<GroupIdentifier, ResourceState, ResourceParams>,
    'resourceById'
  >;
  resource: never;
  resourceParamsSrc: YieldableReactiveSignal<
    WritableSignal<ResourceParams | undefined>,
    'resourceParamsSrc'
  >;
  hasException: YieldableReactiveValue<boolean, 'hasException'>;
  exceptions: DeepYieldableReactiveValue<
    {
      list: (
        | InsertMetaInCraftExceptionIfExists<
            Exceptions['params'],
            'params',
            unknown
          >
        | InsertMetaInCraftExceptionIfExists<
            Exceptions['loader'],
            'loader',
            GroupIdentifier
          >
      )[];
      params?: InsertMetaInCraftExceptionIfExists<
        Exceptions['params'],
        'params',
        unknown
      >;
      loader: Partial<
        Record<
          GroupIdentifier,
          InsertMetaInCraftExceptionIfExists<
            Exceptions['loader'],
            'loader',
            GroupIdentifier
          >
        >
      >;
    },
    'exceptions'
  >;
  identifier: (params: NonNullable<ResourceParams>) => GroupIdentifier;
  /** Cancels the active load for one identifier, without starting another one. */
  cancelLoading: (id: GroupIdentifier) => YieldableInvocation<never, boolean>;
};

export type InsertionStateFactoryContext<StateType, PreviousInsertionsOutputs> =
  {
    state: YieldableReactiveValue<StateType, 'state'>;
    set: YieldableInsertionWrite<[newState: StateType], StateType>;
    update: YieldableInsertionWrite<
      [updateFn: (currentState: StateType) => StateType],
      StateType
    >;
    patch: YieldableInsertionWrite<
      [patchFn: (currentState: StateType) => Partial<StateType>],
      StateType
    >;
    insertions: keyof PreviousInsertionsOutputs extends string | symbol
      ? YieldableInsertionMethods<PreviousInsertionsOutputs>
      : never;
    // In the object, not intersected: an intersection makes TypeScript refuse
    // an insertion typed ahead for `T | undefined`.
    readonly [REFUSES_STALE_TIME]?: RefusesStaleTime[typeof REFUSES_STALE_TIME];
    readonly [REFUSES_QUERY_CACHE]?: RefusesQueryCache[typeof REFUSES_QUERY_CACHE];
  };

export type QueryParamsMethods<QueryParamsState> = {
  patch: {
    (
      patchFn: (currentParams: QueryParamsState) => Partial<QueryParamsState>,
      options?: QueryParamsNavigationOptions,
    ): YieldableInvocation<never, QueryParamsState>;
    (
      params: Partial<QueryParamsState>,
      options?: QueryParamsNavigationOptions,
    ): YieldableInvocation<never, QueryParamsState>;
  };
  reset: {
    (options?: QueryParamsNavigationOptions): YieldableInvocation<never, void>;
  };
  set: {
    (
      params: QueryParamsState,
      options?: QueryParamsNavigationOptions,
    ): YieldableInvocation<never, QueryParamsState>;
  };
  update: {
    (
      updateFn: (currentParams: QueryParamsState) => QueryParamsState,
      options?: QueryParamsNavigationOptions,
    ): YieldableInvocation<never, QueryParamsState>;
  };
};

export type InsertionQueryParamsFactoryContext<
  QueryParamsType,
  PreviousInsertionsOutputs,
  //! do not get the QueryParamsState directly from the queryParams utility (it's broke the inference),
  QueryParamsState = Prettify<QueryParamsToState<QueryParamsType>>,
> = QueryParamsMethods<QueryParamsState> & {
  state: YieldableReactiveValue<QueryParamsState, 'state'>;
  config: QueryParamsType;
  hasException: YieldableReactiveValue<boolean, 'hasException'>;
  exceptions: YieldableReactiveValue<
    QueryParamsExceptions<QueryParamsType>,
    'exceptions'
  >;
  insertions: keyof PreviousInsertionsOutputs extends string | symbol
    ? YieldableInsertionMethods<PreviousInsertionsOutputs>
    : never;
};

export type InsertionsByIdFactory<
  ResourceState extends object | undefined,
  ResourceParams,
  GroupIdentifier extends string,
  Exceptions extends ResourceExceptionConstraints,
  InsertionsOutputs,
  PreviousInsertionsOutputs = {},
  Yielded = never,
  PrimitiveName extends string = string,
> = (
  context: InsertionByIdParams<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    PreviousInsertionsOutputs,
    PrimitiveName
  >,
) => Generator<Yielded, void, unknown>;

export type InsertionResourceFactoryContext<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  PreviousInsertionsOutputs,
  PrimitiveName extends string = string,
  Idle extends string = string extends PrimitiveName
    ? string
    : ResourceIdleSources<PrimitiveName, ResourceParams>,
  ContextBrand = unknown,
> = [unknown] extends [GroupIdentifier]
  ? InsertionParams<
      ResourceState,
      ResourceParams,
      Exceptions,
      PreviousInsertionsOutputs,
      PrimitiveName,
      Idle,
      ContextBrand
    >
  : InsertionByIdParams<
      GroupIdentifier & string,
      ResourceState,
      ResourceParams,
      Exceptions,
      PreviousInsertionsOutputs,
      PrimitiveName,
      PrimitiveName,
      ContextBrand
    >;
export type InsertionsResourcesFactory<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  InsertionsOutputs,
  PreviousInsertionsOutputs = {},
  Yielded = never,
  PrimitiveName extends string = string,
  Idle extends string = string extends PrimitiveName
    ? string
    : ResourceIdleSources<PrimitiveName, ResourceParams>,
  ContextBrand = unknown,
> = (
  context: InsertionResourceFactoryContext<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    PreviousInsertionsOutputs,
    PrimitiveName,
    Idle,
    ContextBrand
  >,
) => Generator<Yielded, void, unknown>;

/** An insertion attached directly to a `query`: `insertPersisted` is refused. */
export type QueryInsertionsFactory<
  GroupIdentifier,
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  InsertionsOutputs,
  PreviousInsertionsOutputs = {},
  Yielded = never,
  PrimitiveName extends string = string,
  Idle extends string = string extends PrimitiveName
    ? string
    : ResourceIdleSources<PrimitiveName, ResourceParams>,
> = InsertionsResourcesFactory<
  GroupIdentifier,
  ResourceState,
  ResourceParams,
  Exceptions,
  InsertionsOutputs,
  PreviousInsertionsOutputs,
  Yielded,
  PrimitiveName,
  Idle,
  RefusesPersisted
>;

export type InsertionsStateFactory<
  State,
  InsertionsOutputs,
  PreviousInsertionsOutputs = {},
  Yielded = never,
> = (
  context: InsertionStateFactoryContext<State, PreviousInsertionsOutputs>,
) => Generator<Yielded, void, unknown>;

export type InsertionsQueryParamsFactory<
  QueryParamsType,
  InsertionsOutputs,
  PreviousInsertionsOutputs = {},
  Yielded = never,
> = (
  context: InsertionQueryParamsFactoryContext<
    QueryParamsType,
    PreviousInsertionsOutputs
  >,
) => Generator<Yielded, void, unknown>;

export type DefaultInsertionByIdParams = InsertionByIdParams<
  string,
  {},
  unknown,
  ResourceExceptionConstraints,
  {}
>;

export type DefaultInsertionParams = InsertionParams<
  {},
  unknown,
  ResourceExceptionConstraints,
  unknown
>;
