import {
  ɵdataEffect,
  inject,
  CraftInjector,
  linkedSignal,
  signal,
  untracked,
} from './host/craft-compat';

import type { StorageServiceApi } from './browser-boundaries';
import { isEqual } from './util/persister.util';
import {
  PersistedQuery,
  PersistedQueryById,
  QueriesPersister,
} from './util/persister.type';
import { nestedEffect, selfStoppingNestedEffect } from './util/types/util';
import { ResourceByIdRef } from './resource-by-id';
import {
  ɵinjectPersistedStorageSnapshotRegistry,
  type PersistedStorageSnapshotEntry,
} from './persisted-storage-snapshot';

/**
 * The keys registered since the last time, plus the full key set they were
 * diffed against.
 *
 * Carrying `allKeys` is what makes the diff correct: the registration maps are
 * mutated in place and re-published (`equal: () => false`), so the previous
 * SOURCE is the very same Map instance as the current one and diffing against
 * it always yields nothing. Diffing against the previous RESULT — a snapshot
 * this computation owns — holds whether the computation runs eagerly or is
 * deferred to a later flush.
 */
type NewKeys = { newKeys: string[]; allKeys: string[] } | undefined;

function diffNewKeys(
  currentKeys: readonly string[],
  previous: NewKeys,
): NewKeys {
  if (currentKeys.length === 0) {
    return undefined;
  }
  const previousKeys = previous?.allKeys ?? [];
  const newKeys = currentKeys.filter((key) => !previousKeys.includes(key));
  return newKeys.length > 0 ? { newKeys, allKeys: [...currentKeys] } : previous;
}

