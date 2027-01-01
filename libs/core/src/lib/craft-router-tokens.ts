import { ɵcraftValueService } from './craft-service';
import type { ɵCraftNavigationWait } from './craft-navigation-settle';
import { ɵcraftAppState } from './host/craft-app-state';
import type {
  CraftCompiledRoute,
  CraftHistory as RuntimeCraftHistory,
  CraftLocation as RuntimeCraftLocation,
  CraftMatch as RuntimeCraftMatch,
} from './host/craft-router-runtime';
import type { CraftSignal, CraftWritableSignal } from './host/craft-signal';
import type { CraftInjector } from './host/craft-compat';
import type {
  CraftRouteLevelsOutcome,
  CraftRouteScope,
} from './craft-route-levels';
import { craftSignal, craftWatch, isCraftSignal } from './host/craft-signal';
import {
  findUnresolvedLoadChildrenRoute,
  matchCraftRoutes,
  matchCraftRoutesAsync,
  ownCraftRoutes,
  serializeLocation,
  splitPath,
} from './host/craft-router-runtime';
import { CraftPlatform } from './craft-platform';

export type CraftHistory = RuntimeCraftHistory;
export type CraftLocation = RuntimeCraftLocation;
export type CraftMatch = RuntimeCraftMatch;

export type CraftUrlTree = {
  readonly __craftUrlTree: true;
  toString(): string;
};

export type CraftRouterEvent = {
  readonly type: 'NavigationStart' | 'NavigationEnd';
  readonly url: string;
  /** Shared by the start, commit, and rendered route activation for one navigation. */
  readonly navigationId?: number;
  /** Set when the browser changed the active history entry. */
  readonly trigger?: 'history';
};

export type CraftRouterEvents = {
  subscribe(fn: (event: CraftRouterEvent) => void): { unsubscribe(): void };
};

export type CraftNavigationExtras = {
  replaceUrl?: boolean;
  skipLocationChange?: boolean;
  state?: Record<string, unknown>;
  queryParamsHandling?: 'merge' | 'preserve' | '';
  fragment?: string | null;
  preserveFragment?: boolean;
  /** Internal: the answer of a guard, which no navigation blocker may hold. */
  ɵignoreBlockers?: true | 'keeps-held';
  /**
   * Internal: the answer of a guard, with the wait of the activation it answers
   * for. It does not open a wait of its own.
   */
  ɵanswers?: ɵCraftNavigationWait | null;
  /**
   * Internal: called when this navigation is not made for now: a blocker holds
   * it, or, for a page coming back, a move of `proceed()` is on its way.
   */
  ɵonHeld?: () => void;
};

export type CraftNavigation = { extras?: CraftNavigationExtras };

export type CraftRouterNavigationApi = {
  readonly url: string;
  readonly events?: CraftRouterEvents;
  createUrlTree(input: {
    to: string;
    params?: Record<string, unknown>;
    queryParams?: Record<string, string | string[]> | null;
    fragment?: string | null;
  }): CraftUrlTree;
  navigate(
    input: {
      to: string;
      params?: Record<string, unknown>;
      queryParams?: Record<string, string | string[]> | null;
      fragment?: string | null;
    } & CraftNavigationExtras,
  ): Promise<boolean>;
  navigateByUrl(
    url: string | CraftUrlTree | { to: string },
    extras?: CraftNavigationExtras,
  ): Promise<boolean>;
  serializeUrl(tree: CraftUrlTree): string;
  getCurrentNavigation(): CraftNavigation | null;
};

const craftHistoryService = ɵcraftValueService(
  { name: 'CraftHistory', providedIn: 'toProvide' },
  function* (inputs: { $provided?: CraftHistory | (() => CraftHistory) }) {
    const provided = inputs.$provided
      ? typeof inputs.$provided === 'function'
        ? inputs.$provided()
        : inputs.$provided
      : undefined;
    if (provided) return provided;
    const platform = yield* CraftPlatform();
    return platform.history;
  },
) as unknown as {
  CraftHistory: () => Generator<never, CraftHistory, unknown>;
  provideCraftHistory: (value: CraftHistory | (() => CraftHistory)) => unknown;
  CRAFT_HISTORY_META_DATA: { inject(): CraftHistory };
};

