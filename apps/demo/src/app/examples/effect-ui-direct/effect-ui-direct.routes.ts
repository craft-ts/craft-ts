import { loadCraftComponent } from '@craft-ts/component';
import { directGuestGuard, directSignedInGuard } from './auth-session';
import {
  peopleQueryParams,
  personIdPathParam,
  provideDirectPeopleQueryParams,
  provideDirectPersonIdPathParams,
} from './routing-people.route';
import {
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type ParentRoutes,
  type RouteCheckedDI,
} from '@craft-ts/core';

// --- Effect UI examples, the direct way ------------------------------------
// Every page of https://ui.effect.website/ rewritten with Craft primitives.
// The collection is lazy and pinned to the `effect-ui-direct` mount path of
// `app.routes`, like the other multi-page demos.
export const { effectUiDirectRoutes } = craftRoutes('effectUiDirect', [
  {
    path: '',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./effect-ui-direct-index')).then(
        ({ default: component }) => component,
      ),
    ),
  },
  {
    path: 'counter',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./counter')).then(
        ({ default: component }) => component,
      ),
    ),
  },
  {
    path: 'counters',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./counters')).then(
        ({ default: component }) => component,
      ),
    ),
  },
  {
    path: 'composition',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./composition')).then(
        ({ default: component }) => component,
      ),
    ),
  },
  {
    path: 'posts',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./posts')).then(({ default: component }) => component),
    ),
  },
  {
    path: 'uploads',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./uploads')).then(
        ({ default: component }) => component,
      ),
    ),
  },
  {
    path: 'cart',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./cart')).then(({ default: component }) => component),
    ),
  },
  {
    path: 'file-preview',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./file-preview')).then(
        ({ default: component }) => component,
      ),
    ),
  },
  {
    path: 'snake',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./snake')).then(
        ({ default: component }) => component,
      ),
    ),
  },
  {
    path: 'canvas-art',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./canvas-art')).then(
        ({ default: component }) => component,
      ),
    ),
  },
  {
    path: 'auth',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./auth-home')).then(
        ({ default: component }) => component,
      ),
    ),
  },
  craftRoute(
    'auth/login',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./auth-login')).then(
          ({ default: component }) => component,
        ),
      ),
      canActivate: function* () {
        return yield* directGuestGuard();
      },
    },
    {
      ALREADY_SIGNED_IN: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/effect-ui-direct/auth/dashboard');
      }),
    },
  ),
  craftRoute(
    'auth/dashboard',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./auth-dashboard')).then(
          ({ default: component }) => component,
        ),
      ),
      canActivate: function* () {
        return yield* directSignedInGuard();
      },
    },
    {
      // Arriving without a session: sign in. Losing it on the page: home.
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({
        phase,
        redirectUrl,
      }) {
        return redirectUrl(
          phase === 'active'
            ? '/effect-ui-direct/auth'
            : '/effect-ui-direct/auth/login',
        );
      }),
    },
  ),
  craftRoute(
    'auth/settings',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./auth-settings')).then(
          ({ default: component }) => component,
        ),
      ),
      canActivate: function* () {
        return yield* directSignedInGuard();
      },
    },
    {
      // Arriving without a session: sign in. Losing it on the page: home.
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({
        phase,
        redirectUrl,
      }) {
        return redirectUrl(
          phase === 'active'
            ? '/effect-ui-direct/auth'
            : '/effect-ui-direct/auth/login',
        );
      }),
    },
  ),
  craftRoute('people', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./routing-people')).then(
        ({ default: component }) => component,
      ),
    ),
    queryParams: peopleQueryParams,
  }).withProviders(({ QueryParams }) => [
    provideDirectPeopleQueryParams(function* () {
      return yield* QueryParams();
    }),
  ]),
  craftRoute('people/:personId', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./routing-person')).then(
        ({ default: component }) => component,
      ),
    ),
    pathParams: { personId: personIdPathParam },
  }).withProviders(({ PersonIdPathParams }) => [
    provideDirectPersonIdPathParams(function* () {
      return yield* PersonIdPathParams();
    }),
  ]),
]).withParent<ParentRoutes<'effect-ui-direct'>>();

