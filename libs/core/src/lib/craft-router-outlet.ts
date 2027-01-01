import { ɵhandleCraftError } from './craft-report-error';
import { ɵtakeReportedCraftFailure } from './util/craft-error';
import { ɵfailCraftRender } from './util/craft-render-failure';
import { destroyCraftOwner, runCraftCleanups } from './lifecycle';
import { ɵcraftRouteStepProgram } from './craft-route-step';
import {
  CraftErrorHandler,
  DestroyRef,
  CraftInjector,
  inject,
  runInCraftContext,
  type Type,
} from './host/craft-compat';
import { ɵcraftValueService } from './craft-service';
import { ɵinjectCraftRouteChainRunner } from './craft-route-chain-runner';
import { ɵcraftAppState, ɵinjectCraftAppState } from './host/craft-app-state';
import { CRAFT_DOCUMENT } from './host/craft-compat';
import {
  ɵCRAFT_MAX_REDIRECTS,
  ɵredirectLoopError,
} from './craft-redirect-limit';
import { ɵinjectCraftA11yNavigationFocus } from './craft-a11y';
import { isCraftException, type AnyCraftException } from './craft-exception';
import {
  ɵwatchCraftLiveGuard,
  type RouteChainOutcome,
} from './craft-guard-runtime';
import {
  ɵNO_CRAFT_PENDING_COMPONENT,
  ɵinjectCraftBlankMs,
  ɵinjectCraftErrorComponent,
  ɵinjectCraftPendingComponent,
  ɵinjectCraftPendingMinMs,
  ɵinjectCraftStayMs,
} from './craft-pending';
import {
  ɵinjectCraftGlobalErrorIn,
  type CraftExceptionComponentInput,
  type CraftPendingComponentInput,
} from './craft-route-exceptions';
import {
  createRouteLoadError,
  isCraftRouteLoadError,
  setActiveCraftRouteLoadError,
  ɵinjectActiveCraftRouteLoadError,
  ɵinjectCraftRouteLoadErrorConfig,
  type CraftRouteLoadError,
} from './craft-route-load-error';
import { type CraftRouteMeta } from './craft-route-meta';
import {
  ɵinstallNavigateWhen,
  ɵretryNavigateWhen,
} from './craft-navigate-when';
import { ɵCRAFT_HEAD_STORE } from './craft-route-head-host';
import { ɵinjectCraftPublicOrigin } from './craft-route-head';
import { CRAFT_ROUTE_SINKS } from './craft-route-sinks';
import {
  canReuseScope,
  createRouteScope,
  levelsToRun,
  runRouteLevels,
  stepSnapshots,
  type CraftRouteLevel,
  type CraftRouteLevelsOutcome,
  type CraftRouteScope,
} from './craft-route-levels';
import { prepareRouteChains, takePreparedChain } from './craft-route-preload';
import { addressOf, paramNamesForPath } from './craft-route-replay';
import {
  CRAFT_VIEW_TRANSITION_STATE_KEY,
  ɵinjectCraftStartViewTransition,
  ɵinjectCraftViewTransition,
  ɵinjectCraftViewTransitionSkipBlank,
  ɵinjectCraftViewTransitionsEnabled,
  type CraftViewTransitionInput,
} from './craft-view-transition';
import {
  ɵinjectCraftTemporalRuntime,
  type TemporalTaskHandle,
} from './temporal-runtime';
import {
  craftRouteTarget,
  ɵinjectCraftRouteTargetIn,
  isCraftRouteTarget,
  normalizeCraftRouteTarget,
  type CraftRouteTarget,
  type CraftRouteTargetInput,
} from './craft-route-target';
import {
  craftBatch,
  craftSignal,
  craftWatch,
  untracked,
  type CraftWritableSignal,
} from './host/craft-signal';
import {
  serializeLocation,
  sliceCraftMatchForOutlet,
  type CraftCompiledRoute,
  type CraftMatch,
} from './host/craft-router-runtime';
import {
  ɵinjectCraftPreparedRouteChains,
  type CraftPageRender,
  type CraftPreparedRouteChains,
  ɵinjectCraftChildMatch,
  ɵinjectCraftHistory,
  ɵinjectCraftMatch,
  ɵinjectCraftRouterRuntime,
  provideCraftChildMatch,
  CRAFT_ADDRESS_ENDED_NOWHERE_LISTENERS,
  CRAFT_ADDRESS_LEFT_LISTENERS,
  type CraftRouterNavigationApi,
} from './craft-router-tokens';
import { ɵinjectCraftSsrRuntime } from './craft-ssr';
import { ɵinjectCraftPlatform } from './craft-platform';
import { ɵinjectCraftHydrationRuntime } from './craft-hydration';
import {
  ɵinjectCraftRouteActivationTracker,
  type CraftRouteActivationEvent,
} from './craft-route-activation';

const ROUTE_PROP_SKIP = new Set(['craftComponent', 'craftPendingComponent']);

export function collectMatchProps(
  match: CraftMatch | null | undefined,
): Record<string, unknown> {
  if (!match) {
    return {};
  }
  const props: Record<string, unknown> = {};
  for (const route of match.routes) {
    assignRoutePropBag(
      props,
      route.data as Record<string, unknown> | undefined,
    );
  }
  assignRoutePropBag(props, match.params);
  assignRoutePropBag(props, match.queryParams);
  return props;
}

function assignRoutePropBag(
  target: Record<string, unknown>,
  bag: Record<string, unknown> | undefined,
): void {
  if (!bag) {
    return;
  }
  for (const [key, value] of Object.entries(bag)) {
    if (ROUTE_PROP_SKIP.has(key) || typeof value === 'function') {
      continue;
    }
    target[key] = value;
  }
}
import {
  ɵCRAFT_NAVIGATION_SETTLE,
  type ɵCraftNavigationWait,
} from './craft-navigation-settle';

export type CraftOutletState =
  | 'idle'
  | 'stay'
  | 'blank'
  | 'pending'
  | 'loaded'
  | 'error';

export {
  CraftRouteChainRunner,
  ɵinjectCraftRouteChainRunner,
} from './craft-route-chain-runner';

// One set per application: a view-transition commit patches the templates of
// its own app, never those another request is rendering in the same process.
const SYNC_TEMPLATE_FLUSHERS = ɵcraftAppState(
  'CraftSyncTemplateFlushers',
  () => new Set<() => void>(),
);

/**
 * Registers a synchronous template patch invoked from the view-transition
 * commits of the application `injector` belongs to (by default, the current
 * one).
 */
export function registerCraftSyncTemplateFlush(
  fn: () => void,
  injector: CraftInjector = inject(CraftInjector),
): () => void {
  const flushers = ɵinjectCraftAppState(SYNC_TEMPLATE_FLUSHERS, injector);
  flushers.add(fn);
  return () => {
    flushers.delete(fn);
  };
}

/**
 * Runs inside `startViewTransition`'s callback after Craft signals commit, so
 * the displayed DOM is patched before the callback returns. Templates driven by
 * `craftEffect` otherwise bump a signal asynchronously.
 */
const craftSyncTemplateFlushService = ɵcraftValueService(
  { name: 'CraftSyncTemplateFlush', providedIn: 'global' },
  () => {
    const flushers = ɵinjectCraftAppState(SYNC_TEMPLATE_FLUSHERS);
    return () => {
      for (const flush of flushers) flush();
    };
  },
) as unknown as {
  CraftSyncTemplateFlush: () => Generator<never, () => void, unknown>;
  CRAFT_SYNC_TEMPLATE_FLUSH_META_DATA: { inject(): () => void };
};
export const CraftSyncTemplateFlush =
  craftSyncTemplateFlushService.CraftSyncTemplateFlush;
export const ɵinjectCraftSyncTemplateFlush = (): (() => void) =>
  craftSyncTemplateFlushService.CRAFT_SYNC_TEMPLATE_FLUSH_META_DATA.inject();

export type CraftRouterOutletControllerOptions = {
  /** Shown while a guard runs, when neither the route nor the application names a component. */
  readonly defaultPendingComponent?: CraftRouteTargetInput;
  /**
   * The component of a failed lazy load that the renderer's own provider
   * names, read where the failing route runs.
   */
  readonly routeLoadErrorComponent?: () => CraftRouteTargetInput | null;
};

type CraftRouteLoadErrorComponentReader = () => CraftRouteTargetInput | null;

/**
 * How a refusal navigates: it takes the place of the refused address, so that
 * Back does not return to it, and a blocker cannot leave the outlet empty.
 */
const GUARD_ANSWER = { replaceUrl: true, ɵignoreBlockers: true } as const;

let builtOutlets = 0;

const hasNavigateWhen = (
  scope: CraftRouteScope | null | undefined,
): scope is CraftRouteScope =>
  !!scope?.levels.some(({ meta }) => meta?.navigateWhen);

/** The outlet holding each page that has outlets of its own, by child match. */
const PAGE_HOLDERS = new WeakMap<
  object,
  { outlet: CraftRouterOutletController; scope: CraftRouteScope }
>();

/** What `pushState` throws at an address it does not write. */
const isHistoryRefusal = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'name' in error &&
  error.name === 'SecurityError';

/**
 * `target` as `new URL` reads it, and a browser with it: without the spaces and
 * controls at its ends, nor any tab or line break.
 */
const asAddress = (target: string): string =>
  target.replace(/^[^!-\uffff]+|[^!-\uffff]+$/g, '').replace(/[\t\n\r]/g, '');

/**
 * For a server: an absolute `target` read against the address the application is
 * served from, `null` for one relative to it, or why the router cannot go there.
 */