const craftCompiledRoutesService = ɵcraftValueService(
  { name: 'CraftCompiledRoutes', providedIn: 'toProvide' },
  (inputs: { $provided: readonly CraftCompiledRoute[] }) =>
    ownCraftRoutes(inputs.$provided),
) as unknown as {
  CraftCompiledRoutes: () => Generator<
    never,
    readonly CraftCompiledRoute[],
    unknown
  >;
  provideCraftCompiledRoutes: (value: readonly CraftCompiledRoute[]) => unknown;
  CRAFT_COMPILED_ROUTES_META_DATA: {
    inject(): readonly CraftCompiledRoute[];
  };
};

const craftLocationService = ɵcraftValueService(
  { name: 'CraftLocation', providedIn: 'toProvide' },
  function* (inputs: {
    $provided?:
      | CraftWritableSignal<CraftLocation>
      | (() => CraftWritableSignal<CraftLocation>);
  }) {
    if (inputs.$provided) {
      return isCraftSignal(inputs.$provided)
        ? inputs.$provided
        : (inputs.$provided as () => CraftWritableSignal<CraftLocation>)();
    }
    const history = yield* CraftHistory();
    const location = craftSignal(history.get());
    const stop = history.listen((next: CraftLocation) => location.set(next));
    return location;
  },
) as unknown as {
  CraftLocation: () => Generator<
    unknown,
    CraftWritableSignal<CraftLocation>,
    unknown
  >;
  provideCraftLocation: (
    value:
      | CraftWritableSignal<CraftLocation>
      | (() => CraftWritableSignal<CraftLocation>),
  ) => unknown;
  CRAFT_LOCATION_META_DATA: {
    inject(): CraftWritableSignal<CraftLocation>;
  };
};

const craftMatchService = ɵcraftValueService(
  { name: 'CraftMatch', providedIn: 'toProvide' },
  function* (inputs: {
    $provided?:
      | CraftSignal<CraftMatch | null>
      | (() => CraftSignal<CraftMatch | null>);
  }) {
    const provided = inputs.$provided
      ? isCraftSignal(inputs.$provided)
        ? inputs.$provided
        : inputs.$provided()
      : undefined;
    if (provided) return provided;

    const location = yield* CraftLocation();
    const compiled = yield* CraftCompiledRoutes();
    const history = yield* CraftHistory();
    const match = craftSignal<CraftMatch | null>(null);
    let generation = 0;
    craftWatch(() => {
      const nextLocation = location();
      const current = ++generation;
      const syncMatch = matchCraftRoutes(compiled, nextLocation);
      const pending = findUnresolvedLoadChildrenRoute(
        compiled,
        splitPath(syncMatch?.pathname || nextLocation.pathname || '/'),
      );
      if (pending) {
        void matchCraftRoutesAsync(compiled, nextLocation).then((resolved) => {
          if (current === generation) match.set(resolved);
        });
        return;
      }
      match.set(syncMatch);
      if (
        syncMatch?.route.redirectTo &&
        typeof syncMatch.route.redirectTo === 'string'
      ) {
        const target = syncMatch.route.redirectTo;
        if (target !== serializeLocation(nextLocation)) {
          history.replace(target, history.getState());
        }
      }
    });
    return match;
  },
) as unknown as {
  CraftMatch: () => Generator<never, CraftSignal<CraftMatch | null>, unknown>;
  provideCraftMatch: (
    value:
      | CraftSignal<CraftMatch | null>
      | (() => CraftSignal<CraftMatch | null>),
  ) => unknown;
  CRAFT_MATCH_META_DATA: {
    inject(): CraftSignal<CraftMatch | null>;
  };
};

const craftChildMatchService = ɵcraftValueService(
  { name: 'CraftChildMatch', providedIn: 'toProvide' },
  function* (inputs: { $provided: CraftSignal<CraftMatch | null> }) {
    return inputs.$provided;
  },
) as unknown as {
  CraftChildMatch: () => Generator<
    never,
    CraftSignal<CraftMatch | null>,
    unknown
  >;
  provideCraftChildMatch: (value: CraftSignal<CraftMatch | null>) => unknown;
  CRAFT_CHILD_MATCH_META_DATA: {
    inject(): CraftSignal<CraftMatch | null>;
  };
};

