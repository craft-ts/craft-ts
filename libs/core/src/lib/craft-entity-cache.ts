import { craftSignal, untracked } from './host/craft-signal';
import { craftExpose, type CraftExposeRequest } from './craft-primitive-gen';
import type { StoragePersister } from './storage-persister.service';

/** What identifies an entity in the cache. */
export type EntityCacheId = string | number;

/**
 * Chooses what the cache keeps when an entity it already holds is received
 * again. `incoming` is the version that just arrived, `cached` the one the
 * cache held. Without `merge` the incoming version replaces the cached one.
 */
export type EntityCacheMerge<Seen> = (versions: {
  readonly cached: Seen;
  readonly incoming: Seen;
}) => Seen;

/**
 * The options of {@link craftEntityCache}.
 *
 * - `id`: the identity of an entity, whichever shape it was seen in.
 * - `merge`: optional while every shape is the `Entity` itself; required as soon
 *   as the cache declares a union of shapes (`Seen` wider than `Entity`), since
 *   replacing a complete entity with a summary would silently lose fields.
 */
export type CraftEntityCacheOptions<Entity extends Seen, Seen = Entity> = {
  readonly id: (entity: Seen) => EntityCacheId;
} & ([Seen] extends [Entity]
  ? { readonly merge?: EntityCacheMerge<Seen> }
  : { readonly merge: EntityCacheMerge<Seen> });

declare const ENTITY_TYPE: unique symbol;

/**
 * The shared entity cache a service exposes as `entityCache`.
 *
 * It is opaque on purpose: queries feed it and read it through
 * `insertEntityCache` (`entity`, `entities`), and nothing else touches it. A
 * mutation never writes it.
 */
export interface CraftEntityCache<Entity extends Seen, Seen = Entity> {
  /** The name given to `craftEntityCache`, for diagnostics. */
  readonly name: string;
  /** Type-only: the complete shape of the entities and the shapes it has seen. */
  readonly [ENTITY_TYPE]?: { readonly entity: Entity; readonly seen: Seen };
}

/** The write side of a cache, reachable by `insertEntityCache` and nothing else. */
export const ɵENTITY_CACHE_WRITER = Symbol('craft-entity-cache-writer');

/** @internal */
export interface EntityCacheWriter<Seen> {
  readonly id: (entity: Seen) => EntityCacheId;
  /** Reads one entity; tracked by the reactive context that calls it. */
  get(id: EntityCacheId): Seen | undefined;
  /** Every entity held, by id; tracked by the reactive context that calls it. */
  entries(): ReadonlyMap<EntityCacheId, Seen>;
  /** Receives versions: each one is merged over what the cache holds. */
  write(versions: readonly Seen[]): void;
  /** Forgets entities. */
  evict(ids: Iterable<EntityCacheId>): void;
  /**
   * What the cache held after the last write or eviction a query made, restored
   * entities included. `undefined` until a query has written: a cache that only
   * holds what was restored has nothing new to keep. Tracked.
   */
  received(): ReadonlyMap<EntityCacheId, Seen> | undefined;
  /**
   * Puts back entities that were kept elsewhere. They are a seed: an entity the
   * cache already holds is more recent and stays, and nothing counts as
   * received.
   */
  restore(entries: Iterable<readonly [EntityCacheId, Seen]>): void;
}

/**
 * What an insertion of `craftEntityCache` sees of the cache it is added to:
 * what queries wrote and a way to put entities back. It never writes a version.
 */
export interface EntityCacheInsertionContext {
  /** The name given to `craftEntityCache`. */
  readonly name: string;
  /** What the cache held after the last write of a query; tracked. */
  received(): ReadonlyMap<EntityCacheId, unknown> | undefined;
  /** Puts entities back as a seed; an entity already held stays. */
  restore(entries: Iterable<readonly [EntityCacheId, unknown]>): void;
}

/**
 * What reading the abstract `StoragePersister` asks of a service: the
 * dependency the service that declares the cache then has.
 */
export type EntityCacheStorageRequest =
  ReturnType<typeof StoragePersister> extends Generator<
    infer Yielded,
    unknown,
    unknown
  >
    ? Yielded
    : never;

/**
 * The insertion of `craftEntityCache` that keeps the cache in the storage the
 * application chose (see `insertEntityCacheStorage`). It yields the persister
 * it reads, so a missing provider is a type error where the cache is used.
 */
export type EntityCacheInsertion = (
  context: EntityCacheInsertionContext,
) => Generator<EntityCacheStorageRequest, void, unknown>;

