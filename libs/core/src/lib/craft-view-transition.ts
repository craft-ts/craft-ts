import { signal, type Provider, type Signal } from './host/craft-compat';
import { type CraftServiceProvider, ɵcraftValueService } from './craft-service';
import { craftLoadingFeature, type CraftLoadingFeature } from './craft-pending';

/**
 * The marker a route stores in `withLoaderViewTransitionImage` to declare the
 * shape `T` of its shared-element payload — the view-transition analogue of how
 * `queryParams` declares the shape of a route's query params. `T` flows into:
 * the REQUIRED `viewTransition` field on every `craftRouterLink` / `navigate`
 * targeting the route (as `T | null`), and the generated, typed
 * `injectXxxViewTransition(): Signal<T | null>` helper the pending skeleton (or
 * target) reads.
 *
 * The phantom property is a plain (string-keyed, required) brand rather than a
 * `unique symbol`: this marker rides along inside the route definition that the
 * parent `app.routes` path registry materializes through `loadChildren`, and
 * that registry sits at TypeScript's instantiation-depth ceiling — a symbol-
 * keyed phantom measurably costs more there. The required key also keeps a bare
 * `{}` from structurally matching the marker.
 */
export interface ViewTransitionPayloadDef<T> {
  readonly __craftViewTransitionPayload: T;
}

/**
 * Declares the shared-element payload shape `T` for a view-transition route.
 * Place it on `withLoaderViewTransitionImage` exactly like `queryParams`:
 *
 * ```ts
 * craftRoute(':photoId', {
 *   withLoaderViewTransitionImage: viewTransitionPayload<{ name: string; image: string | null }>(),
 *   // ...
 * })
 * ```
 *
 * Returns an empty runtime marker — `T` lives purely at the type level (carried
 * by the phantom {@link ViewTransitionPayloadDef} brand).
 */
export function viewTransitionPayload<T>(): ViewTransitionPayloadDef<T> {
  return {} as ViewTransitionPayloadDef<T>;
}

/**
 * What a navigation transports for a view-transition route. Deliberately loose
 * at the transport layer ({@link CRAFT_VIEW_TRANSITION} is a single global sink
 * shared by every view-transition route): the per-route generated helpers
 * narrow it to the declared `T | null`. `null` opts out of the morph explicitly.
 */
export type CraftViewTransitionInput = unknown;

/**
 * Key under which the view-transition payload travels in Craft navigation
 * `state` (history state). The outlet reads it from the current navigation and
 * republishes it through {@link CRAFT_VIEW_TRANSITION}.
 */
export const CRAFT_VIEW_TRANSITION_STATE_KEY = '__craftViewTransition';

/**
 * The view-transition payload for the current navigation, as a signal the
 * outlet writes and the skeleton/target read (via {@link
 * injectCraftViewTransition}). `null` between/without view-transition
 * navigations.
 */
const craftViewTransitionService = ɵcraftValueService(
  { name: 'CraftViewTransition', providedIn: 'toProvide' },
  (inputs: { $provided?: Signal<CraftViewTransitionInput> }) =>
    inputs.$provided ?? signal<CraftViewTransitionInput>(null),
) as unknown as {
  CraftViewTransition: () => Generator<
    never,
    Signal<CraftViewTransitionInput>,
    unknown
  >;
  provideCraftViewTransition: (
    value?: Signal<CraftViewTransitionInput>,
  ) => CraftServiceProvider;
  CRAFT_VIEW_TRANSITION_META_DATA: {
    inject(): Signal<CraftViewTransitionInput>;
  };
};

export const CraftViewTransition =
  craftViewTransitionService.CraftViewTransition;
export const provideCraftViewTransition = (
  value?: Signal<CraftViewTransitionInput>,
): CraftServiceProvider =>
  craftViewTransitionService.provideCraftViewTransition(value);
export const ɵinjectCraftViewTransition =
  (): Signal<CraftViewTransitionInput> =>
    craftViewTransitionService.CRAFT_VIEW_TRANSITION_META_DATA.inject();

/** Reads the current navigation's view-transition payload (see {@link CRAFT_VIEW_TRANSITION}). */
export function injectCraftViewTransition(): Signal<CraftViewTransitionInput> {
  return ɵinjectCraftViewTransition();
}

/** Whether the outlet should drive `document.startViewTransition()` around its swaps. */
const craftViewTransitionsEnabledService = ɵcraftValueService(
  { name: 'CraftViewTransitionsEnabled', providedIn: 'toProvide' },
  (inputs: { $provided?: boolean }) => inputs.$provided ?? false,
) as unknown as {
  CraftViewTransitionsEnabled: () => Generator<never, boolean, unknown>;
  provideCraftViewTransitionsEnabled: (value: boolean) => CraftServiceProvider;
  CRAFT_VIEW_TRANSITIONS_ENABLED_META_DATA: { inject(): boolean };
};
export const CraftViewTransitionsEnabled =
  craftViewTransitionsEnabledService.CraftViewTransitionsEnabled;
