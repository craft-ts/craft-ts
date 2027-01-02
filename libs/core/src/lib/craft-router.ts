import { ɵinjectCraftHydrationRuntime } from './craft-hydration';
import { ɵcraftRouteStep } from './craft-route-step';
import { ɵinjectCraftSsrRuntime } from './craft-ssr';
import { isQueryDefaults } from './query-params-defaults';
import { ɵinjectCraftAppState } from './host/craft-app-state';
import {
  ɵCRAFT_DRAWN_WRITES,
  ɵcraftIsDrawing,
  ɵcraftNextPage,
} from './craft-drawing';
import {
  CraftErrorHandler,
  DestroyRef,
  CraftInjector,
  CraftToken,
  inject,
  runInCraftContext,
  getCraftRootDefaultProviders,
  type CraftProviderValue,
  type Provider,
} from './host/craft-compat';
import type {
  CraftNeedsCarrier,
  CraftNeedsOf,
  CraftRouteListNeeds,
} from './app-needs';
import {
  ɵCRAFT_MAX_REDIRECTS,
  ɵredirectBackError,
  ɵredirectLoopError,
} from './craft-redirect-limit';
import { ɵtakeReportedCraftFailure } from './util/craft-error';
import { ɵfailCraftRender } from './util/craft-render-failure';
import {
  isCraftLoadingFeature,
  provideCraftLoading,
  type CraftLoadingFeature,
} from './craft-pending';
import {
  createRouteLoadError,
  isCraftRouteLoadError,
  setActiveCraftRouteLoadError,
  ɵinjectActiveCraftRouteLoadError,
} from './craft-route-load-error';
import {
  createCraftTitleStrategy,
  type CraftTitleStrategy,
} from './craft-a11y';
import {
  type CraftRouteContext,
  type CraftRouteSnapshot,
  type Data,
  type CraftParamMap,
  type CraftRouterState,
} from './host/craft-router-model';
import { provideCraftActivatedRoute } from './craft-activated-route';
import {
  type CraftServiceProvider,
  type NamedBrandedServiceProvider,
  type ServiceTrackingMetadata,
  type ServiceYieldRequest,
  type ServiceHelperDependencies,
  ɵcraftValueService,
} from './craft-service';
import type { Simplify } from './craft-service.shared';
import type { AnyPathParamsDefinition, PathParamsConfig } from './path-params';
import {
  applyCraftSearchMiddleware,
  getCraftRouteMeta,
  type CraftSearchMiddleware,
} from './craft-route-meta';
import {
  craftException,
  isCraftException,
  type AnyCraftException,
} from './craft-exception';
import { ɵinjectCraftGlobalErrorIn } from './craft-route-exceptions';
import {
  ɵCRAFT_HEAD_STORE,
  type ɵCraftHeadStore,
} from './craft-route-head-host';
import { ɵhandleCraftError } from './craft-report-error';
import { ɵinjectCraftPublicOrigin } from './craft-route-head';
import { redirectFollower, redirectReader } from './craft-router-address';
import { ɵreadBrowserDocumentTitle } from './browser-boundaries';
import {
  ɵprovideCraftViewTransitionDefaults,
  ɵwithViewTransitionState,
  type CraftViewTransitionInput,
  type ViewTransitionPayloadDef,
} from './craft-view-transition';
import {
  craftNodeDirective,
  type CraftNodeDirective,
  type ɵCraftNodeDirectiveReadsCarrier,
} from './craft-node-directive';
import { executeYieldable } from './yieldable';
import { ɵinjectCraftRouteChainRunner } from './craft-route-chain-runner';
import { ɵinjectCraftRouteActivationTracker } from './craft-route-activation';
import { ɵmountCraftRouterLink } from './craft-router-link-mount';
import {
  installCraftScrollRestoration,
  isCraftScrollRestorationFeature,
} from './craft-scroll-restoration';
import type { runCraftRouteChainAsync } from './craft-guard-runtime';
import {
  discardPreparedChain,
  prepareRouteChains,
} from './craft-route-preload';
import {
  ɵinjectCraftTemporalRuntime,
  type CraftTemporalRuntime,
} from './temporal-runtime';
import {
  createCraftNavigationGate,
  type CraftNavigationBlocker,
  type CraftNavigationBlockerOptions,
} from './craft-navigation-blocker';
import {
  executeGeneratorCompatibleFactoryAsync,
  type CraftProgramSettledStep,
} from './craft-program-runtime';
import { ɵentryPumpOptions } from './craft-guard-runtime';
import { ɵidleWaitOfRoute } from './craft-idle-wait';
import { isCraftNotSettled, type CraftNotSettled } from './craft-settled';
import {
  assertCompiledSteps,
  buildPathFromTemplate,
  createBrowserHistory,
  createUrlFromParts,
  findUnresolvedLoadChildrenRoute,
  ɵmatchCraftRoutes,
  ɵmatchCraftRoutesAsync,
  parseSearchParams,
  parseUrl,
  serializeLocation,
  splitPath,
  ɵnormalizePathname,
  toCraftRouterUrl,
  type CraftRedirectFollow,
  toExternalCraftRouterUrl,
  type CraftCompiledRoute,
  type CraftLocation as RuntimeCraftLocation,
  type ɵCraftRefusedLocation,
  type ɵCraftReplay,
} from './host/craft-router-runtime';
import { ɵcreateDrawnNavigationBound } from './craft-drawn-navigation-bound';
import {
  craftSignal,
  ɵcraftWatchValue,
  untracked,
  type CraftSignal,
  type CraftWritableSignal,
} from './host/craft-signal';
import {
  provideCraftCompiledRoutes,
  provideCraftPreparedRouteChains,
  type CraftPreparedRouteChains,
  CraftHistory,
  provideCraftHistory,
  CraftLocation,
  provideCraftLocation,
  CraftMatch,
  provideCraftMatch,
  CraftRouterRuntime,
  provideCraftRouterRuntimeValue,
  type CraftNavigation,
  type CraftNavigationExtras,
  type CraftRouterNavigationApi,
  type CraftRouterEvent,
  type CraftUrlTree,
} from './craft-router-tokens';
import { ɵinjectCraftPlatform } from './craft-platform';
import {
  ɵinjectCraftHistory,
  ɵinjectCraftLocation,
  ɵinjectCraftCompiledRoutes,
  CRAFT_ADDRESS_ENDED_NOWHERE_LISTENERS,
  CRAFT_ADDRESS_LEFT_LISTENERS,
} from './craft-router-tokens';

import {
  ɵCRAFT_NAVIGATION_SETTLE,
  ɵcraftPageAddress,
  type ɵCraftNavigationSettle,
  type ɵCraftNavigationWait,
} from './craft-navigation-settle';
export {
  createBrowserHistory,
  createMemoryHistory,
  matchCraftRoutes,
  matchCraftRoutesAsync,
  type CraftCompiledRoute,
} from './host/craft-router-runtime';
export {
  CraftCompiledRoutes,
  provideCraftCompiledRoutes,
  CraftHistory,
  provideCraftHistory,
  CraftLocation,
  provideCraftLocation,
  CraftMatch,
  provideCraftMatch,
  type CraftNavigationExtras,
  type CraftRouterNavigationApi,
  type CraftUrlTree,
} from './craft-router-tokens';

// The registry is intentionally empty here and augmented by route declarations.
export interface CraftRouterRoutesRegistry {}

type CraftRouterRoutesRegistryKey = Extract<
  keyof CraftRouterRoutesRegistry,
  string
>;

type RegisteredRouteMetaData =
  CraftRouterRoutesRegistry[CraftRouterRoutesRegistryKey] extends infer Routes
    ? Routes extends readonly unknown[]
      ? Routes[number]
      : never
    : never;

type RegisteredRoutePath = RegisteredRouteMetaData extends {
  path: infer Path extends string;
}
  ? Path
  : never;

export type NavigableRoutePath = Exclude<
  RegisteredRoutePath,
  `${string}**${string}`
>;

type RemoveOptionalMarker<Value extends string> = Value extends `${infer Name}?`
  ? Name
  : Value;

type SegmentParamName<Segment extends string> =
  Segment extends `:${infer Param}` ? RemoveOptionalMarker<Param> : never;

type PathParamNames<Path extends string> =
  Path extends `${infer Segment}/${infer Rest}`
    ? SegmentParamName<Segment> | PathParamNames<Rest>
    : SegmentParamName<Path>;

type RouteParamMap<Path extends string> = Simplify<{
  [Key in PathParamNames<Path>]: RouteParamValueForPath<Path, Key>;
}>;

type RegisteredRouteMetaDataForPath<Path extends string> = Extract<
  RegisteredRouteMetaData,
  { path: Path }
>;