function readAbsoluteTarget(
  target: string,
  refused: string | null,
  base: string | null,
): URL | Error | null {
  const address = asAddress(target);
  if (!/^([a-z][a-z\d+.-]*:|[/\\]{2})/i.test(address)) return null;
  const cannot = (why: string): Error =>
    new Error(
      `[craft router] The redirection of "${refused}" to "${target}" ${why}. The router does not leave the application.`,
    );
  const served = base ? new URL(base) : null;
  let url: URL;
  try {
    // A host nothing has: only to read the address when ours is unknown.
    url = new URL(address, served ?? 'http://unknown.invalid');
  } catch {
    return cannot('is not an address the router can read: redirect to a path');
  }
  if (!served) {
    return cannot(
      'is an absolute address, and the server does not know the one it is served from: declare the address the application is served from with provideCraftPublicOrigin(), or redirect to a path',
    );
  }
  // `mailto:` and `blob:` have no host: they do not go to another one.
  if (url.hostname && url.hostname !== served.hostname) {
    return cannot(
      'goes to another host: redirect to a path of the application',
    );
  }
  // `pushState` refuses another scheme, another port and a user name.
  return url.protocol === served.protocol &&
    url.port === served.port &&
    !url.username &&
    !url.password
    ? url
    : cannot(
        'is not an address of the application: redirect to a path of the application',
      );
}

/** Fails with `cause` when there is no screen to show it, and one is still due. */
async function requireScreen(
  resolving: Promise<unknown>,
  cause: unknown,
  stillDue: () => boolean,
): Promise<void> {
  let screen: unknown = null;
  try {
    screen = await resolving;
  } catch {
    // A screen that fails to load is no screen.
  }
  if (!screen && stillDue()) throw cause;
}

/**
 * A non-blocking replacement for `<router-outlet>`. The URL commits immediately
 * (history.push); this outlet reads the route's {@link CraftRouteMeta} and
 * drives canMatch → canActivate → holdUntil **after** commit.
 */
export class CraftRouterOutletController {
  name = 'primary';

  private readonly rootInjector = inject(CraftInjector);
  private readonly router = ɵinjectCraftRouterRuntime() ?? silentRouter();
  private readonly history = ɵinjectCraftHistory();
  private readonly destroyRef = inject(DestroyRef);
  private readonly errorHandler =
    inject(CraftErrorHandler, { optional: true }) ?? new CraftErrorHandler();
  private readonly temporalRuntime = ɵinjectCraftTemporalRuntime();

  private readonly defaultPendingComponent: CraftRouteTargetInput;
  private readonly defaultErrorComponent = ɵinjectCraftErrorComponent();
  private readonly defaultStayMs = ɵinjectCraftStayMs();
  private readonly defaultBlankMs = ɵinjectCraftBlankMs();
  private readonly defaultPendingMinMs = ɵinjectCraftPendingMinMs();
  private readonly chainRunner = ɵinjectCraftRouteChainRunner();

  private readonly viewTransitionsEnabled =
    ɵinjectCraftViewTransitionsEnabled();
  private readonly viewTransitionSkipBlank =
    ɵinjectCraftViewTransitionSkipBlank();
  private readonly startViewTransition = ɵinjectCraftStartViewTransition();
  private readonly publicOrigin = ɵinjectCraftPublicOrigin();
  private readonly syncTemplateFlush = ɵinjectCraftSyncTemplateFlush();
  private readonly viewTransitionSink =
    ɵinjectCraftViewTransition() as unknown as {
      set(value: CraftViewTransitionInput): void;
    };
  private readonly a11yNavigationFocus = ɵinjectCraftA11yNavigationFocus();
  private readonly platform = ɵinjectCraftPlatform();
  private readonly hydrationRuntime = ɵinjectCraftHydrationRuntime();
  private readonly document = this.platform?.document ?? inject(CRAFT_DOCUMENT);
  private readonly ssrRuntime = ɵinjectCraftSsrRuntime();
  private readonly routeActivationTracker =
    ɵinjectCraftRouteActivationTracker();
  private readonly settle = ɵinjectCraftAppState(ɵCRAFT_NAVIGATION_SETTLE);
  /** The wait of the navigation the activation under way answers for. */
  private _wait: ɵCraftNavigationWait | null = null;
  private a11yHasCompletedInitialActivation = false;
  /**
   * Set by the first component shown, a pending one included. Before it there
   * is nothing to animate from: the first display of an application, hydrated
   * or not, and the one of an outlet a new page mounts, are plain swaps even
   * with View Transitions.
   */
  private _hasDisplayed = false;
  /** Taken now: the exception sinks are cleared while the application is being destroyed. */
  private readonly sinkOf = ɵinjectCraftAppState(CRAFT_ROUTE_SINKS);
  /** Shared by every outlet of a nested activation: see {@link prepareRouteChains}. */
  private readonly preparedChains: CraftPreparedRouteChains =
    ɵinjectCraftPreparedRouteChains() ?? new Map();

  readonly displayedComponent: CraftWritableSignal<Type<unknown> | null> =
    craftSignal<Type<unknown> | null>(null);
  readonly displayedTarget: CraftWritableSignal<CraftRouteTarget | null> =
    craftSignal<CraftRouteTarget | null>(null);
  readonly displayedInjector: CraftWritableSignal<CraftInjector | undefined> =
    craftSignal<CraftInjector | undefined>(undefined);
  readonly displayedProps: CraftWritableSignal<
    Readonly<Record<string, unknown>>
  > = craftSignal<Readonly<Record<string, unknown>>>({});

  readonly state: CraftWritableSignal<CraftOutletState> =
    craftSignal<CraftOutletState>('idle');
  readonly targetComponent: CraftWritableSignal<Type<unknown> | null> =
    craftSignal<Type<unknown> | null>(null);
  readonly pendingComponent: CraftWritableSignal<Type<unknown> | null> =
    craftSignal<Type<unknown> | null>(null);
  readonly errorComponent: CraftWritableSignal<Type<unknown> | null> =
    craftSignal<Type<unknown> | null>(null);
  readonly pendingTarget: CraftWritableSignal<CraftRouteTarget | null> =
    craftSignal<CraftRouteTarget | null>(null);
  readonly errorTarget: CraftWritableSignal<CraftRouteTarget | null> =
    craftSignal<CraftRouteTarget | null>(null);

  private readonly headStore = ɵinjectCraftAppState(ɵCRAFT_HEAD_STORE);
  /** The scope whose head is followed: released, its values are only kept. */
  private _headScope: CraftRouteScope | null = null;
  /** The route that refused: its head, and those below, are not published. */
  private _refusedRoute: CraftCompiledRoute | undefined;
  private _match: CraftMatch | null = null;
  private _scope: CraftRouteScope | null = null;
  private readonly _screenInjectors = new WeakMap<
    CraftInjector,
    CraftInjector
  >();
  /** The scopes built or adopted here and not released yet: see {@link releaseLeftScopes}. */
  private readonly _heldScopes = new Set<CraftRouteScope>();
  /** Absent for the outlet of the top level. */
  private _childMatch: object | null | undefined;
  private _releaseScheduled = false;
  /** The outcome of the chain the activation under way started for this outlet; consumed once by `runChain`. A preload gives none. */
  private _adoptedOutcome: Promise<CraftRouteLevelsOutcome> | null = null;
  /** The page of the activation under way: the outlets it mounts as it renders may use its chains. */
  private _page: CraftPageRender = { state: 'awaited' };
  private _navId = 0;
  /** Outlets are built from the outside in: an outer one before those inside it. */
  private readonly rank = ++builtOutlets;
  private _stayTimer: TemporalTaskHandle | null = null;
  private _blankTimer: TemporalTaskHandle | null = null;
  private _pendingCommitTimer: TemporalTaskHandle | null = null;
  private _pendingShownAt = 0;
  /** Where a refusal goes back to: the last address this outlet let in before the one under way. */
  private _previousUrl = this.router.url;
  /** Whether the steps of the activation under way have answered. */
  private _admission: 'checking' | 'admitted' | 'refused' = 'checking';
  /** The address refused with a redirection that has not reached another route yet. */
  private _redirectedFrom: string | null = null;
  /** The next navigation to start is that redirection. */
  private _redirecting = false;
  private _pendingDeactivation = false;
  /** Whether the page of the activation under way, or what answers in its place, is on screen. */
  private _appeared = false;
  /** What ends the live guards of the page of the activation under way. */
  private _liveGuards: (() => void)[] = [];
  /** Those of the page being left, active for as long as it stays on screen. */
  private _leftGuards: (() => void)[] = [];
  /** The `navigateWhen` watches of the page of the activation under way. */
  private _reactiveWatches: { destroy(): void }[] = [];
  private _matchWatch: { destroy(): void } | null = null;
  private _loadErrorWatch: { destroy(): void } | null = null;
  /** The screen of children that could not be loaded is on, in place of any route. */
  private _showsChildrenLoadError = false;
  private readonly namedRouteLoadErrorComponent: CraftRouteLoadErrorComponentReader;
  private _frozen = false;
  /** Live guards whose refusal is being handled: the page may be about to go. */
  private _refusalsUnderWay = 0;
  private _displayVersion = 0;
  /** Shows what was kept off a page left, should that page be the page again. */
  private _keptOff: (() => void) | null = null;
  /** The scope of the page on screen, once what replaced it ended nowhere. */
  private _returnedTo: CraftRouteScope | null = null;
  private _routeNavigationId: number | undefined;
  /**
   * A departure that ends nowhere and a live refusal of the page it leaves may
   * come in either order: the first is kept here for the second to answer, as
   * the refusal or as the navigation that ended nowhere.
   */
  private _deadEnd: 'refused' | number | null = null;
  /**
   * A refused page taken off the screen while what answers its refusal, a
   * redirection or an error screen, is on its way: its guards and its scope
   * stay, and may allow it again.
   */
  private _takenOff: {
    readonly url: string;
    readonly scope: CraftRouteScope | null;
    readonly redirected: boolean;
    /**
     * The navigation during which its error screen was asked for, until it is
     * there or has failed. A later navigation leaves the screen behind.
     */
    screenAwaited?: number | undefined;
  } | null = null;
  /** The scope of a page hidden before its refusal was handled: its guards still run. */
  private _hiddenScope: CraftRouteScope | null = null;
  /** The live guards whose last answer refuses their page. */
  private readonly _refusing = new Set<object>();

  get isActivated(): boolean {
    return this._match !== null;
  }

