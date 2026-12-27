import type { CraftInjector } from './host/craft-compat';
import {
  sliceCraftMatchForOutlet,
  type CraftMatch,
} from './host/craft-router-runtime';
import type { runCraftRouteChainAsync } from './craft-guard-runtime';
import {
  createRouteScope,
  levelsToRun,
  planRouteLevels,
  runRouteLevels,
  type CraftRouteLevel,
  type CraftRouteLevelsOutcome,
} from './craft-route-levels';
import type {
  CraftPageRender,
  CraftPreparedRouteChain,
  CraftPreparedRouteChains,
} from './craft-router-tokens';
import type { CraftTemporalRuntime } from './temporal-runtime';
import type { CraftRouter } from './craft-router';

/** How long a chain started ahead of time stays usable (the preload cache of TanStack Router: 30 s). */
export const PREPARED_CHAIN_MAX_AGE_MS = 30_000;

export interface PrepareRouteChainsContext {
  readonly runner: typeof runCraftRouteChainAsync;
  readonly router: CraftRouter;
  readonly chains: CraftPreparedRouteChains;
  /** The URL the chains are for; an outlet only adopts a chain prepared for its own URL. */
  readonly url: string;
  readonly now: () => number;
  /** Times the age limit of the levels that are never adopted. */
  readonly temporal: CraftTemporalRuntime;
  /** See {@link CraftPreparedRouteChain.isCurrentActivation}; `null` for a preload. */
  readonly isCurrentActivation: CraftPreparedRouteChain['isCurrentActivation'];
  /** The page above the level being prepared; absent for a preload. */
  readonly parentPage?: CraftPageRender;
}

/**
 * Starts, level by level, the chains of the routes below `incoming`, each as
 * soon as the guards of the level above have passed (the guards stay top-down;
 * the holds overlap). A level runs in an injector built like the one its
 * outlet will create, and the outlet that activates it adopts that injector
 * (see {@link takePreparedChain}), so the route providers have one instance and
 * one lifetime; a level never adopted is discarded with its injector. The
 * outcome is adopted too, except from a preload: there the outlet runs the
 * steps again, on what the preload already loaded. A level marked `resolveAfterParent`, and everything under it,
 * is left to its outlet. Resolves once every chain it started has settled.
 */
export async function prepareRouteChains(
  context: PrepareRouteChainsContext,
  incoming: CraftMatch | null,
  parent: CraftInjector,
  honorResolveAfterParent = true,
): Promise<void> {
  // The route above may have been left, and released, while its steps ran.
  if (!incoming || parent.destroyed) return;
  const plan = planRouteLevels(incoming);
  if (
    honorResolveAfterParent &&
    plan.some(({ meta }) => meta?.resolveAfterParent)
  ) {
    return;
  }
  // A level that produces guard data publishes it when its outlet commits it:
  // a step prepared below it would read the data of an earlier activation, so
  // what is under it is left to the outlets.
  const last = levelsToRun(plan).at(-1);
  if (plan.some((level) => level.meta?.guardDataSink && level !== last)) return;
  // A preload that arrives late leaves the chain of the activation in place.
  if (!context.isCurrentActivation) {
    const held = context.chains.get(
      sliceCraftMatchForOutlet(incoming).activated.route,
    );
    if (held?.url === context.url && held.isCurrentActivation?.()) return;
  }
  const scope = createRouteScope(incoming, parent, context.chains);
  const activated = scope.activatedMatch();
  const page: CraftPageRender = { state: 'awaited' };
  let below: Promise<void> = Promise.resolve();
  const descend = () => {
    below = last?.meta?.guardDataSink
      ? Promise.resolve()
      : prepareRouteChains(
          { ...context, parentPage: page },
          scope.childMatch(),
          scope.injector,
        );
  };
  const outcome = last
    ? runRouteLevels(context.runner, context.router, scope.levels, {
        onAllGuards: descend,
      })
    : null;
  registerPreparedChain(context, activated.route, {
    url: context.url,
    match: activated,
    outcome,
    at: context.now(),
    isCurrentActivation: context.isCurrentActivation,
    parentPage: context.parentPage ?? null,
    page,
    scope,
    injector: scope.root,
    parent,
  });
  if (!outcome) descend();
  await outcome;
  await below;
}

/**
 * Keeps a started level until its outlet takes it, at most
 * {@link PREPARED_CHAIN_MAX_AGE_MS}. What it replaces (an earlier preload of
 * the same route) and what is too old are discarded with their injectors.
 */
function registerPreparedChain(
  context: PrepareRouteChainsContext,
  route: CraftMatch['route'],
  init: Omit<CraftPreparedRouteChain, 'cancelExpiry'>,
): void {
  const { chains } = context;
  for (const [key, prepared] of chains) {
    if (init.at - prepared.at > PREPARED_CHAIN_MAX_AGE_MS) {
      chains.delete(key);
      discardPreparedChain(prepared);
    }
  }
  const previous = chains.get(route);
  if (previous) discardPreparedChain(previous);
  const expiry = context.temporal.schedule(
    () => {
      if (chains.get(route) === prepared) chains.delete(route);
      discardPreparedChain(prepared);
    },
    PREPARED_CHAIN_MAX_AGE_MS,
    { kind: 'router-preload-expiry', owner: 'craft-route-preload' },
  );
  const prepared: CraftPreparedRouteChain = {
    ...init,
    cancelExpiry: () => void expiry.cancel(),
  };
  chains.set(route, prepared);
}

