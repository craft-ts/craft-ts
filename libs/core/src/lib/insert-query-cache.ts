import {
  DestroyRef,
  ɵdataEffect,
  inject,
  ResourceRef,
  ResourceStatus,
  untracked,
} from './host/craft-compat';
import { isCraftUnique, type CraftUnique } from './craft-unique';
import { StoragePersister } from './storage-persister.service';
import {
  InsertionResourceFactoryContext,
  InsertionStateFactoryContext,
} from './query.core';
import { ResourceByIdRef } from './resource-by-id';
import type { QueriesPersister } from './util/persister.type';
import { rawReactiveFacade } from './reactive-read';
import { PersistedStorageSnapshotRegistry } from './persisted-storage-snapshot';
import type { ResourceAttemptEvents } from './resource-attempt-events';
import { craftExpose, type CraftExposeRequest } from './craft-primitive-gen';
import {
  markNonYieldableInsertionMethod,
  type NonYieldableInsertionMethod,
} from './yieldable';
import { ɵdeclareFiniteGcTime } from './query-cache-policy';
import type {
  BeforeReloadPolicies,
  REFUSES_PERSISTED,
  REFUSES_QUERY_CACHE,
} from './reload-policy';

type StoragePersisterServiceYield =
  ReturnType<typeof StoragePersister> extends Generator<infer Yielded, any, any>
    ? Yielded
    : never;

/** Where a persisted value lives: wrap it with `craftUnique`. */
export type QueryCacheIdentity = {
  storeName: string;
  key: string;
};

/** @internal What a context must not carry to be accepted by `insertQueryCache`. */
type NotForQueryCache = {
  readonly insertions?: unknown;
  readonly [REFUSES_QUERY_CACHE]?: never;
};

/** @internal What a context must not carry to be accepted by `insertPersisted`. */
export type NotForPersisted = {
  readonly insertions?: unknown;
  readonly [REFUSES_PERSISTED]?: never;
};

/** The options of the in-memory policy, available with or without persistence. */
export type QueryCacheOptions<
  StaleTime extends number | undefined = number | undefined,
> = {
  /**
   * Time in ms during which the data is considered fresh. Past it, the data is
   * shown and reloaded (stale-while-revalidate). It applies to the in-memory
   * entry when its params are selected again **and** to a value restored from
   * the storage. Without it the cache publishes no `isFresh`: it does not judge
   * freshness, entries are never reloaded on reselection and the reload policies
   * (`insertReloadOnFocus`, ...) always reload.
   *
   * The type parameter carries the literal choice: the insertion types
   * `isFresh` only when `staleTime` is a `number` (see {@link QueryCacheInsertion}).
   */
  readonly staleTime?: StaleTime;
  /**
   * Time in ms an entry may stay unselected before it is dropped from memory.
   * Defaults to `Infinity` (entries are kept). Needs a query with an
   * `identifier`: without one there is a single entry, and the insertion
   * throws at mount.
   */
  readonly gcTime?: number;
};

/** The options available once the data is persisted (an identity is given). */
export type QueryCachePersistOptions<
  ResourceState extends object | undefined = object | undefined,
  StaleTime extends number | undefined = number | undefined,
> = QueryCacheOptions<StaleTime> & {
  /** Do not restore or persist values when false. Defaults to true. */
  readonly enabled?: boolean;
  readonly waitForParamsSrcToBeEqualToPreviousValue?: boolean;
  /**
   * Time in ms a stored value is kept. A stored value older than this is
   * dropped and never restored. Defaults to 300000 (5 minutes).
   */
  readonly keepStoredFor?: number;
  readonly validate?: (value: unknown) => value is ResourceState;
};

/**
 * What {@link insertQueryCache} publishes as `isFresh`: whether the data is
 * still within its `staleTime`.
 *
 * - `isFresh()`: the data of the primitive; for a query with an `identifier`,
 *   the entry currently selected by the query params.
 * - `isFresh(id)`: one entry of a query with an `identifier`.
 *
 * `false` while nothing was loaded (or restored) yet.
 */
export type QueryCacheIsFresh = NonYieldableInsertionMethod<
  [id?: string],
  boolean
>;

export type PersisterRequest<Persisted extends boolean> = Persisted extends true
  ?
      | StoragePersisterServiceYield
      | CraftExposeRequest<'persister', QueriesPersister>
  : never;

