import { loadCraftComponent } from '@craft-ts/component';
import {
  assertChildRouteMounts,
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  type CanRun,
  type CraftCompiledRoute,
  type CraftRouteExceptionType,
  type ValidateCascadeRoutesFile,
  type ViewTransitionPayloadDef,
} from '@craft-ts/core';
import { authGuard } from './guard/auth.guard';
import { routePaginationQueryParams } from './examples/routes/list-with-pagination/qp-list-with-pagination.route';
import type { AppProvidedNames, AppProvidedValues } from './app.config';
import { userIdPathParam } from './examples/shared/user-id-path-params';
import type { personIdPathParam } from './examples/effect-ui/routing-people.route';

// SOURCE OF TRUTH FOR THE DEMO ROUTES.
// All demo routes are served and checked by default.
export const { demoRoutes } = craftRoutes('demo', [
  /* demo-route: query */
  craftRoute(
    'query/:userId',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./examples/primitives/query/query')).then(
          ({ default: component }) => component,
        ),
      ),
      pathParams: { userId: userIdPathParam },
    },
    {
      UNEXPECTED_ERROR: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),

  /* demo-route-end */ /* demo-route: mutation */
  craftRoute(
    'mutation/:userId',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./examples/primitives/mutation/mutation')).then(
          ({ default: component }) => component,
        ),
      ),
      pathParams: { userId: userIdPathParam },
    },
    {
      UNEXPECTED_ERROR: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),

  /* demo-route: debounced-web-search */
  {
    path: 'debounced-web-search',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import(
          './examples/primitives/debounced-web-search/debounced-web-search'
        ),
      ).then(({ default: component }) => component),
    ),
  },

  /* demo-route-end */ /* demo-route: slow-page */
  {
    path: 'slow-page',
    loadChildren: ({ withRetry }) =>
      withRetry(import('./examples/routes/slow-page/slow-page.routes')).then(
        (module) => module.slowPageRoutes,
      ),
  },

  /* demo-route-end */ /* demo-route: view-transitions */
  {
    path: 'view-transitions',
    loadChildren: ({ withRetry }) =>
      withRetry(
        import('./examples/routes/view-transitions/view-transitions.routes'),
      ).then((module) => module.viewTransitionsRoutes),
  },

  /* demo-route-end */ /* demo-route: effect-ui */
  {
    path: 'effect-ui',
    loadChildren: ({ withRetry }) =>
      withRetry(import('./examples/effect-ui/effect-ui.routes')).then(
        (module) => module.effectUiRoutes,
      ),
  },

  /* demo-route-end */ /* demo-route: i18n */
  {
    path: 'i18n',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/i18n/type-safe-i18n-demo')).then(
        ({ TypeSafeI18nDemo }) => TypeSafeI18nDemo,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: design-system */
  {
    path: 'design-system',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/design-system/design-system-demo')).then(
        ({ designSystemDemo }) => designSystemDemo,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: design-system-scroll */
  {
    path: 'design-system/scroll',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/design-system/scroll')).then(
        ({ ScrollDemo }) => ScrollDemo,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: herbier */
  {
    path: 'herbier',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/herbier/herbier-gallery')).then(
        ({ HerbierGallery }) => HerbierGallery,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: home */
  {
    path: '',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/component-demo')).then(
        ({ componentDemo }) => componentDemo,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: component-composition */
  {
    path: 'component-composition',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/component-composition-demo')).then(
        ({ componentCompositionDemo }) => componentCompositionDemo,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: generic-table */
  {
    path: 'generic-table',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/generic-table-demo')).then(
        ({ genericTableDemo }) => genericTableDemo,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: content-projection */
  {
    path: 'content-projection',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/content-projection-demo')).then(
        ({ contentProjectionDemo }) => contentProjectionDemo,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: tsrx-orders */
  {
    path: 'tsrx-orders',
    // Le titre est dans la page `.tsrx`, qu'oxlint ne lit pas.
    // oxlint-disable-next-line craft-ts/require-route-heading-outline
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/tsrx/loading-orders-tsrx.tsrx')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: tsrx-tasks */
  {
    path: 'tsrx-tasks',
    // Le titre est dans la page `.tsrx`, qu'oxlint ne lit pas.
    // oxlint-disable-next-line craft-ts/require-route-heading-outline
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/tsrx/task-board-tsrx.tsrx')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: loading-lab */
  craftRoute('loading-lab', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/loading-lab')).then(
        ({ default: component }) => component,
      ),
    ),
  }),

  /* demo-route-end */ /* demo-route: pending-node */
  {
    path: 'pending-node',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/pending-node-demo')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: pending-node-exception */
  craftRoute('pending-node/exception', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import('./examples/component/pending-node-exception-demo'),
      ).then(({ default: component }) => component),
    ),
  }),

  /* demo-route-end */ /* demo-route: css-vars */
  {
    path: 'css-vars',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/css-vars-demo')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: css-vars-required */
  {
    path: 'css-vars/required',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/css-vars-required-demo')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: css-vars-inheritance */
  {
    path: 'css-vars/inheritance',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/css-vars-inheritance-demo')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: css-vars-forwarding */
  {
    path: 'css-vars/forwarding',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/css-vars-forwarding-demo')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: css-vars-property */
  {
    path: 'css-vars/property',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/css-vars-property-demo')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: list-with-pagination */
  {
    path: 'list-with-pagination',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import(
          './examples/primitives/list-with-pagination/list-with-pagination'
        ),
      ).then(({ default: component }) => component),
    ),
  },

  /* demo-route-end */ /* demo-route: granular-mutation */
  {
    path: 'granular-mutation',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import('./examples/primitives/granular-mutation/granular-mutation'),
      ).then(({ default: component }) => component),
    ),
  },

  /* demo-route-end */ /* demo-route: entity-cache */
  {
    path: 'entity-cache',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/primitives/entity-cache/entity-cache')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: full-demo */
  {
    path: 'full-demo',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/primitives/full-demo/full-demo')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: pixel-art */
  {
    path: 'pixel-art',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/primitives/pixel-art/pixel-art')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: pixel-art-matrix */
  {
    path: 'pixel-art-matrix',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import('./examples/primitives/pixel-art-matrix/pixel-art-matrix'),
      ).then(({ default: component }) => component),
    ),
  },

  /* demo-route-end */ /* demo-route: control-room */
  {
    path: 'control-room',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/primitives/control-room/control-room')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: exceptions */
  {
    path: 'exceptions',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/primitives/exceptions/exceptions')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: exception-query-params */
  {
    path: 'exception-query-params',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import('./examples/primitives/exceptions/exception-query-params'),
      ).then(({ default: component }) => component),
    ),
  },

  /* demo-route-end */ /* demo-route: craft-lazy-layout */
  {
    path: 'craft/lazy-layout/:teamId',
    data: { someParentRouteData: 'foo' },
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/craft/lazy-layout/lazy-layout')).then(
        ({ default: component }) => component,
      ),
    ),
    loadChildren: ({ withRetry }) =>
      withRetry(import('./examples/craft/lazy-layout/lazy-layout.routes')).then(
        (module) => module.lazyLayoutRoutes,
      ),
  },

  /* demo-route-end */ /* demo-route: state-machine-list */
  {
    path: 'state-machine-list',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import('./examples/primitives/state-machine-list/task-board'),
      ).then(({ default: component }) => component),
    ),
  },

  /* demo-route-end */ /* demo-route: replay-methods */
  {
    path: 'replay-methods',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import('./examples/primitives/replay-methods/replay-methods'),
      ).then(({ default: component }) => component),
    ),
  },

  /* demo-route-end */ /* demo-route: temporal-stream-replay */
  {
    path: 'temporal-stream-replay',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import(
          './examples/primitives/temporal-stream-replay/temporal-stream-replay'
        ),
      ).then(({ default: component }) => component),
    ),
  },

  /* demo-route-end */ /* demo-route: counter */
  {
    path: 'counter',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/primitives/counter/counter')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: state-machine */
  {
    path: 'state-machine',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import('./examples/primitives/state-machine/profile-editor'),
      ).then(({ default: component }) => component),
    ),
  },

  /* demo-route-end */ /* demo-route: state-machine-text */
  {
    path: 'state-machine-text',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/primitives/state-machine/text-editor')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: login-form */
  {
    path: 'login-form',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/primitives/forms/login-form')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: craft-service-counter */
  {
    path: 'craft-service/counter',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/craft-service/craft-service-counter')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: craft-service-register-for */
  {
    path: 'craft-service/register-for',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/craft-service/register-for')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: craft-service-user-detail */
  craftRoute(
    'craft-service/user-detail',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(
          import('./examples/craft-service/craft-service-user-detail'),
        ).then(({ default: component }) => component),
      ),
    },
    {
      UNEXPECTED_ERROR: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),

  /* demo-route-end */ /* demo-route: demo-send-context */
  {
    path: 'demo-send-context',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import('./examples/ia/demo-send-context/demo-send-context'),
      ).then(({ default: component }) => component),
    ),
  },

  /* demo-route-end */ /* demo-route: cart */
  {
    path: 'cart',
    loadChildren: ({ withRetry }) =>
      withRetry(import('./examples/cart/cart.routes')).then(
        (module) => module.cartRoutes,
      ),
  },

  /* demo-route-end */ /* demo-route: playground */
  {
    path: 'playground',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/playground/playground')).then(
        ({ default: component }) => component,
      ),
    ),
  },

  /* demo-route-end */ /* demo-route: interaction-replay */
  {
    path: 'interaction-replay',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import('./examples/interaction-replay/interaction-replay-demo'),
      ).then(({ InteractionReplayDemo }) => InteractionReplayDemo),
    ),
  },

  /* demo-route-end */ /* demo-route: query-params */
  craftRoute('query-params', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(
        import(
          './examples/routes/list-with-pagination/qp-list-with-pagination'
        ),
      ).then(({ default: component }) => component),
    ),
    queryParams: [routePaginationQueryParams],
  }),

  /* demo-route-end */ /* demo-route: guard-demo */
  craftRoute(
    'guard-demo',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./examples/routes/guard-demo/GuardDemo')).then(
          ({ GuardDemo }) => GuardDemo,
        ),
      ),
      canActivate: function* () {
        return yield* authGuard();
      },
    },
    {
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/login-form');
      }),
      USER_DISABLED: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),
  /* demo-route-end */
]);

