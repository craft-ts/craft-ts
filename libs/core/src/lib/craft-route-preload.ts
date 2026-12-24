import { CraftInjector } from './host/craft-compat';
import { craftSignal, type CraftWritableSignal } from './host/craft-signal';
import {
  sliceCraftMatchForOutlet,
  type CraftMatch,
} from './host/craft-router-runtime';
import { isCraftException } from './craft-exception';
import type { RouteChainOutcome } from './craft-guard-runtime';
import {
  refusalOf,
  runCraftRouteChainAsync,
  type CraftRouteStage,
} from './craft-guard-runtime';
import {
  getCraftRouteMeta,
  type CraftRouteMeta,
  type CraftRouteStepFactory,
} from './craft-route-meta';
import {
  provideCraftChildMatch,
  provideCraftMatch,
  provideCraftPreparedRouteChains,
  type CraftPreparedRouteChain,
  type CraftPreparedRouteChains,
} from './craft-router-tokens';
import type { CraftTemporalRuntime } from './temporal-runtime';
import type { CraftRouter } from './craft-router';

/** How long a chain started ahead of time stays usable (the preload cache of TanStack Router: 30 s). */
export const PREPARED_CHAIN_MAX_AGE_MS = 30_000;

/** The route chain steps of `activated` as its outlet runs them, with the guards of the skipped ancestors. */
export function routeMetaFor(
  fullMatch: CraftMatch,
  activated: CraftMatch,
): CraftRouteMeta | null {
  const leafMeta = getCraftRouteMeta(
    (activated.route.data ?? activated.data) as Record<
      string | symbol,
      unknown
    >,
  );
  return composeRouteMetas(
    collectAncestorGuardMetas(fullMatch, activated),
    leafMeta ?? null,
  );
}

function collectAncestorGuardMetas(
  fullMatch: CraftMatch,
  activated: CraftMatch,
): CraftRouteMeta[] {
  const index = fullMatch.routes.indexOf(activated.route);
  if (index <= 0) {
    return [];
  }
  const metas: CraftRouteMeta[] = [];
  for (const route of fullMatch.routes.slice(0, index)) {
    const meta = getCraftRouteMeta(
      route.data as Record<string | symbol, unknown> | undefined,
    );
    if (meta?.match || meta?.guard) {
      metas.push(meta);
    }
  }
  return metas;
}

function composeRouteMetas(
  ancestors: CraftRouteMeta[],
  leaf: CraftRouteMeta | null,
): CraftRouteMeta | null {
  if (ancestors.length === 0) {
    return leaf;
  }
  const guard: CraftRouteStepFactory = function* (route, state) {
    const stages: [CraftRouteStage, CraftRouteStepFactory | undefined][] = [
      ...ancestors.flatMap((ancestor): typeof stages => [
        ['match', ancestor.match],
        ['guard', ancestor.guard],
      ]),
      ['match', leaf?.match],
    ];
    for (const [stage, step] of stages) {
      if (!step) continue;
      const answer = yield* step(route, state);
      if (isCraftException(answer)) return answer;
      const refusal = refusalOf(stage, answer);
      // Judged here: what is not an answer for a `canMatch` could be one for
      // the `canActivate` these stages are merged into.
      if (refusal?.kind === 'thrownError') throw refusal.error;
      if (refusal) return answer;
    }
    return leaf?.guard ? yield* leaf.guard(route, state) : true;
  };
  const handleExceptions = Object.assign(
    {},
    ...ancestors.map((ancestor) => ancestor.handleExceptions),
    leaf?.handleExceptions,
  );
  if (!leaf) {
    return {
      match: undefined,
      guard,
      handleExceptions,
      guardDataSink: null,
      exceptionSinks: {},
      reactiveGuards: false,
    };
  }
  return {
    ...leaf,
    match: undefined,
    guard,
    handleExceptions,
  };
}

/** The injector an outlet gives the route it activates: its match signals, the shared holder and the route providers. */
export function createRouteInjector(
  activated: CraftMatch,
  liveMatch: CraftWritableSignal<CraftMatch>,
  childMatch: CraftWritableSignal<CraftMatch | null>,
  parent: CraftInjector,
  chains: CraftPreparedRouteChains,
): CraftInjector {
  const routeProviders = activated.route.providers;
  return CraftInjector.create({
    providers: [
      provideCraftMatch(liveMatch),
      provideCraftChildMatch(childMatch),
      provideCraftPreparedRouteChains(chains),
      ...(Array.isArray(routeProviders) ? (routeProviders as never[]) : []),
    ],
    parent,
    name: 'CraftRouterOutlet',
  });
}

/** The snapshots a route's guards and holdUntil receive. */
export function matchToSnapshot(match: CraftMatch): {
  params: Record<string, string>;
  queryParams: Record<string, string | string[]>;
  data: Record<string | symbol, unknown>;
  url: unknown[];
  routeConfig: { path: string };
  pathFromRoot: unknown[];
  component: unknown;
} {
  return {
    params: match.params,
    queryParams: match.queryParams,
    data: match.data,
    url: [],
    routeConfig: { path: match.route.path },
    pathFromRoot: match.routes.map((route) => ({
      params: match.params,
      data: route.data ?? {},
      queryParams: match.queryParams,
      routeConfig: route,
    })),
    component: match.route.component,
  };
}

