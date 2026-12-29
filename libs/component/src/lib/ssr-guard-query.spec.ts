// @vitest-environment jsdom
import {
  craftRoute,
  craftRoutes,
  craftService,
  craftUntilSettled,
  provideCraftRouter,
  query,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  craftComponent,
  CraftRouterOutlet,
  div,
  hydrateCraft,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

let calls: string[] = [];

const { SsrGuardStore } = craftService(
  { name: 'SsrGuardStore', providedIn: 'global' },
  function* () {
    yield* query('ssrGuardOrders', {
      params: () => 'all' as const,
      loader: async () => {
        calls.push('orders');
        return { count: 3 };
      },
    });
    yield* query('ssrGuardUnused', {
      params: () => 'all' as const,
      loader: async () => {
        calls.push('unused');
        return { count: 0 };
      },
    });
  },
);

const App = craftComponent('SsrGuardApp', () => div([CraftRouterOutlet()]));
const Home = craftComponent('SsrGuardHome', () => p('home page'));

const configFor = (routes: readonly CraftCompiledRoute[]) =>
  uncheckedAppConfig({
    providers: [provideCraftRootComponent(App), provideCraftRouter(routes)],
  });

const { ssrHoldRoutes } = craftRoutes('ssrHold', [
  craftRoute('home', {
    component: Home,
    holdUntil: function* () {
      return (yield* SsrGuardStore()).ssrGuardOrders;
    },
  }),
]);

/**
 * A server render starts a query only when something needs it. A route that
 * waits for a query needs it, just as a boundary does.
 */
describe('SSR of a route that waits for a query', () => {
  beforeEach(() => {
    calls = [];
  });

  const render = (routes: readonly CraftCompiledRoute[]) =>
    renderCraft({ config: configFor(routes), url: '/home', timeoutMs: 1_000 });

  it('starts the query named by holdUntil, and no other', async () => {
    const { rootHtml } = await render(ssrHoldRoutes.toRoutes());
    expect(rootHtml).toContain('home page');
    expect(calls).toEqual(['orders']);
  });

  it('starts the query a guard waits for', async () => {
    const { ssrSettledRoutes } = craftRoutes('ssrSettled', [
      craftRoute('home', {
        component: Home,
        canActivate: function* () {
          const orders = yield* craftUntilSettled(
            (yield* SsrGuardStore()).ssrGuardOrders,
          );
          return orders.count === 3;
        },
      }),
    ]);
    const { rootHtml } = await render(ssrSettledRoutes.toRoutes());
    expect(rootHtml).toContain('home page');
    expect(calls).toEqual(['orders']);
  });

  it('starts the query a guard creates', async () => {
    const { ssrInlineRoutes } = craftRoutes('ssrInline', [
      craftRoute('home', {
        component: Home,
        canActivate: function* () {
          const user = yield* query('ssrGuardUser', {
            params: () => 'me' as const,
            loader: async () => ({ name: 'ana' }),
          });
          return (yield* craftUntilSettled(user)).name === 'ana';
        },
      }),
    ]);
    const { rootHtml } = await render(ssrInlineRoutes.toRoutes());
    expect(rootHtml).toContain('home page');
  });

  it('hydrates with the transferred value, without a second request', async () => {
    const config = configFor(ssrHoldRoutes.toRoutes());
    const securityPolicy = {
      transfer: {
        mode: 'allowlist' as const,
        allow: [
          'service:SsrGuardStore / query:ssrGuardOrders / query:ssrGuardOrders',
        ],
      },
    };
    const { html } = await renderCraft({
      config,
      url: '/home',
      timeoutMs: 1_000,
      securityPolicy,
    });
    expect(calls).toEqual(['orders']);
    calls = [];
    window.history.replaceState(null, '', '/home');
    document.body.innerHTML = html;
    const host = document.querySelector('craft-root')!;
    const serverPage = host.querySelector('p');
    expect(serverPage?.textContent).toBe('home page');

    const hydrated = hydrateCraft({ config, host });
    await new Promise((resolve) => setTimeout(resolve));
    expect(host.querySelector('p')).toBe(serverPage);
    expect(hydrated.mismatches).toEqual([]);
    expect(calls).not.toContain('orders');
    hydrated.destroy();
    window.history.replaceState(null, '', '/');
  });
});