// The `pathParams` of every registry entry on the way to `Path`: its own and its
// ancestors'. A union, one member per entry that declares some.
type RegisteredPathParamsForTarget<Path extends string> =
  RegisteredRouteMetaData extends infer Meta
    ? Meta extends { path: infer RegisteredPath extends string }
      ? Path extends RegisteredPath | `${RegisteredPath}/${string}`
        ? Meta extends { pathParams: infer Definitions }
          ? Definitions
          : never
        : never
      : never
    : never;

// Looked up one entry at a time: `keyof` a union keeps only the shared names.
type PathParamDefinitionIn<
  Definitions,
  ParamName extends string,
> = Definitions extends unknown
  ? ParamName extends keyof Definitions
    ? Definitions[ParamName]
    : never
  : never;

// Read through `config`: the definition's insertion takes the value as an input,
// so no wider `PathParamsDefinition` accepts a decoded one.
type PathParamValue<Definition> = [Definition] extends [never]
  ? string
  : Definition extends { config: PathParamsConfig<infer Value, string> }
    ? Value
    : string;

type RouteParamValueForPath<
  Path extends string,
  ParamName extends string,
> = PathParamValue<
  PathParamDefinitionIn<RegisteredPathParamsForTarget<Path>, ParamName>
>;

type QueryParamsNamesFromRouteMetaData<RouteMetaData> = RouteMetaData extends {
  queryParams: infer QueryParams extends object;
}
  ? Extract<keyof QueryParams, string>
  : never;

type QueryParamsNamesForPath<Path extends string> =
  QueryParamsNamesFromRouteMetaData<RegisteredRouteMetaDataForPath<Path>>;

type RouteQueryValue<M, K> = M extends { queryParams: infer V }
  ? K extends keyof V
    ? V[K]
    : never
  : never;
type RouteQueryParamsMap<Path extends string> = Simplify<{
  [Key in QueryParamsNamesForPath<Path>]?: RouteQueryValue<
    RegisteredRouteMetaDataForPath<Path>,
    Key
  >;
}>;

type RouteParamsField<Path extends string> = [PathParamNames<Path>] extends [
  never,
]
  ? { params?: never }
  : { params: RouteParamMap<Path> };

type RouteQueryParamsField<Path extends string> = [
  QueryParamsNamesForPath<Path>,
] extends [never]
  ? { queryParams?: never }
  : { queryParams?: RouteQueryParamsMap<Path> };

// Unwraps the `viewTransitionPayload<T>()` marker the slim registry stores for a
// view-transition route into the declared `T | null` (the `null` = the nav's
// explicit opt-out). Done here — lazily, per navigation call site — rather than
// inside the registry, which is at TypeScript's instantiation-depth ceiling.
type ViewTransitionInputForPath<Path extends string> = string extends Path
  ? never
  : RegisteredRouteMetaDataForPath<Path> extends {
        viewTransition: ViewTransitionPayloadDef<infer Payload>;
      }
    ? Payload | null
    : never;

// Mirrors `RouteQueryParamsField`, but REQUIRED: a route that declares
// `withLoaderViewTransitionImage` surfaces a `viewTransition` field in the slim
// registry, which forces every link/navigation to it to pass the payload (or an
// explicit `null` opt-out).
type RouteViewTransitionField<Path extends string> = [
  ViewTransitionInputForPath<Path>,
] extends [never]
  ? { viewTransition?: never }
  : { viewTransition: ViewTransitionInputForPath<Path> };

type CraftRouterAbsoluteTarget<Path extends NavigableRoutePath> = Simplify<
  {
    to: Path;
  } & RouteParamsField<Path> &
    RouteQueryParamsField<Path> &
    RouteViewTransitionField<Path>
>;

type CraftRouterUrlCreationOptions<Path extends string> = Simplify<
  Omit<CraftNavigationExtras, 'state'> & RouteQueryParamsField<Path>
>;

type CraftRouterNavigationOptions<Path extends string> = Simplify<
  CraftNavigationExtras & RouteQueryParamsField<Path>
>;

type CraftRouterLinkOptions<Path extends string> = Simplify<
  Omit<CraftNavigationExtras, 'onSameUrlNavigation' | 'browserUrl' | 'scroll'> &
    RouteQueryParamsField<Path> & {
      /**
       * Prepare the target route's `canActivate` / `resolve` ahead of the click
       * (`router.preload`): `'intent'` once the pointer rests on the link, a
       * finger touches it or it takes focus; `'render'` as soon as the link is
       * drawn. The navigation that follows reuses the result.
       */
      preload?: 'intent' | 'render';
      /** Milliseconds the pointer must rest on the link before an `'intent'` preload (default 50). */
      preloadDelay?: number;
    }
>;

export type CraftRouterUrlTreeInput<
  Path extends NavigableRoutePath = NavigableRoutePath,
> = Path extends NavigableRoutePath
  ? Simplify<
      Omit<CraftRouterAbsoluteTarget<Path>, 'queryParams'> &
        CraftRouterUrlCreationOptions<Path>
    >
  : never;

export type CraftRouterNavigationInput<
  Path extends NavigableRoutePath = NavigableRoutePath,
> = Path extends NavigableRoutePath
  ? Simplify<
      Omit<CraftRouterAbsoluteTarget<Path>, 'queryParams'> &
        CraftRouterNavigationOptions<Path>
    >
  : never;

export type CraftRouterLinkInput<
  Path extends NavigableRoutePath = NavigableRoutePath,
> = Path extends NavigableRoutePath
  ? Simplify<
      Omit<CraftRouterAbsoluteTarget<Path>, 'queryParams'> &
        CraftRouterLinkOptions<Path>
    >
  : never;

export type CraftRouter = {
  readonly url: string;
  createUrlTree(input: CraftRouterUrlTreeInput): CraftUrlTree;
  /**
   * Answers once the navigation is over: `true` when a page is reached, `false`
   * when it was refused, blocked, replaced, sent nowhere, failed, or asked for
   * an address already on the way. Do not await it before doing what the target
   * page waits for.
   */
  navigate(input: CraftRouterNavigationInput): Promise<boolean>;
  /** Answers as {@link CraftRouter.navigate} does. */
  navigateByUrl(
    url: string | CraftUrlTree,
    extras?: CraftNavigationExtras,
  ): Promise<boolean>;
  navigateByUrl(input: CraftRouterNavigationInput): Promise<boolean>;
  serializeUrl(tree: CraftUrlTree): string;
  isActive(
    url: string | CraftUrlTree,
    extras?: {
      paths?: 'exact' | 'subset';
      queryParams?: string;
      fragment?: string;
      matrixParams?: string;
    },
  ): boolean;
  events: {
    subscribe(fn: (event: CraftRouterEvent) => void): { unsubscribe(): void };
  };
  getCurrentNavigation(): CraftNavigation | null;
  /**
   * Prepares the routes a URL leads to without navigating: it runs their
   * `canMatch`, `canActivate` and `holdUntil`, so what they load is there when
   * the navigation comes. `CraftRouterLink({ preload: 'intent' })` calls it on
   * hover or focus.
   *
   * A preload never lets a page in: the navigation runs every step again, so
   * the steps must have no side effect. What was prepared is used once, for
   * that URL, for up to 30 seconds. Resolves when the chains have settled; never
   * rejects.
   */
  preload(
    input: string | CraftUrlTree | CraftRouterNavigationInput,
  ): Promise<void>;
  /**
   * Holds back every attempt to leave the current page while `options.when()`
   * is true — links, `navigate`, Back/Forward and (by default) closing the
   * tab — until `proceed()` or `reset()` is called on the returned blocker.
   * Back/Forward cannot be paused: the browser's move is undone, and
   * `proceed()` then makes it again, same direction and distance, without a
   * new entry. If it cannot (the entry is gone, another one was added outside
   * the router, the browser does not move), it navigates to the held URL.
   *
   * ```ts
   * const router = yield* CraftRouter();
   * const leave = router.block({ when: () => form.dirty() });
   * // …render « Stay » (leave.reset) / « Leave » (leave.proceed) while leave.status() === 'blocked'
   * ```
   */
  block(options: CraftNavigationBlockerOptions): CraftNavigationBlocker;
};

type HelperDependencies<Helper> =
  Helper extends ServiceHelperDependencies<infer Metadata> ? Metadata : never;

type WithInternalHelperDependencies<Helper> = ServiceHelperDependencies<
  HelperDependencies<Helper>
>;

type CraftRouterInputWithOptionalQueryParams = {
  to: string;
  /** Decoded values: `encodeRouteParams` turns them into URL segments. */
  params?: Record<string, unknown>;
  queryParams?: Record<string, unknown> | null;
  fragment?: string | null;
  viewTransition?: CraftViewTransitionInput;
};

const routerService = ɵcraftValueService(
  { name: 'CraftRouter', providedIn: 'toProvide' },
  function* () {
    return (yield* CraftRouterRuntime()) as CraftRouter;
  },
);