  get component(): object {
    if (!this._match) {
      throw new Error('CraftRouterOutlet is not activated');
    }
    return (this.targetComponent() ?? {}) as object;
  }

  constructor(options: CraftRouterOutletControllerOptions = {}) {
    this.namedRouteLoadErrorComponent =
      options.routeLoadErrorComponent ?? (() => null);
    const configured = ɵinjectCraftPendingComponent();
    this.defaultPendingComponent =
      configured === ɵNO_CRAFT_PENDING_COMPONENT
        ? (options.defaultPendingComponent ?? configured)
        : configured;
    const routerEvents = this.router.events;
    const routerEventsSubscription = routerEvents?.subscribe((event) => {
      if (event.type !== 'NavigationStart') return;
      this._routeNavigationId = event.navigationId;
      // The page found again is asked for, by this outlet or another one.
      if (this._deadEnd === 'refused' && event.url === this._previousUrl) {
        this._deadEnd = null;
      }
      // Someone else navigates: what this outlet refused may be asked for again.
      if (!this._redirecting) {
        this._redirectedFrom = null;
      }
      this._redirecting = false;
    });
    const addressLeft = ɵinjectCraftAppState(CRAFT_ADDRESS_LEFT_LISTENERS);
    const abandon = () => this.abandonUnshownPage();
    addressLeft.add(abandon);
    this.destroyRef.onDestroy(() => addressLeft.delete(abandon));
    const endedNowhere = ɵinjectCraftAppState(
      CRAFT_ADDRESS_ENDED_NOWHERE_LISTENERS,
    );
    const takeBack = (cause: 'children' | 'redirection') =>
      this.returnToPageOnScreen(cause);
    endedNowhere.add(takeBack);
    this.destroyRef.onDestroy(() => endedNowhere.delete(takeBack));
    const childMatchSignal = ɵinjectCraftChildMatch();
    this._childMatch = childMatchSignal;
    // Created by a navigation under way: it started before this could hear it.
    this._routeNavigationId = childMatchSignal
      ? PAGE_HOLDERS.get(childMatchSignal)?.outlet._routeNavigationId
      : undefined;
    // Registered in construction order: an outer outlet before those inside it.
    this.headStore.register(this, childMatchSignal, (childMatch) =>
      [...this._heldScopes].some((scope) => scope.childMatch === childMatch),
    );
    const matchSignal = childMatchSignal ?? ɵinjectCraftMatch();
    if (!childMatchSignal) {
      // The outlet of the top level: the router prepares a preloaded route under
      // the injector this outlet will mount it under.
      this.preparedChains.outletParent = this.rootInjector;
      this.destroyRef.onDestroy(() => {
        if (this.preparedChains.outletParent === this.rootInjector) {
          delete this.preparedChains.outletParent;
        }
      });
    }
    if (matchSignal) {
      this._matchWatch = craftWatch(() => {
        const match = matchSignal();
        // The watch depends on the match and on nothing else: an activation
        // reads and writes the outlet's own signals (`state`, the displayed
        // component...), and a read tracked here would re-run the activation
        // each time the chain it starts settles — an error component rendered
        // for an exception would be activated again, forever.
        untracked(() => {
          if (match) {
            this.activateMatch(match, this.rootInjector);
          } else if (this._match) {
            this.deactivate();
          }
        });
      });
    }
    // Children that fail to load give no match to activate: the outlet of the
    // top level learns about it from the error itself.
    if (!childMatchSignal) {
      const loadError = ɵinjectActiveCraftRouteLoadError();
      this._loadErrorWatch = craftWatch(() => {
        const active = loadError();
        untracked(() => this.showChildrenLoadError(active?.exception ?? null));
      });
    }
    this.destroyRef.onDestroy(() => this.destroy());
    this.destroyRef.onDestroy(() => routerEventsSubscription?.unsubscribe());
  }

  destroy(): void {
    destroyCraftOwner(this, [
      () => {
        // Removed while its page was still awaited: unless another outlet
        // takes over, nothing will show it.
        if (this.routeActivationTracker.release(this)) {
          this.settle.abandon(this._wait);
        }
      },
      () => this.dropLeftGuards(),
      () => {
        this._takenOff = null;
      },
      () => {
        const watch = this._matchWatch;
        this._matchWatch = null;
        watch?.destroy();
      },
      () => {
        const watch = this._loadErrorWatch;
        this._loadErrorWatch = null;
        watch?.destroy();
      },
      () => this.teardown(),
      () => this.headStore.unregister(this),
      () => {
        this._scope = null;
        const held = [...this._heldScopes];
        this._heldScopes.clear();
        runCraftCleanups(
          held.map(
            ({ root }) =>
              () =>
                root.destroy(),
          ),
        );
      },
    ]);
  }

  deactivate(): void {
    this.replacePage();
    this.headStore.remove(this);
    this._match = null;
    this._scope = null;
    this._adoptedOutcome = null;
    this._previousUrl = this.router.url;
    this._deadEnd = null;
    this._pendingDeactivation = true;
    queueMicrotask(() => {
      if (this._pendingDeactivation) {
        this._pendingDeactivation = false;
        craftBatch(() => {
          this.state.set('idle');
          this.emptyDisplay();
          this.targetComponent.set(null);
          this.errorComponent.set(null);
        });
        // The release asked below may be one already queued, which runs before
        // the display lets go of a page taken off: its scope ends here.
        this.releaseLeftScopes();
      }
    });
    // After the display is emptied just above.
    this.releaseLeftScopes();
    this.routeActivationTracker.release(this);
  }

  /**
   * The address left before the page appeared: it must not appear under the
   * next one. A page already on screen stays. The redirection of a refusal is
   * not a departure: it is the answer of the page waited for.
   */
  private abandonUnshownPage(): void {
    if (
      !this._match ||
      this._appeared ||
      this._redirectedFrom !== null ||
      // It answered inside a page left: kept, should that page come back.
      this._keptOff
    ) {
      return;
    }
    const state = this.state();
    this.replacePage();
    // Nothing was admitted: the next match activates again, even for this route.
    this._admission = 'refused';
    this._adoptedOutcome = null;
    if (state === 'blank' || state === 'pending') {
      // The page before is already gone.
      this.clearTarget();
    } else if (state === 'stay') {
      this.state.set(this.displayedComponent() ? 'loaded' : 'idle');
    }
    // Nothing more is waited for: the address may end nowhere.
    this.routeActivationTracker.release(this);
  }

  /**
   * What replaced the address ends on no route: a page left for it and still on
   * screen is the page again, and its outlets show what they were kept from
   * showing. Outer outlets are told first. One a live guard has taken off the
   * screen is gone back to.
   */
  private returnToPageOnScreen(cause: 'children' | 'redirection'): void {
    // The screen the application names for such a failure replaces the page.
    if (
      cause === 'children' &&
      this.routeLoadErrorComponentFor(this.rootInjector)
    ) {
      return;
    }
    // Allowed again since it was taken off: the page is gone back to.
    if (this._takenOff !== null && !this._refusing.size) {
      this.judgeTakenOffPage();
      return;
    }
    if (this._deadEnd === 'refused') {
      this.returnToRefusedPage();
      return;
    }
    this._deadEnd = this._routeNavigationId ?? null;
    // Still refused, the redirection that ends here is its answer: not a
    // navigation asked for since.
    if (this._takenOff?.redirected && this._redirectedFrom !== null) {
      return this.clearTarget();
    }
    const displayed = this.displayedInjector();
    this._returnedTo = null;
    for (const scope of this._heldScopes) {
      if (!this.isShownFrom(scope, displayed)) continue;
      this._returnedTo = scope;
      break;
    }
    const show = this._keptOff;
    if (!show || this.isInLeftPage()) return;
    this._keptOff = null;
    show();
  }

  activateMatch(match: CraftMatch, environmentInjector?: CraftInjector): void {
    this.routeActivationTracker.begin(this.router.url);
    this.routeActivationTracker.hold(this);
    this._wait = this.settle.pending;
    this.settle.resume(this._wait);
    this._pendingDeactivation = false;
    const { activated } = sliceCraftMatchForOutlet(match);

    if (this._redirectedFrom === serializeLocation(match)) {
      // The redirection of a refusal leads back to the address refused.
      this.clearTarget();
      this.settle.fail(this._wait);
      this.publishRouteActivation(
        'failed',
        'Route redirected to the address its guard refuses.',
      );
      return;
    }

    if (this._match && this._scope && this.canStay(this._scope, match)) {
      const { incoming } = this._scope;
      this._match = activated;
      if (this._admission === 'checking') {
        // Its steps are still running: the page on screen is the one being left.
        incoming.set(match);
        return;
      }
      // The page reads its inputs and the live match in one template: they move together.
      craftBatch(() => {
        incoming.set(match);
        this.displayedProps.set(collectMatchProps(activated));
      });
      this.syncTemplateFlush();
      this.publishViewTransitionPayload();
      this.publishRouteActivation('activated');
      return;
    }

    if (this._match && this._admission === 'admitted') {
      // Where a refusal goes back to is a page that was admitted.
      this._previousUrl = serializeLocation(this._match);
      // The page stays on screen until the next one replaces it, still
      // guarded.
      // None is aside: a page is admitted by the swap that ends those.
      this._leftGuards = this._liveGuards.splice(0);
      if (this._refusalsUnderWay && this._refusing.size) {
        // Refused, its handler yet to answer: nothing will judge it again. It
        // goes now; its guards end as usual, once that handler has run.
        this._hiddenScope = this._scope;
        this.hideLeftPage();
        this.returnOnDeadEnd();
      }
    } else if (this._takenOff !== null) {
      this.setGuardsAside();
    }
    this.replacePage();
    // The page left stays on screen for now: its head stays as it is.
    this.headStore.freezeWithin(this);
    this._match = activated;
    this._appeared = false;
    const parent = environmentInjector ?? this.rootInjector;
    const prepared = takePreparedChain(
      this.preparedChains,
      activated,
      this.router.url,
      Date.now(),
      isSameActivation,
      parent,
    );
    this._adoptedOutcome = prepared?.outcome ?? null;
    this._page = prepared?.page ?? { state: 'awaited' };
    if (prepared?.adopted) {
      // One instance of what the route provides, one lifetime: the injector the
      // chain ran in is the one the route renders in.
      const { scope } = prepared.adopted;
      this._scope = scope;
      scope.incoming.set(match);
    } else {
      this._scope = createRouteScope(
        match,
        parent,
        this.preparedChains,
        prepared?.levels,
      );
    }
    this._heldScopes.add(this._scope);
    PAGE_HOLDERS.set(this._scope.childMatch, {
      outlet: this,
      scope: this._scope,
    });
    this.releaseLeftScopes();

    this.publishViewTransitionPayload();

    this.clearExceptionSinks();
    const activation = this.finishActivation(activated);
    if (this.ssrRuntime) {
      this.ssrRuntime.track(`route:${activated.route.path}`, activation);
    } else if (this.platform?.hydrating && this.hydrationRuntime) {
      this.hydrationRuntime.track(`route:${activated.route.path}`, activation);
    } else {
      void activation;
    }
  }

