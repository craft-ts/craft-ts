import {
  CraftInjector,
  DestroyRef,
  inject,
  runInCraftContext,
} from './host/craft-compat';
import { ɵinjectCraftPlatform, type CraftPlatform } from './craft-platform';
import { craftUse } from './craft-use';
import type {
  InsertionByIdParams,
  InsertionParams,
  ResourceExceptionConstraints,
} from './query.core';
import type { QueryCacheIsFresh } from './insert-query-cache';
import {
  ɵinsertionMarker,
  type CraftInsertionMarkerRequest,
} from './insertion-marker';
import { rawReactiveFacade } from './reactive-read';
import { isNonYieldableInsertionMethod } from './yieldable';

/** Key of {@link ReloadPolicyMarker}; never present at runtime. */
export const RELOAD_POLICY: unique symbol = Symbol('craft-reload-policy');

/**
 * The brand every reload policy puts on the outputs of its query. Its value is
 * the message `insertQueryCache({ staleTime })` shows when it is declared after
 * a policy (see {@link BeforeReloadPolicies}): a policy only sees the
 * insertions declared before it, so a cache added after it never reaches it and
 * its `staleTime` would be ignored in silence.
 */
export interface ReloadPolicyMarker {
  readonly [RELOAD_POLICY]: 'craft-ts: insertQueryCache({ staleTime }) or insertPersisted(identity, { staleTime }) must come before the reload policies (insertReloadOnFocus, insertReloadOnVisible, insertReloadOnReconnect, insertReloadOn, insertReloadInterval), which only see the insertions declared before them: move it above the policy, or its staleTime is ignored';
}

/** What a reload policy yields to brand its query with {@link ReloadPolicyMarker}. */
export type ReloadPolicyRequest =
  CraftInsertionMarkerRequest<ReloadPolicyMarker>;

/**
 * What a reload policy asks of the insertions declared before it: if one of
 * them publishes `isFresh` (`insertQueryCache` with a `staleTime`), it is the
 * `QueryCacheIsFresh` the policy consults before reloading.
 */
export type ReloadPolicyPreviousOutputs = {
  readonly isFresh?: QueryCacheIsFresh;
};

export declare const REFUSES_STALE_TIME: unique symbol;

/**
 * Carried by the context of a primitive that never reloads on its own (state,
 * mutation, async process with a `method`): a `staleTime` there would do
 * nothing, so it is refused and the error shows this message.
 */
export interface RefusesStaleTime {
  readonly [REFUSES_STALE_TIME]?: 'craft-ts: insertPersisted({ staleTime }) has nothing to reload here (state, mutation, asyncProcess with a method): remove staleTime and waitForParamsSrcToBeEqualToPreviousValue';
}

export declare const REFUSES_QUERY_CACHE: unique symbol;

/** Carried by the context of a `state`, a `mutation` and an `asyncProcess`. */
export interface RefusesQueryCache {
  // Declared (and absent) so that the context carries both keys: a generic
  // member of a `craftPipe` is not inferred when a previous member checks a key
  // the context does not declare.
  readonly [REFUSES_PERSISTED]?: never;
  readonly [REFUSES_QUERY_CACHE]?: 'craft-ts: insertQueryCache is for query only. On a state, a mutation or an asyncProcess, use insertPersisted(craftUnique({ storeName, key }), options)';
}

export declare const REFUSES_PERSISTED: unique symbol;

/** Carried by the context of a `query`. */
export interface RefusesPersisted {
  readonly [REFUSES_QUERY_CACHE]?: never;
  readonly [REFUSES_PERSISTED]?: 'craft-ts: insertPersisted is for state, mutation and asyncProcess. On a query, use insertQueryCache(craftUnique({ storeName, key }), options)';
}

/**
 * The context `insertQueryCache({ staleTime })` accepts: one whose previous
 * insertions carry no {@link ReloadPolicyMarker}. A context that does is
 * refused, and the error shows the marker's message. A plain structural type,
 * not a conditional one: the cache stays a non-generic factory the pipes can
 * infer through.
 */
export type BeforeReloadPolicies = {
  readonly insertions?: { readonly [RELOAD_POLICY]?: never };
  readonly [REFUSES_STALE_TIME]?: never;
};

/**
 * The context of a query insertion, whichever form the query has: a single
 * resource (`InsertionParams`, it has a private `reload`) or one resource per
 * `identifier` (`InsertionByIdParams`, it has none).
 */
