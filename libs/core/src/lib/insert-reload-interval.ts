import {
  CraftInjector,
  DestroyRef,
  inject,
  runInCraftContext,
} from './host/craft-compat';
import { craftUse } from './craft-use';
import type {
  InsertionParams,
  ResourceExceptionConstraints,
} from './query.core';

/**
 * Reloads a query every `intervalMs` milliseconds (the `refetchInterval` of
 * TanStack Query). The timer stops when the query is destroyed.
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
    const injector = inject(CraftInjector);
    const timer = setInterval(
      () => runInCraftContext(injector, () => craftUse(reload())),
      intervalMs,
    );
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  };
}