/** Drops a prepared level nobody adopted: its age timer and its injector, with the services it built. */
export function discardPreparedChain(prepared: CraftPreparedRouteChain): void {
  prepared.cancelExpiry();
  prepared.injector.destroy();
}

/** What an outlet takes from {@link takePreparedChain}. */
export interface TakenPreparedChain {
  /**
   * The chain's outcome. `null` when the outlet has to run the steps: the level
   * has none, or the chain does not come from the activation under way.
   */
  readonly outcome: Promise<CraftRouteLevelsOutcome> | null;
  /** Set when the outlet also adopts the injector, with its signals: one instance, one lifetime. */
  readonly adopted: CraftPreparedRouteChain | null;
  /** The levels the outcome is for. */
  readonly levels: readonly CraftRouteLevel[];
  /**
   * Set when the outlet was mounted in time to use the chain: the page it
   * commits is the one the chains below were prepared to wait for.
   */
  readonly page?: CraftPageRender;
}

/**
 * The level prepared for `match`, for the outlet that activates it. It is taken
 * out of the cache whatever the answer, so a level is taken once; one that is
 * not taken whole is discarded (its injector destroyed) and the outlet starts
 * from scratch on the normal path.
 *
 * It is taken only if it is younger than {@link PREPARED_CHAIN_MAX_AGE_MS},
 * was prepared for the very URL being activated (path, query, hash) and is the
 * same activation (same route, same params for that route).
 *
 * The chains of an activation are for the outlets its pages mount as they
 * render. An outlet opened later (behind a button, after a lazy load) would
 * answer with what was true when the navigation happened.
 *
 * A chain of `router.preload`, of an activation that was left, or taken after
 * the render of the page above it ended, never says
 * whether a page is allowed: under `parent` the outlet adopts its injector with
 * no outcome and runs every step again, and under another injector nothing is
 * taken. A chain of the activation under way:
 * - prepared under `parent`, the injector the outlet creates its own under:
 *   the outlet adopts the injector, the signals and the outcome;
 * - prepared under another injector (a nested level is prepared before its
 *   outlet exists, under the injector of the route above): the tree would not
 *   be the one the outlet renders in, so the injector is not adopted. If the
 *   route declares no providers of its own there is no instance to split, and the
 *   outlet takes the outcome alone (the injector is destroyed once it
 *   settles); otherwise nothing is taken.
 *
 * `ɵownProviders` (see host/craft-router-runtime.ts for the full rationale) is
 * what separates the two last cases: the wiring is on every route, only the
 * marker says the user declared state. Do not unify the paths: discarding
 * always would serialize nested `holdUntil`s, taking the outcome alone always
 * would split the instance of a route that owns providers.
 */
export function takePreparedChain(
  chains: CraftPreparedRouteChains,
  match: CraftMatch,
  url: string,
  now: number,
  isSameActivation: (a: CraftMatch, b: CraftMatch) => boolean,
  parent: CraftInjector,
): TakenPreparedChain | null {
  const prepared = chains.get(match.route);
  chains.delete(match.route);
  if (!prepared) return null;
  if (
    prepared.url !== url ||
    now - prepared.at > PREPARED_CHAIN_MAX_AGE_MS ||
    prepared.injector.destroyed ||
    !isSameActivation(prepared.match, match)
  ) {
    discardPreparedChain(prepared);
    return null;
  }
  prepared.cancelExpiry();
  const { levels } = prepared.scope;
  // A preload, an activation since left, or one whose page above is already
  // shown, prepares: it never authorizes.
  const { parentPage, page } = prepared;
  if (
    !prepared.isCurrentActivation?.() ||
    (parentPage && parentPage.state !== 'rendering')
  ) {
    if (prepared.parent !== parent) {
      discardPreparedChain(prepared);
      return null;
    }
    // The steps run again and note what they read themselves: the earlier run,
    // which may not be over, keeps its own notes.
    const scope = {
      ...prepared.scope,
      levels: levels.map((level) => ({
        ...level,
        reads: new Set<string>(),
        awaited: new Set<object>(),
      })),
    };
    return {
      outcome: null,
      adopted: { ...prepared, outcome: null, scope },
      levels: scope.levels,
    };
  }
  if (prepared.parent === parent) {
    return { outcome: prepared.outcome, adopted: prepared, levels, page };
  }
  // Another parent, no providers of its own: keep the outcome, drop the injector.
  if (prepared.outcome && !levels.some(({ route }) => route.ɵownProviders)) {
    const release = () => prepared.injector.destroy();
    void prepared.outcome.then(release, release);
    return { outcome: prepared.outcome, adopted: null, levels };
  }
  discardPreparedChain(prepared);
  return null;
}
