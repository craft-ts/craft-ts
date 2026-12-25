// @vitest-environment jsdom
import { CraftRouterOutlet } from '@craft-ts/component';
import { renderCraftComponent } from '@craft-ts/component/testing';
import {
  craftUse,
  provideCraftRouter,
  type CraftRouteExceptionType,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region setup
import {
  craftComponent,
  heading,
  loadCraftComponent,
} from '@craft-ts/component';
import {
  craftException,
  craftExceptionHandler,
  craftGen,
  CraftHttpClient,
  craftRoute,
  craftRoutes,
  craftService,
  query,
  state,
} from '@craft-ts/core';
// The Session service of the guards page: `yield* Session.user()` is the user or null.
import { Session } from '../guards/session';

const { Flags } = craftService(
  { name: 'Flags', providedIn: 'global' },
  function* () {
    yield* state('userPage', true);
  },
);

// A `canMatch` that refuses with an exception goes through a `craftGen`.
const userPageEnabled = craftGen(function* () {
  const enabled = yield* Flags.userPage();
  return enabled ? true : craftException({ _tag: 'FEATURE_OFF' });
});

const { Profile } = craftService(
  { name: 'Profile', providedIn: 'global' },
  function* () {
    yield* query('profileQuery', {
      params: () => true,
      loader: function* () {
        return yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/profile',
          success: response<{ name: string }>(),
          exceptions: [
            function* ({ status, code }) {
              if (!(yield* status(403))) return;
              if (!(yield* code('USER_DISABLED'))) return;
              return craftException({ _tag: 'USER_DISABLED' });
            },
          ],
        }));
      },
    });
  },
);

// Stand-ins for your pages.
const page = (title: string) => {
  const Page = craftComponent(title, () => heading(title));
  return loadCraftComponent(async () => Page);
};

// #endregion setup

// #region route
export const { userRoutes } = craftRoutes('user', [
  craftRoute('home', page('Home')),
  craftRoute('login', page('Login')),
  craftRoute(
    'user/:userId',
    {
      ...page('UserDetail'),
      canMatch: function* () {
        yield* userPageEnabled();
        return true;
      },
      canActivate: function* () {
        // Read with `yield*`: without it, a visitor who is not signed in gets in.
        const user = yield* Session.user();
        return user ? true : craftException({ _tag: 'NOT_AUTHENTICATED' });
      },
      // The route names the query it waits for; its USER_DISABLED joins the union below.
      holdUntil: function* () {
        return (yield* Profile()).profileQuery;
      },
    },
    {
      // `redirectTo({ to })` does the same for a route your app registers, with
      // `to` checked against it. `redirectUrl` lets this sample stand alone.
      FEATURE_OFF: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/home');
      }),
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({
        redirectUrl,
        phase,
      }) {
        return redirectUrl(
          phase === 'active' ? '/login?reason=session-expired' : '/login',
        );
      }),
      USER_DISABLED: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
      HttpError: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),
]);
// #endregion route

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('guide/routing/exception-handling.md, full route', () => {
  const mount = async () => {
    vi.stubGlobal('fetch', async () => Response.json({ name: 'Ada' }));
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(userRoutes.toRoutes()) as never,
    });
    const router = rendered.injector.run(() => ɵinjectCraftRouterRuntime());
    const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
    return {
      async visit(url: string) {
        await router?.navigateByUrl(url);
        await settle();
        return document.body.textContent;
      },
      async signIn() {
        rendered.injector.run(() =>
          craftUse(
            Session.user.signIn({ name: 'Ada', role: 'member', active: true }),
          ),
        );
        await settle();
      },
      async signOut() {
        rendered.injector.run(() => craftUse(Session.user.signOut()));
        await settle();
        return document.body.textContent;
      },
    };
  };

  it('sends a visitor who is not signed in to the login page', async () => {
    const app = await mount();

    expect(await app.visit('/user/1')).toBe('Login');
  });

  it('shows the page to a signed-in user, until they sign out', async () => {
    const app = await mount();
    await app.visit('/login');
    await app.signIn();

    expect(await app.visit('/user/1')).toBe('UserDetail');
    expect(await app.signOut()).toBe('Login');
  });
});

declare module '@craft-ts/core' {
  interface CraftGlobalExceptionRegistry {
    'user/:userId': {
      USER_DISABLED: CraftRouteExceptionType<
        typeof userRoutes,
        'user/:userId',
        'USER_DISABLED'
      >;
      HttpError: CraftRouteExceptionType<
        typeof userRoutes,
        'user/:userId',
        'HttpError'
      >;
    };
  }
}
