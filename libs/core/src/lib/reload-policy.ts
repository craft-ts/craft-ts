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
import { rawReactiveFacade } from './reactive-read';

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
 * The trigger fires `trigger` in the Craft context captured at mount.
 */
export function ɵrunReloadPolicy(
  context: unknown,
  attach: (trigger: () => void) => () => void,
  { decide }: { decide?: () => boolean } = {},
): void {
  const injector = inject(CraftInjector);
  const detach = attach(() =>
    runInCraftContext(injector, () => {
      if (decide && !decide()) return;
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
export function* ɵreloadPolicyOnEvent(
  context: unknown,
  source: {
    readonly target: () => Generator<unknown, EventTarget, unknown>;
    readonly event: string;
    readonly decide?: () => Generator<unknown, boolean, unknown>;
  },
): Generator<unknown, void, unknown> {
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
