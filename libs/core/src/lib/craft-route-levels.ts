import type {
  RouteChainOutcome,
  runCraftRouteChainAsync,
} from './craft-guard-runtime';
import { ɵcraftRouteStepProgram } from './craft-route-step';
import { getCraftRouteMeta, type CraftRouteMeta } from './craft-route-meta';
import {
  provideCraftChildMatch,
  provideCraftMatch,
  provideCraftPreparedRouteChains,
  type CraftPreparedRouteChains,
} from './craft-router-tokens';
import {
  mustReplay,
  trackReads,
  trackUrlRead,
  type CraftRouteReads,
} from './craft-route-replay';
import type { CraftRouter } from './craft-router';
import { CraftInjector } from './host/craft-compat';
import {
  serializeLocation,
  sliceCraftMatchForOutlet,
  type CraftCompiledRoute,
  type CraftMatch,
} from './host/craft-router-runtime';
import {
  craftComputed,
  craftSignal,
  untracked,
  type CraftSignal,
  type CraftWritableSignal,
} from './host/craft-signal';

/**
 * One outlet displays one component, but answers for several routes: the
 * groups above the route that has the component, that route, and the routes
 * below it that no outlet will ever display (they have no component). Each one
 * that declares a step or providers is a level, with its own injector, its own
 * handlers and its own data. The levels run from the root to the leaf.
 */
export interface CraftRouteLevel {
  readonly route: CraftCompiledRoute;
  readonly meta: CraftRouteMeta | null;
  /** The match as this route sees it: it starts at this route. */
  readonly match: CraftSignal<CraftMatch>;
  readonly injector: CraftInjector;
  /** What its steps read of the address so far. */
  readonly reads: CraftRouteReads;
  /** What its guard waited for when the page was entered. */
  readonly awaited: Set<object>;
}

/** What one activation of an outlet lives in. */
export interface CraftRouteScope {
  readonly incoming: CraftWritableSignal<CraftMatch>;
  readonly levels: readonly CraftRouteLevel[];
  /** The injector of the route that has the component. */
  readonly injector: CraftInjector;
  readonly activatedMatch: CraftSignal<CraftMatch>;
  readonly childMatch: CraftSignal<CraftMatch | null>;
  /** The outermost injector: destroying it destroys those of every level. */
  readonly root: CraftInjector;
}

interface LevelPlan {
  readonly route: CraftCompiledRoute;
  readonly meta: CraftRouteMeta | null;
  readonly position: 'above' | 'activated' | 'below';
}

function hasSteps(meta: CraftRouteMeta | null | undefined): boolean {
  return !!(meta && (meta.match || meta.guard || meta.holdUntil));
}

function displayOnly({
  pendingComponent,
  errorComponent,
  stayMs,
  blankMs,
  pendingMinMs,
  withLoaderViewTransitionImage,
}: CraftRouteMeta): CraftRouteMeta {
  return {
    pendingComponent,
    errorComponent,
    stayMs,
    blankMs,
    pendingMinMs,
    withLoaderViewTransitionImage,
    handleExceptions: {},
    guardDataSink: null,
    exceptionSinks: {},
    reactiveGuards: false,
  };
}

/** The levels an outlet runs for `incoming`: a pure function of the match. */
export function planRouteLevels(incoming: CraftMatch): readonly LevelPlan[] {
  const { activated, child } = sliceCraftMatchForOutlet(incoming);
  const index = incoming.routes.indexOf(activated.route);
  const own = (route: CraftCompiledRoute) =>
    getCraftRouteMeta(route.data) ?? null;
  const above = incoming.routes
    .slice(0, Math.max(index, 0))
    .map((route) => ({ route, meta: own(route), position: 'above' as const }))
    .filter(
      ({ route, meta }) =>
        // A `head` or a `navigateWhen` is read with the injector of its route.
        hasSteps(meta) ||
        route.ɵownProviders ||
        meta?.head ||
        meta?.navigateWhen,
    );
  const below = child
    ? []
    : incoming.routes
        .slice(index + 1)
        .map((route) => ({
          route,
          meta: own(route),
          position: 'below' as const,
        }))
        .filter(
          ({ meta }) => hasSteps(meta) || meta?.head || meta?.navigateWhen,
        );
  let meta = own(activated.route);
  if (!activated.route.data) {
    // A route without `data` answers for what the match merged, unless the
    // route it comes from already is a level, here or in the nested outlet.
    const merged = getCraftRouteMeta(activated.data) ?? null;
    if (
      ![...above, ...below].some((level) => level.meta === merged) &&
      !child?.routes.some((route) => own(route) === merged)
    ) {
      // Only how to wait and fail is inherited. The steps of an ancestor the
      // outlet does not see have already run in the outlet above.
      meta = merged && displayOnly(merged);
    }
  }
  return [
    ...above,
    { route: activated.route, meta, position: 'activated' },
    ...below,
  ];
}

