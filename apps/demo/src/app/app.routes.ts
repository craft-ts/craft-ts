import { loadCraftComponent } from '@craft-ts/component';
import {
  CRAFT_SERVICE_PROVIDER_BRAND,
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type CraftRouteExceptionType,
  type RouteCheckedDI,
  type ViewTransitionPayloadDef,
} from '@craft-ts/core';
import { authGuard } from './guard/auth.guard';
import {
  provideRoutePaginationQueryParams,
  routePaginationQueryParams,
} from './examples/routes/list-with-pagination/qp-list-with-pagination.route';
import type { AppProvidedNames, AppProvidedValues } from './app.config';
import {
  provideUserIdPathParams,
  userIdPathParam,
} from './examples/shared/user-id-path-params';

// SOURCE OF TRUTH FOR THE DEMO ROUTES.
// All demo routes are served and checked by default.
export const { demoRoutes, DemoQueryParamsQueryParams } = craftRoutes('demo', [
  /* demo-route: query */
  {
    path: 'query/:userId',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/primitives/query/query')).then(
        ({ default: component }) => component,
      ),
    ),
    pathParams: { userId: userIdPathParam },
    providersFn: ({ UserIdPathParams }) => [
      provideUserIdPathParams(function* () {
        return yield* UserIdPathParams();
      }),
    ],
  },

  /* demo-route-end */ /* demo-route: mutation */
  {
    path: 'mutation/:userId',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/primitives/mutation/mutation')).then(
        ({ default: component }) => component,
      ),
    ),
    pathParams: { userId: userIdPathParam },
    handleExceptions: {
      UNEXPECTED_ERROR: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
    providersFn: ({ UserIdPathParams }) => [
      provideUserIdPathParams(function* () {
        return yield* UserIdPathParams();
      }),
    ],
  },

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

  /* demo-route-end */ /* demo-route: effect-ui-direct */
  {
    path: 'effect-ui-direct',
    loadChildren: ({ withRetry }) =>
      withRetry(
        import('./examples/effect-ui-direct/effect-ui-direct.routes'),
      ).then((module) => module.effectUiDirectRoutes),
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

  /* demo-route-end */ /* demo-route: content-projection */
  {
    path: 'content-projection',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./examples/component/content-projection-demo')).then(
        ({ contentProjectionDemo }) => contentProjectionDemo,
      ),
    ),
  },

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
  craftRoute(
    'pending-node/exception',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(
          import('./examples/component/pending-node-exception-demo'),
        ).then(({ default: component }) => component),
      ),
    },
    {
      INVOICE_REJECTED: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),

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
      withRetry(
        import('./examples/primitives/control-room/control-room'),
      ).then(({ default: component }) => component),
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
    queryParams: routePaginationQueryParams,
  }).withProviders(({ QueryParams }) => [
    provideRoutePaginationQueryParams(function* () {
      return yield* QueryParams();
    }),
  ]),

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
  | 'view-transitions'
  | 'view-transitions/:photoId'
  | 'component-composition'
  | 'content-projection'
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
  | 'effect-ui-direct'
  | 'effect-ui-direct/counter'
  | 'effect-ui-direct/counters'
  | 'effect-ui-direct/composition'
  | 'effect-ui-direct/posts'
  | 'effect-ui-direct/cart'
  | 'effect-ui-direct/people'
  | 'effect-ui-direct/people/:personId'
  | 'effect-ui-direct/auth'
  | 'effect-ui-direct/auth/login'
  | 'effect-ui-direct/auth/dashboard'
  | 'effect-ui-direct/auth/settings'
  | 'effect-ui-direct/canvas-art'
  | 'effect-ui-direct/snake'
  | 'effect-ui-direct/file-preview'
  | 'effect-ui-direct/uploads'
  | 'list-with-pagination'
  | 'granular-mutation'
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
    : { path: Path };
}[DemoRoutePath][];

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    Demo: DemoRoutePaths;
  }
}

assertExhaustiveRouteExceptions(demoRoutes);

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
    'pending-node/exception': {
      INVOICE_REJECTED: CraftRouteExceptionType<
        typeof demoRoutes,
        'pending-node/exception',
        'INVOICE_REJECTED'
      >;
    };
  }
}
/* demo-check-end */
type DemoRouteCheckedDI<
  Component,
  RouteInputs extends string = never,
  Context extends string = 'demo route component',
  RouteProviderNames extends string = never,
> = RouteCheckedDI<
  ComponentDepsOf<Component>,
  AppProvidedNames | 'CraftRouter' | 'CraftActivatedRoute' | RouteProviderNames,
  AppProvidedValues,
  Context,
  RouteInputs
>;

