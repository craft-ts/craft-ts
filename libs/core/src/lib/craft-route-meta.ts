import type { WritableSignal } from './host/craft-compat';
import type {
  CraftRouteSnapshot,
  CraftRouterState,
} from './host/craft-router-model';
import type { CraftRouteExceptionHandlerMap } from './craft-guard-runtime';
import type { AnyPathParamsDefinition } from './path-params';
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

/** A guard/resolve generator factory — the outlet creates a fresh iterator per run. */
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
  /** `canActivate` composing generator (success = guarded data). */
  readonly guard?: CraftRouteStepFactory;
  /** `resolve` composing generator (success = resolved data). */
  readonly resolve?: CraftRouteStepFactory;
  /** Exhaustive exception handlers keyed by code. */
  readonly handleExceptions: CraftRouteExceptionHandlerMap;
  /** Signal the outlet writes the `canActivate` success value into. */
  readonly guardDataSink: WritableSignal<unknown> | null;
  /** Signal the outlet writes the `resolve` success value into. */
  readonly resolveDataSink: WritableSignal<unknown> | null;
  /** Route-scoped exception signals, keyed by locally handled code. */
  readonly exceptionSinks: Readonly<
    Record<string, WritableSignal<unknown | null>>
  >;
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
   * guards and resolve (default `false`: they start as soon as the parent's
   * guards pass, in parallel with the parent's own resolve).
   */
  readonly resolveAfterParent?: boolean;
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
