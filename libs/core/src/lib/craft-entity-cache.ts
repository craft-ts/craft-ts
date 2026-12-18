import { craftSignal, untracked } from './host/craft-signal';
import { craftExpose, type CraftExposeRequest } from './craft-primitive-gen';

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
}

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
> {
  const entries = craftSignal<ReadonlyMap<EntityCacheId, Seen>>(new Map());
  const merge: EntityCacheMerge<Seen> =
    options.merge ?? (({ incoming }) => incoming);

  const writer: EntityCacheWriter<Seen> = {
    id: options.id,
    get: (id) => entries().get(id),
    entries,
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
      if (next) entries.set(next);
    },
    evict(ids) {
      const held = untracked(entries);
      let next: Map<EntityCacheId, Seen> | undefined;
      for (const id of ids) {
        if (!(next ?? held).has(id)) continue;
        next ??= new Map(held);
        next.delete(id);
      }
      if (next) entries.set(next);
    },
  };

  const cache: CraftEntityCache<Entity, Seen> = { name };
  Object.defineProperty(cache, ɵENTITY_CACHE_WRITER, { value: writer });
  return craftExpose('entityCache', cache);
}