type RouteProviderNames<RouteDefinition> = RouteDefinition extends {
  providersFn: infer Factory;
}
  ? Factory extends (...args: never[]) => infer Providers
    ? Providers extends readonly (infer Provider)[]
      ? Provider extends {
          readonly [CRAFT_SERVICE_PROVIDER_BRAND]?: {
            name: infer Name extends string;
          };
        }
        ? Name
        : never
      : never
    : never
  : never;

type QueryParamsRouteProviderNames = RouteProviderNames<
  Extract<(typeof demoRoutes)['_routes'][number], { path: 'query-params' }>
>;

/* demo-check: debounced-web-search */
type _CanRunDebouncedWebSearch = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/debounced-web-search/debounced-web-search'))['default'],
    never,
    'path: "debounced-web-search"'
  >
>;
/* demo-check-end */
/* demo-check: query */
type _CanRunQuery = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/query/query'))['default'],
    'userId',
    'path: "query/:userId"',
    'UserIdPathParams'
  >
>;
/* demo-check-end */
/* demo-check: mutation */
type _CanRunMutation = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/mutation/mutation'))['default'],
    'userId',
    'path: "mutation/:userId"',
    'UserIdPathParams'
  >
>;
/* demo-check-end */
/* demo-check: i18n */
type _CanRunTypeSafeI18nDemo = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/i18n/type-safe-i18n-demo'))['TypeSafeI18nDemo'],
    never,
    'path: "i18n"'
  >
>;
/* demo-check-end */
/* demo-check: design-system */
type _CanRunDesignSystem = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/design-system/design-system-demo'))['designSystemDemo'],
    never,
    'path: "design-system"'
  >
>;
/* demo-check-end */
/* demo-check: design-system-scroll */
type _CanRunDesignSystemScroll = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/design-system/scroll'))['ScrollDemo'],
    never,
    'path: "design-system/scroll"'
  >
>;
/* demo-check-end */
/* demo-check: herbier */
type _CanRunHerbierGallery = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/herbier/herbier-gallery'))['HerbierGallery'],
    never,
    'path: "herbier"'
  >
>;
/* demo-check-end */
/* demo-check: home */
type _CanRunComponentDemo = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/component/component-demo'))['componentDemo'],
    never,
    'path: ""'
  >
>;
/* demo-check-end */
/* demo-check: content-projection */
type _CanRunContentProjection = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/component/content-projection-demo'))['contentProjectionDemo'],
    never,
    'path: "content-projection"'
  >
>;
/* demo-check-end */
/* demo-check: component-composition */
type _CanRunComponentComposition = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/component/component-composition-demo'))['componentCompositionDemo'],
    never,
    'path: "component-composition"'
  >
>;
/* demo-check-end */
/* demo-check: pending-node */
type _CanRunPendingBlock = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/component/pending-node-demo'))['default'],
    never,
    'path: "pending-node"'
  >
>;
/* demo-check-end */
/* demo-check: pending-node-exception */
type _CanRunPendingBlockException = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/component/pending-node-exception-demo'))['default'],
    never,
    'path: "pending-node/exception"'
  >
>;
/* demo-check-end */
/* demo-check: css-vars */
type _CanRunCssVars = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/component/css-vars-demo'))['default'],
    never,
    'path: "css-vars"'
  >
>;
/* demo-check-end */
/* demo-check: css-vars-required */
type _CanRunCssVarsRequired = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/component/css-vars-required-demo'))['default'],
    never,
    'path: "css-vars/required"'
  >
>;
/* demo-check-end */
/* demo-check: css-vars-inheritance */
type _CanRunCssVarsInheritance = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/component/css-vars-inheritance-demo'))['default'],
    never,
    'path: "css-vars/inheritance"'
  >
>;
/* demo-check-end */
/* demo-check: css-vars-forwarding */
type _CanRunCssVarsForwarding = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/component/css-vars-forwarding-demo'))['default'],
    never,
    'path: "css-vars/forwarding"'
  >
>;
/* demo-check-end */
/* demo-check: css-vars-property */
type _CanRunCssVarsProperty = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/component/css-vars-property-demo'))['default'],
    never,
    'path: "css-vars/property"'
  >
>;
/* demo-check-end */
/* demo-check: list-with-pagination */
type _CanRunListWithPagination = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/list-with-pagination/list-with-pagination'))['default'],
    never,
    'path: "list-with-pagination"'
  >
>;
/* demo-check-end */
/* demo-check: granular-mutation */
type _CanRunGranularMutation = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/granular-mutation/granular-mutation'))['default'],
    never,
    'path: "granular-mutation"'
  >
>;
/* demo-check-end */
/* demo-check: full-demo */
type _CanRunFullDemo = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/full-demo/full-demo'))['default'],
    never,
    'path: "full-demo"'
  >
>;
/* demo-check-end */
/* demo-check: pixel-art */
type _CanRunPixelArt = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/pixel-art/pixel-art'))['default'],
    never,
    'path: "pixel-art"'
  >
