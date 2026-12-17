import { BrowserWindow, BrowserWindowService } from './browser-boundaries';
import type { GetServiceYields } from './craft-service';
import type {
  ReloadInsertionRequest,
  ResourceExceptionConstraints,
} from './query.core';
import {
  ɵreloadPolicyOnEvent,
  type ReloadPolicyContext,
  type ReloadPolicyPreviousOutputs,
  type ReloadPolicyRequest,
} from './reload-policy';

/**
 * Reloads a query when its browser tab receives focus again.
 *
 * Add this insertion to a `query` to keep server state fresh when users return
 * to the tab. The `focus` event of the window, read through the injected
 * `BrowserWindow` boundary, triggers the reload; it goes through the injected
 * `CraftPlatform`, so it is a no-op during server-side rendering.
 *
 * It is the same policy as {@link insertReloadOnVisible} and
 * {@link insertReloadOnReconnect}, for another trigger: focus is not
 * visibility (a visible window can lose focus) and not connectivity.
 *
 * @example
 * ```ts
 * type Todo = { readonly id: string; readonly title: string };
 *
 * const todos = yield* query(
 *   'todos',
 *   {
 *     params: () => true,
 *     loader: function* () {
 *       return yield* loadTodos(); // readonly Todo[]
 *     },
 *   },
 *   insertReloadOnFocus,
 * );
 * ```
 */
export function* insertReloadOnFocus<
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
): Generator<
  | GetServiceYields<typeof BrowserWindowService>
  | ReloadPolicyRequest
  | ReloadInsertionRequest,
  void,
  unknown
> {
  yield* ɵreloadPolicyOnEvent(context, {
    target: () => BrowserWindow.eventTarget(),
    event: 'focus',
  });
}
