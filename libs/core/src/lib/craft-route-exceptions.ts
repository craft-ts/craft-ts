import {
  runInCraftContext,
  type CraftInjector,
  signal,
  type Signal,
  type Type,
  type WritableSignal,
} from './host/craft-compat';
import type { CraftNeedsCarrier, CraftScreenComponentOf } from './app-needs';
import { ɵcraftValueService } from './craft-service';
import {
  CraftRouter,
  type CraftRouterUrlTreeInput,
  type CraftRouterYieldRequest,
  type CraftUrlTree,
  type NavigableRoutePath,
} from './craft-router';
import type { AnyCraftException, CraftException } from './craft-exception';
import type { ExtractCraftGenExceptions } from './craft-gen';
import type { UnwrapCanActivateReturn } from './craft-routes';
import type { ResourceExceptionUnion } from './craft-until-settled';
import type { ComponentExceptionsOf } from './branded-component/branded-component';
import type { PathParamsDecodeExceptions } from './path-params';
import type {
  CraftRouteTarget,
  CraftRouteTargetInput,
} from './craft-route-target';

/**
 * Centralised, typed exception handling for craft routes.
 *
 * A craft route keeps `canActivate` / `canMatch` / `holdUntil` as its writing API
 * — each may throw a `craftException`. Instead of an inline resolver map per
 * guard, a single **`handleExceptions`** map on the route resolves the **union**
 * of every code reachable from those three steps, exhaustively (a missing or
 * extra code is a compile error). Each handler picks an {@link CraftExceptionOutcome}.
 *
 * Outcomes delegated to the application-wide error component (`globalError()`)
 * are mirrored into the {@link CraftGlobalExceptionRegistry} by an Oxlint
 * autofix, so the global error component can read **all** of its possible
 * exceptions, typed, via {@link injectCraftGlobalError}.
 */

// ---------------------------------------------------------------------------
// Outcomes (issues) a handler can choose
// ---------------------------------------------------------------------------

/** A DI-checked component rendered on an exception branch. */
export type CraftExceptionComponentDescriptor =
  | {
      readonly component: CraftRouteTargetInput;
      readonly loadComponent?: never;
    }
  | {
      readonly component?: never;
      readonly loadComponent: () => Promise<
        CraftRouteTargetInput | { default: Type<unknown> | CraftRouteTarget }
      >;
    };

export type CraftExceptionComponentInput = CraftExceptionComponentDescriptor;

/** Existing pending-component input; pending DI has its own check. */
export type CraftPendingComponentInput =
  | CraftRouteTargetInput
  | (() => Promise<{ default: CraftRouteTargetInput }>);

/**
 * What a route exception handler resolves an exception to:
 *
 * - `redirect` — navigate to a typed internal route or an explicit opaque URL.
 * - `render` — render a dedicated component instead of the target.
 * - `global` — render the application-wide error component (see the registry).
 * - `stay` — cancel the navigation; stay on the triggering page (restore URL).
 * - `noop` — render the target anyway. On a `holdUntil` route the query is
 *   then still in exception: the "already settled" guarantee is gone and
 *   `yield* query.settledValue()` throws `CraftGenShortCircuit`. Typing cannot
 *   refuse it — prefer `render` / `redirect` for a held query.
 */
export type CraftExceptionOutcome =
  | { readonly kind: 'redirect'; readonly target: CraftUrlTree | string }
  | {
      readonly kind: 'render';
      readonly component: CraftExceptionComponentDescriptor;
    }
  | { readonly kind: 'global' }
  | { readonly kind: 'stay' }
  | { readonly kind: 'noop' };

/** Distinguishes the initial route entry from a reactive guard re-evaluation. */
export type CraftRoutePhase = 'enter' | 'active';
type CraftExceptionOutcomeOf<Kind extends CraftExceptionOutcome['kind']> =
  Extract<CraftExceptionOutcome, { kind: Kind }>;

/**
 * The argument handed to each `handleExceptions` handler: the typed exception
 * being handled, the navigation `phase`, the `attemptedUrl`, the redirect helpers,
 * and the outcome constructors (`redirectTo`, `redirectUrl`, `renderComponent`, `globalError`,
 * `stay`, `noop`).
 */