/**
 * A route level started ahead of its outlet: the injector it runs in, its
 * signals and, for a level with guards or holds, the chain's outcome. The
 * outlet that activates the same route for the same URL under the same parent
 * adopts the level; its outcome is used only while the activation that started
 * it is under way, never for a preload. A level never adopted is discarded, and
 * its injector destroyed, once it is too old (see `takePreparedChain`).
 */
export interface CraftPreparedRouteChain {
  readonly url: string;
  readonly match: CraftMatch;
  /** `null` for a level without guard or resolve: there is nothing to adopt but its injector. */
  readonly outcome: Promise<CraftRouteLevelsOutcome> | null;
  /** When the chain was started (`Date.now()`). */
  readonly at: number;
  /**
   * `null` for a chain of `router.preload`, started before the navigation.
   * Otherwise, whether the activation that started the chain is still under
   * way: `outcome` may let a page in only then, and only while `parentPage` is
   * rendering.
   */
  readonly isCurrentActivation: (() => boolean) | null;
  /**
   * The page of the level above: only an outlet mounted by its render may use
   * `outcome`. `null` when no page is followed (a preload).
   */
  readonly parentPage: CraftPageRender | null;
  /** The page of this level, which the chains of the levels below wait for. */
  readonly page: CraftPageRender;
  /** Every level of the activation: what an adopting outlet takes. */
  readonly scope: CraftRouteScope;
  /** The outermost injector of `scope`: destroying it destroys every level. */
  readonly injector: CraftInjector;
  /** The injector `injector` was created under; the adopting outlet must sit under the same one. */
  readonly parent: CraftInjector;
  /** Drops the age limit timer (the level was adopted or is being discarded). */
  readonly cancelExpiry: () => void;
}

/**
 * The outlets of one application, told when the address leaves the route they
 * were given while the router cannot say yet what replaces it (a
 * `loadChildren`, a computed `redirectTo`): the match does not change, so
 * nothing else would tell them.
 */
export const CRAFT_ADDRESS_LEFT_LISTENERS = ɵcraftAppState(
  'CraftAddressLeftListeners',
  () => new Set<() => void>(),
);

/**
 * The outlets of one application, told when what replaced the address turns out
 * to end on no route (a `loadChildren` that failed, a computed `redirectTo`
 * that sends nowhere): the page left on screen is the page again.
 */
export const CRAFT_ADDRESS_ENDED_NOWHERE_LISTENERS = ɵcraftAppState(
  'CraftAddressEndedNowhereListeners',
  () => new Set<(cause: 'children' | 'redirection') => void>(),
);

/** Where the page of an activation is in its first render. */
export interface CraftPageRender {
  state: 'awaited' | 'rendering' | 'rendered';
}

/** Chains started ahead of their outlet, keyed by the route they will activate. */
export type CraftPreparedRouteChains = Map<
  CraftCompiledRoute,
  CraftPreparedRouteChain
> & {
  /**
   * The injector the outlet of the top level mounts its route under. The router
   * prepares the first level of a preload under it, since that is the parent
   * the outlet will give the route it activates (the injector the router lives
   * in is not that one: the outlet is a component, under its own injector).
   */
  outletParent?: CraftInjector;
};

const craftPreparedRouteChainsService = ɵcraftValueService(
  { name: 'CraftPreparedRouteChains', providedIn: 'toProvide' },
  function* (inputs: {
    $provided: CraftPreparedRouteChains | (() => CraftPreparedRouteChains);
  }) {
    return typeof inputs.$provided === 'function'
      ? inputs.$provided()
      : inputs.$provided;
  },
) as unknown as {
  provideCraftPreparedRouteChains: (
    value: CraftPreparedRouteChains | (() => CraftPreparedRouteChains),
  ) => unknown;
  CRAFT_PREPARED_ROUTE_CHAINS_META_DATA: { inject(): CraftPreparedRouteChains };
};

