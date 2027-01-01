// @vitest-environment jsdom
import {
  craftRoutes,
  craftService,
  craftUntilSettled,
  provideCraftRouter,
  query,
} from '@craft-ts/core';
import { describe, expect, it, vi } from 'vitest';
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

  it('reports once a source that fails while the redirection reads it', async () => {
    const down = new Error('down');
    const { SsrRedirectDown } = craftService(
      { name: 'SsrRedirectDown', providedIn: 'global' },
      function* () {
        yield* query('failed', {
          params: () => 'k' as const,
          loader: async (): Promise<string> => {
            throw down;
          },
        });
      },
    );
    const { downRoutes } = craftRoutes('down', [
      {
        path: 'go',
        redirectTo: function* () {
          return yield* craftUntilSettled((yield* SsrRedirectDown()).failed);
        },
      },
    ] as never) as unknown as {
      downRoutes: { toRoutes(): Parameters<typeof provideCraftRouter>[0] };
    };
    const config = uncheckedAppConfig({
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(downRoutes.toRoutes()),
      ],
    });
    const logged = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    await expect(renderCraft({ config, url: '/go' })).rejects.toBe(down);

    expect(logged.mock.calls).toEqual([[down]]);
    logged.mockRestore();
  });
});
