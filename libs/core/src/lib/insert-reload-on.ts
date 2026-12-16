import {
  BrowserDocument,
  BrowserDocumentService,
  BrowserNavigator,
  BrowserNavigatorService,
  BrowserWindow,
  BrowserWindowService,
} from './browser-boundaries';
import type { GetServiceYields } from './craft-service';
import { ɵinjectCraftPlatform } from './craft-platform';
import type { ResourceExceptionConstraints } from './query.core';
import {
  ɵreloadPolicyOnEvent,
  ɵrunReloadPolicy,
  type ReloadPolicyContext,
  type ReloadPolicyPreviousOutputs,
  type ReloadPolicyRequest,
  type ReloadPolicyMarker,
} from './reload-policy';
import { ɵinsertionMarker } from './insertion-marker';
import type { SourceSubscribe } from './source$';

/**
 * Reloads a query when the connection comes back.
 *
 * The `online` event triggers, the state decides: the reload runs only if
 * `BrowserNavigator.onLine()` confirms the network is back. An application
 * opened while already offline has no `offline → online` transition to wait
 * for, so nothing is remembered between events — the first `online` event is
 * enough. It goes through the injected `CraftPlatform`, so it is a no-op
 * during server-side rendering.
 *
 * Not to be confused with {@link insertReloadOnVisible}: a hidden tab is not a
 * lost network.
 *
 * @example
 * ```ts
 * const todos = yield* query(
 *   'todos',
 *   { params: () => true, loader: loadTodos },
 *   insertQueryPipe(
 *     insertQueryCache({ staleTime: 30_000 }),
 *     insertReloadOnReconnect,
 *   ),
 * );
 * ```
 */
export function* insertReloadOnReconnect<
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
  | GetServiceYields<typeof BrowserNavigatorService>
  | ReloadPolicyRequest,
  void,
  unknown
> {
  yield* ɵreloadPolicyOnEvent(context, {
    target: () => BrowserWindow.eventTarget(),
    event: 'online',
    decide: () => BrowserNavigator.onLine(),
  });
}

/**
 * Reloads a query when its tab becomes visible again.
 *
 * The `visibilitychange` event triggers, the state decides: the reload runs
 * only if `BrowserDocument.visibilityState()` is `'visible'` (the same event
 * also fires when the tab gets hidden). It goes through the injected
 * `CraftPlatform`, so it is a no-op during server-side rendering.
 *
 * Distinct from {@link insertReloadOnReconnect}: a hidden tab is not a lost
 * network.
 *
 * @example
 * ```ts
 * const todos = yield* query(
 *   'todos',
 *   { params: () => true, loader: loadTodos },
 *   insertQueryPipe(
 *     insertQueryCache({ staleTime: 30_000 }),
 *     insertReloadOnVisible,
 *   ),
 * );
 * ```
 */
export function* insertReloadOnVisible<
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
  GetServiceYields<typeof BrowserDocumentService> | ReloadPolicyRequest,
  void,
  unknown
> {
  yield* ɵreloadPolicyOnEvent(context, {
    target: () => BrowserDocument.eventTarget(),
    event: 'visibilitychange',
    decide: function* () {
      return (yield* BrowserDocument.visibilityState()) === 'visible';
    },
  });
}

/**
 * Reloads a query each time `source$` emits: the declarative escape hatch for
 * a business trigger (a websocket message, a user action, a timer owned
 * elsewhere). The subscription ends when the query is destroyed and is not
 * made during server-side rendering.
 *
 * @example
 * ```ts
 * const orderPlaced$ = source$('orderPlaced');
 *
 * const stock = yield* query(
 *   'stock',
 *   { params: () => true, loader: loadStock },
 *   insertReloadOn(orderPlaced$),
 * );
 * ```
 */
export function insertReloadOn(source: SourceSubscribe<unknown>) {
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
    ɵrunReloadPolicy(context, (trigger) => {
      const subscription = source.subscribe(() => trigger());
      return () => subscription.unsubscribe();
    });
  };
}
