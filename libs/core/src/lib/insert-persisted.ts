import type { CraftUnique } from './craft-unique';
import type { CraftExposeRequest } from './craft-primitive-gen';
import {
  ɵcacheInsertion,
  type NotForPersisted,
  type PersisterRequest,
  type QueryCacheIdentity,
  type QueryCacheIsFresh,
} from './insert-query-cache';
import type { BeforeReloadPolicies } from './reload-policy';

/** The options of {@link insertPersisted}. */
export type PersistedOptions<
  ResourceState extends object | undefined = object | undefined,
> = {
  /** Do not restore or persist values when false. Defaults to true. */
  readonly enabled?: boolean;
  /**
   * Time in ms a stored value is kept. A stored value older than this is
   * dropped and never restored. Defaults to 300000 (5 minutes), and to no
   * expiry for a `state`.
   */
  readonly keepStoredFor?: number;
  readonly validate?: (value: unknown) => value is ResourceState;
  /**
   * Only for an `asyncProcess` with `params`: time in ms during which a
   * restored value is fresh. Past it, it is shown and reloaded, and the
   * primitive publishes `isFresh`. Refused where nothing reloads.
   */
  readonly staleTime?: number;
  /**
   * Only for an `asyncProcess` with `params`: restore a value only once the
   * params are equal to the stored ones. Defaults to true.
   */
  readonly waitForParamsSrcToBeEqualToPreviousValue?: boolean;
};

/**
 * The insertion built by {@link insertPersisted}: it publishes `persister` and,
 * when `staleTime` is given (`Fresh`), `isFresh`.
 */
export type PersistedInsertion<Fresh extends boolean> = (
  context: Fresh extends true
    ? BeforeReloadPolicies & NotForPersisted
    : NotForPersisted,
) => Generator<
  | PersisterRequest<true>
  | (Fresh extends true
      ? CraftExposeRequest<'isFresh', QueryCacheIsFresh>
      : never),
  void,
  unknown
>;

/**
 * Persists a `state`, a `mutation` or an `asyncProcess` in the storage selected
 * by the current Craft injector, and restores it. For a `query`, use
 * `insertQueryCache`.
 *
 * The identity is built with `craftUnique({ storeName, key })` so the static
 * graph can guarantee it appears only once in the project. The primitive
 * exposes the selected `persister`.
 *
 * A `mutation` and an `asyncProcess` with a `method` are actions: reopening
 * restores their last successful result and runs nothing.
 *
 * @example
 * ```ts
 * const draft = yield* state(
 *   'draft',
 *   '',
 *   insertPersisted(craftUnique({ storeName: 'app', key: 'draft' })),
 * );
 * ```
 */
export function insertPersisted<
  ResourceState extends object | undefined = object | undefined,
>(
  identity: CraftUnique<QueryCacheIdentity>,
  options: PersistedOptions<ResourceState> & { readonly staleTime: number },
): PersistedInsertion<true>;
// A `staleTime` that may be `undefined` publishes no `isFresh`, as with
// `insertQueryCache`: only the overload above, where it is certain, does.
export function insertPersisted<
  ResourceState extends object | undefined = object | undefined,
>(
  identity: CraftUnique<QueryCacheIdentity>,
  options?: PersistedOptions<ResourceState>,
): PersistedInsertion<false>;
export function insertPersisted(
  identity: CraftUnique<QueryCacheIdentity>,
  options?: PersistedOptions,
): ReturnType<typeof ɵcacheInsertion> {
  return ɵcacheInsertion('insertPersisted', identity, options ?? {});
}
