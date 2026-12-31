// @vitest-environment jsdom
import {
  CraftRouterOutlet,
  craftComponent,
  heading,
  loadCraftComponent,
} from '@craft-ts/component';
import { renderCraftComponent } from '@craft-ts/component/testing';
import {
  provideCraftRouter,
  type CraftRouteExceptionType,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region imports
import {
  craftException,
  craftExceptionHandler,
  CraftHttpClient,
  craftRoute,
  craftRoutes,
  craftUntilDefined,
  craftUntilSettled,
  query,
} from '@craft-ts/core';

type User = { active: boolean };
// #endregion imports

const page = (title: string) => {
  const Page = craftComponent(title, () => heading(title));
  return loadCraftComponent(async () => Page);
};

// #region http
export const { userRoutes } = craftRoutes('user', [
  craftRoute('inactive', page('Inactive')),
  craftRoute('password', page('Password')),
  craftRoute(
    'users/:userId',
    {
      ...page('User'),
      canActivate: function* (route: { params: Record<string, string> }) {
        const userId = route.params['userId'];

        // Await an HTTP call directly. Its declared `exceptions` flow into the
        // route's handleExceptions below.
        const user = yield* craftUntilSettled(
          CraftHttpClient.get(({ response }) => ({
            url: `/api/users/${userId}`,
            success: response<User>(),
            exceptions: [
              function* ({ status, code }) {
                if (!(yield* status(400))) return;
                if (!(yield* code('PASSWORD_REQUIRED'))) return;
                return craftException({
                  _tag: 'PASSWORD_REQUIRED',
                  scope: 'UsersFeature',
                });
              },
            ],
          })),
        );

        return user.active ? true : craftException({ _tag: 'INACTIVE_USER' });
      },
    },
    {
      // Both the guard's own exception AND the call's exception are required.
      INACTIVE_USER: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/inactive');
      }),
      PASSWORD_REQUIRED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/password');
      }),
    },
  ),
]);
// #endregion http

// #region resource
export const { memberRoutes } = craftRoutes('member', [
  craftRoute(
    'members/:userId',
    {
      ...page('Member'),
      canActivate: function* (route: { params: Record<string, string> }) {
        const userId = route.params['userId'];

        const memberQuery = yield* query('memberQuery', {
          params: () => userId,
          loader: function* ({ params }) {
            return yield* CraftHttpClient.get(({ response }) => ({
              url: `/api/users/${params}`,
              success: response<User>(),
            }));
          },
        });
        const member = yield* craftUntilSettled(memberQuery);

        return member.active ? true : craftException({ _tag: 'INACTIVE_USER' });
      },
    },
    {
      INACTIVE_USER: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/inactive');
      }),
      // A query routes every exception it exposes, network failures included.
      HttpError: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),
]);
// #endregion resource

// What the lint rule writes for the routes that call `globalError()`.
declare module '@craft-ts/core' {
  interface CraftGlobalExceptionRegistry {
    'members/:userId': {
      HttpError: CraftRouteExceptionType<
        typeof memberRoutes,
        'members/:userId',
        'HttpError'
      >;
    };
  }
}

// #region settled
import { craftService } from '@craft-ts/core';

const { Account } = craftService(
  { name: 'Account', providedIn: 'global' },
  function* () {
    yield* query('current', {
      params: () => 'me' as const,
      loader: async () => ({ active: true }),
    });
  },
);

export const { accountRoutes } = craftRoutes('account', [
  craftRoute(
    'account',
    {
      ...page('Account'),
      canActivate: function* () {
        const me = yield* Account.current.settledValue();
        return me.active ? true : craftException({ _tag: 'INACTIVE_USER' });
      },
    },
    {
      INACTIVE_USER: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/inactive');
      }),
    },
  ),
]);
// #endregion settled

// #region defined
// A bare signal keeps the snippet short; the reader of a `state` works too.
// oxlint-disable-next-line craft-ts/no-direct-craft-reactivity
import { craftSignal } from '@craft-ts/core';

type Session = { token: string };

// Set by whatever restores the session when the app starts.
const restoredSession = craftSignal<Session | undefined>(undefined);

export const { vaultRoutes } = craftRoutes('vault', [
  craftRoute(
    'vault',
    {
      ...page('Vault'),
      canActivate: function* () {
        const session = yield* craftUntilDefined(restoredSession);
        return session.token
          ? true
          : craftException({ _tag: 'NOT_AUTHENTICATED' });
      },
    },
    {
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/password');
      }),
    },
  ),
]);
// #endregion defined

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('guide/routing/guards.md, async guards', () => {
  const visit = async (url: string) => {
    vi.stubGlobal('fetch', async (input: unknown) =>
      String((input as Request).url ?? input).endsWith('/locked')
        ? Response.json({ code: 'PASSWORD_REQUIRED' }, { status: 400 })
        : Response.json({
            active: String((input as Request).url ?? input).endsWith('/ada'),
          }),
    );
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter([
        ...userRoutes.toRoutes(),
        ...memberRoutes.toRoutes(),
        ...vaultRoutes.toRoutes(),
        ...accountRoutes.toRoutes(),
      ]) as never,
    });
    const router = rendered.injector.run(() => ɵinjectCraftRouterRuntime());
    // Not awaited: a page can stay closed until the test restores the session.
    void router?.navigateByUrl(url);
    await new Promise((resolve) => setTimeout(resolve, 500));
    return document.body.textContent;
  };

  it.each([
    ['/users/ada', 'User'],
    ['/users/bob', 'Inactive'],
    ['/users/locked', 'Password'],
    ['/members/ada', 'Member'],
    ['/members/bob', 'Inactive'],
    ['/account', 'Account'],
  ])('%s shows %s', async (url, title) => {
    expect(await visit(url)).toBe(title);
  });

  it('keeps a page closed until the session is restored, and refuses an empty one', async () => {
    expect(await visit('/vault')).toBe('');

    restoredSession.set({ token: '' });
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(document.body.textContent).toBe('Password');
  });
});
