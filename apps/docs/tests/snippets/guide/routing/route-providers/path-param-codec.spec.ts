// @vitest-environment jsdom
import {
  CraftRouterOutlet,
  craftComponent,
  heading,
  loadCraftComponent,
} from '@craft-ts/component';
import { renderCraftComponent } from '@craft-ts/component/testing';
import { provideCraftRouter } from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region codec
import {
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  pathParams,
  type AnyCraftException,
} from '@craft-ts/core';

const userIdPathParam = pathParams('userId', {
  codec: {
    decode: (raw: string): number | AnyCraftException => {
      const id = Number(raw);
      return Number.isSafeInteger(id) && id > 0
        ? id
        : craftException({ _tag: 'INVALID_USER_ID', scope: 'parse' }, { raw });
    },
    encode: (id: number) => String(id),
  },
});

export const { usersRoutes } = craftRoutes('users', [
  craftRoute('not-found', {
    ...loadCraftComponent(async () =>
      craftComponent('NotFound', () => heading('Not found')),
    ),
  }),
  craftRoute(
    'users/:userId',
    {
      ...loadCraftComponent(async () =>
        craftComponent('UserPage', () => heading('User')),
      ),
      pathParams: { userId: userIdPathParam },
    },
    {
      // `/users/abc` never renders the page: it is sent to the not-found page.
      INVALID_USER_ID: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/not-found');
      }),
    },
  ),
]);
// #endregion codec

afterEach(() => document.body.replaceChildren());

describe('guide/routing/route-providers.md #codec', () => {
  it('sends an id the codec rejects to the not-found page, and renders the page for one it accepts', async () => {
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(usersRoutes.toRoutes()) as never,
    });
    const router = rendered.injector.run(() => ɵinjectCraftRouterRuntime());
    const visit = async (url: string) => {
      await router?.navigateByUrl(url);
      await new Promise((resolve) => setTimeout(resolve, 300));
      return document.body.textContent;
    };

    expect(await visit('/users/abc')).toBe('Not found');
    expect(await visit('/users/3')).toBe('User');
  });
});