/** Builds the injectors of the levels, each under the one above it. */
export function createRouteScope(
  match: CraftMatch,
  parent: CraftInjector,
  chains: CraftPreparedRouteChains,
  /** The levels whose outcome is used here, and what their steps read with it. */
  prepared: readonly CraftRouteLevel[] = [],
): CraftRouteScope {
  const incoming = craftSignal(match);
  const sliced = craftComputed(() => sliceCraftMatchForOutlet(incoming()));
  const activatedMatch = craftComputed(() => sliced().activated);
  const childMatch = craftComputed(() => sliced().child);
  const levels: CraftRouteLevel[] = [];
  let injector = parent;
  let activated = parent;
  for (const { route, meta, position } of planRouteLevels(match)) {
    const levelMatch =
      position === 'activated'
        ? activatedMatch
        : craftComputed(() => matchFrom(incoming(), route));
    injector = CraftInjector.create({
      providers: [
        provideCraftMatch(levelMatch),
        ...(position === 'activated'
          ? [
              provideCraftChildMatch(childMatch),
              provideCraftPreparedRouteChains(chains),
            ]
          : []),
        ...(Array.isArray(route.providers) ? (route.providers as never[]) : []),
      ],
      parent: injector,
      name: 'CraftRouterOutlet',
    });
    if (position === 'activated') activated = injector;
    const before = prepared.find((level) => level.route === route);
    levels.push({
      route,
      meta,
      match: levelMatch,
      injector,
      reads: before?.reads ?? new Set(),
      awaited: before?.awaited ?? new Set(),
    });
  }
  return {
    incoming,
    levels,
    injector: activated,
    activatedMatch,
    childMatch,
    root: levels[0]?.injector ?? parent,
  };
}

function matchFrom(match: CraftMatch, route: CraftCompiledRoute): CraftMatch {
  return {
    ...match,
    route,
    routes: match.routes.slice(match.routes.indexOf(route)),
  };
}

/** The levels that have something to run. */
export function levelsToRun<Level extends { meta: CraftRouteMeta | null }>(
  levels: readonly Level[],
): (Level & { readonly meta: CraftRouteMeta })[] {
  return levels.filter(
    (level): level is Level & { readonly meta: CraftRouteMeta } =>
      hasSteps(level.meta),
  );
}

/** What the levels of one activation settled to. */
export interface CraftRouteLevelsOutcome {
  /** The first refusal from the root, `null` when every level let the page in. */
  readonly refused: {
    readonly level: CraftRouteLevel & { readonly meta: CraftRouteMeta };
    readonly outcome: RouteChainOutcome;
  } | null;
  /** What each guard produced. */
  readonly guardData: ReadonlyMap<CraftRouteMeta, unknown>;
}

/**
 * Whether the page displayed in `scope` can stay for `next`: the same levels,
 * and nothing their steps answered for has changed. Otherwise the route is
 * activated afresh, and the page left stays until its steps have passed.
 */
export function canReuseScope(scope: CraftRouteScope, next: CraftMatch) {
  const current = untracked(scope.incoming);
  const plan = planRouteLevels(next);
  return (
    scope.levels.length === plan.length &&
    scope.levels.every(
      (level, index) =>
        level.route === plan[index]?.route &&
        !mustReplay(level, level.reads, current, next) &&
        parses(level.meta, next),
    )
  );
}