/**
 * The insertion built by {@link insertQueryCache}: it publishes `isFresh` only
 * when `staleTime` is given (`Fresh`) and, when persisted, `persister`. It is
 * for a query: a `state`, a `mutation` and an `asyncProcess` refuse it.
 */
export type QueryCacheInsertion<
  Persisted extends boolean,
  Fresh extends boolean,
> = (
  context: Fresh extends true
    ? BeforeReloadPolicies & NotForQueryCache
    : NotForQueryCache,
) => Generator<
  | PersisterRequest<Persisted>
  | (Fresh extends true
      ? CraftExposeRequest<'isFresh', QueryCacheIsFresh>
      : never),
  void,
  unknown
>;

/** `true` only when `staleTime` is known to be a `number`: the one case where `isFresh` is published. */
export type QueryCacheJudgesFreshness<StaleTime extends number | undefined> = [
  StaleTime,
] extends [number]
  ? true
  : false;

/**
 * Cache policy of a query: one `staleTime`, one `gcTime`, and an optional
 * persistence in the storage selected by the current Craft injector.
 *
 * To persist a `state`, a `mutation` or an `asyncProcess`, use
 * `insertPersisted`.
 *
 * - `staleTime`: how long the data is fresh. Past it, it is shown then
 *   reloaded — an in-memory entry that is selected again as well as a value
 *   restored from the storage.
 * - `gcTime`: how long an entry may stay unselected before it is dropped.
 *   Only for a query with an `identifier`.
 * - `keepStoredFor` (persisted only): how long a stored value is kept; an older
 *   value is never restored.
 *
 * Without an identity the cache lives in memory only. With one, built with
 * `craftUnique({ storeName, key })` so the static graph can guarantee it
 * appears only once in the project, the data is also persisted and restored,
 * and the query exposes the selected `persister`.
 *
 * With a `staleTime`, it publishes `isFresh` for the insertions added after it
 * (`insertions.isFresh()`, or `insertions.isFresh(id)` for a query with an
 * `identifier`): a reload policy reads it to do nothing while the data is
 * fresh. Without an `identifier`, freshness follows the instant of the last
 * `resolved` status.
 *
 * A finite `gcTime` cannot be composed with `insertCumulativePages`: every page
 * but the selected one is unselected, so it would destroy the pages on screen.
 * The composition throws.
 *
 * @example
 * ```ts
 * // In memory only
 * const user = yield* query(
 *   'user',
 *   { params: userId, identifier: (id) => id, loader },
 *   insertQueryCache({ staleTime: 60_000, gcTime: 300_000 }),
 * );
 *
 * // In memory and persisted
 * const users = yield* query(
 *   'users',
 *   { params: () => true, loader },
 *   insertQueryCache(craftUnique({ storeName: 'app', key: 'users' }), {
 *     staleTime: 60_000,
 *     keepStoredFor: 600_000,
 *   }),
 * );
 * ```
 */
export function insertQueryCache<
  const StaleTime extends number | undefined = undefined,
>(
  options?: QueryCacheOptions<StaleTime>,
): QueryCacheInsertion<false, QueryCacheJudgesFreshness<StaleTime>>;
export function insertQueryCache<
  ResourceState extends object | undefined = object | undefined,
  const StaleTime extends number | undefined = undefined,
>(
  identity: CraftUnique<QueryCacheIdentity>,
  options?: QueryCachePersistOptions<ResourceState, StaleTime>,
): QueryCacheInsertion<true, QueryCacheJudgesFreshness<StaleTime>>;
export function insertQueryCache(
  identityOrOptions?:
    | CraftUnique<QueryCacheIdentity>
    | QueryCacheOptions
    | undefined,
  persistOptions?: QueryCachePersistOptions,
): ReturnType<typeof ɵcacheInsertion> {
  const identity = isCraftUnique(identityOrOptions)
    ? (identityOrOptions as CraftUnique<QueryCacheIdentity>)
    : undefined;
  const options: QueryCachePersistOptions =
    (identity ? persistOptions : (identityOrOptions as QueryCacheOptions)) ??
    {};
  return ɵcacheInsertion('insertQueryCache', identity, options);
}

/**
 * The engine behind `insertQueryCache` (query) and `insertPersisted` (state,
 * mutation, asyncProcess).
 *
 * @internal
 */