export const provideCraftViewTransitionsEnabled = (
  value: boolean,
): CraftServiceProvider =>
  craftViewTransitionsEnabledService.provideCraftViewTransitionsEnabled(value);
export const ɵinjectCraftViewTransitionsEnabled = (): boolean =>
  craftViewTransitionsEnabledService.CRAFT_VIEW_TRANSITIONS_ENABLED_META_DATA.inject();

/**
 * Whether the outlet should skip the `'blank'` phase while view transitions are
 * enabled. A blank surface between the previous page and the skeleton breaks the
 * shared-element morph, so routes that declare a `withLoaderViewTransitionImage`
 * payload always skip blank; this token lets `withCraftViewTransitions({ skipBlank })`
 * extend that to every route.
 */
const craftViewTransitionSkipBlankService = ɵcraftValueService(
  { name: 'CraftViewTransitionSkipBlank', providedIn: 'toProvide' },
  (inputs: { $provided?: boolean }) => inputs.$provided ?? false,
) as unknown as {
  CraftViewTransitionSkipBlank: () => Generator<never, boolean, unknown>;
  provideCraftViewTransitionSkipBlank: (value: boolean) => CraftServiceProvider;
  CRAFT_VIEW_TRANSITION_SKIP_BLANK_META_DATA: { inject(): boolean };
};
export const CraftViewTransitionSkipBlank =
  craftViewTransitionSkipBlankService.CraftViewTransitionSkipBlank;
export const provideCraftViewTransitionSkipBlank = (
  value: boolean,
): CraftServiceProvider =>
  craftViewTransitionSkipBlankService.provideCraftViewTransitionSkipBlank(
    value,
  );
export const ɵinjectCraftViewTransitionSkipBlank = (): boolean =>
  craftViewTransitionSkipBlankService.CRAFT_VIEW_TRANSITION_SKIP_BLANK_META_DATA.inject();

/** Runs `cb` inside a view transition. The seam tests override to capture the callback. */
export type CraftStartViewTransition = (cb: () => void) => void;

interface ViewTransitionDocument {
  startViewTransition?: (cb: () => void) => unknown;
  visibilityState?: string;
}

/**
 * The function the outlet uses to bracket a swap in a view transition. The
 * default wraps `document.startViewTransition()` and lets the browser run
 * `cb` as the update callback of the transition, so `cb` may run a frame
 * later. It runs `cb` directly when the API is missing, the user prefers
 * reduced motion or the page is hidden.
 * Overridable in tests to capture the callback deterministically.
 */
const craftStartViewTransitionService = ɵcraftValueService(
  { name: 'CraftStartViewTransition', providedIn: 'toProvide' },
  (inputs: { $provided?: CraftStartViewTransition }) =>
    inputs.$provided ?? defaultStartViewTransition,
) as unknown as {
  CraftStartViewTransition: () => Generator<
    never,
    CraftStartViewTransition,
    unknown
  >;
  provideCraftStartViewTransition: (
    value: CraftStartViewTransition,
  ) => CraftServiceProvider;
  CRAFT_START_VIEW_TRANSITION_META_DATA: { inject(): CraftStartViewTransition };
};
export const CraftStartViewTransition =
  craftStartViewTransitionService.CraftStartViewTransition;
export const provideCraftStartViewTransition = (
  value: CraftStartViewTransition,
): CraftServiceProvider =>
  craftStartViewTransitionService.provideCraftStartViewTransition(value);
export const ɵinjectCraftStartViewTransition = (): CraftStartViewTransition =>
  craftStartViewTransitionService.CRAFT_START_VIEW_TRANSITION_META_DATA.inject();

/**
 * How long the browser has to run the update callback of a transition before
 * its swaps are committed without it.
 */
const VIEW_TRANSITION_FALLBACK_MS = 500;

/** The transition a document was asked for and whose update callback has not returned yet. */
interface PendingViewTransition {
  readonly swaps: Array<() => void>;
  /** Set once the swaps start being committed, and never cleared. */
  committing: boolean;
  /** Commits the swaps when the browser does not run the update callback. */
  fallback?: ReturnType<typeof setTimeout>;
}

const pendingViewTransitions = new WeakMap<object, PendingViewTransition>();

/** A swap that throws stops no other one: its error reaches the page like any uncaught one. */
function reportSwapError(error: unknown): void {
  if (typeof globalThis.reportError === 'function') {
    globalThis.reportError(error);
    return;
  }
  queueMicrotask(() => {
    throw error;
  });
}