type GeneratedCraftRouterHelper = {
  (): Generator<never, CraftRouter, unknown>;
  <Exposed extends object>(
    bindings: undefined,
    expose: (router: CraftRouter) => Exposed,
  ): Generator<unknown, Exposed, unknown>;
};

const CraftRouterInternal =
  routerService.CraftRouter as unknown as GeneratedCraftRouterHelper;

// We can't reach the request type via `ReturnType<typeof CraftRouterInternal>`
// because it picks the LAST overload (`<Exposed, Yielded>(...)`), whose
// generator's yield collapses to `unknown` when the generics are unbound.
// Keep the public service request's literal name and result type here so
// helper dependency extraction still records `CraftRouter`, without exposing
// craftService's private runtime markers in this package's declaration output.
export type CraftRouterYieldRequest = ServiceYieldRequest<
  'toProvide',
  CraftRouter,
  ServiceTrackingMetadata<
    'CraftRouter',
    'toProvide',
    CraftRouter,
    never,
    undefined,
    never,
    false,
    false
  >
>;

type RoutePathFromInput<Input extends { to: NavigableRoutePath }> = Extract<
  Input['to'],
  NavigableRoutePath
>;

/**
 * Derived shortcuts for `createUrlTree`, `navigate`, `navigateByUrl`.
 *
 * `to` is constrained to `NavigableRoutePath`, so typos in the path produce a
 * "Did you mean…" error pointing at every registered route. `params` and
 * `queryParams` are validated against that route's definition.
 *
 * This works because the registry is augmented with the slim
 * `CraftRoutesPathRegistry` view (`typeof routes.META_PATHS`) rather than the
 * full `CraftRoutesMetaData`. The slim view excludes the fields derived from
 * component dependencies, which would otherwise create a self-referencing cycle when the
 * shortcut is called from a component whose own dependency contract is registered:
 *
 *     navigate(...) signature
 *       → NavigableRoutePath
 *         → CraftRouterRoutesRegistry
 *           → component dependency contract         // ← excluded by META_PATHS
 *             → propertiesDeps.method = ExtractDeps<X['method']>
 *               → X['method'] inferred from body
 *                 → body calls navigate(...) ↺ back to the top
 *
 * If a registry augmentation uses `typeof X.META_DATA` instead of
 * `typeof X.META_PATHS`, the cycle returns and TypeScript falls back to
 * `nextPage: any` with TS7022.
 */
type CraftRouterCraftMethodShortcuts = {
  createUrlTree: <Input extends { to: NavigableRoutePath }>(
    input: Input & CraftRouterUrlTreeInput<RoutePathFromInput<Input>>,
  ) => Generator<CraftRouterYieldRequest, CraftUrlTree, unknown>;
  navigate: <Input extends { to: NavigableRoutePath }>(
    input: Input & CraftRouterNavigationInput<RoutePathFromInput<Input>>,
  ) => Generator<CraftRouterYieldRequest, Promise<boolean>, unknown>;
  navigateByUrl: <Input extends { to: NavigableRoutePath }>(
    input: Input & CraftRouterNavigationInput<RoutePathFromInput<Input>>,
  ) => Generator<CraftRouterYieldRequest, Promise<boolean>, unknown>;
};

type RouterPropertyShortcut<Value> = Value extends (
  ...args: infer Args
) => infer Result
  ? Args extends []
    ? { (): Generator<CraftRouterYieldRequest, Value, unknown> }
    : {
        (): Generator<CraftRouterYieldRequest, Value, unknown>;
        (...args: Args): Generator<CraftRouterYieldRequest, Result, unknown>;
      }
  : { (): Generator<CraftRouterYieldRequest, Value, unknown> };

type CraftRouterPropertyShortcuts = CraftRouterCraftMethodShortcuts & {
  [Key in Exclude<
    keyof CraftRouter,
    'then' | 'createUrlTree' | 'navigate' | 'navigateByUrl'
  >]: RouterPropertyShortcut<CraftRouter[Key]>;
};

export type CraftRouterHelper = WithInternalHelperDependencies<
  typeof CraftRouterInternal
> &
  CraftRouterPropertyShortcuts & {
    (): Generator<CraftRouterYieldRequest, CraftRouter, unknown>;
    <Exposed extends object>(
      bindings: undefined,
      expose: (router: CraftRouter) => Exposed,
    ): Generator<CraftRouterYieldRequest, Exposed, unknown>;
  };

/**
 * Registers the Craft history matcher AND the non-blocking outlet's
 * pending/error surface in one call. Craft loading features
 * (`withErrorComponent()`, `withTransitionTimings()`, `withPendingComponent()`,
 * `withLoadingText()`, `withCraftViewTransitions()`) are applied; legacy
 * router features such as `withComponentInputBinding()` are ignored
 * (input binding is owned by the outlet).
 *
 * ```ts
 * provideCraftRouter(
 *   demoRoutes.toRoutes(),
 *   withErrorComponent({ component: CraftGlobalErrorComponentHost }),
 *   withTransitionTimings({ stayMs: 300, blankMs: 300, pendingMinMs: 500 }),
 * )
 * ```
 */
export function provideCraftRouter<
  const Routes extends
    | readonly CraftCompiledRoute[]
    | readonly { readonly path?: string }[],
  const Features extends readonly unknown[],
>(
  routes: Routes,
  ...features: Features
): CraftRouterProviders<
  CraftRouteListNeeds<Routes> | CraftNeedsOf<Features[number]>
> {
  const loadingFeatures: CraftLoadingFeature[] = [];
  const configuredRoutes = [...(routes as readonly CraftCompiledRoute[])];
  const useHashLocation = features.some(isCraftHashLocationFeature);
  const scrollRestoration = features.some(isCraftScrollRestorationFeature);

  for (const feature of features) {
    if (isCraftLoadingFeature(feature)) {
      loadingFeatures.push(feature);
      if (feature.recoveryRoute) {
        configuredRoutes.push(feature.recoveryRoute as CraftCompiledRoute);
      }
    }
  }

  // Here rather than at the first navigation, where the page would stay blank.
  assertCompiledSteps(configuredRoutes);

  const others: Provider[] = [
    ...getCraftRootDefaultProviders(),
    ...features.filter(isQueryDefaults),
    ...provideCraftRouterRuntime(
      configuredRoutes,
      useHashLocation,
      scrollRestoration,
    ),
    ...ɵprovideCraftViewTransitionDefaults(),
    ...provideCraftLoading(...loadingFeatures),
  ];

  // The needs exist in the types only.
  return [
    routerService.provideCraftRouter(),
    provideRouterActivatedRoute(),
    others,
  ] as unknown as CraftRouterProviders<
    CraftRouteListNeeds<Routes> | CraftNeedsOf<Features[number]>
  >;
}

/**
 * The providers of `provideCraftRouter(...)`. A tuple of a known length: spread
 * next to another list, an array would merge with it and prove nothing. The
 * first entry carries what the routes and the screens need.
 */
export type CraftRouterProviders<Needs> = [
  NamedBrandedServiceProvider<'CraftRouter', 'toProvide', CraftRouter> &
    CraftNeedsCarrier<Needs>,
  NamedBrandedServiceProvider<
    'CraftActivatedRoute',
    'toProvide',
    CraftRouteContext
  >,
  CraftProviderValue[],
];

const CRAFT_HASH_LOCATION_FEATURE = Symbol('craft-hash-location-feature');

/** Router feature that stores the Craft URL after `#`, for static client apps. */
export interface CraftHashLocationFeature {
  readonly [CRAFT_HASH_LOCATION_FEATURE]: true;
}

/**
 * Use hash URLs such as `/#/products/42?page=2`. The server cannot select a
 * route from a fragment, so this strategy is intended for client rendered apps.
 */
export function withHashLocation(): CraftHashLocationFeature {
  return { [CRAFT_HASH_LOCATION_FEATURE]: true };
}

function isCraftHashLocationFeature(
  value: unknown,
): value is CraftHashLocationFeature {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { [CRAFT_HASH_LOCATION_FEATURE]?: unknown })[
      CRAFT_HASH_LOCATION_FEATURE
    ] === true
  );
}

