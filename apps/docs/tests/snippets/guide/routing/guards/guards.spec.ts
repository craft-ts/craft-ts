// @vitest-environment jsdom
import { CraftRouterOutlet } from '@craft-ts/component';
import { renderCraftComponent } from '@craft-ts/component/testing';
import {
  craftUse,
  provideCraftRouter,
  type CraftCompiledRoute,
  type CraftRouteExceptionType,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region setup
import {
  craftComponent,
  heading,
  loadCraftComponent,
} from '@craft-ts/component';
import {
  abstract,
  craftException,
  craftExceptionHandler,
  craftGen,
  CraftHttpClient,
  craftRoute,
  craftRoutes,
  CraftRouter,
  craftService,
  query,
} from '@craft-ts/core';
import { Flags } from './flags';
import { Session, type User } from './session';

// Stand-ins for your pages.
const page = (title: string, component = title) => {
  const Page = craftComponent(component, () => heading(title));
  return loadCraftComponent(async () => Page);
};
// #endregion setup

// #region reusable
// Reusable guards: each returns `true` or a craftException(...)
const roleGuard = craftGen(function* (...roles: User['role'][]) {
  // `yield*` gives the value. Without it you hold a generator, which is
  // always truthy: `if (!user)` would never refuse anybody.
  const user = yield* Session.user();
  if (!user) return craftException({ _tag: 'NOT_AUTHENTICATED' });
  return roles.includes(user.role)
    ? true
    : craftException({ _tag: 'FORBIDDEN_ROLE' });
});

const noPizzeriaGuard = craftGen(function* () {
  const user = yield* Session.user();
  return user?.pizzeria ? craftException({ _tag: 'HAS_PIZZERIA' }) : true;
});

// The draft is a query of a service: the route will NAME it, the page will read it.
const { PizzeriaDraft } = craftService(
  { name: 'PizzeriaDraft', providedIn: 'global' },
  function* () {
    yield* query('pizzeriaDraftQuery', {
      params: () => true,
      loader: function* () {
        return yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/pizzerias/draft',
          success: response<{ name: string }>(),
          exceptions: [
            function* ({ status }) {
              if (!(yield* status(404))) return;
              return craftException({ _tag: 'PIZZERIA_DRAFT_UNAVAILABLE' });
            },
          ],
        }));
      },
    });
  },
);
// #endregion reusable

// #region compose
export const { adminRoutes } = craftRoutes('admin', [
  craftRoute('login', page('Login')),
  craftRoute('unauthorized', page('Unauthorized')),
  craftRoute(
    'admin',
    {
      ...page('Admin'),
      canActivate: function* () {
        yield* roleGuard('admin'); // short-circuits on exception
        return true;
      },
    },
    {
      // Exhaustive: one handler per code the guards can produce.
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/login');
      }),
      FORBIDDEN_ROLE: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/unauthorized');
      }),
    },
  ),
  craftRoute(
    'pizzerias/new',
    {
      ...page('New pizzeria', 'NewPizzeria'),
      canActivate: function* () {
        yield* roleGuard('admin');
        yield* noPizzeriaGuard();
        return true;
      },
      // The route names the query it waits for: it does not await it itself.
      holdUntil: function* () {
        return (yield* PizzeriaDraft()).pizzeriaDraftQuery;
      },
    },
    {
      // Resolved centrally, exhaustive over canActivate, canMatch and holdUntil.
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/login');
      }),
      FORBIDDEN_ROLE: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/unauthorized');
      }),
      HAS_PIZZERIA: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/admin');
      }),
      PIZZERIA_DRAFT_UNAVAILABLE: craftExceptionHandler(function* ({
        globalError,
      }) {
        return globalError();
      }),
      HttpError: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),
]);
// #endregion compose

// What the lint rule writes for the routes that call `globalError()`.
declare module '@craft-ts/core' {
  interface CraftGlobalExceptionRegistry {
    'pizzerias/new': {
      PIZZERIA_DRAFT_UNAVAILABLE: CraftRouteExceptionType<
        typeof adminRoutes,
        'pizzerias/new',
        'PIZZERIA_DRAFT_UNAVAILABLE'
      >;
      HttpError: CraftRouteExceptionType<
        typeof adminRoutes,
        'pizzerias/new',
        'HttpError'
      >;
    };
  }
}

// `to` is checked against the routes your app registers. This file registers
// none of its own, hence the casts.
const LOGIN = 'login' as never;
const UNAUTHORIZED = 'unauthorized' as never;