export type CraftExceptionHandlerContext<Exception extends AnyCraftException> =
  {
    /** The complete typed exception: its `_tag`, `scope` and `payload`. */
    readonly exception: Exception;
    /** The payload given as the second argument of `craftException(...)`, typed for this code. */
    readonly payload: Exception extends { payload: infer Payload }
      ? Payload
      : unknown;
    /** `'enter'` for the initial activation, `'active'` for a reactive re-check. */
    readonly phase: CraftRoutePhase;
    /**
     * The URL the user was heading to when the exception fired (path, search
     * and hash). The URL commits before the guards run, so a guard that sends
     * the user to `/login` can bring them back afterwards:
     * `redirectUrl('/login?redirect=' + encodeURIComponent(attemptedUrl))`.
     */
    readonly attemptedUrl: string;
    /** The router the handler runs under. Prefer returning a redirect outcome to using it. */
    readonly router: CraftRouter;
    /** `router.createUrlTree`: builds a `UrlTree` to give to `redirectUrl(...)`. */
    readonly createUrlTree: CraftRouter['createUrlTree'];
    /** `router.navigate`, imperative: prefer `yield* redirectTo(...)`. */
    readonly navigate: CraftRouter['navigate'];
    /** `router.navigateByUrl`, imperative: prefer a redirect outcome. */
    readonly navigateByUrl: CraftRouter['navigateByUrl'];
    /**
     * Outcome: navigate to a registered route, with typed `params`, `queryParams` and
     * `viewTransition`. The normal answer to a failed route, e.g. to a not-found page:
     * `return yield* redirectTo({ to: 'not-found' })`. Delegate to it with `yield*`.
     */
    redirectTo<Input extends CraftRouterUrlTreeInput<NavigableRoutePath>>(
      input: Input,
    ): Generator<
      CraftRouterYieldRequest,
      CraftExceptionOutcomeOf<'redirect'>,
      unknown
    >;
    /**
     * Outcome: navigate to an opaque string URL or a prebuilt `UrlTree` that `redirectTo`
     * cannot express (an external or computed address).
     */
    redirectUrl(
      target: CraftUrlTree | string,
    ): CraftExceptionOutcomeOf<'redirect'>;
    /** Outcome: render a dedicated, DI-checked component (`{ component }` or `{ loadComponent }`) in place of the target. */
    renderComponent<const Descriptor extends CraftExceptionComponentDescriptor>(
      component: Descriptor,
    ): CraftExceptionOutcomeOf<'render'> &
      CraftNeedsCarrier<CraftScreenComponentOf<Descriptor>>;
    /** Outcome: render the application-wide error component, which reads the exception typed. */
    globalError(): CraftExceptionOutcomeOf<'global'>;
    /** Outcome: cancel the navigation and keep the page the user is on (the URL is restored). */
    stay(): CraftExceptionOutcomeOf<'stay'>;
    /**
     * Outcome: render the target anyway, as if nothing had failed. Rarely the right answer:
     * a failed route should send the user somewhere (`redirectTo`, `renderComponent`).
     * Use it only when the target page shows the error itself, and not on a `holdUntil`
     * route: the held query is still in exception and `settledValue()` throws.
     */
    noop(): CraftExceptionOutcomeOf<'noop'>;
  };

/**
 * A single branded generator handler. Its service yields are preserved exactly
 * and folded into the route's DI and HTTP dependency maps.
 */
declare const CRAFT_EXCEPTION_HANDLER: unique symbol;
type NormalizedHandlerException<Exception extends AnyCraftException> = [
  Exception,
] extends [never]
  ? AnyCraftException
  : Exception;

export type CraftExceptionHandler<
  Exception extends AnyCraftException,
  Result extends Generator<any, CraftExceptionOutcome, unknown> = Generator<
    unknown,
    CraftExceptionOutcome,
    unknown
  >,
> = ((context: CraftExceptionHandlerContext<Exception>) => Result) & {
  readonly [CRAFT_EXCEPTION_HANDLER]: true;
};

/** Brands a generator as a route exception handler while preserving its exact type. */
export function craftExceptionHandler<
  Exception extends AnyCraftException = AnyCraftException,
  Result extends Generator<any, CraftExceptionOutcome, unknown> = Generator<
    unknown,
    CraftExceptionOutcome,
    unknown
  >,
