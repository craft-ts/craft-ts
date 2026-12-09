import type { ResourceAttemptEvents } from './resource-attempt-events';
import { Signal, WritableSignal } from './host/craft-compat';
import { CraftResourceStatus } from './util/craft-resource-status';
import {
  CustomReloadOnSpecificMutationStatus,
  FilterQueryById,
  PatchQueryFn,
  PatchMutationQuery,
  QueryAndMutationRecordConstraints,
  ReloadQueriesConfig,
} from './util/types/shared.type';
import { ResourceByIdRef } from './resource-by-id';
import {
  getNestedStateValue,
  createNestedStateUpdate,
} from './util/update-state.util';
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
} from './yieldable';
import type {
  DeepYieldableReactiveValue,
  YieldableReactiveProperties,
  YieldableReactiveSignal,
  YieldableReactiveValue,
} from './reactive-read';
import type { CraftSettledYieldableValue } from './craft-settled';
import type { CraftInsertionMarkerRequest } from './craft-primitive-gen';
import { SERVICE_TRACKED_DEPS_REQUEST_MARKER } from './craft-generator-markers';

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
      typeof ɵIDENTIFIER_QUERY_INSERTION | keyof PerIdentifierOutputs
    >
  : Omit<Outputs, typeof ɵIDENTIFIER_QUERY_INSERTION>;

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