>;
/* demo-check-end */
/* demo-check: pixel-art-matrix */
type _CanRunPixelArtMatrix = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/pixel-art-matrix/pixel-art-matrix'))['default'],
    never,
    'path: "pixel-art-matrix"'
  >
>;
/* demo-check-end */
/* demo-check: control-room */
type _CanRunControlRoom = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/control-room/control-room'))['default'],
    never,
    'path: "control-room"'
  >
>;
/* demo-check-end */
/* demo-check: exceptions */
type _CanRunExceptions = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/exceptions/exceptions'))['default'],
    never,
    'path: "exceptions"'
  >
>;
/* demo-check-end */
/* demo-check: exception-query-params */
type _CanRunExceptionQueryParams = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/exceptions/exception-query-params'))['default'],
    never,
    'path: "exception-query-params"'
  >
>;
/* demo-check-end */
/* demo-check: craft-lazy-layout */
type _CanRunLazyLayout = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/craft/lazy-layout/lazy-layout'))['default'],
    'teamId' | 'someParentRouteData',
    'path: "craft/lazy-layout/:teamId"'
  >
>;
/* demo-check-end */
/* demo-check: state-machine-list */
type _CanRunStateMachineList = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/state-machine-list/task-board'))['default'],
    never,
    'path: "state-machine-list"'
  >
>;
/* demo-check-end */
/* demo-check: replay-methods */
type _CanRunReplayMethods = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/replay-methods/replay-methods'))['default'],
    never,
    'path: "replay-methods"'
  >
>;
/* demo-check-end */
/* demo-check: temporal-stream-replay */
type _CanRunTemporalStreamReplay = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/temporal-stream-replay/temporal-stream-replay'))['default'],
    never,
    'path: "temporal-stream-replay"'
  >
>;
/* demo-check-end */
/* demo-check: counter */
type _CanRunCounter = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/counter/counter'))['default'],
    never,
    'path: "counter"'
  >
>;
/* demo-check-end */
/* demo-check: state-machine */
type _CanRunStateMachine = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/state-machine/profile-editor'))['default'],
    never,
    'path: "state-machine"'
  >
>;
/* demo-check-end */
/* demo-check: state-machine-text */
type _CanRunStateMachineText = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/state-machine/text-editor'))['default'],
    never,
    'path: "state-machine-text"'
  >
>;
/* demo-check-end */
/* demo-check: login-form */
type _CanRunLoginForm = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/primitives/forms/login-form'))['default'],
    never,
    'path: "login-form"'
  >
>;
/* demo-check-end */
/* demo-check: craft-service-counter */
type _CanRunCraftServiceCounter = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/craft-service/craft-service-counter'))['default'],
    never,
    'path: "craft-service/counter"'
  >
>;
/* demo-check-end */
/* demo-check: craft-service-register-for */
type _CanRunCraftServiceRegisterFor = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/craft-service/register-for'))['default'],
    never,
    'path: "craft-service/register-for"'
  >
>;
/* demo-check-end */
/* demo-check: craft-service-user-detail */
type _CanRunCraftServiceUserDetail = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/craft-service/craft-service-user-detail'))['default'],
    never,
    'path: "craft-service/user-detail"'
  >
>;
/* demo-check-end */
/* demo-check: demo-send-context */
type _CanRunDemoSendContext = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/ia/demo-send-context/demo-send-context'))['default'],
    never,
    'path: "demo-send-context"'
  >
>;
/* demo-check-end */
/* demo-check: playground */
type _CanRunPlayground = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/playground/playground'))['default'],
    never,
    'path: "playground"'
  >
>;
/* demo-check-end */
/* demo-check: interaction-replay */
type _CanRunInteractionReplayDemo = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/interaction-replay/interaction-replay-demo'))['InteractionReplayDemo'],
    never,
    'path: "interaction-replay"'
  >
>;
/* demo-check-end */
/* demo-check: query-params */
type _CanRunQueryParams = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/routes/list-with-pagination/qp-list-with-pagination'))['default'],
    never,
    'path: "query-params"',
    QueryParamsRouteProviderNames
  >
>;
/* demo-check-end */
/* demo-check: guard-demo */
type _CanRunGuardDemo = CanRun<
  DemoRouteCheckedDI<
    (typeof import('./examples/routes/guard-demo/GuardDemo'))['GuardDemo'],
    never,
    'path: "guard-demo"'
  >
>;
/* demo-check-end */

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
/* demo-check: effect-ui-direct-mount */
type _CanRunEffectUiDirectMount = CanRun<
  ChildMountCheckedDI<
    (typeof import('./examples/effect-ui-direct/effect-ui-direct.routes'))['effectUiDirectRoutes'],
    'effect-ui-direct'
  >
>;
/* demo-check-end */