/**
 * Yields the `CraftRouter` inside a generator. Two equivalent forms.
 *
 * # Derived shortcut — recommended
 *
 * ```ts
 * yield* CraftRouter.navigate({
 *   to: 'query/:userId',          // validated against the registry
 *   params: { userId: '1' },      // validated against the path's :params
 * });
 * ```
 *
 * `to` must match a path in `CraftRouterRoutesRegistry`; typos produce a
 * "Did you mean…" error. `params` and `queryParams` are validated against
 * that route's declaration.
 *
 * # Full router access
 *
 * ```ts
 * const router = yield* CraftRouter();
 * router.events.subscribe(...);
 * ```
 *
 * Use this when you need a router property the shortcut doesn't expose
 * (e.g. `events`, `routerState`, `url`).
 *
 * # Registry setup
 *
 * The paths are validated against what the app registers. Write them out: a
 * registry inferred from the routes is circular as soon as a routed page uses
 * `CraftRouterLink`.
 *
 * ```ts
 * type DemoRoutePath = '' | 'about';
 * type DemoRouteRegistry = CraftRouteRegistry<DemoRoutePath>;
 *
 * declare module '@craft-ts/core' {
 *   interface CraftRouterRoutesRegistry {
 *     Demo: DemoRouteRegistry;
 *   }
 * }
 * ```
 *
 * `CraftRoutesPathRegistry` shows the type check that keeps this registry equal
 * to the routes.
 *
 * `META_DATA` stays available on the same `craftRoutes` result for tooling
 * that needs the full per-route component dependencies (e.g. an e2e test
 * runner that mocks every endpoint a route can reach).
 */
export const CraftRouter = CraftRouterInternal as unknown as CraftRouterHelper;

type CraftRouterLinkValue = CraftRouterLinkInput | null | undefined;

type CraftRouterLinkBinding<Yielded> =
  | CraftRouterLinkValue
  | (() =>
      | CraftRouterLinkValue
      | Generator<Yielded, CraftRouterLinkValue, unknown>);

export { shouldHandleCraftRouterLinkClick } from './craft-router-link-mount';

declare const CRAFT_LINK_ADDRESS: unique symbol;

/** Marks a directive that gives a link its address: its name asks for nothing. */
export type CraftLinkAddressCarrier = {
  readonly [CRAFT_LINK_ADDRESS]?: true;
};

/**
 * Creates a functional Craft directive for type-safe router links.
 *
 * @example
 * a({}, 'Tasks').pipe(CraftRouterLink({ to: 'tasks' }))
 *
 * A service read by a generator link has to be provided, like one read by an
 * attribute.
 */
export function CraftRouterLink<Yielded = never>(
  link: CraftRouterLinkBinding<Yielded>,
): CraftNodeDirective<Readonly<Record<never, never>>> &
  ɵCraftNodeDirectiveReadsCarrier<Yielded> &
  CraftLinkAddressCarrier {
  return craftNodeDirective<Readonly<Record<never, never>>>(
    'CraftRouterLink',
    [],
    (context) =>
      ɵmountCraftRouterLink(context, {
        read: () =>
          typeof link === 'function'
            ? executeYieldable(link, [], context.injector)
            : link,
      }),
  );
}

function emptyParamMap(): CraftParamMap {
  return {
    has: () => false,
    get: () => null,
    getAll: () => [],
    keys: [],
  };
}

function emptyActivatedRouteSnapshot(): CraftRouteSnapshot {
  const snapshot: CraftRouteSnapshot = {
    routeConfig: null,
    url: [],
    params: {},
    queryParams: {},
    fragment: null,
    data: {} as Data,
    outlet: 'primary',
    paramMap: emptyParamMap(),
    queryParamMap: emptyParamMap(),
    parent: null,
    root: null as unknown as CraftRouteSnapshot,
    firstChild: null,
    children: [],
    pathFromRoot: [],
  };
  snapshot.root = snapshot;
  snapshot.pathFromRoot = [snapshot];
  return snapshot;
}