export function ɵcacheInsertion(
  name: 'insertQueryCache' | 'insertPersisted',
  identity: CraftUnique<QueryCacheIdentity> | undefined,
  options: QueryCachePersistOptions,
): (context: never) => Generator<unknown, void, unknown> {
  const { staleTime = Infinity, gcTime = Infinity } = options;
  const isFreshAt = (at: number | undefined) =>
    at !== undefined && Date.now() - at < staleTime;

  return function* (_context: unknown) {
    const context = _context as
      | InsertionResourceFactoryContext<string, any, unknown, any, unknown>
      | InsertionStateFactoryContext<unknown, unknown>;
    const rawContext = rawReactiveFacade(context) as typeof context;
    const hasResourceById = 'resourceById' in context;
    const hasState =
      !hasResourceById && 'state' in context && !('resource' in context);
    const isUsingIdentifier =
      hasResourceById ||
      ('identifier' in context &&
        typeof (context as { identifier?: unknown }).identifier === 'function');
    const { __primitiveKind: kind, __hasParams: hasParams } = context as {
      __primitiveKind?: string;
      __hasParams?: boolean;
    };
    const isQuery = kind === 'query';
    // The types refuse the wrong one; a composition that loses the brand of the
    // context (a shared pipe) is caught here.
    if (isQuery !== (name === 'insertQueryCache')) {
      throw new TypeError(
        isQuery
          ? 'insertPersisted is for state, mutation and asyncProcess. On a ' +
            'query, use insertQueryCache(craftUnique({ storeName, key }), options).'
          : 'insertQueryCache is for query only. On a state, a mutation or an ' +
            'asyncProcess, use insertPersisted(craftUnique({ storeName, key }), options).',
      );
    }
    // An action runs when it is called, never on its own: what is stored is its
    // last result, restored as is.
    const isAction =
      kind === 'mutation' || (kind === 'asyncProcess' && !hasParams);

    if (gcTime !== Infinity && !(isQuery && hasResourceById)) {
      throw new TypeError(
        `${name}: \`gcTime\` needs a query with an \`identifier\`: ` +
          'without one there is a single entry, so nothing to drop. ' +
          'Add `identifier: (params) => key` to the query, or remove `gcTime` ' +
          '(keep `staleTime` to reload stale data).',
      );
    }

    const resourceTarget = hasResourceById
      ? (rawContext as { resourceById: unknown }).resourceById
      : hasState
        ? ({
            status: () => 'local',
            value: () => (rawContext as StateContext).state(),
            set: (value: unknown) => (rawContext as StateContext).set(value),
          } as unknown as ResourceRef<unknown>)
        : (rawContext as { resource: unknown }).resource;
    const resourceParamsSrc: () => unknown = hasState
      ? () => undefined
      : (rawContext as { resourceParamsSrc: () => unknown }).resourceParamsSrc;

    // The policy registry and the entry tracking use the context's own
    // `resourceById`, the same object `insertCumulativePages` registers.
    const byIdFacade = hasResourceById
      ? (
          context as unknown as {
            resourceById: ResourceByIdRef<string, unknown, unknown>;
          }
        ).resourceById
      : undefined;
    if (gcTime !== Infinity) ɵdeclareFiniteGcTime(byIdFacade as object);

    // Freshness: the instant each entry (a single one without identifier) last
    // reached `resolved`.
    const loadedAt = new Map<string, number>();
    let loadedOnce: number | undefined;
    if (!hasState) {
      const subscription = (
        context as unknown as { events$: ResourceAttemptEvents }
      ).events$.subscribe((event) => {
        if (event.type !== 'resolved') return;
        if (event.identifier === undefined) loadedOnce = Date.now();
        else loadedAt.set(event.identifier, Date.now());
      });
      inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
    }

    const selected = hasResourceById
      ? trackEntries(context as unknown as ResourceByIdContext, {
          staleTime,
          gcTime,
          isQuery,
          loadedAt,
        })
      : undefined;
    // Without a `staleTime` the cache does not judge freshness: it publishes no
    // `isFresh`, and the reload policies reload.
    if (options.staleTime !== undefined) {
      yield* craftExpose(
        'isFresh',
        markNonYieldableInsertionMethod((id?: string) =>
          hasResourceById
            ? (id ?? selected?.()) !== undefined &&
              isFreshAt(loadedAt.get((id ?? selected?.()) as string))
            : hasState || isFreshAt(loadedOnce),
        ),
      );
    }

    if (!identity) return;

    const persister = yield* StoragePersister();
    (yield* PersistedStorageSnapshotRegistry()).register(persister);
    yield* craftExpose('persister', persister as QueriesPersister);
    if (options.enabled === false) return;
    // A state is what the user typed, not a copy of server data: it has no
    // expiry unless one is asked for.
    const cacheTime = options.keepStoredFor ?? (hasState ? Infinity : 300000);
    // A restored value is as fresh as it was when it was stored.
    const onRestored = ({
      resourceId,
      timestamp,
    }: {
      resourceId?: string;
      timestamp: number;
    }) => {
      if (resourceId === undefined) loadedOnce = timestamp;
      else loadedAt.set(resourceId, timestamp);
    };
    const persistedStaleTime =
      staleTime === Infinity || hasState || isAction ? undefined : staleTime;
    if (isUsingIdentifier) {
      persister.addQueryByIdToPersist({
        key: identity.key,
        storeName: identity.storeName,
        cacheTime,
        queryByIdResource: resourceTarget as unknown as ResourceByIdRef<
          string,
          unknown,
          unknown
        >,
        queryResourceParamsSrc: resourceParamsSrc as any,
        staleTime: persistedStaleTime,
        validate: options.validate,
        onRestored,
        restoreOnly: isAction,
      });
    } else {
      persister.addQueryToPersist({
        key: identity.key,
        storeName: identity.storeName,
        cacheTime,
        queryResource: resourceTarget as unknown as ResourceRef<unknown>,
        queryResourceParamsSrc: resourceParamsSrc as any,
        // Neither has params to wait for: waiting would restore on the first
        // call of an action, over the run it just started.
        waitForParamsSrcToBeEqualToPreviousValue:
          hasState || isAction
            ? false
            : (options.waitForParamsSrcToBeEqualToPreviousValue ?? true),
        staleTime: persistedStaleTime,
        validate: options.validate,
        onRestored,
      });
    }
  };
}

