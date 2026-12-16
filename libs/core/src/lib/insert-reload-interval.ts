import {
  CraftInjector,
  DestroyRef,
  inject,
  runInCraftContext,
} from './host/craft-compat';
import { ɵinjectCraftPlatform } from './craft-platform';
import { craftUse } from './craft-use';
import type {
  InsertionParams,
  ResourceExceptionConstraints,
} from './query.core';
import {
  ɵinjectCraftTemporalRuntime,
  type TemporalTaskHandle,
} from './temporal-runtime';

/**
 * Reloads a query every `intervalMs` milliseconds (the `refetchInterval` of
 * TanStack Query). The timer runs on the injected temporal runtime and stops
 * when the query is destroyed. On the server it does nothing: a rendering is
 * a single pass, nobody waits for a periodic reload.
 *
 * @example
 * ```ts
 * const todos = yield* query(
 *   'todos',
 *   { loader: loadTodos },
 *   insertReloadInterval(30_000),
 * );
 * ```
 */
export function insertReloadInterval(intervalMs: number) {
  return function* <
    ResourceState extends object | undefined,
    ResourceParams,
    Exceptions extends ResourceExceptionConstraints,
    PreviousInsertionsOutputs,
  >({
    reload,
  }: InsertionParams<
    ResourceState,
    ResourceParams,
    Exceptions,
    PreviousInsertionsOutputs
  >): Generator<never, void, unknown> {
    if (ɵinjectCraftPlatform()?.kind === 'server') return;
    const injector = inject(CraftInjector);
    const temporal = ɵinjectCraftTemporalRuntime();
    let next: TemporalTaskHandle | undefined;
    const tick = (): void => {
      next = temporal.schedule(
        () => {
          tick();
          runInCraftContext(injector, () => craftUse(reload()));
        },
        intervalMs,
        { kind: 'reload-interval', owner: 'insert-reload-interval' },
      );
    };
    tick();
    inject(DestroyRef).onDestroy(() => next?.cancel());
  };
}