  /**
   * Whether the activation under way also answers for `match`. While its steps
   * run, they may still read any part of the address they started with.
   */
  private canStay(scope: CraftRouteScope, match: CraftMatch): boolean {
    return (
      this._admission !== 'refused' &&
      (this._admission === 'admitted' ||
        levelsToRun(scope.levels).length === 0 ||
        addressOf(untracked(scope.incoming)) === addressOf(match)) &&
      canReuseScope(scope, match)
    );
  }

  /**
   * Tells whether the activation under way is still the one that asks: a new
   * activation of this outlet, or any new navigation, ends it.
   */
  private currentActivationCheck(navId: number): () => boolean {
    const navigationId = this._routeNavigationId;
    return () =>
      this._navId === navId && this._routeNavigationId === navigationId;
  }

  /** Once this route's guards have passed, starts the chains of the routes below it. */
  private prepareDescendants(navId: number, url: string): void {
    if (this._navId !== navId || !this._scope) return;
    void prepareRouteChains(
      {
        runner: this.chainRunner,
        router: this.router as import('./craft-router').CraftRouter,
        chains: this.preparedChains,
        url,
        now: Date.now,
        temporal: this.temporalRuntime,
        isCurrentActivation: this.currentActivationCheck(navId),
        parentPage: this._page,
      },
      this._scope.childMatch(),
      this._scope.injector,
    );
  }

  private async finishActivation(match: CraftMatch): Promise<void> {
    const navId = this._navId;
    try {
      await this.activatePage(match, navId);
    } catch (error) {
      if (this._navId === navId) this.routeActivationTracker.release(this);
      throw error;
    }
  }

  private async activatePage(match: CraftMatch, navId: number): Promise<void> {
    if (
      typeof match.route.loadComponent === 'function' &&
      !match.route.component
    ) {
      try {
        const loaded = await runInCraftContext(
          this._scope?.injector ?? this.rootInjector,
          () => Promise.resolve(match.route.loadComponent!()),
        );
        if (this._navId !== navId) {
          return;
        }
        const component =
          loaded && typeof loaded === 'object' && 'default' in loaded
            ? (loaded as { default: unknown }).default
            : loaded;
        match.route.component = component;
      } catch (error) {
        if (this._navId !== navId) {
          return;
        }
        const exception = isCraftRouteLoadError(error)
          ? error
          : createRouteLoadError({
              phase: 'component',
              routePath: match.route.path,
              targetUrl: this.router.url,
              cause: error,
              attempt: 1,
            });
        setActiveCraftRouteLoadError(exception, this.rootInjector);
        this.publishGlobalError(exception);
        // Nothing was admitted: asking for this address again loads again.
        this._admission = 'refused';
        this._refusedRoute = match.route;
        await this.showErrorComponent(
          this.routeLoadErrorComponentFor(
            this._scope?.injector ?? this.rootInjector,
          ) ?? this.errorComponentFor(),
          exception,
          undefined,
          undefined,
          false,
          { cause: error },
        );
        return;
      }
    }
    const component = this.resolveRouteComponent(match);

    if (!this._scope || levelsToRun(this._scope.levels).length === 0) {
      this.showComponent(
        component,
        this._scope?.injector ?? null,
        this.resolveRouteTarget(component),
        () => {
          craftBatch(() => {
            this.targetComponent.set(component);
            this.state.set('loaded');
          });
          this.admit();
          this.publishHead();
          this.publishRouteActivation('activated');
          this.installNavigateWhen();
        },
        this._page,
      );
      return;
    }

    await this.runChain(this._scope, component);
  }

  private runChain(
    scope: CraftRouteScope,
    component: Type<unknown> | null,
  ): Promise<void> {
    const navId = this._navId;
    const { injector } = scope;
    const meta = displaySettings(scope.levels);

    this.state.set('stay');
    void this.resolvePendingComponent(meta);

    const stayMs = meta.stayMs ?? this.defaultStayMs;
    const skipBlank = this.shouldSkipBlank(meta);
    const blankMs = skipBlank ? 0 : (meta.blankMs ?? this.defaultBlankMs);

    if (!skipBlank) {
      this._stayTimer = this.temporalRuntime.schedule(
        () => {
          if (this._navId === navId && this.state() === 'stay') {
            craftBatch(() => {
              this.state.set('blank');
              this.emptyDisplay();
            });
            this.releaseLeftScopes();
          }
        },
        stayMs,
        {
          kind: 'router-stay',
          owner: 'craft-router-outlet',
          destroyRef: this.destroyRef,
        },
      );
    }

    this._blankTimer = this.temporalRuntime.schedule(
      () => {
        if (
          this._navId === navId &&
          (this.state() === 'stay' || this.state() === 'blank')
        ) {
          this._pendingShownAt = this.temporalRuntime.now();
          this.state.set('pending');
          this.showComponent(
            this.pendingComponent(),
            injector,
            this.pendingTarget(),
          );
        }
      },
      stayMs + blankMs,
      {
        kind: 'router-pending',
        owner: 'craft-router-outlet',
        destroyRef: this.destroyRef,
      },
    );

    const url = this.router.url;
    const run = () =>
      runRouteLevels(
        this.chainRunner,
        this.router as import('./craft-router').CraftRouter,
        scope.levels,
        {
          // The data a guard produced is published before anything that depends
          // on it starts: the hold of its route and the chains of the routes
          // below, which would otherwise read what an earlier activation left
          // in the sink.
          onGuards: (level, guardData) => {
            if (this._navId === navId) this.publishGuardData(level, guardData);
          },
          onAllGuards: () => {
            if (levelsToRun(scope.levels).some(({ meta }) => meta.holdUntil)) {
              this.prepareDescendants(navId, url);
            }
          },
        },
      );
    const prepared = this._adoptedOutcome;
    this._adoptedOutcome = null;
    return (
      prepared
        ? prepared.then((outcome) =>
            // A step may throw because its route was left and released: only the
            // activation still under way runs the steps again.
            this._navId === navId &&
            outcome.refused?.outcome.kind === 'thrownError'
              ? run()
              : outcome,
          )
        : run()
    ).then(({ refused, guardData }) => {
      if (this._navId !== navId) return;
      if (refused) {
        this.applyOutcome(refused.outcome, refused.level);
        return;
      }
      this.clearTimers();
      for (const [level, data] of guardData) this.publishGuardData(level, data);
      this.showTarget(component, meta);
      this.installReactiveGuards(scope);
    });
  }

  private publishGuardData(meta: CraftRouteMeta, guardData: unknown): void {
    if (meta.guardDataSink) this.sinkOf(meta.guardDataSink).set(guardData);
  }

  /** What stops the page of this outlet: a level's step, or its live guard. */
  private applyOutcome(
    outcome: RouteChainOutcome,
    level: CraftRouteLevel & { readonly meta: CraftRouteMeta },
    /** The handler of a live guard answered `stay()`: the page may remain where it is. */
    keepsPage = false,
  ): void {
    const { meta, injector } = level;
    this.clearTimers();
    // A live guard whose exception is ignored: the page is already there.
    if (outcome.kind === 'data' || outcome.kind === 'noop') return;
    // The page holding this outlet is left: what is refused inside it still
    // goes off the screen, but nothing moves the address any more. An error is
    // still reported below, without its screen.
    // The same goes once that page is back for want of another one, where the
    // refused page is then asked for again, as at the top.
    const returned = this.isInReturnedPage();
    if (returned || this.isInLeftPage()) {
      const appeared = this._appeared ? this._match : null;
      if (appeared) this._previousUrl = serializeLocation(appeared);
      this.clearTarget();
      const back = returned && !!appeared;
      if (back && outcome.kind === 'thrownError') {
        this.publishThrownError(outcome.error);
      }
      if (back || outcome.kind === 'redirect' || outcome.kind === 'stay') {
        this._admission = 'refused';
        this.routeActivationTracker.release(this);
        if (appeared) this.returnOnDeadEnd();
        return;
      }
      if (appeared) this.returnOnDeadEnd();
    }
    this._admission = 'refused';
    this._refusedRoute = level.route;
    if (outcome.kind === 'redirect' || outcome.kind === 'stay') {
      this.settle.refuse(
        this._match ? serializeLocation(this._match) : this.router.url,
      );
    }
    // The page of a refused activation must not appear: with View Transitions
    // its swap may still wait for the browser when a live guard refuses. A
    // handler that answered `stay()` with nowhere to go back to keeps the page,
    // on screen or about to be.
    if (
      !(
        outcome.kind === 'stay' &&
        keepsPage &&
        this._previousUrl === this.router.url
      )
    ) {
      this._displayVersion++;
    }

    // A live guard refuses a page on screen: it leaves now, not once what
    // answers in its place is ready.
    if (this._appeared && outcome.kind !== 'stay') {
      this.takeOff(outcome.kind === 'redirect');
    }

    switch (outcome.kind) {
      case 'redirect':
        this.publishRouteActivation(
          'failed',
          `Route redirected to ${String(outcome.target)}.`,
        );
        this.followRefusal(String(outcome.target));
        return;
      case 'stay': {
        this.settle.fail(this._wait);
        this.publishRouteActivation(
          'failed',
          'Route activation was cancelled.',
        );
        const back =
          this._previousUrl === this.router.url
            ? undefined
            : this.settle.backTo(this.rank, this._previousUrl);
        if (back !== undefined && back !== this.router.url) {
          if (this._appeared) this.takeOff();
          void this.router.navigateByUrl(back, this.guardAnswer());
        } else if (!keepsPage) {
          // Nowhere to go back to: the page refused is not kept.
          this.takeOff();
        }
        return;
      }
      case 'render': {
        const sink = meta.exceptionSinks[outcome.exception._tag];
        if (sink) this.sinkOf(sink).set(outcome.exception);
        void this.showErrorComponent(
          outcome.component,
          outcome.exception,
          injector,
          outcome.exception._tag,
          false,
          { cause: outcome.exception },
        );
        return;
      }
      case 'global':
        this.publishGlobalError(outcome.exception);
        void this.showErrorComponent(
          this.errorComponentFor(level),
          outcome.exception,
          injector,
          undefined,
          false,
          { cause: outcome.exception },
        );
        return;
      case 'thrownError':
        void this.showErrorComponent(
          this.errorComponentFor(level),
          this.publishThrownError(outcome.error),
          injector,
          undefined,
          false,
          { cause: outcome.error },
        );
        return;
    }
  }