type StateContext = {
  state: () => unknown;
  set: (value: unknown) => unknown;
};

type ResourceByIdContext = {
  identifier?: (params: unknown) => string;
  resourceById: ResourceByIdRef<string, unknown, unknown>;
  resourceParamsSrc: () => unknown;
};

type TrackedEntry = {
  status: () => ResourceStatus;
  reload: () => boolean;
};

/**
 * Follows the entries of an indexed primitive and returns a reader of the id
 * currently selected by its params:
 * - for a query, reloads an entry that is selected again after `staleTime`
 *   (stale-while-revalidate) and drops entries left unselected for `gcTime`.
 */
function trackEntries(
  context: ResourceByIdContext,
  policy: {
    staleTime: number;
    gcTime: number;
    isQuery: boolean;
    loadedAt: Map<string, number>;
  },
): () => string | undefined {
  const { staleTime, gcTime, isQuery, loadedAt } = policy;
  const { identifier, resourceById, resourceParamsSrc } = context;
  const resources = rawReactiveFacade(resourceById) as unknown as () => Record<
    string,
    TrackedEntry | undefined
  >;
  const params = rawReactiveFacade(resourceParamsSrc) as () => unknown;
  const gcTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let selected: string | undefined;

  const dropTimer = (id: string) => {
    clearTimeout(gcTimers.get(id));
    gcTimers.delete(id);
  };

  if (typeof identifier !== 'function') return () => undefined;

  // Selection: stale reselection and gc.
  ɵdataEffect(() => {
    const current = params();
    const id = current == null ? undefined : identifier(current);
    const entry = id === undefined ? undefined : resources()[id];
    const status = entry?.status();
    untracked(() => {
      const changed = id !== selected;
      if (!changed) return;
      if (isQuery && id !== undefined && status === 'resolved') {
        const at = loadedAt.get(id);
        if (at !== undefined && Date.now() - at >= staleTime) {
          loadedAt.set(id, Date.now());
          entry?.reload();
        }
      }
      if (id !== undefined) dropTimer(id);
      if (selected !== undefined && gcTime !== Infinity) {
        const stale = selected;
        gcTimers.set(
          stale,
          setTimeout(() => {
            gcTimers.delete(stale);
            loadedAt.delete(stale);
            resourceById.resetResource(stale);
          }, gcTime),
        );
      }
      selected = id;
    });
  });

  inject(DestroyRef).onDestroy(() => gcTimers.forEach(clearTimeout));
  return () => selected;
}
