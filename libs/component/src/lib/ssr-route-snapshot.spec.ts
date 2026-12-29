// @vitest-environment jsdom
import {
  craftRoutes,
  provideCraftRouter,
  state,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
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

/** Drawn once per creation: only a transfer gives the browser the same one. */
let draws = 0;

const App = craftComponent('SsrRouteSnapshotApp', () =>
  div([CraftRouterOutlet()]),
);
const Page = craftComponent('SsrRouteSnapshotPage', function* () {
  const draw = yield* state('draw', ++draws);
  return p(draw);
});

const { snapParamRoutes } = craftRoutes('snapParam', [
  { path: 'profile/:id', component: Page },
]);
const { snapOptionalRoutes } = craftRoutes('snapOptional', [
  { path: 'tab/:id?', component: Page },
]);
const { snapAnyRoutes } = craftRoutes('snapAny', [
  { path: '**', component: Page },
]);

/**
 * The address of a primitive holds the path of its route. A path with `/`, `?`
 * or `*` is as valid as any other.
 */
describe('SSR snapshot of a page under a route', () => {
  it.each<[string, string, readonly CraftCompiledRoute[]]>([
    ['profile/:id', '/profile/1', snapParamRoutes.toRoutes()],
    ['tab/:id?', '/tab', snapOptionalRoutes.toRoutes()],
    ['**', '/unknown', snapAnyRoutes.toRoutes()],
  ])('transfers the state of %s', async (path, url, routes) => {
    const config = uncheckedAppConfig({
      providers: [provideCraftRootComponent(App), provideCraftRouter(routes)],
    });
    const { html } = await renderCraft({
      config,
      url,
      securityPolicy: {
        transfer: {
          mode: 'allowlist',
          allow: [
            `component:SsrRouteSnapshotApp / component:CraftRouterOutlet / service:craftRouterOutletState / route:${path} / component:SsrRouteSnapshotPage / state:draw`,
          ],
        },
      },
    });
    const drawn = String(draws);
    window.history.replaceState(null, '', url);
    document.body.innerHTML = html;
    const host = document.querySelector('craft-root')!;
    expect(host.querySelector('p')?.textContent).toBe(drawn);

    const hydrated = hydrateCraft({ config, host });
    await new Promise((resolve) => setTimeout(resolve));
    expect(host.querySelector('p')?.textContent).toBe(drawn);
    expect(hydrated.mismatches).toEqual([]);
    hydrated.destroy();
    window.history.replaceState(null, '', '/');
  });
});