  /** Empties the outlet of a page refused. One that was on screen may come back. */
  private takeOff(redirected = false): void {
    const url =
      this._appeared && this._match ? serializeLocation(this._match) : null;
    this.clearTarget();
    if (url !== null) {
      this._takenOff = { url, scope: this._scope, redirected };
    }
  }

  /** Whether an outlet above has gone on to another page than the one holding this. */
  private isInLeftPage(): boolean {
    const holder = this._childMatch && PAGE_HOLDERS.get(this._childMatch);
    return (
      !!holder &&
      (!holder.outlet.isShowing(holder.scope) || holder.outlet.isInLeftPage())
    );
  }

  /** Whether the page of `scope` is the one this outlet is on, or returned to. */
  private isShowing(scope: CraftRouteScope): boolean {
    return this._scope === scope || this._returnedTo === scope;
  }

  /** Whether the page holding this was left, and is on screen again. */
  private isInReturnedPage(): boolean {
    const holder = this._childMatch && PAGE_HOLDERS.get(this._childMatch);
    if (!holder) return false;
    const { outlet, scope } = holder;
    return (
      (outlet._scope !== scope && outlet._returnedTo === scope) ||
      outlet.isInReturnedPage()
    );
  }

  private admit(): void {
    this._admission = 'admitted';
    if (this._match) this.settle.admit(serializeLocation(this._match));
  }

  private guardAnswer() {
    return { ...GUARD_ANSWER, ɵanswers: this._wait };
  }

  /** A server render also waits for the redirection, and fails with it. */
  private followRefusal(target: string): void {
    const followed = this.redirect(target);
    if (!this.ssrRuntime) {
      void followed;
      return;
    }
    this.ssrRuntime.track(
      'route guard redirection',
      this.reportFailure(followed),
    );
  }

  private async reportFailure(work: Promise<void>): Promise<void> {
    try {
      await work;
    } catch (error) {
      ɵhandleCraftError(this.errorHandler, error);
      throw error;
    }
  }

  /** Follows the redirection of a refusal; one that leads nowhere else leaves the outlet empty. */
  private async redirect(target: string): Promise<void> {
    const navId = this._navId;
    const refused = this._match ? serializeLocation(this._match) : null;
    const redirections = this.settle.redirect(refused ?? this.router.url);
    // A browser is not prejudged: its history alone knows what it accepts.
    const absolute = this.ssrRuntime
      ? readAbsoluteTarget(target, refused, this.publicOrigin)
      : null;
    const broken =
      redirections.length > ɵCRAFT_MAX_REDIRECTS
        ? ɵredirectLoopError(redirections)
        : absolute instanceof Error
          ? absolute
          : null;
    if (broken) {
      ɵfailCraftRender(this.ssrRuntime, broken);
      redirections.length = 0;
      this.settle.fail(this._wait);
      this.clearTarget();
      // Last: a handler that navigates finds the outlet free.
      ɵhandleCraftError(this.errorHandler, broken);
      return;
    }
    // The history of a server reads a path only: a browser resolves the rest.
    const address = !this.ssrRuntime
      ? target
      : absolute instanceof URL
        ? `${absolute.pathname}${absolute.search}${absolute.hash}`
        : asAddress(target);
    this._redirectedFrom = refused;
    this._redirecting = true;
    let failed = true;
    let unwritable: Error | null = null;
    // What a server fails with, its address having stayed: a browser only warns.
    let stuck: Error | null = null;
    const from = this.router.url;
    try {
      await this.router.navigateByUrl(address, this.guardAnswer());
      failed = false;
    } catch (error) {
      // Only an address a browser's history did not write: the rest is not ours.
      if (
        this.ssrRuntime ||
        !isHistoryRefusal(error) ||
        this.router.url !== from
      ) {
        throw error;
      }
      unwritable = new Error(
        `[craft router] The redirection of "${refused}" to "${target}" was refused by the browser's history: redirect to a path of the application. The router does not leave the application.`,
        { cause: error },
      );
    } finally {
      this._redirecting = false;
      if (this._navId === navId && this.router.url === refused) {
        this.settle.fail(this._wait);
        this.clearTarget();
        const stayed = `[craft router] The redirection to "${target}" did not leave "${refused}", the address its guard refuses: the outlet stays empty, since a refused page must not stay on screen. From the exception handler, redirect to another route or answer renderComponent() or globalError().`;
        // A redirection that threw says so itself.
        if (!unwritable) console.warn(stayed);
        if (!failed && this.ssrRuntime) {
          stuck = new Error(stayed);
          ɵfailCraftRender(this.ssrRuntime, stuck);
        }
      }
    }
    // Last: a handler that navigates finds the outlet free.
    const said = unwritable ?? stuck;
    if (said) ɵhandleCraftError(this.errorHandler, said);
  }

  /**
   * Internal: told by what draws this outlet.
   *
   * `unmounting`: what it displays is about to be taken down, with the outlet or
   * on its own, and the live guards of a page being left end first.
   *
   * `mount-failed`: mounting what it displays threw. The page gives way to the
   * error component, once the failure has gone on to its caller. A server
   * request, and a client taking over its HTML, only fail.
   */
  ɵonDisplay(event: 'unmounting' | 'mount-failed'): void {
    if (event === 'unmounting') {
      // Except a page hidden before its handler ran: the handler still needs
      // the scope that its guards hold.
      if (!(this._hiddenScope && this._refusalsUnderWay)) this.dropLeftGuards();
      return;
    }
    this.settle.fail(this._wait);
    if (this.platform?.kind === 'server' || this.platform?.hydrating) return;
    const failed = untracked(this.displayedTarget);
    // A pending component leaves the page still on its way.
    if (!failed || failed === untracked(this.pendingTarget)) return;
    // An error component that throws is not shown again.
    const isErrorComponent = failed === untracked(this.errorTarget);
    const navId = this._navId;
    const displayVersion = this._displayVersion;
    queueMicrotask(() => {
      if (this._navId !== navId || this._displayVersion !== displayVersion) {
        return;
      }
      this.clearTimers();
      // Asking for this address again renders the page again.
      this._admission = 'refused';
      this._refusedRoute = undefined;
      this.publishGlobalError(null);
      this.showErrorComponent(
        isErrorComponent ? null : this.errorComponentFor(),
        null,
      ).catch((error: unknown) => this.errorHandler.handleError(error));
    });
  }

  private showComponent(
    component: Type<unknown> | null,
    injector: CraftInjector | null,
    target: CraftRouteTarget | null = component
      ? craftRouteTarget(component)
      : null,
    onCommit?: () => void,
    /** Set when `component` is the page of the route, not a pending or error one. */
    page?: CraftPageRender,
    /** Takes what drawing throws, which otherwise goes to the caller. */
    drawFailed?: (error: unknown) => void,
  ): void {
    // A page left shows nothing new: neither the page of a child route whose
    // guards answer late, nor its pending or error component.
    const isTooLate = (): boolean => {
      if (!this.isInLeftPage()) return false;
      // A page or an error screen, not a pending component: it has answered.
      if (onCommit) {
        this._keptOff = () =>
          this.showComponent(
            component,
            injector,
            target,
            onCommit,
            page,
            drawFailed,
          );
      }
      this.routeActivationTracker.release(this);
      return true;
    };
    if (isTooLate()) return;
    const activationId = this._navId;
    const displayVersion = ++this._displayVersion;
    const shownIn =
      page || !injector ? injector : this.screenInjector(injector);
    /** Whether the swap was made: one that was overtaken does nothing. */
    const commit = (): boolean => {
      // The browser may invoke a View Transition callback after a newer
      // activation or swap has already been requested. Such a callback must
      // not resurrect its old component. Within one activation the props are
      // read now: the address may have moved without a new activation.
      if (
        this._navId !== activationId ||
        this._displayVersion !== displayVersion
      ) {
        return false;
      }
      // The page may have been left since the swap was asked for.
      if (isTooLate()) return false;
      // Scheduled first: a page that fails to render throws from here.
      this.releaseLeftScopes();
      // Before the page they guard goes: what a guard created ends first.
      this.dropLeftGuards();
      this._takenOff = null;
      // Before rendering: a page may navigate while it is being drawn.
      if (onCommit) {
        this._appeared = true;
        this._deadEnd = null;
      }
      // A pending component is shown through its target alone.
      if (component || target) this._hasDisplayed = true;
      // One publication: CraftRouterOutlet reads the target, its inputs and its
      // injector in one template, so a reader woken between two of these writes
      // would draw the page being left with the next page's inputs, or hand it the
      // next page's injector (which remounts it) before the next page appears.
      // Rendering is synchronous: the outlets the page holds from the start are
      // mounted, and have taken their chain, between these two writes of
      // `page.state`. One mounted any later asks again.
      if (page?.state === 'awaited') page.state = 'rendering';
      try {
        craftBatch(() => {
          this.displayedInjector.set(shownIn ?? undefined);
          this.displayedProps.set(this.routeProps());
          this.displayedTarget.set(target);
          this.displayedComponent.set(component);
        });
        this.syncTemplateFlush();
      } catch (error) {
        this.settle.fail(this._wait);
        this.routeActivationTracker.release(this);
        if (!drawFailed) throw error;
        drawFailed(error);
        return false;
      } finally {
        if (page) page.state = 'rendered';
      }
      // The page may have navigated while being drawn: what follows would
      // answer for the activation that replaced it.
      if (this._navId === activationId) onCommit?.();
      return true;
    };

    if (!this.viewTransitionsEnabled || !this._hasDisplayed) {
      if (commit()) this.scheduleA11yNavigationFocus();
      return;
    }

    // The browser runs this at a later frame, after it captured the page being
    // left: the focus has to follow the swap, not the request, and stays where
    // it is when the swap was overtaken meanwhile.
    this.startViewTransition(() => {
      if (commit()) this.scheduleA11yNavigationFocus();
    });
  }