>(
  handler: (
    context: CraftExceptionHandlerContext<
      NoInfer<NormalizedHandlerException<Exception>>
    >,
  ) => Result,
): CraftExceptionHandler<NormalizedHandlerException<Exception>, Result> {
  return handler as CraftExceptionHandler<
    NormalizedHandlerException<Exception>,
    Result
  >;
}

/** The pure outcome constructors, merged into the handler context by the driver. */
export const craftExceptionOutcomeApi = {
  redirectUrl: (target: CraftUrlTree | string) =>
    ({
      kind: 'redirect',
      target,
    }) as const,
  redirectTo: function* <
    Input extends CraftRouterUrlTreeInput<NavigableRoutePath>,
  >(
    input: Input,
  ): Generator<
    CraftRouterYieldRequest,
    CraftExceptionOutcomeOf<'redirect'>,
    unknown
  > {
    const target = yield* CraftRouter.createUrlTree(input as never);
    return { kind: 'redirect', target };
  },
  renderComponent: (
    component: CraftExceptionComponentInput,
  ): CraftExceptionOutcomeOf<'render'> => ({ kind: 'render', component }),
  globalError: (): CraftExceptionOutcomeOf<'global'> => ({ kind: 'global' }),
  stay: (): CraftExceptionOutcomeOf<'stay'> => ({ kind: 'stay' }),
  noop: (): CraftExceptionOutcomeOf<'noop'> => ({ kind: 'noop' }),
} as const;

// ---------------------------------------------------------------------------
// Exception-union extraction + exhaustive handler map
// ---------------------------------------------------------------------------

type CraftExceptionCodes<Exception> = Exception extends {
  _tag: infer Code extends string;
}
  ? Code
  : never;

type CraftExceptionForCode<Exception, Code extends string> = Extract<
  Exception,
  { _tag: Code }
>;

/**
 * `Yielded` of a guard (canActivate/canMatch), on each side of a condition that
 * returns a generator here and a plain value there.
 */
type RouteFieldYielded<Field> = Field extends (...args: any[]) => infer Result
  ? Result extends Generator<infer Yielded, any, any>
    ? Yielded
    : never
  : never;

/** The `craftException`s a guard returns: `return craftException({ … })`. */
type RouteFieldReturnedExceptions<Field> = Field extends (
  ...args: any[]
) => infer Result
  ? UnwrapCanActivateReturn<Result> extends infer Answer
    ? // An answer typed `any` says nothing.
      0 extends 1 & Answer
      ? never
      : Extract<Answer, AnyCraftException>
    : never
  : never;

/** The `craftException`s a single guard field may produce. */
type RouteFieldExceptions<Field> =
  | ExtractCraftGenExceptions<RouteFieldYielded<Field>>
  | RouteFieldReturnedExceptions<Field>;

/**
 * The `craftException`s a `holdUntil` field may produce: the markers it yields
 * (service calls that carry their own) plus what the *named queries* declare —
 * `ResourceExceptionUnion`, the very type `craftUntilSettled` derives from the
 * query alone. A list of queries contributes the union of its members.
 */
type HoldUntilFieldExceptions<Field> = Field extends (
  ...args: any[]
) => Generator<infer Yielded, infer Target, any>
  ?
      | ExtractCraftGenExceptions<Yielded>
      | ResourceExceptionUnion<
          Target extends readonly (infer Member)[] ? Member : Target
        >
  : never;

type ComponentRouteException<Code extends string> = CraftException<{
  _tag: Code;
  scope: undefined;
}>;

type RouteComponentExceptions<RouteDefinition> = [
  ComponentExceptionsOf<RouteDefinition>,
] extends [never]
  ? never
  : ComponentExceptionsOf<RouteDefinition> extends infer Codes extends string
    ? ComponentRouteException<Codes>
    : never;

/**
 * The full union of `craftException`s reachable from a route's component,
 * `canActivate ∪ canMatch ∪ holdUntil`. `handleExceptions` must resolve exactly
 * these codes.
 */
export type RouteExceptionUnion<RouteDefinition> =
  | RouteComponentExceptions<RouteDefinition>
  | (RouteDefinition extends { pathParams: infer Definitions extends object }
      ? PathParamsDecodeExceptions<Definitions[keyof Definitions]>
      : never)
  | (RouteDefinition extends { canActivate: infer Field }
      ? RouteFieldExceptions<Field>
      : never)
  | (RouteDefinition extends { canMatch: infer Field }
      ? RouteFieldExceptions<Field>
      : never)
  | (RouteDefinition extends { holdUntil: infer Field }
      ? HoldUntilFieldExceptions<Field>
      : never);