assertChildRouteMounts(demoRoutes);

export const demoEnabledRoutePaths: ReadonlySet<string> = new Set(
  demoRoutes.META_PATHS.map(({ path }) => path),
);

// Keep navigation links type-safe even when the serve prompt excludes some
// routes from the build. This slim registry is intentionally independent from
// the selected runtime collection.
type DemoRoutePath =
  | ''
  | 'design-system'
  | 'design-system/scroll'
  | 'herbier'
  | 'i18n'
  | 'query/:userId'
  | 'debounced-web-search'
  | 'slow-page'
  | 'slow-page/quiet'
  | 'view-transitions'
  | 'view-transitions/:photoId'
  | 'component-composition'
  | 'generic-table'
  | 'content-projection'
  | 'loading-lab'
  | 'tsrx-orders'
  | 'tsrx-tasks'
  | 'pending-node'
  | 'pending-node/exception'
  | 'css-vars'
  | 'css-vars/required'
  | 'css-vars/inheritance'
  | 'css-vars/forwarding'
  | 'css-vars/property'
  | 'mutation/:userId'
  | 'effect-ui'
  | 'effect-ui/counter'
  | 'effect-ui/counters'
  | 'effect-ui/composition'
  | 'effect-ui/posts'
  | 'effect-ui/cart'
  | 'effect-ui/people'
  | 'effect-ui/people/:personId'
  | 'effect-ui/auth'
  | 'effect-ui/auth/login'
  | 'effect-ui/auth/dashboard'
  | 'effect-ui/auth/settings'
  | 'effect-ui/canvas-art'
  | 'effect-ui/snake'
  | 'effect-ui/file-preview'
  | 'effect-ui/uploads'
  | 'list-with-pagination'
  | 'granular-mutation'
  | 'entity-cache'
  | 'full-demo'
  | 'pixel-art'
  | 'pixel-art-matrix'
  | 'control-room'
  | 'exceptions'
  | 'exception-query-params'
  | 'craft/lazy-layout/:teamId/users/:userId'
  | 'login-form'
  | 'state-machine'
  | 'state-machine-text'
  | 'state-machine-list'
  | 'replay-methods'
  | 'temporal-stream-replay'
  | 'counter'
  | 'craft-service/counter'
  | 'craft-service/register-for'
  | 'craft-service/user-detail'
  | 'demo-send-context'
  | 'cart'
  | 'playground'
  | 'interaction-replay'
  | 'query-params'
  | 'guard-demo';
