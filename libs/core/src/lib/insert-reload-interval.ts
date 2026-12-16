import { ɵinjectCraftPlatform } from './craft-platform';
import { ɵinsertionMarker } from './insertion-marker';
import type { ResourceExceptionConstraints } from './query.core';
import {
  ɵrunReloadPolicy,
  type ReloadPolicyContext,
  type ReloadPolicyMarker,
  type ReloadPolicyPreviousOutputs,
  type ReloadPolicyRequest,
} from './reload-policy';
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
 * Like the other reload policies it consults the `staleTime` of
 * `insertQueryCache` (declared before it): a tick that finds the data fresh
 * reloads nothing, and the next tick is still `intervalMs` after this one.
 *
 * @example
 * ```ts
 * const todos = yield* query(
 *   'todos',
 *   { params: () => true, loader: loadTodos },
 *   insertQueryPipe(
 *     insertQueryCache({ staleTime: 10_000 }),
 *     insertReloadInterval(30_000),
 *   ),
 * );
 * ```
 */
export function insertReloadInterval(intervalMs: number) {
  return function* <
    ResourceState extends object | undefined,
    ResourceParams,
    Exceptions extends ResourceExceptionConstraints,
    PreviousInsertionsOutputs extends ReloadPolicyPreviousOutputs,
  >(
    context: ReloadPolicyContext<
      ResourceState,
      ResourceParams,
      Exceptions,
      PreviousInsertionsOutputs
    >,
  ): Generator<ReloadPolicyRequest, void, unknown> {
    yield* ɵinsertionMarker<ReloadPolicyMarker>();
    if (ɵinjectCraftPlatform()?.kind === 'server') return;
    const temporal = ɵinjectCraftTemporalRuntime();
    ɵrunReloadPolicy(context, (trigger) => {
      let next: TemporalTaskHandle | undefined;
      // The next tick is scheduled before the trigger: a tick that reloads
      // nothing (fresh data) leaves the cadence untouched.
      const tick = (): void => {
        next = temporal.schedule(
          () => {
            tick();
            trigger();
          },
          intervalMs,
          { kind: 'reload-interval', owner: 'insert-reload-interval' },
        );
      };
      tick();
      return () => next?.cancel();
    });
  };
}