/** @internal */
export function ɵentityCacheWriter<Seen>(
  cache: CraftEntityCache<Seen, Seen>,
): EntityCacheWriter<Seen> | undefined {
  return Reflect.get(cache, ɵENTITY_CACHE_WRITER) as
    | EntityCacheWriter<Seen>
    | undefined;
}

/**
 * Declares, in a `craftService`, the cache of the entities that the queries
 * below it share: an entity a list already received is displayed at once by the
 * page of its detail, then replaced by what that page loads.
 *
 * The cache lives in the service instance: one injector, one cache, nothing
 * shared between two mounts or two server requests. Queries feed it with
 * `insertEntityCache`; the last version received wins, as `merge` decides.
 *
 * The service exposes it as `entityCache`; a service declares one cache.
 *
 * ```ts
 * export const { UsersCache, provideUsersCache } = craftService(
 *   { name: 'UsersCache', providedIn: 'toProvide' },
 *   function* () {
 *     yield* craftEntityCache<User, User | UserSummary>('users', {
 *       id: (user) => user.id,
 *       merge: ({ cached, incoming }) => ({ ...cached, ...incoming }),
 *     });
 *   },
 * );
 * ```
 */
export function craftEntityCache<Entity extends Seen, Seen = Entity>(
  name: string,
  options: CraftEntityCacheOptions<Entity, Seen>,
): Generator<
  CraftExposeRequest<'entityCache', CraftEntityCache<Entity, Seen>>,
  CraftEntityCache<Entity, Seen>,
  unknown
>;
export function craftEntityCache<Entity extends Seen, Seen = Entity>(
  name: string,
  options: CraftEntityCacheOptions<Entity, Seen>,
  insertion: EntityCacheInsertion,
): Generator<
  | CraftExposeRequest<'entityCache', CraftEntityCache<Entity, Seen>>
  | EntityCacheStorageRequest,
  CraftEntityCache<Entity, Seen>,
  unknown
>;
export function craftEntityCache<Entity extends Seen, Seen = Entity>(
  name: string,
  options: CraftEntityCacheOptions<Entity, Seen>,
  insertion?: EntityCacheInsertion,
): Generator<unknown, CraftEntityCache<Entity, Seen>, unknown> {
  const entries = craftSignal<ReadonlyMap<EntityCacheId, Seen>>(new Map());
  const received = craftSignal<ReadonlyMap<EntityCacheId, Seen> | undefined>(
    undefined,
  );
  const merge: EntityCacheMerge<Seen> =
    options.merge ?? (({ incoming }) => incoming);

  const publish = (next: ReadonlyMap<EntityCacheId, Seen>) => {
    entries.set(next);
    received.set(next);
  };

  const writer: EntityCacheWriter<Seen> = {
    id: options.id,
    get: (id) => entries().get(id),
    entries,
    received,
    write(versions) {
      const held = untracked(entries);
      let next: Map<EntityCacheId, Seen> | undefined;
      for (const incoming of versions) {
        const id = options.id(incoming);
        const base = next ?? held;
        const merged = base.has(id)
          ? merge({ cached: base.get(id) as Seen, incoming })
          : incoming;
        if (base.has(id) && Object.is(base.get(id), merged)) continue;
        next ??= new Map(held);
        next.set(id, merged);
      }
      if (next) publish(next);
    },
    evict(ids) {
      const held = untracked(entries);
      let next: Map<EntityCacheId, Seen> | undefined;
      for (const id of ids) {
        if (!(next ?? held).has(id)) continue;
        next ??= new Map(held);
        next.delete(id);
      }
      if (next) publish(next);
    },
    restore(restored) {
      const held = untracked(entries);
      let next: Map<EntityCacheId, Seen> | undefined;
      for (const [id, entity] of restored) {
        if ((next ?? held).has(id)) continue;
        next ??= new Map(held);
        next.set(id, entity);
      }
      if (next) entries.set(next);
    },
  };

  const cache: CraftEntityCache<Entity, Seen> = { name };
  Object.defineProperty(cache, ɵENTITY_CACHE_WRITER, { value: writer });
  return (function* () {
    if (insertion) {
      yield* insertion({
        name,
        received,
        // What an insertion restores was read back from a storage: the one place
        // where entities arrive without the type of the cache, written there by
        // this very cache.
        restore: (restored) =>
          writer.restore(restored as Iterable<readonly [EntityCacheId, Seen]>),
      });
    }
    return yield* craftExpose('entityCache', cache);
  })();
}