type DemoRoutePaths = readonly {
  [Path in DemoRoutePath]: Path extends 'view-transitions/:photoId'
    ? {
        path: Path;
        viewTransition: ViewTransitionPayloadDef<{
          name: string;
          image: string | null;
        }>;
      }
    : // A codec is stated here, so that links take the decoded value.
      Path extends 'effect-ui/people/:personId'
      ? { path: Path; pathParams: { personId: typeof personIdPathParam } }
      : { path: Path };
}[DemoRoutePath][];

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    Demo: DemoRoutePaths;
  }
}

assertExhaustiveRouteExceptions(demoRoutes);

/**
 * The compiled routes, with an explicit type. Files that only mount the routes
 * (the app config) read this annotation instead of inferring the whole
 * `craftRoutes(...)` call again in their own type checker.
 */
export const demoRouteList: readonly CraftCompiledRoute[] =
  demoRoutes.toRoutes();

/* demo-check: guard-registry */
declare module '@craft-ts/core' {
  interface CraftGlobalExceptionRegistry {
    'guard-demo': {
      USER_DISABLED: CraftRouteExceptionType<
        typeof demoRoutes,
        'guard-demo',
        'USER_DISABLED'
      >;
    };
    'mutation/:userId': {
      UNEXPECTED_ERROR: CraftRouteExceptionType<
        typeof demoRoutes,
        'mutation/:userId',
        'UNEXPECTED_ERROR'
      >;
    };
    'craft-service/user-detail': {
      UNEXPECTED_ERROR: CraftRouteExceptionType<
        typeof demoRoutes,
        'craft-service/user-detail',
        'UNEXPECTED_ERROR'
      >;
    };
  }
}
/* demo-check-end */