export type ReloadPolicyContext<
  ResourceState extends object | undefined,
  ResourceParams,
  Exceptions extends ResourceExceptionConstraints,
  PreviousInsertionsOutputs,
> =
  | InsertionParams<
      ResourceState,
      ResourceParams,
      Exceptions,
      PreviousInsertionsOutputs
    >
  | InsertionByIdParams<
      string,
      ResourceState,
      ResourceParams,
      Exceptions,
      PreviousInsertionsOutputs
    >;

type ByIdEntries = () => Record<string, { reload(): boolean } | undefined>;

/**
 * Whether `insertQueryCache` (added earlier in the pipe) declares the data
 * still fresh. Without it, or without a `staleTime`, nothing is known to be
 * fresh and the policy reloads. A point-in-time read: never in a computed.
 * The method is trusted for its brand (`markNonYieldableInsertionMethod`), not
 * for its name alone.
 */
function isDataFresh(context: {
  readonly insertions: ReloadPolicyPreviousOutputs;
}): boolean {
  const { isFresh } = rawReactiveFacade(context.insertions);
  return isNonYieldableInsertionMethod(isFresh) && isFresh?.() === true;
}

/**
 * Reloads the data a query insertion is attached to: the whole resource, or,
 * for a query with an `identifier`, the entry the params currently select.
 * Resolves to `false` when there is nothing to reload.
 */
function reloadQuery(context: unknown): boolean {
  const raw = rawReactiveFacade(context) as {
    reload?: unknown;
    resourceById?: unknown;
    resourceParamsSrc?: unknown;
    identifier?: unknown;
  };
  // Tested first: the runtime context of a query with an `identifier` carries
  // a `reload` too, but it has no single request to re-run and resolves to
  // `false`. The type of that context has none, which is the truth to follow.
  if (!('resourceById' in (context as object))) {
    return craftUse((context as { reload(): never }).reload()) as boolean;
  }
  const params = (rawReactiveFacade(raw.resourceParamsSrc) as () => unknown)();
  if (params == null) return false;
  const id = (raw.identifier as (params: unknown) => string)(params);
  const entries = rawReactiveFacade(raw.resourceById) as unknown as ByIdEntries;
  return entries()[id]?.reload() ?? false;
}

/**
 * Wires a reload policy: `subscribe` attaches the trigger and returns what
 * detaches it; the detachment is tied to the destruction of the injector.
 * When it fires, in the Craft context captured at mount, the policy first
 * consults the `staleTime` and does nothing while the data is fresh.
 */
export function ɵrunReloadPolicy(
  context: { readonly insertions: ReloadPolicyPreviousOutputs },
  attach: (trigger: () => void) => () => void,
  { decide }: { decide?: () => boolean } = {},
): void {
  const injector = inject(CraftInjector);
  const detach = attach(() =>
    runInCraftContext(injector, () => {
      if (decide && !decide()) return;
      if (isDataFresh(context)) return;
      reloadQuery(context);
    }),
  );
  inject(DestroyRef).onDestroy(detach);
}

function listen(
  platform: CraftPlatform | null,
  target: EventTarget,
  event: string,
  handler: () => void,
): () => void {
  if (platform) return platform.listen(target, event, handler);
  target.addEventListener(event, handler);
  return () => target.removeEventListener(event, handler);
}

/**
 * A reload policy driven by a DOM event: `event` is the trigger, and `decide`
 * reads the state of the boundary to confirm the trigger still holds. The
 * listener goes through `CraftPlatform.listen`, which is a no-op on the server.
 */
export function* ɵreloadPolicyOnEvent<TargetYield, DecideYield = never>(
  context: { readonly insertions: ReloadPolicyPreviousOutputs },
  source: {
    readonly target: () => Generator<TargetYield, EventTarget, unknown>;
    readonly event: string;
    readonly decide?: () => Generator<DecideYield, boolean, unknown>;
  },
): Generator<TargetYield | DecideYield | ReloadPolicyRequest, void, unknown> {
  yield* ɵinsertionMarker<ReloadPolicyMarker>();
  // No provided platform (a plain browser page): listen on the target itself.
  const platform = ɵinjectCraftPlatform();
  const target = yield* source.target();
  const { decide } = source;
  ɵrunReloadPolicy(
    context,
    (trigger) => listen(platform, target, source.event, trigger),
    decide ? { decide: () => craftUse(decide()) } : {},
  );
}
