import type { ResourceStatus } from './host/craft-compat';
import { craftComputed, craftSignal } from './host/craft-signal';
import type {
  EntityCacheId,
  EntityCacheInsertion,
  EntityCacheInsertionContext,
} from './craft-entity-cache';
import { ɵinjectCraftPlatform } from './craft-platform';
import type { CraftUnique } from './craft-unique';
import type { QueryCacheIdentity } from './insert-query-cache';
import { PersistedStorageSnapshotRegistry } from './persisted-storage-snapshot';
import { StoragePersister } from './storage-persister.service';

/** The options of {@link insertEntityCacheStorage}. */
export type EntityCacheStorageOptions = {
  /**
   * Time in ms the stored cache is kept. It is one expiry for the whole cache,
   * dated by the last time a query changed it: a cache older than this is
   * dropped and never restored. Defaults to 300000 (5 minutes).
   */
  readonly keepStoredFor?: number;
};

type StoredEntry = readonly [EntityCacheId, unknown];

const isStoredEntry = (value: unknown): value is StoredEntry =>
  Array.isArray(value) &&
  value.length === 2 &&
  (typeof value[0] === 'string' || typeof value[0] === 'number') &&
  typeof value[1] === 'object' &&
  value[1] !== null;

const isStoredEntries = (value: unknown): value is readonly StoredEntry[] =>
  Array.isArray(value) && value.every(isStoredEntry);

/**
 * Whether a storage exists where the code runs: a browser, or a platform that
 * says it is one. On the server there is none to keep: the platform has an
 * in-memory storage per request, thrown away with it, and outside any platform
 * the browser boundary refuses (`Browser boundary "window" is not available
 * outside a browser environment.`).
 */
function hasBrowserStorage(): boolean {
  const platform = ɵinjectCraftPlatform();
  return platform
    ? platform.kind === 'browser'
    : typeof globalThis.window !== 'undefined';
}

/**
 * Keeps an entity cache between visits, in the storage the application chose.
 *
 * It is the third argument of `craftEntityCache`. It does not take a storage:
 * it reads the abstract `StoragePersister` from the injector, so the
 * application picks `LocalStoragePersister` or `SessionStoragePersister` once
 * (`provideStoragePersister(...)`). Without one, the service that declares the
 * cache has an unprovided dependency, and a route or a component using it does
 * not compile.
 *
 * ```ts
 * yield* craftEntityCache<User, User | UserSummary>(
 *   'users',
 *   { id: (user) => user.id, merge: ({ cached, incoming }) => ({ ...cached, ...incoming }) },
 *   insertEntityCacheStorage(craftUnique({ storeName: 'app', key: 'users' }), {
 *     keepStoredFor: 600_000,
 *   }),
 * );
 * ```
 *
 * - **What is kept:** the whole cache, as JSON, each time a query changes it;
 *   nothing before a query wrote. Entities must be serializable. Expiry is the
 *   one of the stored cache, not of each entity: a write dates all of it again.
 * - **What a restored entity is:** a seed, like a cached one. It is shown by a
 *   detail while that query loads, it never gives a query a value or a status
 *   (a list still loads and shows its own rows), and it never replaces an
 *   entity the cache received since.
 * - **On the server:** nothing is kept and nothing is read. The insertion does
 *   nothing, and does not ask for the persister there.
 * - Do not give the cache queries that persist themselves through
 *   `insertQueryCache(craftUnique(...))` the same entities: the cache is their
 *   shared copy.
 */
export function insertEntityCacheStorage(
  identity: CraftUnique<QueryCacheIdentity>,
  options: EntityCacheStorageOptions = {},
): EntityCacheInsertion {
  const keepStoredFor = options.keepStoredFor ?? 300000;
  return function* (context: EntityCacheInsertionContext) {
    if (!hasBrowserStorage()) return;

    const persister = yield* StoragePersister();
    (yield* PersistedStorageSnapshotRegistry()).register(persister);

    // The persister drives a resource: it writes `value` when `status` says a
    // value is there, and calls `set` with what it read back. The cache is
    // presented as one, with nothing to write until a query has written.
    const value = craftComputed(() => {
      const received = context.received();
      return received === undefined ? undefined : [...received];
    });
    const status = craftComputed<ResourceStatus>(() =>
      context.received() === undefined ? 'idle' : 'local',
    );

    persister.addQueryToPersist({
      key: identity.key,
      storeName: identity.storeName,
      cacheTime: keepStoredFor,
      queryResource: {
        value,
        status,
        set: (stored: unknown) => {
          if (isStoredEntries(stored)) context.restore(stored);
        },
        reload: () => false,
      },
      queryResourceParamsSrc: craftSignal<unknown>(undefined),
      waitForParamsSrcToBeEqualToPreviousValue: false,
      validate: isStoredEntries,
    });
  };
}
