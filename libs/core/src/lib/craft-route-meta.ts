import type { CraftRouteSink } from './craft-route-sinks';
import type {
  CraftRouteSnapshot,
  CraftRouterState,
} from './host/craft-router-model';
import type { CraftRouteExceptionHandlerMap } from './craft-guard-runtime';
import type { AnyPathParamsDefinition } from './path-params';
import type { CraftRouteHeadDefinition } from './craft-route-head-host';
import type { CraftNavigateWhenTable } from './craft-navigate-when';
import type {
  CraftExceptionComponentInput,
  CraftPendingComponentInput,
} from './craft-route-exceptions';

/**
 * Symbol key under which `craftRoutes` stashes a route's craft-only execution
 * metadata onto the compiled route's `data`. The
 * {@link CraftRouterOutletController} reads it
 * to drive the route's guard/resolve chain *after* the URL commits; it is never
 * a real `data` value the component sees.
 */
export const CRAFT_ROUTE_META = Symbol('craft-route-meta');

/**
 * Rules a route applies to the search params of the URLs built for it (links,
 * `navigate`, `createUrlTree`), in this order: `retain`, then `strip`.
 */
export interface CraftSearchMiddleware {
  /** Params carried over from the current URL when the link does not set them (`true`: all). */
  readonly retain?: true | readonly string[];
  /** Params removed from the URL: by name, or by name when equal to the given default. */
  readonly strip?:
    | readonly string[]
    | Readonly<Record<string, string | number | boolean>>;
}

/** Applies a route's {@link CraftSearchMiddleware} rules to the search params of a URL. */
export function applyCraftSearchMiddleware(
  rules: readonly CraftSearchMiddleware[],
  current: Readonly<Record<string, string | string[]>>,
  next: Readonly<Record<string, string | string[]>>,
): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = { ...next };
  for (const { retain, strip } of rules) {
    for (const name of retain === true
      ? Object.keys(current)
      : (retain ?? [])) {
      if (!(name in query) && name in current) query[name] = current[name]!;
    }
    if (Array.isArray(strip)) {
      for (const name of strip as readonly string[]) delete query[name];
    } else if (strip) {
      for (const [name, value] of Object.entries(strip)) {
        if (query[name] === String(value)) delete query[name];
      }
    }
  }
  return query;
}

/** A guard/holdUntil generator factory — the outlet creates a fresh iterator per run. */
export type CraftRouteStepFactory = (
  route: CraftRouteSnapshot,
  state: CraftRouterState,
) => Generator<unknown, unknown, unknown>;

/** The craft-only execution metadata the outlet needs to run a route's chain. */
export interface CraftRouteMeta {
  /** Typed path parameter definitions carried by this route. */
  readonly pathParams?: Readonly<Record<string, AnyPathParamsDefinition>>;
  /** `canMatch` composing generator (run first; success discarded). */
  readonly match?: CraftRouteStepFactory;
  /** `match` only decodes the `pathParams`: it decides nothing about access. */
  readonly parsesOnly?: boolean;
  /** `canActivate` composing generator (success = guarded data). */
  readonly guard?: CraftRouteStepFactory;
  /** `holdUntil` composing generator: settles the named queries, no data. */
  readonly holdUntil?: CraftRouteStepFactory;
  /** What the route says about its document, evaluated once its page is shown. */
  readonly head?: CraftRouteHeadDefinition;
  /** The reasons to leave the page by itself, followed while it is on screen. */
  readonly navigateWhen?: CraftNavigateWhenTable;
  /** Exhaustive exception handlers keyed by code. */
  readonly handleExceptions: CraftRouteExceptionHandlerMap;
  /** Where the outlet writes the `canActivate` success value. */
  readonly guardDataSink: CraftRouteSink | null;
  /** Where it writes the route's exceptions, keyed by locally handled code. */
  readonly exceptionSinks: Readonly<Record<string, CraftRouteSink>>;
  /** Per-route pending component override (eager or lazy). */
  readonly pendingComponent?: CraftPendingComponentInput;
  /** Per-route global error component override. */
  readonly errorComponent?: CraftExceptionComponentInput;
  /** Per-route phase 1 duration: keep the previous page on screen (ms). */
  readonly stayMs?: number;
  /** Per-route phase 2 duration: blank surface before the loader (ms). */
  readonly blankMs?: number;
  /** Per-route phase 3 minimum loader display time (ms). */
  readonly pendingMinMs?: number;
  /** Keep `canActivate` under reactive observation while active (default `true`). */
  readonly reactiveGuards: boolean;
  /**
   * Wait for the parent route to be displayed before running this route's
   * guards and holdUntil (default `false`: they start as soon as the parent's
   * guards pass, in parallel with the parent's own holdUntil).
   */
  readonly resolveAfterParent?: boolean;
  /** Search-param rules applied to every URL built for this route. */
  readonly queryState?: Record<
    string,
    import('./query-params').AnyQueryParamsConfig
  >;
  readonly searchMiddleware?: CraftSearchMiddleware;
  /**
   * This route opted into a shared-element view transition: the outlet drives
   * `document.startViewTransition()` around its swaps and skips the `'blank'`
   * phase so the morph bridges `previous page → pending skeleton → target`.
   */
  readonly withLoaderViewTransitionImage?: boolean;
}

/** Reads the craft route meta a `craftRoutes`-built route stashes on its `data`. */
export function getCraftRouteMeta(
  data: Record<string | symbol, unknown> | null | undefined,
): CraftRouteMeta | undefined {
  if (!data) {
    return undefined;
  }

  return data[CRAFT_ROUTE_META] as CraftRouteMeta | undefined;
}