// One DI proof for every route of the collection. Each route is checked against
// what its mount point provides (the app config, plus the router services) and
// what the route itself provides: its `.withProviders(...)`, its path params and
// its data. A broken route is named in the error, e.g.
//   'Missing provider for the craftServiceUserDetailView service in path: "craft-service/user-detail". Fix: withProviders(() => [provideCraftServiceUserDetailView()])'.
type _CanRunDemoRoutes = CanRun<
  ValidateCascadeRoutesFile<
    AppProvidedNames | 'CraftRouter' | 'CraftActivatedRoute',
    AppProvidedValues,
    typeof demoRoutes
  >
>;

/* demo-check: child-mount-shared */
type ChildMountCheckedDI<
  ChildRoutes,
  ParentPath extends string,
> = ChildRoutes extends {
  readonly __craftParentMount?: infer Mount extends string;
}
  ? [Mount] extends [ParentPath]
    ? true
    : [`Child routes pinned to "${Mount}" cannot mount at "${ParentPath}"`]
  : ['Expected a Craft routes collection'];
/* demo-check-end */

/* demo-check: view-transitions-mount */
type _CanRunViewTransitionsMount = CanRun<
  ChildMountCheckedDI<
    (typeof import('./examples/routes/view-transitions/view-transitions.routes'))['viewTransitionsRoutes'],
    'view-transitions'
  >
>;
/* demo-check-end */
/* demo-check: craft-lazy-layout-mount */
type _CanRunLazyLayoutMount = CanRun<
  ChildMountCheckedDI<
    (typeof import('./examples/craft/lazy-layout/lazy-layout.routes'))['lazyLayoutRoutes'],
    'craft/lazy-layout/:teamId'
  >
>;
/* demo-check-end */
/* demo-check: effect-ui-mount */
type _CanRunEffectUiMount = CanRun<
  ChildMountCheckedDI<
    (typeof import('./examples/effect-ui/effect-ui.routes'))['effectUiRoutes'],
    'effect-ui'
  >
>;
/* demo-check-end */