  /**
   * A waiting or error screen stands in for a page: the route is not admitted,
   * so an outlet the screen holds has no child route to show, and runs none of
   * its guards.
   */
  private screenInjector(injector: CraftInjector): CraftInjector {
    let screen = this._screenInjectors.get(injector);
    if (!screen) {
      screen = CraftInjector.create({
        providers: [
          provideCraftChildMatch(craftSignal<CraftMatch | null>(null)),
        ],
        parent: injector,
        name: 'CraftRouterOutletScreen',
      });
      this._screenInjectors.set(injector, screen);
    }
    return screen;
  }

  private scheduleA11yNavigationFocus(): void {
    // A server render has no focus to move, and its document no lookups.
    if (!this.a11yNavigationFocus || this.platform?.kind === 'server') {
      return;
    }
    if (!this.a11yHasCompletedInitialActivation) {
      this.a11yHasCompletedInitialActivation = true;
      return;
    }
    queueMicrotask(() => {
      const target =
        this.document.getElementById('main') ??
        this.document.querySelector('main');
      if (!target || target.nodeType !== 1) {
        return;
      }
      const element = target as HTMLElement;
      if (!element.hasAttribute('tabindex')) {
        element.tabIndex = -1;
      }
      element.focus();
    });
  }

  /** The error component of the level that refused, else of the closest one above it, else of one below. */
  private errorComponentFor(
    level?: CraftRouteLevel,
  ): CraftExceptionComponentInput | null {
    const levels = this._scope?.levels ?? [];
    const own = level ? levels.indexOf(level) : levels.length - 1;
    const found = [
      ...levels.slice(0, own + 1).reverse(),
      ...levels.slice(own + 1),
    ]
      .map(({ route, meta }) => meta?.errorComponent ?? route.ɵerrorComponent)
      .find((component) => component);
    return found ?? this.defaultErrorComponent;
  }

  /**
   * The component the application names for a failed lazy load, read where the
   * route runs so a route may provide its own.
   */
  private routeLoadErrorComponentFor(
    injector: CraftInjector,
  ): CraftExceptionComponentInput | null {
    return runInCraftContext(injector, () => {
      let described: CraftExceptionComponentInput | null = null;
      try {
        described = ɵinjectCraftRouteLoadErrorConfig();
      } catch {
        // No provider names one.
      }
      if (described) return described;
      const component = this.namedRouteLoadErrorComponent();
      return component ? { component } : null;
    });
  }

  /**
   * Replaces the page with the component of a failed `loadChildren`. Without
   * such a component the page being left stays.
   */
  private showChildrenLoadError(exception: CraftRouteLoadError | null): void {
    if (!exception) {
      // Another navigation reached its routes, maybe none for this address.
      if (this._showsChildrenLoadError) this.deactivate();
      return;
    }
    if (exception.payload.phase !== 'children') return;
    // Read from the top: the routes of the page being left have no say.
    const component = this.routeLoadErrorComponentFor(this.rootInjector);
    if (!component) return;
    this.replacePage();
    this._match = null;
    this._scope = null;
    this._adoptedOutcome = null;
    this._pendingDeactivation = false;
    this._appeared = false;
    this._admission = 'refused';
    this._showsChildrenLoadError = true;
    this.publishGlobalError(exception);
    this._wait = this.settle.pending;
    this.routeActivationTracker.begin(this.router.url);
    void this.showErrorComponent(component, exception, this.rootInjector);
  }

  private showTarget(
    component: Type<unknown> | null,
    meta: DisplaySettings,
  ): void {
    const injector = this._scope?.injector ?? this.rootInjector;
    const commit = () => {
      this.showComponent(
        component,
        injector,
        this.resolveRouteTarget(component),
        () => {
          craftBatch(() => {
            this.targetComponent.set(component);
            this.state.set('loaded');
          });
          this.admit();
          this.publishHead();
          this.publishRouteActivation('activated');
          this.installNavigateWhen();
        },
        this._page,
      );
    };
    this.commitWithAntiFlicker(commit, meta);
  }

  private async showErrorComponent(
    input: CraftExceptionComponentInput | null,
    _exception: AnyCraftException | null,
    /** The level that refused: its component reads the exception from there. */
    injector: CraftInjector = this._scope?.injector ?? this.rootInjector,
    /**
     * Set only when `input` is what the route's own handler asked to render:
     * the activation event then says so. The fallback error components say
     * nothing — a route that crashes renders one too.
     */
    renderedException?: string,
    /** The failure was reported when the screen was kept off a page left. */
    reported = false,
    /** Why there is an error to show: a server with no screen fails with it. */
    failure?: { readonly cause: unknown },
  ): Promise<void> {
    // A page left shows no error screen: the failure is only reported.
    const reportedOnly = (): boolean => {
      if (!this.isInLeftPage()) return false;
      this._keptOff = () =>
        void this.showErrorComponent(
          input,
          _exception,
          injector,
          renderedException,
          true,
          failure,
        ).catch((error: unknown) => this.errorHandler.handleError(error));
      this.settle.fail(this._wait);
      this.publishRouteActivation(
        'failed',
        _exception?._tag ?? 'Route activation failed.',
      );
      return true;
    };
    if (reportedOnly()) return;
    const navId = this._navId;
    const takenOff = this._takenOff;
    // 0: the page was opened directly, no navigation has started.
    if (takenOff) takenOff.screenAwaited = this._routeNavigationId ?? 0;
    let resolved: CraftRouteTargetInput | null;
    try {
      const resolving = resolveComponentInput(input);
      if (failure) {
        this.ssrRuntime?.track(
          'route error screen',
          requireScreen(
            resolving,
            failure.cause,
            // Not once another navigation has taken this one's place.
            () => this._navId === navId && !this.isInLeftPage(),
          ),
        );
      }
      resolved = await resolving;
    } catch (error) {
      // A screen that does not load is said even when no longer wanted.
      ɵhandleCraftError(this.errorHandler, error);
      // No screen is coming: the page it was to replace may be due back.
      if (takenOff) takenOff.screenAwaited = undefined;
      this.judgeTakenOffPage();
      if (this._navId !== navId) return;
      this.state.set('error');
      this._frozen = true;
      this.settle.fail(this._wait);
      this.publishRouteActivation(
        'failed',
        error instanceof Error ? error.message : String(error),
      );
      return;
    }
    // Left while the component was loading.
    if (this._navId !== navId || reportedOnly()) return;
    const target = resolved ? normalizeCraftRouteTarget(resolved) : null;
    // Keeping this pinned at `null` would silently
    // emptied the error surface: nothing was reported through
    // `errorComponent()` and nothing was mounted. The component IS the
    // normalized target's — everything Craft renders is a Craft component.
    const component = (target?.component ?? null) as Type<unknown> | null;
    craftBatch(() => {
      this.errorComponent.set(component);
      this.errorTarget.set(target);
    });
    const shown = (): void => {
      this.state.set('error');
      this._frozen = true;
      // A failed `loadChildren` shows no route at all.
      if (this._match) this.publishHead(this._refusedRoute);
      else this.headStore.remove(this);
      if (reported) return;
      // Only what the route's own handler asked to render is a page reached.
      if (!component || !renderedException) this.settle.fail(this._wait);
      this.publishRouteActivation(
        'failed',
        _exception?._tag ?? 'Route activation failed.',
        component ? renderedException : undefined,
      );
    };
    // No caller is left to take what the screen throws, and a view transition
    // draws it later: the application has it from here.
    this.showComponent(
      component,
      injector,
      target,
      shown,
      undefined,
      (error) => {
        // An error screen that throws while drawing leaves the server nothing.
        ɵfailCraftRender(this.ssrRuntime, failure?.cause ?? error);
        ɵhandleCraftError(this.errorHandler, error);
      },
    );
  }

  /** The page of this outlet is on screen: what the head may say of it. */
  private publishHead(refused?: CraftCompiledRoute): void {
    const scope = this._scope;
    if (!scope) return;
    this._headScope = scope;
    this.headStore.publish(
      this,
      {
        match: untracked(scope.incoming),
        levels: scope.levels,
        refused,
        injector: this.rootInjector,
      },
      this.platform?.kind === 'server' ? null : this.document,
    );
  }

  private publishRouteActivation(
    outcome: 'activated' | 'failed',
    error?: string,
    renderedException?: string,
  ): void {
    this.routeActivationTracker.release(this);
    const match = this._match;
    if (!match) return;
    const component = this.targetComponent();
    this.routeActivationTracker.publish({
      ...(this._routeNavigationId === undefined
        ? {}
        : { navigationId: this._routeNavigationId }),
      url: this.router.url,
      routePath: match.route.path,
      ...(match.route.collection
        ? { routeCollection: match.route.collection }
        : {}),
      ...(component?.name ? { componentName: component.name } : {}),
      outcome,
      ...(outcome === 'activated' ? passedLevels(this._scope) : {}),
      ...(error ? { error } : {}),
      ...(renderedException ? { renderedException } : {}),
    });
  }