/** Whether the params still decode: the page never sees ones that do not. */
function parses(meta: CraftRouteMeta | null, next: CraftMatch): boolean {
  if (!meta?.match || !meta.parsesOnly) return true;
  const { route, state } = stepSnapshots(next, new Set());
  return meta.match(route as never, state as never).next().value === true;
}

/** What a step receives: the route and the address it is asked about, which a preload is not at yet. */
export function stepSnapshots(match: CraftMatch, reads: CraftRouteReads) {
  const route = matchToSnapshot({ ...match, ...trackReads(match, reads) });
  const state = {
    get url() {
      trackUrlRead(reads);
      return serializeLocation(match);
    },
    root: route,
  };
  return { route, state };
}

function matchToSnapshot(match: CraftMatch): {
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

type Refusal = NonNullable<CraftRouteLevelsOutcome['refused']>;

/**
 * Runs the `canMatch` → `canActivate` → `holdUntil` chain of each level, from
 * the root to the leaf. A level starts once the guards above it have passed:
 * the guards are never in parallel, the `holdUntil` are.
 */
export function runRouteLevels(
  runner: typeof runCraftRouteChainAsync,
  router: CraftRouter,
  levels: readonly CraftRouteLevel[],
  hooks: {
    /** A level's guards passed: its data is known, nothing that reads it has started. */
    onGuards?(meta: CraftRouteMeta, guardData: unknown): void;
    /** The guards of every level passed. */
    onAllGuards?(): void;
  } = {},
): Promise<CraftRouteLevelsOutcome> {
  const guardData = new Map<CraftRouteMeta, unknown>();
  const steps = levelsToRun(levels);

  const run = (index: number): Refusal | null | Promise<Refusal | null> => {
    const level = steps[index];
    if (!level) {
      hooks.onAllGuards?.();
      return null;
    }
    let below: ReturnType<typeof run> | undefined;
    const descend = () =>
      below === undefined ? (below = run(index + 1)) : below;
    return startLevel(runner, router, level, (data) => {
      guardData.set(level.meta, data);
      hooks.onGuards?.(level.meta, data);
      descend();
    }).then(
      (outcome) => {
        if (outcome.kind === 'data') {
          guardData.set(level.meta, outcome.guardData);
        } else if (outcome.kind !== 'noop') {
          return { level, outcome };
        }
        return descend();
      },
      (error) => ({ level, outcome: { kind: 'thrownError', error } }),
    );
  };

  return new Promise((resolve, reject) => {
    const settle = (refused: Refusal | null) => resolve({ refused, guardData });
    const first = run(0);
    if (first instanceof Promise) first.then(settle, reject);
    else settle(first);
  });
}

function startLevel(
  runner: typeof runCraftRouteChainAsync,
  router: CraftRouter,
  {
    meta,
    match,
    injector,
    reads,
    awaited,
  }: CraftRouteLevel & { readonly meta: CraftRouteMeta },
  afterGuards: (guardData: unknown) => void,
): Promise<RouteChainOutcome> {
  try {
    const target = untracked(match);
    const { route, state } = stepSnapshots(target, reads);
    const parsed = meta.parsesOnly ? stepSnapshots(target, new Set()) : null;
    const matching = meta.match?.(
      (parsed?.route ?? route) as never,
      (parsed?.state ?? state) as never,
    );
    const guard = meta.guard?.(route as never, state as never);
    const holdUntil = meta.holdUntil?.(route as never, state as never);
    return runner(
      {
        match: matching && ɵcraftRouteStepProgram(matching),
        guard: guard && ɵcraftRouteStepProgram(guard),
        holdUntil: holdUntil && ɵcraftRouteStepProgram(holdUntil),
        afterGuards,
      },
      injector,
      // `attemptedUrl` is the address asked for, also during a preload.
      Object.create(router, {
        url: { value: serializeLocation(target) },
      }) as CraftRouter,
      meta.handleExceptions,
      'enter',
      awaited,
    );
  } catch (error) {
    return Promise.reject(error);
  }
}