function matchToRouterStateSnapshot(match: CraftMatch): CraftRouterState {
  const makeNode = (
    route: CraftCompiledRoute,
    firstChild: CraftRouteSnapshot | null,
  ): CraftRouteSnapshot => ({
    routeConfig: route,
    url: [],
    params: match.params,
    queryParams: match.queryParams,
    fragment: match.hash ? match.hash.replace(/^#/, '') || null : null,
    data: (route.data ?? match.data ?? {}) as Data,
    outlet: 'primary',
    title: typeof route.title === 'string' ? route.title : undefined,
    paramMap: emptyParamMap(),
    queryParamMap: emptyParamMap(),
    parent: null,
    root: null as unknown as CraftRouteSnapshot,
    firstChild,
    children: firstChild ? [firstChild] : [],
    pathFromRoot: [],
  });

  let child: CraftRouteSnapshot | null = null;
  for (let index = match.routes.length - 1; index >= 0; index -= 1) {
    child = makeNode(match.routes[index]!, child);
  }
  const root = child ?? makeNode(match.route, null);
  const path: CraftRouteSnapshot[] = [];
  let current: CraftRouteSnapshot | null = root;
  while (current) {
    path.push(current);
    current = current.firstChild;
  }
  path.forEach((node, index) => {
    node.parent = index > 0 ? path[index - 1]! : null;
    node.pathFromRoot = path.slice(0, index + 1);
    node.root = root;
  });
  return { url: serializeLocation(match), root };
}

/** A navigation that reaches its routes leaves the failure to load others behind. */
function clearChildrenLoadError(injector: CraftInjector): void {
  runInCraftContext(injector, () => {
    const active = ɵinjectActiveCraftRouteLoadError();
    if (untracked(active)?.exception.payload.phase === 'children') {
      active.set(null);
    }
  });
}

function commitCraftMatch(
  match: CraftWritableSignal<CraftMatch | null>,
  history: CraftHistory,
  location: CraftLocation,
  resolved: CraftMatch | null,
  titleStrategy: CraftTitleStrategy,
  headStore: ɵCraftHeadStore,
): boolean {
  // `get()` of an application's history may lag behind what it announced:
  // only a change of its answer tells that the address moved.
  const before = serializeLocation(history.get());
  match.set(resolved);
  // A page drawn by the line above may have navigated: its address wins.
  const replaced =
    !!resolved &&
    serializeLocation(resolved) !== serializeLocation(location) &&
    serializeLocation(history.get()) === before;
  if (resolved && replaced) {
    history.replace(serializeLocation(resolved), history.getState());
  }
  if (!resolved) return false;
  headStore.rememberTitle(ɵreadBrowserDocumentTitle());
  // With a `head`, the title is written once the page shows.
  const hasHead = resolved.routes.some(
    ({ data }) => getCraftRouteMeta(data)?.head,
  );
  if (!headStore.ownsTitle(hasHead)) {
    titleStrategy.updateTitle(matchToRouterStateSnapshot(resolved));
  }
  return replaced;
}

/**
 * The address a `redirectTo` function answered, as it is: nothing is decoded nor
 * encoded again, only the `:name` segments of the route it leaves are filled.
 */
function fillRedirectParams(
  answer: string,
  params: Record<string, string>,
): string {
  const end = answer.search(/[?#]/);
  const path = end < 0 ? answer : answer.slice(0, end);
  const filled = path
    .split('/')
    .map((segment) => {
      const name = segment.slice(1);
      return segment.startsWith(':') && Object.hasOwn(params, name)
        ? encodeURIComponent(params[name])
        : segment;
    })
    .join('/');
  // One leading slash: `//a` would name another host, which no history takes.
  return `/${filled.replace(/^[/\\]+/, '')}${answer.slice(path.length)}`;
}

/** The address as a browser reads it back, to tell it is the one asked for. */
function asRead(address: string): string {
  // Appended to the host, not resolved against it: `//a` is a path here.
  const { pathname, search, hash } = new URL(
    `http://craft${address.startsWith('/') ? '' : '/'}${address}`,
  );
  return `${pathname}${search}${hash}`;
}

/**
 * The address to go to, the exception the redirection let out, or the read
 * nothing could wait for: one made without `yield*`. Stopped by `stopSignal`.
 */
async function resolveFunctionRedirectTo(
  match: CraftMatch,
  parent: CraftInjector,
  stopSignal: AbortSignal,
  /** The address whose redirection this is. */
  url: string,
): Promise<string | AnyCraftException | CraftNotSettled | null> {
  const redirectTo = match.route.redirectTo;
  if (typeof redirectTo !== 'function') {
    return null;
  }
  const providers = Array.isArray(match.route.providers)
    ? (match.route.providers as Provider[])
    : [];
  const injector =
    providers.length > 0
      ? CraftInjector.create({
          providers,
          parent,
          name: 'CraftRedirectTo',
        })
      : parent;
  let settled: CraftProgramSettledStep;
  try {
    settled = await executeGeneratorCompatibleFactoryAsync({
      factory: (...args: unknown[]) =>
        ɵcraftRouteStep(() =>
          (redirectTo as (...args: unknown[]) => unknown)(...args),
        ),
      thisArg: undefined,
      getInjector: () => injector,
      args: [],
      invalidYieldErrorMessage:
        'craft redirectTo can only yield craftService dependencies, exposed dependency helpers, reactive reads, or an craftUntilSettled/craftUntilDefined await request.',
      readReactive: ɵentryPumpOptions(injector, undefined, url, stopSignal)
        .readReactive,
      reportIdleWait: ɵidleWaitOfRoute(url),
      stopSignal,
    });
  } catch (error) {
    if (isCraftNotSettled(error)) return error;
    if (isCraftException(error)) return error;
    throw error;
  }
  if (settled.kind === 'shortCircuit') {
    return settled.exception;
  }
  if (settled.kind !== 'done') {
    return null;
  }
  const value = settled.value;
  if (isCraftException(value)) {
    return value;
  }
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { toString?: unknown }).toString === 'function'
  ) {
    const url = String(value);
    return url.length > 0 && url !== '[object Object]' ? url : null;
  }
  return null;
}

/**
 * What the router of one application remembers. The providers below are built
 * once with the configuration and reused by every request of a server: a
 * variable of `provideCraftRouterRuntime` would be shared by all of them.
 */
interface CraftRouterMemory {
  readonly navigation: { current: CraftNavigation | null };
  /** Chains started ahead of their outlet (nested resolves, `router.preload`). */
  readonly preparedChains: CraftPreparedRouteChains;
  /**
   * The match is built when something first asks for it (the outlet). A reader
   * of the activated route that runs before that tracks this signal, so it
   * runs again once the match exists rather than staying on the empty route.
   */
  readonly match: CraftWritableSignal<CraftSignal<CraftMatch | null> | null>;
}

const CRAFT_ROUTER_MEMORY = new CraftToken<CraftRouterMemory>(
  'CraftRouterMemory',
);

const createCraftRouterMemory = (): CraftRouterMemory => ({
  navigation: { current: null },
  preparedChains: new Map(),
  match: craftSignal<CraftSignal<CraftMatch | null> | null>(null),
});

/**
 * The Craft router owns the activated route: it is the leaf of the snapshot
 * built from the current match, and empty before the first one.
 */
function provideRouterActivatedRoute(): CraftServiceProvider {
  return provideCraftActivatedRoute((): CraftRouteContext => {
    const leafOf = (snapshot: CraftRouteSnapshot) => {
      let node = snapshot;
      while (node.firstChild) node = node.firstChild;
      return node;
    };
    const installedMatch = inject(CRAFT_ROUTER_MEMORY).match;
    const snapshot = () => {
      const current = installedMatch()?.() ?? null;
      return current
        ? leafOf(matchToRouterStateSnapshot(current).root)
        : emptyActivatedRouteSnapshot();
    };
    return {
      get snapshot() {
        return snapshot();
      },
      get pathFromRoot() {
        return snapshot().pathFromRoot.map((node) => ({
          snapshot: node,
          pathFromRoot: [],
        }));
      },
    };
  });
}

/** The addresses published a second time, for those drawn before. */
const PUBLISHED_AGAIN = new WeakSet<object>();

/** The address a `redirectTo` is read against, from an injection context. */
function redirectBase(): () => string | null {
  const server = ɵinjectCraftSsrRuntime();
  const publicOrigin = ɵinjectCraftPublicOrigin();
  // The address, not its origin: a file or a sandbox has none.
  return () => (server ? publicOrigin : window.location.href);
}

function provideCraftRouterRuntime(
  routes: readonly CraftCompiledRoute[] = [],
  useHashLocation = false,
  scrollRestoration = false,
): Provider[] {
  return [
    { provide: CRAFT_ROUTER_MEMORY, useFactory: createCraftRouterMemory },
    provideCraftCompiledRoutes(routes) as unknown as Provider,
    provideCraftHistory((() => {
      const platform = ɵinjectCraftPlatform();
      // Browser platforms build their default path history before router
      // features are instantiated. Recreate it from the platform window when
      // hash mode is selected so the strategy is active from the first read.
      const history = (() => {
        if (platform?.kind === 'browser' && useHashLocation) {
          platform.history.dispose();
          return createBrowserHistory(platform.window ?? globalThis.window, {
            useHashLocation,
          });
        }
        return platform?.history ?? createBrowserHistory(globalThis.window);
      })();
      inject(DestroyRef).onDestroy(() => history.dispose());
      return history;
    }) as unknown as CraftHistory) as unknown as Provider,
    provideCraftLocation((() => {
      const history = injectCraftHistory();
      const location = craftSignal(history.get());
      const tracker = ɵinjectCraftRouteActivationTracker();
      let again = false;
      let disposed = false;
      const onServer = ɵinjectCraftPlatform()?.kind === 'server';
      // What a drawing writes does not reach those being drawn for the first
      // time: they have read the address before. It is published once more.
      const publishAgain = () => {
        // A server draws once: it answers with what it has drawn.
        if (again || onServer) return;
        again = true;
        const publication = {};
        tracker.hold(publication);
        queueMicrotask(() => {
          again = false;
          // Each turn counts as a page for the bound, or it could go on for ever.
          ɵcraftNextPage();
          try {
            if (disposed) return;
            const copy = { ...untracked(location) };
            PUBLISHED_AGAIN.add(copy);
            location.set(copy);
          } finally {
            tracker.release(publication);
          }
        });
      };
      const stop = history.listen((next) => {
        if (!ɵcraftIsDrawing()) {
          location.set(next);
          return;
        }
        // A drawing that writes the address already shown changes nothing:
        // what reads it would be drawn again, and write it again, for ever.
        if (
          serializeLocation(next) === serializeLocation(untracked(location))
        ) {
          return;
        }
        location.set(next);
        publishAgain();
      });
      inject(DestroyRef).onDestroy(() => {
        disposed = true;
        stop();
      });
      return location;
    }) as unknown as CraftWritableSignal<RuntimeCraftLocation>) as unknown as Provider,
    provideCraftMatch((() => {
      const location = injectCraftLocation();
      const compiled = injectCraftCompiledRoutes();
      const history = injectCraftHistory();
      const environmentInjector = inject(CraftInjector);
      const errorHandler =
        inject(CraftErrorHandler, { optional: true }) ??
        new CraftErrorHandler();
      const titleStrategy = createCraftTitleStrategy();
      const headStore = ɵinjectCraftAppState(ɵCRAFT_HEAD_STORE);
      const ssrRuntime = ɵinjectCraftSsrRuntime();
      const hydrationRuntime = ɵinjectCraftHydrationRuntime();
      const match = craftSignal<CraftMatch | null>(null);
      const tracker = ɵinjectCraftRouteActivationTracker();
      const state = inject(CRAFT_ROUTER_MEMORY);
      state.match.set(match);
      const settle = ɵinjectCraftAppState(ɵCRAFT_NAVIGATION_SETTLE);
      inject(DestroyRef).onDestroy(
        settle.watch(() => untracked(location), tracker),
      );
      const addressLeft = ɵinjectCraftAppState(CRAFT_ADDRESS_LEFT_LISTENERS);
      // What the outlets still wait for belongs to the address just left.
      const leaveAddress = () =>
        untracked(() => {
          for (const leave of addressLeft) leave();
        });
      const endedNowhere = ɵinjectCraftAppState(
        CRAFT_ADDRESS_ENDED_NOWHERE_LISTENERS,
      );
      const endNowhere = (cause: 'children' | 'redirection') =>
        untracked(() => {
          for (const end of endedNowhere) end(cause);
        });
      let generation = 0;
      // What a navigation awaits before its match is committed: the wait ends
      // with its work, or as soon as another navigation replaces it.
      let leaveNavigation: (() => void) | undefined;
      const holdNavigation = (work: object) => {
        const release = () => tracker.release(work);
        tracker.hold(work);
        leaveNavigation = release;
        return release;
      };
      // A `redirectTo`, string or function, is read by the router before anything
      // is matched or written.
      const readRedirect = redirectReader(compiled, redirectBase());
      const followRedirect = redirectFollower(readRedirect, useHashLocation);
      // Tells why a `redirectTo` leads out of the application, and no more.
      const reportLeft = (target: string, from: string) => {
        const refused = readRedirect(target, from);
        if (!(refused instanceof Error)) return;
        ɵfailCraftRender(ssrRuntime, refused);
        ɵhandleCraftError(errorHandler, refused);
      };
      // The addresses a `redirectTo` function sent away from since the last one
      // that ended somewhere: a page, `''`, or a reported error. Nothing else
      // tells a redirection from a visit: a history given by the application
      // need not announce what it was asked to write.
      let redirections: string[] = [];
      // Stops the redirection of the address just left at its next wait.
      let redirecting: AbortController | undefined;
      // Runs the `redirectTo` function of a match, once, if it has one.
      const redirect = (
        matched: CraftMatch | null,
        from: RuntimeCraftLocation,
        current: number,
      ): boolean => {
        const url = serializeLocation(from);
        if (typeof matched?.route.redirectTo !== 'function') {
          redirections = [];
          return false;
        }
        redirecting = new AbortController();
        const { signal } = redirecting;
        // Outside the watch: what the function reads is not followed, so
        // nothing runs it again, and what it writes is published as usual.
        const redirection = Promise.resolve().then(() =>
          signal.aborted
            ? null
            : resolveFunctionRedirectTo(
                matched,
                environmentInjector,
                signal,
                url,
              ),
        );
        const redirected = holdNavigation(redirection);
        // After the hold above, so that the wait never looks over in between.
        leaveAddress();
        // Whether it reached an address, or emptied the outlet.
        let moved = false;
        // A server has no page to answer with: its render fails too.
        const fail = (error: unknown) => {
          ɵfailCraftRender(ssrRuntime, error);
          errorHandler.handleError(error);
        };
        const followed = redirection
          .then((redirectUrl) => {
            // Interrupted: neither followed nor the end of the chain.
            if (current !== generation) return;
            if (typeof redirectUrl !== 'string') {
              redirections = [];
              if (!redirectUrl) return;
              if (isCraftNotSettled(redirectUrl)) {
                fail(
                  new Error(
                    `[craft router] redirectTo of "${url}" read "${redirectUrl.source}" before it had a value, and nothing can wait for that read. Make the redirection a generator and wait there: const value = yield* source.settledValue().`,
                  ),
                );
                return;
              }
              // No handler answers for a redirection: the exception goes where
              // the one of a guard without handler goes. The page stays.
              ɵinjectCraftGlobalErrorIn(environmentInjector).set(redirectUrl);
              ɵfailCraftRender(ssrRuntime, redirectUrl);
              return;
            }
            const path = followRedirect(redirectUrl, url);
            if (path === null) {
              redirections = [];
              reportLeft(redirectUrl, url);
              // As for a string: no route answers, the outlet is emptied.
              moved = true;
              state.navigation.current = null;
              settle.fail();
              commitCraftMatch(
                match,
                history,
                from,
                null,
                titleStrategy,
                headStore,
              );
              clearChildrenLoadError(environmentInjector);
              return;
            }
            const target = fillRedirectParams(path, matched.params);
            if (asRead(target) === asRead(url)) {
              // `matched` differs when a `redirectTo` string led to it.
              const through =
                matched.pathname === from.pathname ? [] : [matched.pathname];
              fail(ɵredirectBackError([url, ...through, url]));
              redirections = [];
              return;
            }
            redirections.push(url);
            if (redirections.length > ɵCRAFT_MAX_REDIRECTS) {
              fail(ɵredirectLoopError(redirections));
              redirections = [];
              return;
            }
            history.replace(target, history.getState());
            moved = true;
          })
          .catch((error: unknown) => {
            if (signal.aborted) return;
            redirections = [];
            ɵfailCraftRender(ssrRuntime, error);
            // The source it read may have reported it already.
            if (!ɵtakeReportedCraftFailure(error, errorHandler)) {
              errorHandler.handleError(error);
            }
          })
          .finally(() => {
            // A redirection that reaches no address ends its navigation here.
            if (current === generation && !moved) {
              state.navigation.current = null;
              settle.fail();
              endNowhere('redirection');
            }
            redirected();
          });
        // A server answers with the page reached; hydration keeps its DOM.
        ssrRuntime?.track('route redirection', followed);
        hydrationRuntime?.track('route redirection', followed);
        return true;
      };
      // No match because `redirectTo` strings loop, or lead out of the
      // application, is no unknown address.
      const failOnStringRedirect = (address: CraftLocation) => {
        ɵmatchCraftRoutes(
          compiled,
          address,
          // A server says a loop, and fails.
          (chain) => {
            if (!ssrRuntime) return;
            const loop = ɵredirectLoopError(chain);
            ɵfailCraftRender(ssrRuntime, loop);
            errorHandler.handleError(loop);
          },
          (target, from) => {
            reportLeft(target, from);
            return followRedirect(target, from);
          },
        );
      };
      // The address as the match watch itself rewrote it: already matched.
      let rewritten: CraftLocation | undefined;
      // A page is drawn while its match is committed, and may navigate from
      // there: the address it writes is matched once this run is over.
      const matchAddress = (nextLocation: CraftLocation) => {
        // One pass only: the same object may come back for a later visit.
        settle.handled(nextLocation);
        // Matched already: only its readers are told again.
        if (PUBLISHED_AGAIN.has(nextLocation)) return;
        const own = rewritten;
        rewritten = undefined;
        if (nextLocation === own) return;
        const current = ++generation;
        leaveNavigation?.();
        redirecting?.abort();
        const syncMatch = ɵmatchCraftRoutes(
          compiled,
          nextLocation,
          undefined,
          followRedirect,
        );
        const pending = findUnresolvedLoadChildrenRoute(
          compiled,
          splitPath(syncMatch?.pathname || nextLocation.pathname || '/'),
        );
        if (pending) {
          // `loadChildren` may read a query: that must not make this watch depend on it.
          const loading = untracked(() =>
            ɵmatchCraftRoutesAsync(
              compiled,
              { ...nextLocation, pathname: nextLocation.pathname || '/' },
              (load) => runInCraftContext(environmentInjector, load),
              followRedirect,
            ),
          ).then(
            (resolved) => {
              if (current !== generation) return;
              if (redirect(resolved, nextLocation, current)) {
                clearChildrenLoadError(environmentInjector);
                return;
              }
              if (!resolved) {
                settle.fail();
                failOnStringRedirect(nextLocation);
              }
              commitCraftMatch(
                match,
                history,
                nextLocation,
                resolved,
                titleStrategy,
                headStore,
              );
              clearChildrenLoadError(environmentInjector);
              // The page may have navigated while being drawn.
              if (current === generation) state.navigation.current = null;
            },
            (error: unknown) => {
              // A newer navigation replaced this one: the page does not need
              // these routes any more, so their failure is not its failure.
              if (current !== generation) return;
              redirections = [];
              state.navigation.current = null;
              settle.fail();
              throw error;
            },
          );
          // The page needs these routes: a server answers once they are there,
          // or fails with their error; hydration keeps the server's DOM.
          // After the commit above, where the outlet takes over the wait.
          const loaded = holdNavigation(loading);
          void loading.then(loaded, loaded);
          // After the hold above, so that the wait never looks over in between.
          leaveAddress();
          ssrRuntime?.track('route children', loading);
          hydrationRuntime?.track('route children', loading);
          loading.catch((error: unknown) => {
            // The last committed match stays. The outlet replaces the page it
            // shows only if the application names a component for this failure.
            setActiveCraftRouteLoadError(
              isCraftRouteLoadError(error)
                ? error
                : createRouteLoadError({
                    phase: 'children',
                    routePath: pending.path,
                    targetUrl: serializeLocation(nextLocation),
                    cause: error,
                    attempt: 1,
                  }),
              environmentInjector,
            );
            if (current === generation) endNowhere('children');
          });
          return;
        }
        if (redirect(syncMatch, nextLocation, current)) return;
        if (!syncMatch) {
          settle.fail();
          failOnStringRedirect(nextLocation);
        }
        const replaced = commitCraftMatch(
          match,
          history,
          nextLocation,
          syncMatch,
          titleStrategy,
          headStore,
        );
        if (replaced) {
          const after = untracked(location);
          if (after !== nextLocation) {
            rewritten = after;
            settle.handled(after);
          }
        }
        clearChildrenLoadError(environmentInjector);
        state.navigation.current = null;
      };
      const watching = ɵcraftWatchValue(location, matchAddress, {
        name: 'the router match',
      });
      inject(DestroyRef).onDestroy(() => {
        // What is still on its way must not move the address any more.
        generation++;
        redirecting?.abort();
        watching.destroy();
      });
      return match;
    }) as unknown as CraftSignal<CraftMatch | null>) as unknown as Provider,
    provideCraftPreparedRouteChains(
      () => inject(CRAFT_ROUTER_MEMORY).preparedChains,
    ) as unknown as Provider,
    provideCraftRouterRuntimeValue((() => {
      const { navigation, preparedChains } = inject(CRAFT_ROUTER_MEMORY);
      const errorHandler =
        inject(CraftErrorHandler, { optional: true }) ??
        new CraftErrorHandler();
      const tracker = ɵinjectCraftRouteActivationTracker();
      const allows = craftNavigationBounds(
        tracker,
        ɵinjectCraftAppState(ɵCRAFT_NAVIGATION_SETTLE),
        (error) => errorHandler.handleError(error),
      );
      // The addresses drawings write by themselves count as their navigations
      // do, and are waited for until they are written.
      ɵinjectCraftAppState(ɵCRAFT_DRAWN_WRITES).hold = (url, shown) => {
        const write = {};
        const release = () => tracker.release(write);
        tracker.hold(write);
        if (allows(url, () => shown, undefined)) return release;
        release();
        return null;
      };
      const router = createNativeCraftRouter(
        injectCraftHistory(),
        injectCraftLocation(),
        navigation,
        injectCraftCompiledRoutes(),
        useHashLocation,
        preparedChains,
        inject(CraftInjector),
        ɵinjectCraftRouteChainRunner(),
        ɵinjectCraftTemporalRuntime(),
        allows,
        ɵinjectCraftAppState(ɵCRAFT_NAVIGATION_SETTLE),
        // As a navigation reads a `redirectTo`, without a word when it refuses.
        redirectFollower(
          redirectReader(injectCraftCompiledRoutes(), redirectBase()),
          useHashLocation,
        ),
      );
      const win = ɵinjectCraftPlatform()?.window ?? globalThis.window;
      if (scrollRestoration && win) {
        const stop = installCraftScrollRestoration(router, win, (listener) =>
          tracker.subscribe(listener),
        );
        inject(DestroyRef).onDestroy(stop);
      }
      return router;
    }) as unknown as CraftRouterNavigationApi) as unknown as Provider,
  ];
}

const injectCraftHistory = () => {
  return ɵinjectCraftHistory() as CraftHistory;
};
const injectCraftLocation = () =>
  ɵinjectCraftLocation() as CraftWritableSignal<CraftLocation>;
const injectCraftCompiledRoutes = () =>
  ɵinjectCraftCompiledRoutes() as readonly CraftCompiledRoute[];

function createNativeCraftRouter(
  history: CraftHistory,
  location: CraftWritableSignal<CraftLocation>,
  navigation: { current: CraftNavigation | null },
  compiledRoutes: readonly CraftCompiledRoute[],
  useHashLocation = false,
  preparedChains: CraftPreparedRouteChains = new Map(),
  rootInjector?: CraftInjector,
  chainRunner?: typeof runCraftRouteChainAsync,
  temporal?: CraftTemporalRuntime,
  allows: CraftNavigationAllowed = () => true,
  settle?: ɵCraftNavigationSettle,
  follow?: CraftRedirectFollow,
): CraftRouter {
  const listeners = new Set<(event: CraftRouterEvent) => void>();
  let navigationId = 0;
  /** A navigation is telling its `NavigationStart` listeners it starts. */
  let announcing = false;
  /** The move `proceed()` makes again is arriving: its wait is already open. */
  let replaying = false;

  // `commit` emits the router events for Craft-initiated navigations. A
  // browser back/forward changes history without going through `commit`, so
  // report those location changes through the same event stream.
  let address = ɵcraftPageAddress(serializeLocation(history.get()));
  history.listen((next, source) => {
    const url = serializeLocation(next);
    const left = address;
    address = ɵcraftPageAddress(url);
    if (source !== 'browser') return;
    const replayed = replaying;
    replaying = false;
    // The visitor goes elsewhere in the history: what was waited for is given up.
    if (address !== left && !replayed) settle?.close(false);
    // A refusal there is not one of those before it, even before the router rests.
    settle?.newRow();
    const id = ++navigationId;
    for (const listener of listeners) {
      listener({
        type: 'NavigationStart',
        url,
        navigationId: id,
        trigger: 'history',
      });
    }
    for (const listener of listeners) {
      listener({
        type: 'NavigationEnd',
        url,
        navigationId: id,
        trigger: 'history',
      });
    }
  });

  const toUrl = (
    input: CraftRouterInputWithOptionalQueryParams & CraftNavigationExtras,
  ): string => {
    const current = history.get();
    let query =
      input.queryParamsHandling === 'merge'
        ? parseSearchParams(current.search)
        : undefined;
    if (input.queryParams && input.queryParamsHandling !== 'preserve') {
      query ??= {};
      const state = findQueryState(compiledRoutes, input.to);
      for (const [key, value] of Object.entries(input.queryParams)) {
        if (value === undefined || value === null) {
          delete query[key];
          continue;
        }
        const cfg = state && Object.hasOwn(state, key) ? state[key] : undefined;
        if (
          !cfg ||
          (typeof value === 'string' && typeof cfg.fallbackValue !== 'string')
        ) {
          query[key] = Array.isArray(value) ? value.map(String) : String(value);
          continue;
        }
        if (
          cfg.codec.eq
            ? cfg.codec.eq(value, cfg.fallbackValue)
            : value === cfg.fallbackValue
        ) {
          delete query[key];
          continue;
        }
        const encoded = cfg.codec.encode(value);
        if (isCraftException(encoded)) throw encoded;
        query[key] = encoded;
      }
    }
    if (input.queryParamsHandling === 'preserve') {
      query = parseSearchParams(current.search);
    }
    const rules = findSearchMiddleware(compiledRoutes, input.to);
    if (rules.length > 0) {
      query = applyCraftSearchMiddleware(
        rules,
        parseSearchParams(current.search),
        query ?? {},
      );
    }
    const fragment = input.preserveFragment
      ? current.hash.replace(/^#/, '') || undefined
      : (input.fragment ?? undefined);
    return createUrlFromParts(
      buildPathFromTemplate(
        input.to,
        encodeRouteParams(input.to, input.params, compiledRoutes),
      ),
      query,
      fragment,
    );
  };

  const createUrlTree = (input: CraftRouterUrlTreeInput): CraftUrlTree => {
    const url = toUrl(input);
    return { toString: () => url, __craftUrlTree: true as const };
  };

  /** The move `proceed()` asked the browser for, until it answers. */
  let moving: Promise<boolean> | null = null;

  // What `proceed()` does: a held Back or Forward is made again, and answers
  // like a navigation would; anything else is navigated to.
  const proceedTo = (
    url: string,
    extras?: CraftNavigationExtras,
    replay?: ɵCraftReplay,
  ): Promise<boolean> => {
    if (replay) {
      let answer: (() => Promise<boolean>) | undefined;
      let fallback: Promise<boolean> | undefined;
      const landed = replay(
        () => {
          // Arrived: what comes next is judged as after any navigation.
          moving = null;
          replaying = true;
          answer = settle?.begin(
            url,
            untracked(() => serializeLocation(location())),
            undefined,
          );
        },
        // Written at once, before a navigation asked next. `async` keeps what
        // it throws for the answer.
        () => (fallback = (async () => commitNow(url, extras))()),
      );
      if (landed) {
        // Unless the move was given up before it even started.
        if (!fallback) moving = landed;
        return (async () => {
          let arrived: boolean;
          try {
            arrived = await landed;
          } finally {
            // An arrival may throw: nothing is on the way all the same.
            if (moving === landed) moving = null;
          }
          if (fallback) return fallback;
          return arrived && (answer?.() ?? true);
        })();
      }
    }
    return commitNow(url, extras);
  };

  const gate = createCraftNavigationGate(
    proceedTo,
    ɵinjectCraftPlatform()?.window ??
      (typeof window === 'undefined' ? undefined : window),
  );
  const stopIntercepting = history.intercept?.(
    (next: ɵCraftRefusedLocation) =>
      !gate.hold(serializeLocation(next), undefined, next.ɵreplay),
  );
  try {
    inject(DestroyRef).onDestroy(() => {
      stopIntercepting?.();
      gate.dispose();
      // A level prepared for a link nobody followed dies with the router.
      for (const prepared of [...preparedChains.values()]) {
        discardPreparedChain(prepared);
      }
      preparedChains.clear();
    });
  } catch {
    // Created outside an injection context: lives as long as the history.
  }

  const commit = (
    inputUrl: string,
    extras?: CraftNavigationExtras,
  ): Promise<boolean> => {
    const url = toCraftRouterUrl(inputUrl, useHashLocation);
    const shown = () => untracked(() => serializeLocation(location()));
    if (!allows(url, shown, extras?.ɵanswers)) return Promise.resolve(false);
    if (extras?.ɵignoreBlockers) {
      // Whatever was held was about the page the guard has just answered for.
      // Not so for a page coming back: the visitor has yet to answer.
      if (extras.ɵignoreBlockers !== 'keeps-held') gate.release();
      // Nor may it take over from where the visitor is going.
      else if (moving) {
        extras.ɵonHeld?.();
        return Promise.resolve(false);
      }
    } else if (
      url !== serializeLocation(location()) &&
      gate.hold(url, extras)
    ) {
      extras?.ɵonHeld?.();
      return Promise.resolve(false);
    }
    return commitNow(url, extras);
  };

  const commitNow = (
    url: string,
    extras?: CraftNavigationExtras,
  ): Promise<boolean> => {
    // The application goes elsewhere: it wins over the move under way.
    moving = null;
    const withVt = extras
      ? {
          ...extras,
          state: ɵwithViewTransitionState(
            extras as { viewTransition?: CraftViewTransitionInput },
            extras.state,
          ),
        }
      : extras;
    navigation.current = { extras: withVt };
    // Called by a `NavigationStart` listener: the navigation it was told about
    // writes its address after this one, which is replaced before it is shown.
    const replaced = announcing;
    const before = settle?.pending;
    const answer = replaced
      ? undefined
      : settle?.begin(
          url,
          untracked(() => serializeLocation(location())),
          extras?.ɵanswers,
        );
    const opened = settle?.pending === before ? null : settle?.pending;
    const id = ++navigationId;
    let written = false;
    try {
      announcing = true;
      try {
        for (const listener of listeners) {
          listener({ type: 'NavigationStart', url, navigationId: id });
        }
      } finally {
        announcing = replaced;
      }
      if (withVt?.skipLocationChange) {
        history.skip(url, withVt.state ?? null);
      } else if (withVt?.replaceUrl) {
        history.replace(url, withVt.state ?? null);
      } else {
        history.push(url, withVt?.state ?? null);
      }
      for (const listener of listeners) {
        listener({ type: 'NavigationEnd', url, navigationId: id });
      }
      written = true;
    } finally {
      // The caller gets the error: nothing is left to answer for this call.
      if (!written && opened && opened === settle?.pending) {
        settle.close(false);
      }
    }
    return answer ? answer() : Promise.resolve(!replaced);
  };

  const router: CraftRouter = {
    get url() {
      return serializeLocation(location());
    },
    createUrlTree,
    preload: async (input) => {
      if (!rootInjector || !chainRunner || !temporal) return;
      const target =
        typeof input === 'object' &&
        'to' in input &&
        typeof input.to === 'string' &&
        !('__craftUrlTree' in input)
          ? toUrl(input as CraftRouterInputWithOptionalQueryParams)
          : String(input);
      const next = parseUrl(toCraftRouterUrl(target, useHashLocation));
      const match = await ɵmatchCraftRoutesAsync(
        compiledRoutes,
        next,
        (load) => runInCraftContext(rootInjector, load),
        follow,
      );
      // Where a `redirectTo` function leads is known by running it, which only
      // a navigation may do.
      if (!match || typeof match.route.redirectTo === 'function') return;
      await prepareRouteChains(
        {
          runner: chainRunner,
          router,
          chains: preparedChains,
          url: serializeLocation(next),
          now: Date.now,
          temporal,
          isCurrentActivation: null,
        },
        match,
        preparedChains.outletParent ?? rootInjector,
        false,
      );
    },
    block: (options) => gate.block(options),
    // Navigating is a write: what it reads on the way (current URL, route
    // table) must not subscribe the effect that asked for it.
    navigate: (input) =>
      untracked(() => commit(toUrl(input), input as CraftNavigationExtras)),
    navigateByUrl: ((input: unknown, extras?: CraftNavigationExtras) =>
      untracked(() => {
        if (typeof input === 'string') {
          return commit(input, extras);
        }
        if (
          input &&
          typeof input === 'object' &&
          'to' in input &&
          typeof (input as { to?: unknown }).to === 'string'
        ) {
          const navigationInput = input as CraftRouterNavigationInput;
          return commit(toUrl(navigationInput), {
            ...extras,
            ...(navigationInput as CraftNavigationExtras),
          });
        }
        return commit(String(input), extras);
      })) as CraftRouter['navigateByUrl'],
    serializeUrl: (tree) =>
      toExternalCraftRouterUrl(tree.toString(), useHashLocation),
    isActive: (tree, extras) => {
      const target =
        toCraftRouterUrl(String(tree), useHashLocation)
          .split('?')[0]
          ?.split('#')[0] ?? '';
      const current = ɵnormalizePathname(location().pathname);
      const normalized = ɵnormalizePathname(target);
      if (extras?.paths === 'subset') {
        return current === normalized || current.startsWith(`${normalized}/`);
      }
      return current === normalized;
    },
    events: {
      subscribe(fn) {
        listeners.add(fn);
        return {
          unsubscribe: () => {
            listeners.delete(fn);
          },
        };
      },
    },
    getCurrentNavigation: () => navigation.current,
  };
  return router;
}

/** The URL segments of `params`: the route's codec, `String` without one. */
function encodeRouteParams(
  targetPath: string,
  params: Record<string, unknown> | undefined,
  routes: readonly CraftCompiledRoute[],
): Record<string, string> | undefined {
  if (!params) return undefined;
  const definitions = findPathParamsDefinitions(routes, targetPath);
  const encoded: Record<string, string> = {};
  for (const [name, value] of Object.entries(params)) {
    const codec =
      definitions && Object.hasOwn(definitions, name)
        ? definitions[name].config.codec
        : undefined;
    if (!codec) {
      if (value !== undefined) encoded[name] = String(value);
      continue;
    }
    try {
      const result = codec.encode(value);
      if (isCraftException(result)) throw result;
      encoded[name] = String(result);
    } catch (error) {
      throw craftException(
        {
          _tag: 'PathParamEncodeError',
          scope: 'serialize',
          identifier: name,
        },
        { name, value, error },
      );
    }
  }
  return encoded;
}

/** The search middleware of a route and of its ancestors, outermost first. */
function findSearchMiddleware(
  routes: readonly CraftCompiledRoute[],
  targetPath: string,
  parentPath = '',
  inherited: readonly CraftSearchMiddleware[] = [],
): readonly CraftSearchMiddleware[] {
  for (const route of routes) {
    const joinedPath = [parentPath, route.path].filter(Boolean).join('/');
    const own = getCraftRouteMeta(route.data)?.searchMiddleware;
    const current = own ? [...inherited, own] : inherited;
    if (joinedPath === targetPath) return current;
    const nested = route.children
      ? findSearchMiddleware(route.children, targetPath, joinedPath, current)
      : undefined;
    if (nested?.length) return nested;
  }
  return [];
}

function findQueryState(
  routes: readonly CraftCompiledRoute[],
  target: string,
  parent = '',
  inherited: Record<string, import('./query-params').AnyQueryParamsConfig> = {},
): typeof inherited | undefined {
  for (const route of routes) {
    const path = [parent, route.path].filter(Boolean).join('/');
    const state = {
      ...inherited,
      ...getCraftRouteMeta(route.data)?.queryState,
    };
    if (path === target) return state;
    const nested =
      route.children && findQueryState(route.children, target, path, state);
    if (nested) return nested;
  }
  return undefined;
}

function findPathParamsDefinitions(
  routes: readonly CraftCompiledRoute[],
  targetPath: string,
  parentPath = '',
  inherited: Record<string, AnyPathParamsDefinition> = {},
): Record<string, AnyPathParamsDefinition> | undefined {
  // Children not loaded yet are unknown, but the codecs above them still apply.
  let unloaded: Record<string, AnyPathParamsDefinition> | undefined;
  for (const route of routes) {
    const joinedPath = [parentPath, route.path].filter(Boolean).join('/');
    const current: Record<string, AnyPathParamsDefinition> = {
      ...inherited,
      ...getCraftRouteMeta(route.data)?.pathParams,
    };
    if (joinedPath === targetPath) {
      return current;
    }
    const nested = route.children
      ? findPathParamsDefinitions(
          route.children,
          targetPath,
          joinedPath,
          current,
        )
      : undefined;
    if (nested) return nested;
    if (route.loadChildren && targetPath.startsWith(`${joinedPath}/`)) {
      unloaded = current;
    }
  }
  return unloaded;
}

type CraftNavigationAllowed = (
  url: string,
  shown: () => string,
  answers: ɵCraftNavigationWait | null | undefined,
) => boolean;

/** What refuses a navigation that the application would call forever. */
function craftNavigationBounds(
  tracker: Parameters<typeof ɵcreateDrawnNavigationBound>[0],
  settle: ɵCraftNavigationSettle,
  report: (error: Error) => void,
): CraftNavigationAllowed {
  const drawn = ɵcreateDrawnNavigationBound(tracker, report);
  return (url, shown, answers) =>
    drawn(url, shown) && settle.allows(url, shown, report, answers);
}

export function createCraftRouterCommands(
  input: CraftRouterInputWithOptionalQueryParams,
): readonly unknown[] {
  if (input.to === '') {
    return ['/'];
  }

  const segments = input.to.split('/').filter(Boolean);

  if (segments.length === 0) {
    return ['/'];
  }

  return segments.map((segment, index) => {
    const value = segment.startsWith(':')
      ? resolveRouteParamValue(segment, input)
      : segment;

    return index === 0 ? `/${value}` : value;
  });
}

function resolveRouteParamValue(
  segment: string,
  input: CraftRouterInputWithOptionalQueryParams,
): string {
  const paramName = segment.slice(1).replace(/\?$/, '');
  const value = input.params?.[paramName];

  if (value === undefined) {
    throw new Error(
      `Missing route param "${paramName}" for route "${input.to}".`,
    );
  }

  return encodeURIComponent(String(value));
}