/**
 * The exhaustive handler map for an exception union: one handler per reachable
 * code. A missing key is a compile error; pair with {@link NoExtraExceptionHandlers}
 * at the definition site to also reject codes that cannot occur.
 */
export type HandledExceptionsForUnion<Exception extends AnyCraftException> = {
  [Code in CraftExceptionCodes<Exception>]: CraftExceptionHandler<
    Extract<CraftExceptionForCode<Exception, Code>, AnyCraftException>
  >;
};

/**
 * Forces every key of the supplied `Handlers` literal that is **not** a reachable
 * code to `never`, so an extra handler is a compile error. Intersect with
 * {@link HandledExceptionsForUnion} at the field's definition site.
 */
export type NoExtraExceptionHandlers<
  Handlers,
  Exception extends AnyCraftException,
> = {
  [Code in keyof Handlers as Code extends CraftExceptionCodes<Exception>
    ? never
    : Code]: never;
};

/**
 * The `handleExceptions` field type for a route definition: exhaustive over the
 * union of its guard/holdUntil exception codes. `[Exception] extends [never]`
 * short-circuits to an empty object so a route without typed exceptions needs no
 * `handleExceptions`.
 */
export type RouteHandledExceptions<RouteDefinition> = [
  RouteExceptionUnion<RouteDefinition>,
] extends [never]
  ? Record<never, never>
  : HandledExceptionsForUnion<
      Extract<RouteExceptionUnion<RouteDefinition>, AnyCraftException>
    >;

// ---------------------------------------------------------------------------
// Post-inference exhaustiveness check
//
// `handleExceptions` cannot be validated by a self-referential field constraint
// at `craftRoute(path, def)` — the reachable-code union is derived from the *same*
// `def` being inferred, which TypeScript can only resolve as `never` (the
// contextual type is needed before inference completes). Instead the field is
// typed loosely (so handlers stay usable) and exhaustiveness is asserted once the
// whole collection is inferred, mirroring this codebase's `ValidateCascadeRoutesFile`
// DI check: `assertExhaustiveRouteExceptions(demoRoutes)`.
// ---------------------------------------------------------------------------

type RouteReachableCodes<RouteDefinition> = CraftExceptionCodes<
  Extract<RouteExceptionUnion<RouteDefinition>, AnyCraftException>
>;

type RouteHandledCodes<RouteDefinition> = RouteDefinition extends {
  handleExceptions: infer Handlers;
}
  ? Extract<keyof Handlers, string>
  : never;

type RoutePathOf<RouteDefinition> = RouteDefinition extends {
  path: infer Path extends string;
}
  ? Path
  : string;

// The codes a `redirectTo` generator lets out. No handler runs for a redirect:
// the navigation would do nothing, with no error.
type RouteRedirectToCodes<RouteDefinition> = RouteDefinition extends {
  redirectTo: infer Field;
}
  ? CraftExceptionCodes<Extract<RouteFieldExceptions<Field>, AnyCraftException>>
  : never;

type RouteExceptionsError<RouteDefinition> = [
  RouteRedirectToCodes<RouteDefinition>,
] extends [never]
  ? RouteHandlerExceptionsError<RouteDefinition>
  : {
      route: RoutePathOf<RouteDefinition>;
      redirectToRaises: RouteRedirectToCodes<RouteDefinition>;
    };

// `never` when a route's handlers cover exactly its reachable codes; otherwise an
// object describing the missing or unexpected codes (surfaced in the type error).
type RouteHandlerExceptionsError<RouteDefinition> = [
  RouteReachableCodes<RouteDefinition>,
] extends [never]
  ? never
  : [
        Exclude<
          RouteReachableCodes<RouteDefinition>,
          RouteHandledCodes<RouteDefinition>
        >,
      ] extends [never]
    ? [
        Exclude<
          RouteHandledCodes<RouteDefinition>,
          RouteReachableCodes<RouteDefinition>
        >,
      ] extends [never]
      ? never
      : {
          route: RoutePathOf<RouteDefinition>;
          unexpectedHandlers: Exclude<
            RouteHandledCodes<RouteDefinition>,
            RouteReachableCodes<RouteDefinition>
          >;
        }
    : {
        route: RoutePathOf<RouteDefinition>;
        missingHandlers: Exclude<
          RouteReachableCodes<RouteDefinition>,
          RouteHandledCodes<RouteDefinition>
        >;
      };

