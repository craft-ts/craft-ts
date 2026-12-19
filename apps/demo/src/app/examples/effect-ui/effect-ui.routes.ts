import { loadCraftComponent } from '@craft-ts/component';
import { effectGuestGuard, effectSignedInGuard } from './auth-session';
import { personIdPathParam } from './routing-people.route';
import { effectPeopleQueryParams } from './effect-people-query-params';
import {
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  type CanRun,
  type ParentRoutes,
  type ValidateCascadeRoutesFile,
} from '@craft-ts/core';

// --- Effect UI examples ----------------------------------------------------
// Every page of https://ui.effect.website/ rewritten with Craft primitives.
// The collection is lazy and pinned to the `effect-ui` mount path of
// `app.routes`, like the other multi-page demos.
export const { effectUiRoutes, EffectPeopleQueryParams } = craftRoutes(
  'effectUi',
  [
    {
      path: '',
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./effect-ui-index')).then(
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
        withRetry(import('./posts')).then(
          ({ default: component }) => component,
        ),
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
          return yield* effectGuestGuard();
        },
      },
      {
        ALREADY_SIGNED_IN: craftExceptionHandler(function* ({ redirectUrl }) {
          return redirectUrl('/effect-ui/auth/dashboard');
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
          return yield* effectSignedInGuard();
        },
      },
      {
        // Arriving without a session: sign in. Losing it on the page: home.
        NOT_AUTHENTICATED: craftExceptionHandler(function* ({
          phase,
          redirectUrl,
        }) {
          return redirectUrl(
            phase === 'active' ? '/effect-ui/auth' : '/effect-ui/auth/login',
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
          return yield* effectSignedInGuard();
        },
      },
      {
        // Arriving without a session: sign in. Losing it on the page: home.
        NOT_AUTHENTICATED: craftExceptionHandler(function* ({
          phase,
          redirectUrl,
        }) {
          return redirectUrl(
            phase === 'active' ? '/effect-ui/auth' : '/effect-ui/auth/login',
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
      queryParams: [effectPeopleQueryParams],
    }),
    craftRoute(
      'people/:personId',
      {
        ...loadCraftComponent(({ withRetry }) =>
          withRetry(import('./routing-person')).then(
            ({ default: component }) => component,
          ),
        ),
        pathParams: { personId: personIdPathParam },
      },
      {
        // A segment that is not an integer: back to the list it came from.
        INVALID_PERSON_ID: craftExceptionHandler(function* ({ redirectUrl }) {
          return redirectUrl('/effect-ui/people');
        }),
        PathParamDecodeError: craftExceptionHandler(function* ({
          redirectUrl,
        }) {
          return redirectUrl('/effect-ui/people');
        }),
      },
    ),
  ],
).withParent<ParentRoutes<'effect-ui'>>();

assertExhaustiveRouteExceptions(effectUiRoutes);

// One DI proof for every page of the collection. The collection is mounted
// under `effect-ui` with no provider of its own, so each page may rely on the
// router services and on what its route provides (`queryParams`, `pathParams`,
// `.withProviders(...)`), nothing else.
type _CanRunEffectUiRoutes = CanRun<
  ValidateCascadeRoutesFile<
    'CraftRouter' | 'CraftActivatedRoute',
    never,
    typeof effectUiRoutes
  >
>;