  private commitWithAntiFlicker(
    commit: () => void,
    meta: DisplaySettings,
  ): void {
    const minMs = meta.pendingMinMs ?? this.defaultPendingMinMs;
    if (this.state() === 'pending' && minMs > 0) {
      const elapsed = this.temporalRuntime.now() - this._pendingShownAt;
      const remaining = minMs - elapsed;
      if (remaining > 0) {
        const navId = this._navId;
        this._pendingCommitTimer = this.temporalRuntime.schedule(
          () => {
            if (this._navId === navId) {
              commit();
            }
          },
          remaining,
          {
            kind: 'router-anti-flicker',
            owner: 'craft-router-outlet',
            destroyRef: this.destroyRef,
          },
        );
        return;
      }
    }
    commit();
  }

  private installReactiveGuards(scope: CraftRouteScope): void {
    this._frozen = false;
    const navId = this._navId;
    for (const level of levelsToRun(scope.levels)) {
      const { guard, reactiveGuards } = level.meta;
      if (reactiveGuards === false || !guard) continue;
      const self = {};
      const watch = ɵwatchCraftLiveGuard(
        () => {
          const { route, state } = stepSnapshots(
            untracked(level.match),
            level.reads,
          );
          return ɵcraftRouteStepProgram(guard(route as never, state as never));
        },
        level.injector,
        level.awaited,
        (result) => {
          const noneRefused = this._refusing.size === 0;
          if (result.kind === 'refused' || result.kind === 'exception') {
            this._refusing.add(self);
          } else {
            this._refusing.delete(self);
          }
          // Allowed again since it was taken off: the page may be due back.
          if (this._takenOff !== null && !this._refusing.size) {
            this.judgeTakenOffPage();
            return undefined;
          }
          // The outlet has gone on to another page, and this one is still on
          // screen: a refusal only takes it off. No handler runs.
          if (this._navId !== navId) {
            if (this._takenOff !== null) {
              // Off the screen already. Allowed then refused again, as for a
              // page left: a departure that ends nowhere goes to the previous one.
              if (noneRefused && this._refusing.size) this.returnOnDeadEnd();
              return;
            }
            if (result.kind === 'refused' || result.kind === 'exception') {
              untracked(() => {
                this.removeLeftPage(result);
                this.returnOnDeadEnd();
              });
            }
            return undefined;
          }
          if (this._frozen) return undefined;
          if (result.kind === 'refused') {
            const { outcome } = result;
            untracked(() => this.applyOutcome(outcome, level));
            return undefined;
          }
          if (result.kind !== 'exception') return undefined;

          // As above: what the handling reads, the address first, is not what
          // the guard depends on.
          return untracked(() =>
            this.handleReactiveException(result.exception, level),
          );
        },
      );
      this._liveGuards.push(() => {
        this._refusing.delete(self);
        watch.destroy();
      });
    }
  }

  /** A live guard of the page being left refuses it: nothing else moves. */
  private removeLeftPage(
    result:
      | { readonly kind: 'refused'; readonly outcome: RouteChainOutcome }
      | { readonly kind: 'exception' },
  ): void {
    this.hideLeftPage(() => this.clearDisplay());
    this.releaseLeftScopes();
    if (result.kind === 'refused' && result.outcome.kind === 'thrownError') {
      this.publishThrownError(result.outcome.error);
    }
  }

  /** Takes the page being left off the screen, its guards still running. */
  private hideLeftPage(empty = () => this.eraseDisplay()): void {
    this.headStore.remove(this);
    craftBatch(() => {
      // As once `stayMs` is over: the next page is waited for on an empty outlet.
      const state = this.state();
      if (state === 'stay') this.state.set('blank');
      else if (state === 'loaded') this.state.set('idle');
      empty();
      this.targetComponent.set(null);
    });
  }

  /** A page refused once left: gone back to if the departure ends nowhere. */
  private returnOnDeadEnd(): void {
    if (this._deadEnd === this._routeNavigationId) this.returnToRefusedPage();
    else this._deadEnd = 'refused';
  }

  /**
   * The departure ended nowhere and the page it left is off the screen: as when
   * a departure is refused, the outlet goes back to it, and its guards and
   * handlers answer.
   */
  private returnToRefusedPage(): void {
    this._deadEnd = null;
    void this.router.navigateByUrl(this._previousUrl, GUARD_ANSWER);
  }

  /**
   * The live guards of a page left stay until the screen is taken over. They
   * pile up: several activations can come before that, and each set must end.
   */
  private setGuardsAside(): void {
    this._leftGuards = [...this._leftGuards, ...this._liveGuards.splice(0)];
  }

  /**
   * To call when what keeps a page taken off from coming back may be over. It
   * is judged once nothing is on the way: where the visitor goes comes first.
   */
  private judgeTakenOffPage(): void {
    this.settle.atRest(this.returnToTakenOffPage);
  }

  /**
   * Asks anew for the page taken off, if its guards allow it, nothing has taken
   * its place and nothing is on the way. Only `judgeTakenOffPage` calls it.
   */
  private readonly returnToTakenOffPage = (): void => {
    const takenOff = this._takenOff;
    if (
      takenOff === null ||
      this._refusing.size ||
      takenOff.screenAwaited === (this._routeNavigationId ?? 0) ||
      // The outlet, or the page that holds it, is on its way out.
      this._pendingDeactivation ||
      this.isInLeftPage()
    ) {
      return;
    }
    // Asked for once: refused again, or dropped on the way, it is not due.
    // Not asked for at all, it still is.
    this._takenOff = null;
    // A navigation a blocker holds is the visitor's: it stays held.
    void this.router.navigateByUrl(takenOff.url, {
      ...GUARD_ANSWER,
      ɵignoreBlockers: 'keeps-held',
      ɵonHeld: () => (this._takenOff = takenOff),
    });
  };

  /** Ends the live guards of the page being left: it goes off the screen. */
  private dropLeftGuards(): void {
    this._hiddenScope = null;
    const guards = this._leftGuards;
    if (guards.length === 0) return;
    this._leftGuards = [];
    this.releaseGuards(guards);
  }

  /** Often in the middle of a swap: what fails to end stops nothing else. */
  private releaseGuards(guards: (() => void)[]): void {
    try {
      runCraftCleanups(guards);
    } catch (error) {
      this.errorHandler.handleError(error);
    }
  }

  /** `teardown` for an outlet that goes on: a guard failing to end is reported. */
  private replacePage(): void {
    this.releaseGuards(this._liveGuards.splice(0));
    this.teardown();
  }

  /** The page is there: follows the reasons its routes give to leave it. */
  private installNavigateWhen(): void {
    const scope = this._scope;
    if (
      !hasNavigateWhen(scope) ||
      // The browser decides, once it has taken over the page.
      this.platform?.kind === 'server'
    ) {
      return;
    }
    const navId = this._navId;
    const install = () => {
      if (this._navId !== navId || this._admission !== 'admitted') return;
      this._reactiveWatches.push(
        ...ɵinstallNavigateWhen(
          scope.levels,
          {
            rank: this.rank,
            isOnScreen: () =>
              this._navId === navId &&
              this._admission === 'admitted' &&
              this._refusalsUnderWay === 0 &&
              serializeLocation(untracked(scope.incoming)) === this.router.url,
          },
          this.rootInjector,
        ),
      );
    };
    if (this.platform?.hydrating && this.hydrationRuntime) {
      void this.hydrationRuntime.whenSettled().then(install);
    } else {
      install();
    }
  }

  private clearTarget(): void {
    this.headStore.remove(this);
    craftBatch(() => {
      this.state.set('idle');
      this.emptyDisplay();
      this.targetComponent.set(null);
    });
    this.releaseLeftScopes();
  }

  private emptyDisplay(): void {
    // A swap that a View Transition has not run yet must not fill the display
    // again: what emptied it came after.
    this._displayVersion++;
    this._keptOff = null;
    this.clearDisplay();
  }

  /** Takes off what is on screen, and leaves a swap asked for to come. */
  private clearDisplay(): void {
    this.dropLeftGuards();
    this.eraseDisplay();
  }

  private eraseDisplay(): void {
    this._takenOff = null;
    // Nothing of a page returned to is on screen any more.
    this._returnedTo = null;
    this.displayedComponent.set(null);
    this.displayedTarget.set(null);
    this.displayedInjector.set(undefined);
  }

  /**
   * Destroys the scopes this outlet no longer needs: neither the one of the
   * activation under way, nor the one the page on screen lives in. A page keeps
   * the services of its route until it is taken off the screen, also while the
   * next route checks its guards or a View Transition has not swapped the DOM.
   *
   * In a microtask, never at once: an activation runs inside the effect that
   * follows the match, and what a `craftBatch` publishes there is drawn after
   * that effect returns (see `craft-signal.ts`). Until then the page being left
   * is still mounted and may read its services.
   */
  private releaseLeftScopes(): void {
    if (this._releaseScheduled) return;
    this._releaseScheduled = true;
    queueMicrotask(() => {
      this._releaseScheduled = false;
      const displayed = this.displayedInjector();
      for (const scope of [...this._heldScopes]) {
        if (
          this.isShowing(scope) ||
          this.isShownFrom(scope, displayed) ||
          this._takenOff?.scope === scope ||
          this._hiddenScope === scope
        ) {
          continue;
        }
        this._heldScopes.delete(scope);
        if (scope === this._headScope) {
          this._headScope = null;
          this.headStore.freeze(this);
        }
        // The page is already left: a cleanup that fails stops nothing else.
        try {
          scope.root.destroy();
        } catch (error) {
          this.errorHandler.handleError(error);
        }
      }
    });
  }

