// @vitest-environment jsdom
import { craftRoutes, provideCraftRouter } from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import {
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

const App = craftComponent('SsrRedirectApp', () => div([CraftRouterOutlet()]));
const Target = craftComponent('SsrRedirectTarget', () => p('page reached'));

/** A `redirectTo` function runs apart from the match: the server waits for it. */
describe('SSR route redirection', () => {
  it.each([
    ['an ordinary function', () => '/target'],
    [
      'an async function',
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return '/target';
      },
    ],
  ])('answers with the page %s leads to', async (_, redirectTo) => {
    const { redirectedRoutes } = craftRoutes('redirected', [
      { path: 'go', redirectTo },
      { path: 'target', component: Target },
    ] as never) as unknown as {
      redirectedRoutes: {
        toRoutes(): Parameters<typeof provideCraftRouter>[0];
      };
    };
    const config = uncheckedAppConfig({
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(redirectedRoutes.toRoutes()),
      ],
    });

    const { rootHtml } = await renderCraft({ config, url: '/go' });

    expect(rootHtml).toContain('page reached');
  });
});