export function createStoragePersister(
  prefix: string,
  storage: StorageServiceApi,
): QueriesPersister {
  let snapshotRegistry:
    | ReturnType<typeof ɵinjectPersistedStorageSnapshotRegistry>
    | undefined;
  try {
    snapshotRegistry = ɵinjectPersistedStorageSnapshotRegistry();
  } catch {
    // Standalone persister use outside a Craft app has no session registry.
  }
  const _injector = inject(CraftInjector);
  const queriesMap = signal(
    new Map<
      string,
      PersistedQuery & { storageKey: string; persistedStoreName: string }
    >(),
    {
      equal: () => false,
    },
  );

  const queriesByIdMap = signal(
    new Map<
      string,
      PersistedQueryById & { storageKey: string; persistedStoreName: string }
    >(),
    {
      equal: () => false,
    },
  );

  const newQueryKeysForNestedEffect = linkedSignal<any, NewKeys>({
    source: queriesMap,
    computation: (currentSource, previous) =>
      diffNewKeys(Array.from(currentSource?.keys() ?? []), previous?.value),
  });

  ɵdataEffect(() => {
    if (!newQueryKeysForNestedEffect()?.newKeys) {
      return;
    }

    newQueryKeysForNestedEffect()?.newKeys.forEach((newKey) => {
      const data = untracked(() => queriesMap().get(newKey));
      nestedEffect(_injector, () => {
        if (!data) {
          return;
        }
        const { queryResource, queryResourceParamsSrc, storageKey } = data;
        const queryStatus = queryResource.status();
        const queryValue = queryResource.value(); // also track the query value, because the status can stayed local but the value may change

        if (queryStatus !== 'resolved' && queryStatus !== 'local') {
          return;
        }
        untracked(() => {
          const queryParams = queryResourceParamsSrc();
          storage.setItem(
            storageKey,
            JSON.stringify({
              queryParams,
              queryValue,
              timestamp: Date.now(),
            }),
          );
        });
      });

      if (data?.waitForParamsSrcToBeEqualToPreviousValue) {
        selfStoppingNestedEffect(_injector, (stop) => {
          const {
            queryResourceParamsSrc,
            storageKey,
            queryResource,
            staleTime,
            validate,
          } = data;
          const params = queryResourceParamsSrc();
          if (params === undefined) {
            return;
          }
          const storedValue = storage.getItem(storageKey);
          if (!storedValue) {
            stop();
            return;
          }
          try {
            const { queryValue, queryParams, timestamp } =
              JSON.parse(storedValue);

            if (validate && !validate(queryValue)) {
              storage.removeItem(storageKey);
              stop();
              return;
            }

            // Check if cache is expired
            if (
              timestamp &&
              data.cacheTime > 0 &&
              isValueExpired(timestamp, data.cacheTime)
            ) {
              storage.removeItem(storageKey);
              stop();
              return;
            }

            const isEqualParams = isEqual(params, queryParams);
            if (!isEqualParams) {
              storage.removeItem(storageKey);
              stop();
              return;
            }
            if (isEqualParams) {
              queryResource.set(queryValue);
              if (typeof timestamp === 'number') {
                data.onRestored?.({ timestamp });
              }
              snapshotRegistry?.recordRead({
                backend: prefix,
                storeName: data.persistedStoreName,
                key: data.key,
                kind: 'query',
                queryParams,
                value: queryValue,
                ...(typeof timestamp === 'number' ? { timestamp } : {}),
              });
              if (
                staleTime !== undefined &&
                timestamp &&
                isValueExpired(timestamp, staleTime)
              ) {
                queryResource.reload();
              }
            }
            stop();
          } catch (e) {
            console.error('Error parsing stored value from localStorage', e);
            stop();
            return;
          }
        });
      }
    });
  });

  const newQueryByIdKeysForNestedEffect = linkedSignal<any, NewKeys>({
    source: queriesByIdMap,
    computation: (currentSource, previous) =>
      diffNewKeys(Array.from(currentSource?.keys() ?? []), previous?.value),
  });

  ɵdataEffect(() => {
    if (!newQueryByIdKeysForNestedEffect()?.newKeys) {
      return;
    }

    // Each time their is a status change in the queryById resource it will save the query with only the resource that are 'resolved' or 'local' (it may be improved)
    newQueryByIdKeysForNestedEffect()?.newKeys.forEach((newKey) => {
      const data = untracked(() => queriesByIdMap().get(newKey));
      nestedEffect(_injector, () => {
        if (!data) {
          return;
        }

        const { queryByIdResource, queryResourceParamsSrc, storageKey } = data;

        const newRecordInQueryByIdForNestedEffect = linkedSignal<any, NewKeys>({
          source: queryByIdResource,
          computation: (
            currentSource: ReturnType<
              ResourceByIdRef<string, unknown, unknown>
            >,
            previous,
          ) => diffNewKeys(Object.keys(currentSource ?? {}), previous?.value),
        });
        newRecordInQueryByIdForNestedEffect()?.newKeys.forEach((newRecord) => {
          const data = untracked(() => queryByIdResource()[newRecord]);
          nestedEffect(_injector, () => {
            if (!data) {
              return;
            }

            let storedValue: QueryByIdStored | undefined;
            try {
              storedValue = JSON.parse(storage.getItem(storageKey) || 'null');
            } catch (e) {
              console.error('Error parsing stored value from localStorage', e);
              storage.removeItem(storageKey);
            }
            storedValue = storedValue ?? {
              queryParams: queryResourceParamsSrc(),
              queryByIdValue: {},
              timestamp: Date.now(),
            };

            const isStable =
              data.status() === 'resolved' || data.status() === 'local';
            const restoreOnly = untracked(
              () => queriesByIdMap().get(newKey)?.restoreOnly,
            );
            // A run that is pending or failed leaves the last success stored.
            if (restoreOnly && !isStable) return;
            const dataValue = data.hasValue() ? data.value() : undefined;
            untracked(() => {
              storedValue = {
                queryParams: queryResourceParamsSrc(),
                queryByIdValue: {
                  ...storedValue?.queryByIdValue,
                  [newRecord]: {
                    params:
                      storedValue?.queryByIdValue[newRecord]?.params ??
                      queryResourceParamsSrc(),
                    value: dataValue,
                    reloadOnMount: !isStable,
                    timestamp: Date.now(),
                  },
                },
                timestamp: Date.now(),
              };
              storage.setItem(storageKey, JSON.stringify(storedValue));
            });
          });
        });
      });
    });
  });

  return {
    restorePersistedValues(entries): void {
      for (const entry of entries) {
        if (entry.backend !== prefix) continue;
        if (entry.kind === 'query') {
          for (const query of queriesMap().values()) {
            if (
              query.key !== entry.key ||
              query.persistedStoreName !== entry.storeName ||
              !isEqual(query.queryResourceParamsSrc(), entry.queryParams) ||
              (query.validate && !query.validate(entry.value))
            )
              continue;
            query.queryResource.set(entry.value);
          }
          continue;
        }
        if (!entry.resourceId) continue;
        for (const query of queriesByIdMap().values()) {
          if (
            query.key !== entry.key ||
            query.persistedStoreName !== entry.storeName ||
            (query.validate && !query.validate(entry.value))
          )
            continue;
          const existing = query.queryByIdResource()[entry.resourceId];
          if (existing) {
            existing.set(entry.value);
          } else {
            query.queryByIdResource.addById(entry.resourceId, {
              ...(entry.queryParams === undefined
                ? {}
                : { defaultParam: entry.queryParams }),
              defaultValue: entry.value,
            });
          }
        }
      }
    },
    capturePersistedValues(): readonly PersistedStorageSnapshotEntry[] {
      const entries: PersistedStorageSnapshotEntry[] = [];
      for (const query of queriesMap().values()) {
        const raw = storage.getItem(query.storageKey);
        if (!raw) continue;
        try {
          const stored = JSON.parse(raw) as {
            queryParams?: unknown;
            queryValue?: unknown;
            timestamp?: unknown;
          };
          // An empty query cache entry is not a restorable value. In
          // particular, JSON.stringify omits `queryValue: undefined`, which
          // would otherwise produce a snapshot entry that fails validation.
          if (!('queryValue' in stored)) continue;
          if (
            typeof stored.timestamp === 'number' &&
            query.cacheTime > 0 &&
            isValueExpired(stored.timestamp, query.cacheTime)
          )
            continue;
          if (query.validate && !query.validate(stored.queryValue)) continue;
          entries.push({
            backend: prefix,
            storeName: query.persistedStoreName,
            key: query.key,
            kind: 'query',
            ...(stored.queryParams === undefined
              ? {}
              : { queryParams: stored.queryParams }),
            value: stored.queryValue,
            ...(typeof stored.timestamp === 'number'
              ? { timestamp: stored.timestamp }
              : {}),
          });
        } catch {
          // Malformed cache entries are not useful to a replay snapshot.
        }
      }
      for (const query of queriesByIdMap().values()) {
        const raw = storage.getItem(query.storageKey);
        if (!raw) continue;
        try {
          const stored = JSON.parse(raw) as QueryByIdStored;
          if (
            !stored.queryByIdValue ||
            typeof stored.queryByIdValue !== 'object'
          )
            continue;
          for (const [id, resource] of Object.entries(stored.queryByIdValue)) {
            if (
              typeof resource.timestamp === 'number' &&
              query.cacheTime > 0 &&
              isValueExpired(resource.timestamp, query.cacheTime)
            )
              continue;
            if (query.validate && !query.validate(resource.value)) continue;
            entries.push({
              backend: prefix,
              storeName: query.persistedStoreName,
              key: query.key,
              kind: 'queryById',
              resourceId: id,
              queryParams: resource.params,
              value: resource.value,
              ...(typeof resource.timestamp === 'number'
                ? { timestamp: resource.timestamp }
                : {}),
            });
          }
        } catch {
          // Malformed cache entries are not useful to a replay snapshot.
        }
      }
      return entries;
    },
    addQueryToPersist(data: PersistedQuery): void {
      const {
        key,
        storeName,
        queryResource,
        queryResourceParamsSrc,
        waitForParamsSrcToBeEqualToPreviousValue,
        cacheTime,
        staleTime,
        validate,
      } = data;

      const storageKey = getStorageKey(storeName ?? prefix, key, 'resource');
      const storedValue = storage.getItem(storageKey);
      if (storedValue && !waitForParamsSrcToBeEqualToPreviousValue) {
        try {
          const { queryValue, queryParams, timestamp } =
            JSON.parse(storedValue);
          if (validate && !validate(queryValue)) {
            storage.removeItem(storageKey);
          } else if (
            timestamp &&
            cacheTime > 0 &&
            isValueExpired(timestamp, cacheTime)
          ) {
            storage.removeItem(storageKey);
          } else {
            queryResource.set(queryValue);
            if (typeof timestamp === 'number') data.onRestored?.({ timestamp });
            snapshotRegistry?.recordRead({
              backend: prefix,
              storeName: storeName ?? prefix,
              key,
              kind: 'query',
              ...(queryParams === undefined ? {} : { queryParams }),
              value: queryValue,
              ...(typeof timestamp === 'number' ? { timestamp } : {}),
            });
            if (
              staleTime !== undefined &&
              timestamp &&
              isValueExpired(timestamp, staleTime)
            ) {
              queryResource.reload();
            }
          }
        } catch (e) {
          console.error('Error parsing stored value from localStorage', e);
          storage.removeItem(storageKey);
        }
      }
      queriesMap.update((map) => {
        map.set(getPersisterMapKey(storeName ?? prefix, key), {
          queryResource,
          queryResourceParamsSrc,
          storageKey,
          persistedStoreName: storeName ?? prefix,
          waitForParamsSrcToBeEqualToPreviousValue,
          cacheTime,
          staleTime,
          validate,
          onRestored: data.onRestored,
          key,
        });
        return map;
      });
    },

    addQueryByIdToPersist(data: PersistedQueryById): void {
      const {
        key,
        storeName,
        queryByIdResource,
        queryResourceParamsSrc,
        cacheTime,
        staleTime,
        validate,
        restoreOnly,
      } = data;

      const storageKey = getStorageKey(
        storeName ?? prefix,
        key,
        'resourceById',
      );
      let storedValue: QueryByIdStored | undefined;
      try {
        storedValue = JSON.parse(storage.getItem(storageKey) || 'null');
      } catch (e) {
        console.error('Error parsing stored value from localStorage', e);
        storage.removeItem(storageKey);
      }

      const storedValueWithValidCacheTime =
        removeNotValidRecordsWithValidCacheTime(
          storageKey,
          storedValue,
          cacheTime,
          storage,
        );
      if (storedValueWithValidCacheTime) {
        const { queryByIdValue } = storedValueWithValidCacheTime;

        if (queryByIdValue && typeof queryByIdValue === 'object') {
          Object.entries(queryByIdValue).forEach(
            ([resourceKey, resourceValue]) => {
              const isValueValid =
                !validate ||
                resourceValue.value === undefined ||
                validate(resourceValue.value);
              // An action has nothing to show for a run without a result.
              if (
                restoreOnly &&
                (!isValueValid || resourceValue.value === undefined)
              ) {
                return;
              }
              const resourceRef = queryByIdResource.addById(resourceKey, {
                ...(restoreOnly ? {} : { defaultParam: resourceValue.params }),
                defaultValue: isValueValid ? resourceValue.value : undefined,
              });
              if (isValueValid && resourceValue.value !== undefined) {
                if (typeof resourceValue.timestamp === 'number') {
                  data.onRestored?.({
                    resourceId: resourceKey,
                    timestamp: resourceValue.timestamp,
                  });
                }
                snapshotRegistry?.recordRead({
                  backend: prefix,
                  storeName: storeName ?? prefix,
                  key,
                  kind: 'queryById',
                  resourceId: resourceKey,
                  queryParams: resourceValue.params,
                  value: resourceValue.value,
                  ...(typeof resourceValue.timestamp === 'number'
                    ? { timestamp: resourceValue.timestamp }
                    : {}),
                });
              }
              const isStale =
                staleTime !== undefined &&
                resourceValue.timestamp &&
                isValueExpired(resourceValue.timestamp, staleTime);
              // The reload strategy can be improved to prioritize the current displayed resource
              if (
                !restoreOnly &&
                (resourceValue.reloadOnMount || (isValueValid && isStale))
              ) {
                resourceRef.reload();
              }
            },
          );
        }
      }
      queriesByIdMap.update((map) => {
        map.set(getPersisterMapKey(storeName ?? prefix, key), {
          queryByIdResource,
          queryResourceParamsSrc,
          storageKey,
          persistedStoreName: storeName ?? prefix,
          cacheTime,
          staleTime,
          validate,
          onRestored: data.onRestored,
          restoreOnly,
          key,
        });
        return map;
      });
    },

    clearQuery(queryKey: string): void {
      queriesMap.update((map) => {
        for (const [mapKey, query] of map) {
          if (query.key !== queryKey) continue;
          map.delete(mapKey);
          storage.removeItem(query.storageKey);
        }
        return map;
      });
    },

    clearQueryBy(queryByIdKey: string): void {
      queriesByIdMap.update((map) => {
        for (const [mapKey, query] of map) {
          if (query.key !== queryByIdKey) continue;
          map.delete(mapKey);
          storage.removeItem(query.storageKey);
        }
        return map;
      });
    },

    clearAllQueries(): void {
      queriesMap().forEach((query) => {
        storage.removeItem(query.storageKey);
      });
      queriesMap.update((map) => {
        map.clear();
        return map;
      });
    },

    clearAllQueriesById(): void {
      queriesByIdMap().forEach((query) => {
        storage.removeItem(query.storageKey);
      });
      queriesByIdMap.update((map) => {
        map.clear();
        return map;
      });
    },
    clearAllCache(): void {
      this.clearAllQueriesById();
      this.clearAllQueries();

      // Also remove entries restored from a previous application lifetime.
      // The global handler delegates here so cleanup follows the selected
      // storage backend instead of reaching for browser storage directly.
      const keysToRemove: string[] = [];
      const storageLength = storage.length();

      for (let index = 0; index < storageLength; index++) {
        const keyName = storage.key(index);
        if (keyName?.startsWith('craft-ts-')) {
          keysToRemove.push(keyName);
        }
      }

      keysToRemove.forEach((keyName) => storage.removeItem(keyName));
    },
  };
}