function defaultStartViewTransition(cb: () => void): void {
  const doc =
    typeof document !== 'undefined'
      ? (document as unknown as ViewTransitionDocument)
      : undefined;
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // A hidden page is never animated: the browser skips its transitions.
  if (
    !doc?.startViewTransition ||
    prefersReducedMotion ||
    doc.visibilityState === 'hidden'
  ) {
    cb();
    return;
  }

  // A document animates one transition at a time: asking for a second one
  // before the first has swapped the DOM would skip the first. Swaps asked for
  // meanwhile join it instead, and those asked for while it commits (an outlet
  // the new page mounts) are part of the DOM it captures.
  const joined = pendingViewTransitions.get(doc);
  if (joined) {
    if (joined.committing) {
      cb();
    } else {
      joined.swaps.push(cb);
    }
    return;
  }

  const pending: PendingViewTransition = { swaps: [cb], committing: false };
  pendingViewTransitions.set(doc, pending);

  /** Commits every swap once; returns the first error, already reported. */
  const commit = (): { error: unknown } | undefined => {
    if (pending.committing) {
      return undefined;
    }
    pending.committing = true;
    clearTimeout(pending.fallback);
    let failure: { error: unknown } | undefined;
    try {
      for (const swap of pending.swaps) {
        try {
          swap();
        } catch (error) {
          failure ??= { error };
          reportSwapError(error);
        }
      }
    } finally {
      pendingViewTransitions.delete(doc);
    }
    return failure;
  };

  // The browser captures the page on screen, then runs the update callback, at
  // a later frame: the swap has to wait for it, or nothing is animated.
  let transition:
    | {
        skipTransition?: () => void;
        ready?: Promise<unknown>;
        updateCallbackDone?: Promise<unknown>;
        finished?: Promise<unknown>;
      }
    | undefined;
  try {
    transition = doc.startViewTransition(() => {
      const failure = commit();
      // Thrown again so that the browser skips the animation of a broken swap.
      if (failure) {
        throw failure.error;
      }
    }) as typeof transition;
  } catch (error) {
    // An implementation that throws must not hold back these swaps, nor those
    // that would join them. One that ran the callback at once and threw the
    // error of a swap has it reported already.
    if (!pending.committing) {
      reportSwapError(error);
      commit();
    }
    return;
  }
  for (const promise of [
    transition?.ready,
    transition?.updateCallbackDone,
    transition?.finished,
  ]) {
    void promise?.catch(() => undefined);
  }
  if (pending.committing) {
    return;
  }
  // Never leave the outlet waiting forever for a browser that exposes the API
  // and does not run the update callback: past the delay the swaps are
  // committed without a transition, and the callback, if it comes, does nothing.
  pending.fallback = setTimeout(() => {
    if (pending.committing) {
      return;
    }
    commit();
    transition?.skipTransition?.();
  }, VIEW_TRANSITION_FALLBACK_MS);
}

/**
 * Hands the {@link CraftRouterOutletController} control of the browser View
 * Transitions
 * API. The browser's `withViewTransitions()` — which brackets only the
 * synchronous URL commit — this drives `document.startViewTransition()` around
 * the outlet's *own* swaps (`previous page → skeleton → target`), so a
 * shared-element morph survives a slow guard/resolve chain.
 *
 * Routes that declare a `withLoaderViewTransitionImage` payload (via {@link
 * viewTransitionPayload}) additionally skip the `'blank'` phase (a blank surface
 * would break the morph) and require every `craftRouterLink` / `navigate`
 * targeting them to pass a typed `viewTransition` payload. Pass
 * `{ skipBlank: true }` to extend the blank-skip to all routes.
 *
 * ```ts
 * provideCraftRouter(
 *   demoRoutes.toRoutes(),
 *   withCraftViewTransitions(),
 * )
 * ```
 */
export function withCraftViewTransitions(options?: {
  skipBlank?: boolean;
}): CraftLoadingFeature {
  return craftLoadingFeature([
    provideCraftViewTransitionsEnabled(true),
    provideCraftViewTransitionSkipBlank(options?.skipBlank ?? false),
  ]);
}

/** Default router outlet dependencies, installed by provideCraftRouter. */
export function ɵprovideCraftViewTransitionDefaults(): Provider[] {
  return [
    // No value: the signal is created by each application, not by the
    // configuration every request of a server shares.
    provideCraftViewTransition() as Provider,
    provideCraftViewTransitionsEnabled(false) as Provider,
    provideCraftViewTransitionSkipBlank(false) as Provider,
    provideCraftStartViewTransition(defaultStartViewTransition) as Provider,
  ];
}

/** A navigation state that carries the view transition asked for. */
export function ɵwithViewTransitionState(
  input: { viewTransition?: CraftViewTransitionInput },
  state: { [k: string]: unknown } | undefined,
): { [k: string]: unknown } | undefined {
  if (input.viewTransition === undefined) {
    return state;
  }
  return {
    ...(state ?? {}),
    [CRAFT_VIEW_TRANSITION_STATE_KEY]: input.viewTransition,
  };
}