export interface QueryParamsNavigationOptions {
  queryParamsHandling?: 'merge' | 'preserve' | '';
  onSameUrlNavigation?: 'reload' | 'ignore';
  replaceUrl?: boolean;
  skipLocationChange?: boolean;
}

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
      mutationParams: NonNullable<
        NoInfer<QueryAndMutationRecord['mutation']['params']>
      >;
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
       * Run when the mutation is in loaded state.
       */
      update?: (
        data: UpdateData<QueryAndMutationRecord>,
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
       * Run when the mutation is in loaded state.
       * Will patch the query specific state with the mutation data.
       * If the query is loading, it will not patch.
       * If the mutation data is not compatible with the query state, it will not patch.
       * Be careful! If the mutation is already in a loading state, trigger the mutation again will cancelled the previous mutation loader and will patch with the new value.
       */
      patch?: PatchMutationQuery<QueryAndMutationRecord>;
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

export function triggerQueryReloadFromMutationChange<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
>({
  reload,
  mutationStatus,
  queryResource,
  mutationResource,
  mutationParamsSrc,
  queryIdentifier,
  queryResources,
  mutationIdentifier,
  mutationResources,
}: {
  reload: ReloadQueriesConfig<QueryAndMutationRecord>;
  mutationStatus: string;
  queryResource: CraftResourceRef<
    QueryAndMutationRecord['query']['state'],
    QueryAndMutationRecord['query']['params']
  >;
  queryResources:
    | ResourceByIdRef<
        string,
        QueryAndMutationRecord['query']['state'],
        QueryAndMutationRecord['query']['params']
      >
    | undefined;
  mutationResource: CraftResourceRef<any, any>;
  mutationParamsSrc: Signal<
    QueryAndMutationRecord['mutation']['params'] | undefined
  >;
  queryIdentifier: QueryAndMutationRecord['query']['groupIdentifier'];
  mutationIdentifier: QueryAndMutationRecord['mutation']['groupIdentifier'];
  mutationResources: ResourceByIdRef<string, any, unknown> | undefined;
}) {
  const statusMappings = {
    onMutationException: 'exception',
    onMutationResolved: 'resolved',
    onMutationLoading: 'loading',
  };

  Object.entries(reload).forEach(([reloadType, reloadConfig]) => {
    const expectedStatus =
      statusMappings[reloadType as keyof typeof statusMappings];

    if (expectedStatus && mutationStatus === expectedStatus) {
      if (typeof reloadConfig === 'function') {
        if (
          reloadConfig({
            queryResource,
            mutationResource,
            //@ts-expect-error the mutationParamsSrc depends if fromResourceById is used, this typing part can be improved
            mutationParams: mutationParamsSrc(mutationResource),
            queryIdentifier,
            mutationIdentifier,
            mutationResources,
            queryResources,
          })
        ) {
          queryResource.reload();
        }
      } else if (reloadConfig) {
        queryResource.reload();
      }
    }
  });
}

export function triggerQueryReloadOnMutationStatusChange<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
>({
  mutationStatus,
  queryResourceTarget,
  mutationEffectOptions,
  mutationResource,
  mutationParamsSrc,
  reloadCConfig,
  mutationIdentifier,
  mutationResources,
}: {
  mutationStatus: string;
  queryResourceTarget:
    | ResourceByIdRef<
        string,
        QueryAndMutationRecord['query']['state'],
        QueryAndMutationRecord['query']['params']
      >
    | CraftResourceRef<
        QueryAndMutationRecord['query']['state'],
        QueryAndMutationRecord['query']['params']
      >;
  mutationEffectOptions: QueryDeclarativeEffect<QueryAndMutationRecord>;
  mutationResource: CraftResourceRef<any, any>;
  mutationParamsSrc: Signal<QueryAndMutationRecord['mutation']['params']>;
  reloadCConfig: {
    onMutationException?:
      | boolean
      | CustomReloadOnSpecificMutationStatus<QueryAndMutationRecord>;
    onMutationResolved?:
      | boolean
      | CustomReloadOnSpecificMutationStatus<QueryAndMutationRecord>;
    onMutationLoading?:
      | boolean
      | CustomReloadOnSpecificMutationStatus<QueryAndMutationRecord>;
  };
  mutationIdentifier:
    | QueryAndMutationRecord['mutation']['groupIdentifier']
    | undefined;
  mutationResources:
    | ResourceByIdRef<
        string,
        QueryAndMutationRecord['mutation']['state'],
        QueryAndMutationRecord['mutation']['params']
      >
    | undefined;
}) {
  if (
    (
      ['exception', 'loading', 'resolved'] satisfies CraftResourceStatus[]
    ).includes(mutationStatus as any)
  ) {
    if ('hasValue' in queryResourceTarget) {
      const queryResource = queryResourceTarget;
      triggerQueryReloadFromMutationChange({
        reload: reloadCConfig,
        mutationStatus,
        queryResource,
        mutationResource,
        mutationParamsSrc,
        queryIdentifier: undefined,
        mutationIdentifier,
        mutationResources,
        queryResources: undefined,
      });
      return;
    }
    const queryResourcesById = queryResourceTarget as ResourceByIdRef<
      string,
      QueryAndMutationRecord['query']['state'],
      QueryAndMutationRecord['query']['params']
    >;
    Object.entries(
      queryResourcesById() as Record<string, CraftResourceRef<any, any>>,
    )
      .filter(([queryIdentifier, queryResource]) => {
        return (
          mutationEffectOptions as {
            filter: FilterQueryById<QueryAndMutationRecord>;
          }
        ).filter({
          queryResource,
          mutationResource,
          //@ts-expect-error the mutationParamsSrc depends if fromResourceById is used, this typing part can be improved
          mutationParams: mutationParamsSrc(mutationResource),
          queryIdentifier,
          queryResources: queryResourceTarget,
          mutationIdentifier,
          mutationResources,
        } as any);
      })
      .forEach(([queryIdentifier, queryResource]) => {
        triggerQueryReloadFromMutationChange({
          reload: reloadCConfig,
          mutationStatus,
          queryResource,
          mutationResource,
          mutationParamsSrc,
          queryIdentifier,
          mutationIdentifier,
          mutationResources,
          queryResources: queryResourceTarget,
        });
      });
  }
}

export function setAllPatchFromMutationOnQueryValue<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
>({
  mutationStatus,
  queryResourceTarget,
  mutationEffectOptions,
  mutationResource,
  mutationParamsSrc,
  mutationIdentifier,
  mutationResources,
}: {
  mutationStatus: string;
  queryResourceTarget:
    | ResourceByIdRef<
        string,
        QueryAndMutationRecord['query']['state'],
        QueryAndMutationRecord['query']['params']
      >
    | CraftResourceRef<
        QueryAndMutationRecord['query']['state'],
        QueryAndMutationRecord['query']['params']
      >;
  mutationEffectOptions: QueryDeclarativeEffect<QueryAndMutationRecord>;
  mutationResource: CraftResourceRef<any, any>;
  mutationParamsSrc: Signal<QueryAndMutationRecord['mutation']['params']>;
  mutationIdentifier:
    | QueryAndMutationRecord['mutation']['groupIdentifier']
    | undefined;
  mutationResources:
    | MutationResourceByIdRefHelper<QueryAndMutationRecord>
    | undefined;
}) {
  if (mutationStatus !== 'loading' && mutationStatus !== 'resolved') {
    return;
  }
  const patchTarget =
    mutationStatus === 'loading'
      ? mutationEffectOptions.optimisticPatch
      : mutationEffectOptions.patch;
  if (!patchTarget) {
    return;
  }
  if ('hasValue' in queryResourceTarget) {
    const queryResource = queryResourceTarget;
    Object.entries(
      patchTarget as Record<string, PatchQueryFn<any, any>>,
    ).forEach(([path, optimisticPatch]) => {
      const queryValue = queryResource.hasValue()
        ? queryResource.value()
        : undefined;
      const optimisticValue = optimisticPatch({
        mutationResource,
        queryResource,
        //@ts-expect-error queryResources is intentionally absent for a single-resource patch.
        queryResources: undefined,
        queryIdentifier: undefined,
        //@ts-expect-error the mutationParamsSrc depends if fromResourceById is used, this typing part can be improved
        mutationParams: mutationParamsSrc(mutationResource),
        targetedState: getNestedStateValue({
          state: queryValue,
          keysPath: path.split('.'),
        }),
        mutationIdentifier,
        //@ts-expect-error mutationResources is intentionally absent for a single-resource patch.
        mutationResources,
      });
      const updatedValue = createNestedStateUpdate({
        state: queryValue,
        keysPath: path.split('.'),
        value: optimisticValue,
      });
      queryResource.set(updatedValue);
    });
    return;
  }
  const queryResourcesById = queryResourceTarget as ResourceByIdRef<
    string,
    QueryAndMutationRecord['query']['state'],
    QueryAndMutationRecord['query']['params']
  >;
  Object.entries(
    queryResourcesById() as Record<string, CraftResourceRef<any, any>>,
  )
    .filter(([queryIdentifier, queryResource]) =>
      (
        mutationEffectOptions as {
          filter: FilterQueryById<QueryAndMutationRecord>;
        }
      ).filter({
        queryResource,
        mutationResource,
        //@ts-expect-error the mutationParamsSrc depends if fromResourceById is used, this typing part can be improved
        mutationParams: mutationParamsSrc(mutationResource),
        queryIdentifier,
        queryResources: queryResourcesById,
        mutationIdentifier,
        mutationResources,
      } as any),
    )
    .forEach(([queryIdentifier, queryResource]) => {
      Object.entries(
        patchTarget as Record<string, PatchQueryFn<any, any>>,
      ).forEach(([path, patch]) => {
        const queryValue = queryResource.hasValue()
          ? queryResource.value()
          : undefined;
        const optimisticValue = patch({
          mutationResource,
          queryResource,
          queryResources: queryResourcesById,
          queryIdentifier,
          //@ts-expect-error the mutationParamsSrc depends if fromResourceById is used, this typing part can be improved
          mutationParams: mutationParamsSrc(mutationResource),
          targetedState: getNestedStateValue({
            state: queryValue,
            keysPath: path.split('.'),
          }),
          mutationIdentifier,
          //@ts-expect-error mutationResources is intentionally absent for a resource-by-id patch.
          mutationResources,
        });
        const updatedValue = createNestedStateUpdate({
          state: queryValue,
          keysPath: path.split('.'),
          value: optimisticValue,
        });
        queryResource.set(updatedValue);
      });
    });
}

export function setAllUpdatesFromMutationOnQueryValue<
  QueryAndMutationRecord extends QueryAndMutationRecordConstraints,
>({
  mutationStatus,
  queryResourceTarget,
  mutationEffectOptions,
  mutationResource,
  mutationParamsSrc,
  mutationIdentifier,
  mutationResources,
}: {
  mutationStatus: string;
  queryResourceTarget:
    | ResourceByIdRef<
        string,
        QueryAndMutationRecord['query']['state'],
        QueryAndMutationRecord['query']['params']
      >
    | CraftResourceRef<
        QueryAndMutationRecord['query']['state'],
        QueryAndMutationRecord['query']['params']
      >;
  mutationEffectOptions: QueryDeclarativeEffect<QueryAndMutationRecord>;
  mutationResource: CraftResourceRef<any, any> | undefined;
  mutationParamsSrc: Signal<QueryAndMutationRecord['mutation']['params']>;
  mutationIdentifier:
    | QueryAndMutationRecord['mutation']['groupIdentifier']
    | undefined;
  mutationResources:
    | ResourceByIdRef<
        string,
        QueryAndMutationRecord['mutation']['state'],
        QueryAndMutationRecord['mutation']['params']
      >
    | undefined;
}) {
  if (mutationStatus !== 'loading' && mutationStatus !== 'resolved') {
    return;
  }
  const updateTarget =
    mutationStatus === 'loading'
      ? mutationEffectOptions.optimisticUpdate
      : mutationEffectOptions.update;
  if (!updateTarget) {
    return;
  }

  if ('hasValue' in queryResourceTarget) {
    const queryResource = queryResourceTarget;
    const updatedValue = updateTarget({
      queryResource,
      mutationResource,
      //@ts-expect-error the mutationParamsSrc depends if fromResourceById is used, this typing part can be improved
      mutationParams: mutationParamsSrc(mutationResource),
      queryIdentifier: undefined,
      queryResources: undefined,
      mutationIdentifier,
      mutationResources,
    } as any);
    queryResource.set(updatedValue);
    return;
  }
  const queryResourceById = queryResourceTarget as ResourceByIdRef<
    string,
    QueryAndMutationRecord['query']['state'],
    QueryAndMutationRecord['query']['params']
  >;
  Object.entries(
    queryResourceById() as Record<string, CraftResourceRef<any, any>>,
  )
    .filter(([queryIdentifier, queryResource]) =>
      (
        mutationEffectOptions as {
          filter: FilterQueryById<QueryAndMutationRecord>;
        }
      ).filter({
        queryResource,
        mutationResource,
        //@ts-expect-error the mutationParamsSrc depends if fromResourceById is used, this typing part can be improved
        mutationParams: mutationParamsSrc(mutationResource),
        queryIdentifier,
        queryResources: queryResourceTarget,
        mutationIdentifier,
        mutationResources,
      } as any),
    )
    .forEach(([queryIdentifier, queryResource]) => {
      const updatedValue = updateTarget({
        queryResource,
        mutationResource,
        //@ts-expect-error the mutationParamsSrc depends if fromResourceById is used, this typing part can be improved
        mutationParams: mutationParamsSrc(mutationResource),
        queryIdentifier,
        queryResources: queryResourceTarget,
        mutationIdentifier,
        mutationResources,
      } as any);
      queryResource.set(updatedValue);
    });
}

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

type InsertionException<Exceptions extends ResourceExceptionConstraints> =
  | InsertMetaInCraftExceptionIfExists<Exceptions['params'], 'params', unknown>
  | InsertMetaInCraftExceptionIfExists<Exceptions['loader'], 'loader', unknown>;

/**
 * The exception reads of a resource-like primitive (`query`, `mutation`,
 * `asyncProcess`) as an insertion sees them, both on its context and on
 * `resource` — the same reads the primitive exposes publicly.
 */
export type InsertionExceptionReads<
  Exceptions extends ResourceExceptionConstraints,
> = {
  hasException: YieldableReactiveValue<boolean, 'hasException'>;
  /** The primary exception the last request ended with, if any. */
  exception: YieldableReactiveValue<
    InsertionException<Exceptions> | undefined,
    'exception'
  >;
  exceptions: DeepYieldableReactiveValue<
    {
      list: InsertionException<Exceptions>[];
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
};

export type InsertionParams<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  PreviousInsertionsOutputs,
  PrimitiveName extends string = string,
> = {
  readonly events$: ResourceAttemptEvents<ResourceState>;
  test: ResourceState;
  state: YieldableReactiveValue<ResourceState, 'state'>;
  settledState: CraftSettledYieldableValue<
    NonNullable<ResourceState>,
    PrimitiveName,
    Exceptions['params'] | Exceptions['loader']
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
   * `() => ({ reload: () => reload() })`.
   */
  reload: YieldableInsertionWrite<[], boolean>;
  /** Cancels this query's active load without starting another one. */
  cancelLoading: YieldableInsertionWrite<[], boolean>;
  insertions: keyof PreviousInsertionsOutputs extends string
    ? YieldableInsertionMethods<PreviousInsertionsOutputs>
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
  > &
    InsertionExceptionReads<Exceptions> & {
      readonly settledValue: CraftSettledYieldableValue<
        NonNullable<ResourceState>,
        PrimitiveName,
        Exceptions['params'] | Exceptions['loader']
      >;
    };
  resourceParamsSrc: YieldableReactiveSignal<
    WritableSignal<ResourceParams | undefined>,
    'resourceParamsSrc'
  >;
  hasException: InsertionExceptionReads<Exceptions>['hasException'];
  exceptions: InsertionExceptionReads<Exceptions>['exceptions'];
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
> = {
  readonly events$: ResourceAttemptEvents<ResourceState>;
  state: YieldableReactiveValue<ResourceState, 'state'>;
  settledState: CraftSettledYieldableValue<
    NonNullable<ResourceState>,
    PrimitiveName,
    Exceptions['params'] | Exceptions['loader']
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
  insertions: keyof PreviousInsertionsOutputs extends string
    ? YieldableInsertionMethods<PreviousInsertionsOutputs>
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
    insertions: keyof PreviousInsertionsOutputs extends string
      ? YieldableInsertionMethods<PreviousInsertionsOutputs>
      : never;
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
  insertions: keyof PreviousInsertionsOutputs extends string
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
> = [unknown] extends [GroupIdentifier]
  ? InsertionParams<
      ResourceState,
      ResourceParams,
      Exceptions,
      PreviousInsertionsOutputs,
      PrimitiveName
    >
  : InsertionByIdParams<
      GroupIdentifier & string,
      ResourceState,
      ResourceParams,
      Exceptions,
      PreviousInsertionsOutputs,
      PrimitiveName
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
> = (
  context: InsertionResourceFactoryContext<
    GroupIdentifier,
    ResourceState,
    ResourceParams,
    Exceptions,
    PreviousInsertionsOutputs,
    PrimitiveName
  >,
) => Generator<Yielded, void, unknown>;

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