type CollectRouteExceptionsErrors<Routes> = Routes extends readonly unknown[]
  ? { [Index in keyof Routes]: RouteExceptionsError<Routes[Index]> }[number]
  : never;

type UntypedYieldRouteField =
  | 'canActivate'
  | 'canMatch'
  | 'holdUntil'
  | 'redirectTo';

type UntypedYieldFields<RouteDefinition> = {
  [Field in keyof RouteDefinition &
    UntypedYieldRouteField]: RouteDefinition[Field] extends (
    ...args: never[]
  ) => infer Result
    ? 0 extends 1 & Result
      ? never
      : Result extends Generator<infer Yielded, unknown, never>
        ? 0 extends 1 & Yielded
          ? Field
          : never
        : never
    : never;
}[keyof RouteDefinition & UntypedYieldRouteField];

type CollectUntypedYields<Routes> = Routes extends readonly unknown[]
  ? {
      [Index in keyof Routes]: [UntypedYieldFields<Routes[Index]>] extends [
        never,
      ]
        ? never
        : {
            route: RoutePathOf<Routes[Index]>;
            field: UntypedYieldFields<Routes[Index]>;
          };
    }[number]
  : never;

/**
 * A `yield*` of an `any` value types every yield of the field `any`: the
 * services read beside it are lost, and no provider is asked for them. Checked
 * on the collection, where the types of a generic route helper are known.
 */
export type AssertRoutesYieldsTyped<RoutesApp> = RoutesApp extends {
  readonly _routes: infer Routes;
}
  ? // Double test: it stays assignable while the yields are a type parameter.
    (
      [CollectUntypedYields<Routes>] extends [never] ? true : never
    ) extends never
    ? { ERROR_untyped_yield: CollectUntypedYields<Routes> }
    : unknown
  : unknown;

/**
 * `unknown` when every route in the collection handles exactly its reachable
 * exception codes; otherwise an error object listing the offending routes. Used
 * by {@link assertExhaustiveRouteExceptions}.
 */
export type AssertRoutesExceptionsHandled<RoutesApp> = RoutesApp extends {
  readonly _routes: infer Routes;
}
  ? // Double test: inside a generic function, where a route is not known yet,
    // TypeScript drops the refusal branch and the collection stays assignable.
    (
      [Exclude<CollectRouteExceptionsErrors<Routes>, never>] extends [never]
        ? true
        : never
    ) extends never
    ? {
        ERROR_unhandled_or_extra_route_exceptions: Exclude<
          CollectRouteExceptionsErrors<Routes>,
          never
        >;
      }
    : unknown
  : unknown;

/**
 * Asserts (at compile time) that every route's `handleExceptions` covers exactly
 * the exception codes reachable from its component and its
 * `canActivate` / `canMatch` / `holdUntil`, and that no `redirectTo` lets an
 * exception out.
 * A missing or extra code makes `routes` un-assignable, surfacing the offending
 * route + codes in the error.
 *
 * ```ts
 * export const { demoRoutes } = craftRoutes('demo', [ … ]);
 * assertExhaustiveRouteExceptions(demoRoutes);
 * ```
 */
export function assertExhaustiveRouteExceptions<RoutesApp>(
  routes: RoutesApp &
    AssertRoutesExceptionsHandled<RoutesApp> &
    AssertRoutesYieldsTyped<RoutesApp>,
): RoutesApp {
  return routes;
}

// ---------------------------------------------------------------------------
// Global exception registry + global error component access
// ---------------------------------------------------------------------------

/**
 * Mirrors the codes a route delegates to the global error component (handlers
 * that call `globalError()`), keyed by route path:
 *
 * ```ts
 * declare module '@craft-ts/core' {
 *   interface CraftGlobalExceptionRegistry {
 *     'user/:userId': {
 *       USER_DISABLED: CraftRouteExceptionType<typeof demoRoutes, 'user/:userId', 'USER_DISABLED'>;
 *     };
 *   }
 * }
 * ```
 *
 * Maintained automatically by the `global-exception-registry-match` Oxlint
 * autofix — do not edit by hand.
 */