/** Starts one route's `canMatch` → `canActivate` → `holdUntil` chain. */
export function startRouteChain(
  runner: typeof runCraftRouteChainAsync,
  router: CraftRouter,
  match: CraftMatch,
  meta: CraftRouteMeta,
  injector: CraftInjector,
  phase: 'enter' | 'active',
  afterGuards?: (guardData: unknown) => void,
): Promise<RouteChainOutcome> {
  const routeSnapshot = matchToSnapshot(match);
  const stateSnapshot = { url: router.url, root: routeSnapshot };
  return runner(
    {
      match: meta.match?.(routeSnapshot as never, stateSnapshot as never),
      guard: meta.guard?.(routeSnapshot as never, stateSnapshot as never),
      holdUntil:
        phase === 'enter'
          ? meta.holdUntil?.(routeSnapshot as never, stateSnapshot as never)
          : undefined,
      afterGuards,
    },
    injector,
    router,
    meta.handleExceptions,
    phase,
  );
}

export interface PrepareRouteChainsContext {
  readonly runner: typeof runCraftRouteChainAsync;
  readonly router: CraftRouter;
  readonly chains: CraftPreparedRouteChains;
  /** The URL the chains are for; an outlet only adopts a chain prepared for its own URL. */
  readonly url: string;
  readonly now: () => number;
  /** Times the age limit of the levels that are never adopted. */
  readonly temporal: CraftTemporalRuntime;
}

/**
 * Starts, level by level, the chains of the routes below `incoming`, each as
 * soon as the guards of the level above have passed (the guards stay top-down;
 * the holds overlap). A level runs in an injector built like the one its
 * outlet will create, and the outlet that activates it adopts that injector
 * with the outcome (see {@link takePreparedChain}), so the route providers
 * have one instance and one lifetime; a level never adopted is discarded with
 * its injector. A level marked `resolveAfterParent`, and everything under it,
 * is left to its outlet. Resolves once every chain it started has settled.
 */
export async function prepareRouteChains(
  context: PrepareRouteChainsContext,
  incoming: CraftMatch | null,
  parent: CraftInjector,
  honorResolveAfterParent = true,
): Promise<void> {
  if (!incoming) return;
  const { activated, child } = sliceCraftMatchForOutlet(incoming);
  const meta = routeMetaFor(incoming, activated);
  if (honorResolveAfterParent && meta?.resolveAfterParent) return;
  const liveMatch = craftSignal(activated);
  const childMatch = craftSignal(child);
  const injector = createRouteInjector(
    activated,
    liveMatch,
    childMatch,
    parent,
    context.chains,
  );
  // A level that produces guard data publishes it when its outlet commits it:
  // a chain prepared below it would read the data of an earlier activation, so
  // what is under it is left to its own outlets.
  const descend = () =>
    meta?.guardDataSink
      ? Promise.resolve()
      : prepareRouteChains(context, child, injector);
  let below: Promise<void> = Promise.resolve();
  const outcome =
    meta && (meta.match || meta.guard || meta.holdUntil)
      ? startRouteChain(
          context.runner,
          context.router,
          activated,
          meta,
          injector,
          'enter',
          () => {
            below = descend();
          },
        ).catch((error): RouteChainOutcome => ({ kind: 'thrownError', error }))
      : null;
  registerPreparedChain(context, activated.route, {
    url: context.url,
    match: activated,
    outcome,
    at: context.now(),
    injector,
    parent,
    liveMatch,
    childMatch,
  });
  if (!outcome) return descend();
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
  /** The chain's outcome, or `null` for a level without guard or holdUntil. */
  readonly outcome: Promise<unknown> | null;
  /** Set when the outlet also adopts the injector, with its signals: one instance, one lifetime. */
  readonly adopted: CraftPreparedRouteChain | null;
}

/**
 * The level prepared for `match`, for the outlet that activates it. It is taken
 * out of the cache whatever the answer, so a level is taken once; one that is
 * not taken whole is discarded (its injector destroyed) and the outlet starts
 * from scratch on the normal path.
 *
 * It is taken only if it is younger than {@link PREPARED_CHAIN_MAX_AGE_MS},
 * was prepared for the very URL being activated (path, query, hash) and is the
 * same activation (same route, same params for that route). Then:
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
  if (prepared.parent === parent) {
    return { outcome: prepared.outcome, adopted: prepared };
  }
  // Another parent, no providers of its own: keep the outcome, drop the injector.
  if (prepared.outcome && !match.route.ɵownProviders) {
    const release = () => prepared.injector.destroy();
    void prepared.outcome.then(release, release);
    return { outcome: prepared.outcome, adopted: null };
  }
  discardPreparedChain(prepared);
  return null;
}