type QueryByIdStored = {
  queryParams: any;
  queryByIdValue: Record<
    string,
    {
      params: any;
      value: any;
      /**
       * Use it when the resource was loading and didn't finish before the app was closed
       */
      reloadOnMount: boolean;
      timestamp: number;
    }
  >;
  /**
   * Newest timestamp of the stored value
   */
  timestamp: number;
};

function getStorageKey(prefix: string, key: string, type: string) {
  return `craft-ts-${prefix}-${type}-${key}`;
}

function getPersisterMapKey(prefix: string, key: string): string {
  return `${prefix}\u0000${key}`;
}

function isValueExpired(timestamp: number, cacheTime: number): boolean {
  return Date.now() - timestamp > cacheTime;
}

function removeNotValidRecordsWithValidCacheTime(
  storageKey: string,
  storedValue: QueryByIdStored | undefined,
  cacheTime: number,
  storage: StorageServiceApi,
): QueryByIdStored | undefined {
  if (!storedValue) {
    return undefined;
  }
  const { queryByIdValue, timestamp } = storedValue;

  if (timestamp && cacheTime > 0 && isValueExpired(timestamp, cacheTime)) {
    // remove from storage
    storage.removeItem(storageKey);
    return undefined;
  }

  const validQueryByIdValue = Object.entries(queryByIdValue).reduce(
    (acc, [key, value]) => {
      const isValueExpiredResult = isValueExpired(value.timestamp, cacheTime);
      if (!isValueExpiredResult) {
        acc[key] = value;
      }
      return acc;
    },
    {} as QueryByIdStored['queryByIdValue'],
  );

  // update local storage
  storage.setItem(
    storageKey,
    JSON.stringify({
      ...storedValue,
      queryByIdValue: validQueryByIdValue,
    }),
  );

  return {
    ...storedValue,
    queryByIdValue: validQueryByIdValue,
  };
}