export interface CraftGlobalExceptionRegistry {}

/**
 * The typed exception object for a `code` on a route `Path` of a `craftRoutes`
 * collection. Resolves through the collection's phantom `_routes`, so the Oxlint
 * autofix can write `CraftRouteExceptionType<typeof demoRoutes, '<path>', '<code>'>`
 * from literals alone (no type checker needed).
 */
export type CraftRouteExceptionType<
  RoutesApp,
  Path extends string,
  Code extends string,
> = RoutesApp extends { readonly _routes: infer Routes }
  ? Routes extends readonly unknown[]
    ? Extract<
        RouteExceptionUnion<Extract<Routes[number], { path: Path }>>,
        { _tag: Code }
      >
    : never
  : never;

/**
 * The union of every exception delegated to the global error component, across
 * all registered routes and codes. `never` until the registry is augmented.
 *
 * The registry is a type parameter (defaulting to the augmented registry) so
 * that declaring this alias, or a function returning it, does not read the
 * registry entries. Each entry names `typeof <routes>`, and reading it makes
 * the type checker infer the whole `craftRoutes(...)` call of the application
 * — inside the checker of whichever library file happened to mention the
 * registry. Only the code that consumes the union pays for it.
 */
export type CraftGlobalHandledException<
  Registry = CraftGlobalExceptionRegistry,
> = {
  [Path in keyof Registry]: Registry[Path][keyof Registry[Path]];
}[keyof Registry];

/**
 * The signal the outlet fills with the active global exception just before it
 * renders the global error component. Runtime-typed loosely; the typed view is
 * exposed by {@link injectCraftGlobalError}.
 */
const craftGlobalErrorService = ɵcraftValueService(
  { name: 'CraftGlobalError', providedIn: 'global' },
  () => signal<AnyCraftException | null>(null),
) as unknown as {
  CraftGlobalError: () => Generator<
    never,
    Signal<AnyCraftException | null>,
    unknown
  >;
  CRAFT_GLOBAL_ERROR_META_DATA: {
    inject(): WritableSignal<AnyCraftException | null>;
  };
};

export const CraftGlobalError = craftGlobalErrorService.CraftGlobalError;
export const ɵinjectCraftGlobalError =
  (): WritableSignal<AnyCraftException | null> =>
    craftGlobalErrorService.CRAFT_GLOBAL_ERROR_META_DATA.inject();
export const ɵinjectCraftGlobalErrorIn = (
  injector: CraftInjector,
): WritableSignal<AnyCraftException | null> =>
  runInCraftContext(injector, () => ɵinjectCraftGlobalError());

/**
 * Reads the exception that routed to the global error component, typed as the
 * exhaustive union of everything the {@link CraftGlobalExceptionRegistry}
 * records. Discriminate on `error().code`.
 *
 * ```ts
 * readonly error = injectCraftGlobalError();
 * // switch (this.error().code) { case 'USER_DISABLED': … }
 * ```
 */
export function injectCraftGlobalError<
  Registry = CraftGlobalExceptionRegistry,
>(): Signal<CraftGlobalHandledException<Registry>> {
  return ɵinjectCraftGlobalError() as unknown as Signal<
    CraftGlobalHandledException<Registry>
  >;
}

/**
 * Adapts the same {@link CRAFT_GLOBAL_ERROR} token as a craft dependency named
 * `CraftGlobalError`, so the global exception can be read from a generator body
 * the way a service dependency is — see {@link CraftGlobalError}.
 * Typed as the exhaustive {@link CraftGlobalHandledException} view, matching
 * {@link injectCraftGlobalError}.
 */
/**
 * Generator counterpart to {@link injectCraftGlobalError}. Reads the exception
 * routed to the global error component from inside a `function*` body:
 *
 * ```ts
 * const error = yield* CraftGlobalError();
 * // switch (error().code) { case 'USER_DISABLED': … }
 * ```
 *
 * Same typed view as {@link injectCraftGlobalError} — the exhaustive union
 * recorded in {@link CraftGlobalExceptionRegistry} — and it tracks as a
 * `CraftGlobalError` dependency, exactly like the property form.
 */