  /** Whether what is on screen is drawn under a level of `scope`. */
  private isShownFrom(
    scope: CraftRouteScope,
    displayed: CraftInjector | undefined,
  ): boolean {
    return (
      displayed !== undefined &&
      scope.levels.some(
        ({ injector }) =>
          injector === displayed ||
          this._screenInjectors.get(injector) === displayed,
      )
    );
  }

  /** Answers whether the exception is on screen from now on. */
  private async handleReactiveException(
    exception: AnyCraftException,
    level: CraftRouteLevel & { readonly meta: CraftRouteMeta },
  ): Promise<boolean> {
    const navId = this._navId;
    this._refusalsUnderWay++;
    try {
      const outcome = await this.chainRunner(
        {
          guard: (function* () {
            return exception;
          })(),
        },
        level.injector,
        this.router as import('./craft-router').CraftRouter,
        level.meta.handleExceptions,
        'active',
      );
      // Left meanwhile: the answer is about a page that is gone.
      if (this._navId !== navId) return false;
      this.applyOutcome(outcome, level, true);
      return (
        outcome.kind === 'render' ||
        outcome.kind === 'global' ||
        outcome.kind === 'thrownError'
      );
    } finally {
      this._refusalsUnderWay--;
      // The page stays: what made it leave by itself in the meantime counts.
      if (hasNavigateWhen(this._scope)) ɵretryNavigateWhen(this.rootInjector);
    }
  }

  private shouldSkipBlank(meta: DisplaySettings): boolean {
    return (
      this.viewTransitionsEnabled &&
      (meta.withLoaderViewTransitionImage === true ||
        this.viewTransitionSkipBlank)
    );
  }

  private publishViewTransitionPayload(): void {
    const extras = this.router.getCurrentNavigation()?.extras;
    const fromNavigation = extras?.state as Record<string, unknown> | undefined;
    const craftState = this.history?.getState() as
      | Record<string, unknown>
      | null
      | undefined;
    const windowState =
      typeof history !== 'undefined'
        ? (history.state as Record<string, unknown> | null | undefined)
        : undefined;
    const source = this.history
      ? craftState
      : extras?.skipLocationChange
        ? fromNavigation
        : windowState;
    const raw =
      source?.[CRAFT_VIEW_TRANSITION_STATE_KEY] ??
      fromNavigation?.[CRAFT_VIEW_TRANSITION_STATE_KEY] ??
      null;

    this.viewTransitionSink.set(raw as CraftViewTransitionInput);
  }

  private publishGlobalError(exception: AnyCraftException | null): void {
    ɵinjectCraftGlobalErrorIn(this.rootInjector).set(exception);
  }

  /**
   * Publishes what a guard threw. A plain error is no exception anything can
   * read: it is reported, or nobody hears of it.
   */
  private publishThrownError(error: unknown): AnyCraftException | null {
    const exception = isCraftException(error) ? error : null;
    this.publishGlobalError(exception);
    // A server render says a failed source once: the source did already.
    const said =
      !!this.ssrRuntime && ɵtakeReportedCraftFailure(error, this.errorHandler);
    if (!exception && !said) ɵhandleCraftError(this.errorHandler, error);
    return exception;
  }

  private async resolvePendingComponent(meta: DisplaySettings): Promise<void> {
    const resolved = await resolvePendingComponentInput(
      meta.pendingComponent ?? this.defaultPendingComponent,
    );
    const target = resolved ? normalizeCraftRouteTarget(resolved) : null;
    const component = null;
    this.pendingComponent.set(component);
    this.pendingTarget.set(target);
  }

  private resolveRouteComponent(match: CraftMatch): Type<unknown> | null {
    const component = match.route.component;
    return (component as Type<unknown> | undefined) ?? null;
  }

  private resolveRouteTarget(
    component: Type<unknown> | null,
  ): CraftRouteTarget | null {
    return (
      (this._scope ? ɵinjectCraftRouteTargetIn(this._scope.injector) : null) ??
      (component ? craftRouteTarget(component) : null)
    );
  }

  private routeProps(): Readonly<Record<string, unknown>> {
    return collectMatchProps(this._match);
  }

  private clearTimers(): void {
    if (this._stayTimer !== null) {
      this._stayTimer.cancel();
      this._stayTimer = null;
    }
    if (this._blankTimer !== null) {
      this._blankTimer.cancel();
      this._blankTimer = null;
    }
    if (this._pendingCommitTimer !== null) {
      this._pendingCommitTimer.cancel();
      this._pendingCommitTimer = null;
    }
  }

  private teardown(): void {
    this._navId++;
    this._showsChildrenLoadError = false;
    this._admission = 'checking';
    this._redirectedFrom = null;
    this._keptOff = null;
    this._returnedTo = null;
    const guards = this._liveGuards;
    const watches = this._reactiveWatches;
    this._liveGuards = [];
    this._reactiveWatches = [];
    this._frozen = false;
    runCraftCleanups([
      () => this.clearTimers(),
      ...guards,
      ...watches.map((watch) => () => watch.destroy()),
      () => this.clearExceptionSinks(),
    ]);
  }

  private clearExceptionSinks(): void {
    const levels = this._scope?.levels ?? [];
    craftBatch(() => {
      for (const { meta } of levels) {
        for (const sink of Object.values(meta?.exceptionSinks ?? {})) {
          this.sinkOf(sink).set(null);
        }
      }
    });
  }
}

export function createCraftRouterOutletController(
  options?: CraftRouterOutletControllerOptions,
): CraftRouterOutletController {
  return new CraftRouterOutletController(options);
}

export async function resolveComponentInput(
  input: CraftExceptionComponentInput | null | undefined,
): Promise<CraftRouteTargetInput | null> {
  if (!input) {
    return null;
  }
  if (input.loadComponent) {
    const loaded = await input.loadComponent();
    return loaded && typeof loaded === 'object' && 'default' in loaded
      ? loaded.default
      : loaded;
  }
  return input.component;
}

async function resolvePendingComponentInput(
  input: CraftPendingComponentInput | null | undefined,
): Promise<CraftRouteTargetInput | null> {
  if (!input) return null;
  if (isLazyPendingComponent(input)) {
    return (await input()).default;
  }
  return input;
}

function isLazyPendingComponent(
  input: CraftPendingComponentInput,
): input is () => Promise<{ default: CraftRouteTargetInput }> {
  return (
    typeof input === 'function' &&
    !isCraftRouteTarget(input) &&
    input.prototype === undefined
  );
}

export function craftOutletStateOf(
  outlet: CraftRouterOutletController,
): CraftWritableSignal<CraftOutletState> {
  return outlet.state;
}

function silentRouter(): CraftRouterNavigationApi {
  return {
    url: '/',
    createUrlTree: (input) => ({
      toString: () => `/${input.to}`,
      __craftUrlTree: true as const,
    }),
    navigate: async () => true,
    navigateByUrl: async () => true,
    serializeUrl: (tree) => tree.toString(),
    getCurrentNavigation: () => null,
  };
}

function paramsForActivatedRoute(
  route: CraftCompiledRoute,
  params: Record<string, string>,
): Record<string, string> {
  const names = paramNamesForPath(route.path);
  const owned: Record<string, string> = {};
  for (const name of names) {
    if (params[name] !== undefined) {
      owned[name] = params[name];
    }
  }
  return owned;
}

function isSameActivation(current: CraftMatch, next: CraftMatch): boolean {
  return (
    current.route === next.route &&
    sameRouteParams(current.route, current, next)
  );
}

function sameRouteParams(
  route: CraftCompiledRoute,
  current: CraftMatch,
  next: CraftMatch,
): boolean {
  const currentParams = paramsForActivatedRoute(route, current.params);
  const nextParams = paramsForActivatedRoute(route, next.params);
  const currentKeys = Object.keys(currentParams);
  const nextKeys = Object.keys(nextParams);
  if (currentKeys.length !== nextKeys.length) {
    return false;
  }
  return currentKeys.every((key) => currentParams[key] === nextParams[key]);
}

/** How an activation is displayed: each setting comes from the route closest to the leaf that has it. */
type DisplaySettings = Pick<
  CraftRouteMeta,
  | 'pendingComponent'
  | 'stayMs'
  | 'blankMs'
  | 'pendingMinMs'
  | 'withLoaderViewTransitionImage'
>;

function displaySettings(levels: readonly CraftRouteLevel[]): DisplaySettings {
  const settings: { -readonly [Key in keyof DisplaySettings]: unknown } = {};
  for (const { meta } of levels) {
    settings.pendingComponent =
      meta?.pendingComponent ?? settings.pendingComponent;
    settings.stayMs = meta?.stayMs ?? settings.stayMs;
    settings.blankMs = meta?.blankMs ?? settings.blankMs;
    settings.pendingMinMs = meta?.pendingMinMs ?? settings.pendingMinMs;
    settings.withLoaderViewTransitionImage =
      meta?.withLoaderViewTransitionImage ||
      settings.withLoaderViewTransitionImage;
  }
  return settings as DisplaySettings;
}

/** The guards the activated route went through, named as its route hooks, and those of the other levels. */
function passedLevels(
  scope: CraftRouteScope | null,
): Pick<CraftRouteActivationEvent, 'guards' | 'otherRoutes'> {
  if (!scope) return {};
  const guardsOf = ({ meta }: CraftRouteLevel): string[] => [
    ...(meta?.match ? ['canMatch'] : []),
    ...(meta?.guard ? ['canActivate'] : []),
  ];
  const isActivated = (level: CraftRouteLevel) =>
    level.injector === scope.injector;
  const guards = scope.levels.filter(isActivated).flatMap(guardsOf);
  const otherRoutes = levelsToRun(
    scope.levels.filter((level) => !isActivated(level)),
  ).map((level) => ({
    routePath: level.route.path,
    ...(level.route.collection
      ? { routeCollection: level.route.collection }
      : {}),
    guards: guardsOf(level),
  }));
  return {
    ...(guards.length > 0 ? { guards } : {}),
    ...(otherRoutes.length > 0 ? { otherRoutes } : {}),
  };
}
