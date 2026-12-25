// @vitest-environment jsdom
import { CraftRouterOutlet } from '@craft-ts/component';
import { renderCraftComponent } from '@craft-ts/component/testing';
import { craftUse, provideCraftRouter } from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region provided-user
import {
  craftComponent,
  heading,
  loadCraftComponent,
} from '@craft-ts/component';
import {
  abstract,
  craftRoute,
  craftRoutes,
  craftService,
} from '@craft-ts/core';
// The Session service of the guards page: `yield* Session.user()` is the user or null.
import { Session, type User } from '../guards/session';

// 1. An abstract contract, implemented per route.
const { CurrentUser, provideCurrentUser } = craftService(
  { name: 'CurrentUser', providedIn: 'abstract' },
  abstract<User>(),
);

// 2. The routed page reads the contract.
const UserPage = craftComponent('UserPage', () =>
  heading([
    'Hello ',
    function* () {
      return (yield* CurrentUser()).name;
    },
  ]),
);

export const { demoRoutes } = craftRoutes('demo', [
  craftRoute('query/:userId', {
    ...loadCraftComponent(async () => UserPage),
    canActivate: function* () {
      // Read with `yield*`: a visitor who is not signed in must be refused.
      const user = yield* Session.user();
      return user ? user : false; // the user becomes the route's guarded data
    },
  }).withProviders(({ GuardedData }) => [
    provideCurrentUser(function* () {
      return (yield* GuardedData())(); // Signal<User> → User
    }),
  ]),
]);
// #endregion provided-user

afterEach(() => document.body.replaceChildren());

describe('guide/routing/route-providers.md #provided-user', () => {
  it('refuses a visitor who is not signed in, and provides the signed-in user to the page', async () => {
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(demoRoutes.toRoutes()) as never,
    });
    const router = rendered.injector.run(() => ɵinjectCraftRouterRuntime());
    const visit = async (url: string) => {
      await router?.navigateByUrl(url);
      await new Promise((resolve) => setTimeout(resolve, 300));
      return document.body.textContent;
    };

    expect(await visit('/query/1')).toBe('');

    rendered.injector.run(() =>
      craftUse(
        Session.user.signIn({ name: 'Ada', role: 'member', active: true }),
      ),
    );

    expect(await visit('/query/2')).toBe('Hello Ada');
  });
});
