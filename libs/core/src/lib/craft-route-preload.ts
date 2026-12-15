import { CraftInjector } from './host/craft-compat';
import { craftSignal, type CraftWritableSignal } from './host/craft-signal';
import {
  sliceCraftMatchForOutlet,
  type CraftMatch,
} from './host/craft-router-runtime';
import type { RouteChainOutcome } from './craft-guard-runtime';
import { runCraftRouteChainAsync } from './craft-guard-runtime';
import {
  getCraftRouteMeta,
  type CraftRouteMeta,
  type CraftRouteStepFactory,
} from './craft-route-meta';
import {
  provideCraftChildMatch,
  provideCraftMatch,
  provideCraftPreparedRouteChains,
  type CraftPreparedRouteChains,
} from './craft-router-tokens';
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
    for (const ancestor of ancestors) {
      if (ancestor.match) {
        const matchResult = yield* ancestor.match(route, state);
        if (matchResult === false) {
          return false;
        }
      }
      if (ancestor.guard) {
        const guardResult = yield* ancestor.guard(route, state);
        if (guardResult === false) {
          return false;
        }
      }
    }
    if (leaf?.match) {
      const matchResult = yield* leaf.match(route, state);
      if (matchResult === false) {
        return false;
      }
    }
    if (leaf?.guard) {
      return yield* leaf.guard(route, state);
    }
    return true;
  };
  if (!leaf) {
    return {
      match: undefined,
      guard,
      resolve: undefined,
      handleExceptions: Object.assign(
        {},
        ...ancestors.map((ancestor) => ancestor.handleExceptions),
      ),
      guardDataSink: null,
      resolveDataSink: null,
      exceptionSinks: {},
      reactiveGuards: false,
    };
  }
  return {
    ...leaf,
    match: undefined,
    guard,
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

/** The snapshots a route's guards and resolve receive. */
export function matchToSnapshot(match: CraftMatch): {
  params: Record<string, string>;
  queryParams: Record<string, string>;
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

/** Starts one route's `canMatch` → `canActivate` → `resolve` chain. */
export function startRouteChain(
  runner: typeof runCraftRouteChainAsync,
  router: CraftRouter,
  match: CraftMatch,
  meta: CraftRouteMeta,
  injector: CraftInjector,
  phase: 'enter' | 'active',
  afterGuards?: () => void,
): Promise<RouteChainOutcome> {
  const routeSnapshot = matchToSnapshot(match);
  const stateSnapshot = { url: router.url, root: routeSnapshot };
  return runner(
    {
      match: meta.match?.(routeSnapshot as never, stateSnapshot as never),
      guard: meta.guard?.(routeSnapshot as never, stateSnapshot as never),
      resolve:
        phase === 'enter'
          ? meta.resolve?.(routeSnapshot as never, stateSnapshot as never)
          : undefined,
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
}

/**
 * Starts, level by level, the chains of the routes below `incoming`, each as
 * soon as the guards of the level above have passed (the guards stay top-down;
 * the resolves overlap). A chain runs in an injector built like the one its
 * outlet will create, so its outcome can be adopted by that outlet (see
 * {@link takePreparedChain}); a level marked `resolveAfterParent`, and
 * everything under it, is left to its outlet. Resolves once every chain it
 * started has settled.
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
  const injector = createRouteInjector(
    activated,
    craftSignal(activated),
    craftSignal(child),
    parent,
    context.chains,
  );
  const descend = () => prepareRouteChains(context, child, injector);
  if (!meta || !(meta.match || meta.guard || meta.resolve || meta.holdUntil)) {
    return descend();
  }
  let below: Promise<void> = Promise.resolve();
  const outcome = startRouteChain(
    context.runner,
    context.router,
    activated,
    meta,
    injector,
    'enter',
    () => {
      below = descend();
    },
  ).catch((error): RouteChainOutcome => ({ kind: 'thrownError', error }));
  context.chains.set(activated.route, {
    url: context.url,
    match: activated,
    outcome,
    at: context.now(),
  });
  await outcome;
  await below;
}

/**
 * The chain prepared for `match`, if one is still fresh and was made for the
 * URL being activated. It is consumed: an outlet adopts it once. A chain that
 * threw is not adopted (the outlet runs it again), since the early run may
 * simply have lacked what only the displayed parent provides.
 */
export function takePreparedChain(
  chains: CraftPreparedRouteChains,
  match: CraftMatch,
  url: string,
  now: number,
  isSameActivation: (a: CraftMatch, b: CraftMatch) => boolean,
): Promise<RouteChainOutcome> | null {
  const prepared = chains.get(match.route);
  chains.delete(match.route);
  return prepared &&
    prepared.url === url &&
    now - prepared.at <= PREPARED_CHAIN_MAX_AGE_MS &&
    isSameActivation(prepared.match, match)
    ? (prepared.outcome as Promise<RouteChainOutcome>)
    : null;
}