// #region inline
export const { dashboardRoutes } = craftRoutes('dashboard', [
  craftRoute('dashboard', {
    ...page('Dashboard'),
    canActivate: function* () {
      const { createUrlTree } = yield* CraftRouter();
      const user = yield* Session.user();
      if (!user) {
        return createUrlTree({ to: LOGIN }); // not authenticated
      }
      if (user.role !== 'admin') {
        return createUrlTree({ to: UNAUTHORIZED }); // wrong role
      }
      return true;
    },
  }),
]);
// #endregion inline

// #region guarded-data
const authGuard = craftGen(function* () {
  const user = yield* Session.user();
  return user ? user : craftException({ _tag: 'NOT_AUTHENTICATED' });
});

// The contract the page reads; the route implements it.
const { CurrentUser, provideCurrentUser } = craftService(
  { name: 'CurrentUser', providedIn: 'abstract' },
  abstract<User>(),
);

const ProfilePage = craftComponent('ProfilePage', () =>
  heading([
    'Profile of ',
    function* () {
      return (yield* CurrentUser()).name;
    },
  ]),
);

export const { profileRoutes } = craftRoutes('profile', [
  craftRoute(
    'profile',
    {
      ...loadCraftComponent(async () => ProfilePage),
      canActivate: function* () {
        return yield* authGuard(); // success value = the user
      },
    },
    {
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/login');
      }),
    },
  ).withProviders(({ GuardedData }) => [
    provideCurrentUser(function* () {
      return (yield* GuardedData())(); // Signal<User> → User
    }),
  ]),
]);
// #endregion guarded-data

// #region can-match
const featureFlagGuard = craftGen(function* (flag: string) {
  const enabled = yield* Flags.enabled();
  return enabled[flag] ? true : craftException({ _tag: 'FLAG_DISABLED' });
});

export const { betaRoutes } = craftRoutes('beta', [
  craftRoute(
    'beta',
    {
      ...page('Beta'),
      canMatch: function* () {
        yield* featureFlagGuard('beta');
        return true;
      },
    },
    {
      FLAG_DISABLED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/login');
      }),
    },
  ),
]);
// #endregion can-match

async function mount(routes: CraftCompiledRoute[]) {
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(routes) as never,
  });
  const router = rendered.injector.run(() => ɵinjectCraftRouterRuntime());
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
  return {
    async visit(url: string) {
      await router?.navigateByUrl(url);
      await settle();
      return document.body.textContent;
    },
    async signIn(user: User) {
      rendered.injector.run(() => craftUse(Session.user.signIn(user)));
      await settle();
    },
    async signOut() {
      rendered.injector.run(() => craftUse(Session.user.signOut()));
      await settle();
      return document.body.textContent;
    },
  };
}

afterEach(() => document.body.replaceChildren());

describe('guide/routing/guards.md', () => {
  const routes = () => [
    ...adminRoutes.toRoutes(),
    ...dashboardRoutes.toRoutes(),
    ...profileRoutes.toRoutes(),
    ...betaRoutes.toRoutes(),
  ];

  beforeEach(() => {
    vi.stubGlobal('fetch', async () => Response.json({ name: 'Margherita' }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(['/admin', '/pizzerias/new', '/profile', '/beta'])(
    'refuses a visitor who is not signed in, or a disabled flag, on %s',
    async (path) => {
      const app = await mount(routes());

      expect(await app.visit(path)).toBe('Login');
    },
  );

  it('lets a signed-in admin create a pizzeria only once', async () => {
    const app = await mount(routes());
    await app.visit('/login');

    await app.signIn({ name: 'Grace', role: 'admin', active: true });
    expect(await app.visit('/pizzerias/new')).toBe('New pizzeria');
    expect(await app.visit('/profile')).toBe('Profile of Grace');

    await app.signIn({
      name: 'Grace',
      role: 'admin',
      active: true,
      pizzeria: 'Grace',
    });
    expect(await app.visit('/pizzerias/new')).toBe('Admin');
  });

  for (const path of ['/admin', '/dashboard']) {
    it(`refuses a visitor who is not signed in on ${path}`, async () => {
      const app = await mount(routes());

      expect(await app.visit(path)).toBe('Login');
    });

    it(`refuses a member and lets an admin in on ${path}`, async () => {
      const app = await mount(routes());
      await app.visit('/login');

      await app.signIn({ name: 'Ada', role: 'member', active: true });
      expect(await app.visit(path)).toBe('Unauthorized');

      await app.signIn({ name: 'Grace', role: 'admin', active: true });
      expect(await app.visit(path)).not.toMatch(/Login|Unauthorized/);
    });
  }

  it('leaves a guarded page when the visitor signs out', async () => {
    const app = await mount(routes());
    await app.visit('/login');
    await app.signIn({ name: 'Grace', role: 'admin', active: true });
    expect(await app.visit('/admin')).toBe('Admin');

    expect(await app.signOut()).toBe('Login');
  });
});