export const provideCraftPreparedRouteChains = (
  value: CraftPreparedRouteChains | (() => CraftPreparedRouteChains),
): unknown =>
  craftPreparedRouteChainsService.provideCraftPreparedRouteChains(value);
export const ɵinjectCraftPreparedRouteChains = () => {
  try {
    return craftPreparedRouteChainsService.CRAFT_PREPARED_ROUTE_CHAINS_META_DATA.inject();
  } catch {
    return null;
  }
};

const craftRouterRuntimeService = ɵcraftValueService(
  { name: 'CraftRouterRuntime', providedIn: 'toProvide' },
  function* (inputs: {
    $provided: CraftRouterNavigationApi | (() => CraftRouterNavigationApi);
  }) {
    return typeof inputs.$provided === 'function'
      ? inputs.$provided()
      : inputs.$provided;
  },
) as unknown as {
  CraftRouterRuntime: () => Generator<never, CraftRouterNavigationApi, unknown>;
  provideCraftRouterRuntime: (
    value: CraftRouterNavigationApi | (() => CraftRouterNavigationApi),
  ) => unknown;
  CRAFT_ROUTER_RUNTIME_META_DATA: {
    inject(): CraftRouterNavigationApi;
  };
};

export const CraftHistory = craftHistoryService.CraftHistory;
export const provideCraftHistory = (
  value: CraftHistory | (() => CraftHistory),
): unknown => craftHistoryService.provideCraftHistory(value);
export const ɵinjectCraftHistory = () => {
  try {
    return craftHistoryService.CRAFT_HISTORY_META_DATA.inject() as CraftHistory;
  } catch {
    return null;
  }
};

export const CraftLocation = craftLocationService.CraftLocation;
export const provideCraftLocation = (
  value:
    | CraftWritableSignal<CraftLocation>
    | (() => CraftWritableSignal<CraftLocation>),
): unknown => craftLocationService.provideCraftLocation(value);
export const ɵinjectCraftLocation = () => {
  try {
    return craftLocationService.CRAFT_LOCATION_META_DATA.inject() as CraftWritableSignal<CraftLocation>;
  } catch {
    return null;
  }
};

export const CraftMatch = craftMatchService.CraftMatch;
export const provideCraftMatch = (
  value:
    | CraftSignal<CraftMatch | null>
    | (() => CraftSignal<CraftMatch | null>),
): unknown => craftMatchService.provideCraftMatch(value);
export const ɵinjectCraftMatch = () => {
  try {
    return craftMatchService.CRAFT_MATCH_META_DATA.inject() as CraftSignal<CraftMatch | null>;
  } catch {
    return null;
  }
};

export const CraftChildMatch = craftChildMatchService.CraftChildMatch;
export const provideCraftChildMatch = (
  value: CraftSignal<CraftMatch | null>,
): unknown => craftChildMatchService.provideCraftChildMatch(value);
export const ɵinjectCraftChildMatch = () => {
  try {
    return craftChildMatchService.CRAFT_CHILD_MATCH_META_DATA.inject() as CraftSignal<CraftMatch | null>;
  } catch {
    return null;
  }
};

export const CraftCompiledRoutes =
  craftCompiledRoutesService.CraftCompiledRoutes;
export const provideCraftCompiledRoutes = (
  value: readonly CraftCompiledRoute[],
): unknown => craftCompiledRoutesService.provideCraftCompiledRoutes(value);
export const ɵinjectCraftCompiledRoutes = () => {
  try {
    return craftCompiledRoutesService.CRAFT_COMPILED_ROUTES_META_DATA.inject() as readonly CraftCompiledRoute[];
  } catch {
    return [] as readonly CraftCompiledRoute[];
  }
};

export const CraftRouterRuntime = craftRouterRuntimeService.CraftRouterRuntime;
export const provideCraftRouterRuntimeValue = (
  value: CraftRouterNavigationApi | (() => CraftRouterNavigationApi),
): unknown => craftRouterRuntimeService.provideCraftRouterRuntime(value);
export const ɵinjectCraftRouterRuntime = () => {
  try {
    return craftRouterRuntimeService.CRAFT_ROUTER_RUNTIME_META_DATA.inject() as CraftRouterNavigationApi;
  } catch {
    return null;
  }
};