// None of these pages throws a route exception.
assertExhaustiveRouteExceptions(effectUiDirectRoutes);

// O(1) component DI checks, one per page.
type _CheckCounterDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./counter'))['default']>,
  never,
  never,
  'component: effect-ui-direct/counter'
>;
type _CanRunCounter = CanRun<_CheckCounterDI>;

type _CheckCountersDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./counters'))['default']>,
  never,
  never,
  'component: effect-ui-direct/counters'
>;
type _CanRunCounters = CanRun<_CheckCountersDI>;

type _CheckCompositionDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./composition'))['default']>,
  never,
  never,
  'component: effect-ui-direct/composition'
>;
type _CanRunComposition = CanRun<_CheckCompositionDI>;

type _CheckPostsDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./posts'))['default']>,
  never,
  never,
  'component: effect-ui-direct/posts'
>;
type _CanRunPosts = CanRun<_CheckPostsDI>;

type _CheckCartDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./cart'))['default']>,
  never,
  never,
  'component: effect-ui-direct/cart'
>;
type _CanRunCart = CanRun<_CheckCartDI>;

type _CheckUploadsDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./uploads'))['default']>,
  never,
  never,
  'component: effect-ui-direct/uploads'
>;
type _CanRunUploads = CanRun<_CheckUploadsDI>;

type _CheckFilePreviewDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./file-preview'))['default']>,
  never,
  never,
  'component: effect-ui-direct/file-preview'
>;
type _CanRunFilePreview = CanRun<_CheckFilePreviewDI>;

type _CheckSnakeDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./snake'))['default']>,
  never,
  never,
  'component: effect-ui-direct/snake'
>;
type _CanRunSnake = CanRun<_CheckSnakeDI>;

type _CheckCanvasArtDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./canvas-art'))['default']>,
  never,
  never,
  'component: effect-ui-direct/canvas-art'
>;
type _CanRunCanvasArt = CanRun<_CheckCanvasArtDI>;

type _CheckAuthHomeDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./auth-home'))['default']>,
  never,
  never,
  'component: effect-ui-direct/auth/home'
>;
type _CanRunAuthHome = CanRun<_CheckAuthHomeDI>;

type _CheckAuthLoginDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./auth-login'))['default']>,
  never,
  never,
  'component: effect-ui-direct/auth/login'
>;
type _CanRunAuthLogin = CanRun<_CheckAuthLoginDI>;

type _CheckAuthDashboardDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./auth-dashboard'))['default']>,
  never,
  never,
  'component: effect-ui-direct/auth/dashboard'
>;
type _CanRunAuthDashboard = CanRun<_CheckAuthDashboardDI>;

type _CheckAuthSettingsDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./auth-settings'))['default']>,
  never,
  never,
  'component: effect-ui-direct/auth/settings'
>;
type _CanRunAuthSettings = CanRun<_CheckAuthSettingsDI>;

type _CheckPeopleDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./routing-people'))['default']>,
  'CraftRouter' | 'DirectPeopleQueryParams',
  never,
  'component: effect-ui-direct/people'
>;
type _CanRunPeople = CanRun<_CheckPeopleDI>;

type _CheckPersonDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./routing-person'))['default']>,
  'CraftRouter' | 'DirectPersonIdPathParams',
  never,
  'component: effect-ui-direct/people/:personId',
  'personId'
>;
type _CanRunPerson = CanRun<_CheckPersonDI>;

type _CheckIndexDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./effect-ui-direct-index'))['default']>,
  'CraftRouter',
  never,
  'component: effect-ui-direct'
>;
type _CanRunIndex = CanRun<_CheckIndexDI>;
