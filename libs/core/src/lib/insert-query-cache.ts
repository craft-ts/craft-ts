import { DestroyRef, effect, inject, untracked } from './host/craft-compat';
import type {
  InsertionByIdParams,
  ResourceExceptionConstraints,
} from './query.core';
import { ɵdeclareFiniteGcTime } from './query-cache-policy';
import { rawReactiveFacade } from './reactive-read';

export type QueryCacheOptions = {
  /**
   * Time in ms during which an entry already loaded is served as-is when its
   * params are selected again. Past it, the entry is shown (stale-while-
   * revalidate) and reloaded. Defaults to `Infinity` (never refetched).
   */
  readonly staleTime?: number;
  /**
   * Time in ms an entry may stay unselected before it is dropped from the
   * cache. Defaults to `Infinity` (entries are kept).
   */
  readonly gcTime?: number;
};

/**
 * In-memory cache policy for a query with an `identifier`: one entry per key,
 * with `staleTime` (reload a stale entry when it is selected again) and
 * `gcTime` (drop entries left unselected for too long). Memory counterpart of
 * the `staleTime`/`cacheTime` of `insertStoragePersister`.
 *
 * A finite `gcTime` cannot be composed with `insertCumulativePages`: every page
 * but the selected one is unselected, so it would destroy the pages on screen.
 * The composition throws.
 */
export function insertQueryCache<Params>(options: QueryCacheOptions = {}) {
  const { staleTime = Infinity, gcTime = Infinity } = options;
  return function* <
    Identifier extends string,
    Value extends object | undefined,
    Exceptions extends ResourceExceptionConstraints,
    Previous,
    Name extends string,
  >(
    context: InsertionByIdParams<
      Identifier,
      Value,
      Params,
      Exceptions,
      Previous,
      Name
    >,
  ): Generator<never, void, unknown> {
    if (!('resourceById' in context)) {
      throw new TypeError('insertQueryCache requires a query identifier.');
    }
    const { identifier, resourceById, resourceParamsSrc } = context;
    if (gcTime !== Infinity) ɵdeclareFiniteGcTime(resourceById);
    const resources = rawReactiveFacade(resourceById);
    const params = rawReactiveFacade(resourceParamsSrc);
    const loadedAt = new Map<string, number>();
    const gcTimers = new Map<string, ReturnType<typeof setTimeout>>();
    let previous: string | undefined;

    const dropTimer = (id: string) => {
      clearTimeout(gcTimers.get(id));
      gcTimers.delete(id);
    };

    effect(() => {
      const current = params();
      const id = current == null ? undefined : identifier(current);
      const entry = id === undefined ? undefined : resources()[id];
      const status = entry?.status();
      untracked(() => {
        if (id !== undefined && status === 'resolved') {
          const at = loadedAt.get(id);
          if (at === undefined) loadedAt.set(id, Date.now());
          else if (id !== previous && Date.now() - at >= staleTime) {
            loadedAt.set(id, Date.now());
            entry?.reload();
          }
        }
        if (id !== previous) {
          if (id !== undefined) dropTimer(id);
          if (previous !== undefined && gcTime !== Infinity) {
            const stale = previous;
            gcTimers.set(
              stale,
              setTimeout(() => {
                gcTimers.delete(stale);
                loadedAt.delete(stale);
                resourceById.resetResource(stale as Identifier);
              }, gcTime),
            );
          }
          previous = id;
        }
      });
    });

    inject(DestroyRef).onDestroy(() => gcTimers.forEach(clearTimeout));
  };
}
