// @vitest-environment jsdom
import {
  CraftRouter,
  craftRoutes,
  provideCraftRouter,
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

type Visitor = 'ana' | 'bob';

const App = craftComponent('SsrLazyRoutesApp', () =>
  div([CraftRouterOutlet()]),
);
const AnaPage = craftComponent('SsrLazyRoutesAna', () => p('page of ana'));
const BobPage = craftComponent('SsrLazyRoutesBob', () => p('page of bob'));
const pages = { ana: AnaPage, bob: BobPage };

const { lazyFixedRoutes } = craftRoutes('lazyFixed', [
  { path: 'home', component: AnaPage },
]);
const { lazyNestedRoutes } = craftRoutes('lazyNested', [
  { path: 'area', loadChildren: async () => lazyFixedRoutes },
]);

/** The loads under way, in the order they started: the test ends each one. */
let loads: Array<(visitor: Visitor) => void> = [];
let started: Array<() => void> = [];

function load(): Promise<Visitor> {
  return new Promise<Visitor>((resolve) => {
    loads.push(resolve);
    for (const notify of started.splice(0)) notify();
  });
}

async function untilLoads(count: number): Promise<void> {
  while (loads.length < count) {
    await new Promise<void>((resolve) => started.push(resolve));
  }
}

const configFor = (routes: readonly CraftCompiledRoute[]) =>
  uncheckedAppConfig({
    providers: [provideCraftRootComponent(App), provideCraftRouter(routes)],
  });

/**
 * The routes are compiled once for the process. What `loadChildren` and
 * `loadComponent` give belongs to the request that asked, and the server
 * waits for it before it answers.
 */
describe('SSR lazy routes', () => {
  beforeEach(() => {
    loads = [];
    started = [];
  });

  it('waits for the children of a route, from the first request', async () => {
    const { lazyFirstRoutes } = craftRoutes('lazyFirst', [
      { path: '', loadChildren: async () => lazyFixedRoutes },
    ]);
    const config = configFor(lazyFirstRoutes.toRoutes());
    for (let request = 0; request < 2; request++) {
      const { rootHtml } = await renderCraft({ config, url: '/home' });
      expect(rootHtml).toContain('page of ana');
    }
  });

  it('waits for children that load children', async () => {
    const { lazyDeepRoutes } = craftRoutes('lazyDeep', [
      { path: '', loadChildren: async () => lazyNestedRoutes },
    ]);
    const { rootHtml } = await renderCraft({
      config: configFor(lazyDeepRoutes.toRoutes()),
      url: '/area/home',
    });
    expect(rootHtml).toContain('page of ana');
  });

  it('fails the request when the children cannot be loaded', async () => {
    const { lazyBrokenRoutes } = craftRoutes('lazyBroken', [
      {
        path: '',
        loadChildren: async (): Promise<never> => {
          throw new Error('no route list');
        },
      },
    ]);
    await expect(
      renderCraft({ config: configFor(lazyBrokenRoutes.toRoutes()), url: '/' }),
    ).rejects.toThrow();
  });

  it('answers with the page asked for when the load it replaced fails', async () => {
    const { lazyLeftRoutes } = craftRoutes('lazyLeft', [
      {
        path: 'gone',
        loadChildren: async (): Promise<never> => {
          await load();
          throw new Error('no route list');
        },
      },
      { path: 'home', component: AnaPage },
    ]);
    // Outside the outlet: nothing is matched while the first route loads.
    let redirect!: () => unknown;
    const Redirecting = craftComponent(
      'SsrLazyRoutesRedirecting',
      function* () {
        const router = yield* CraftRouter();
        redirect = () => router.navigateByUrl('/home', { replaceUrl: true });
        return div([CraftRouterOutlet()]);
      },
    );
    const request = renderCraft({
      config: uncheckedAppConfig({
        providers: [
          provideCraftRootComponent(Redirecting),
          provideCraftRouter(lazyLeftRoutes.toRoutes()),
        ],
      }),
      url: '/gone/away',
    });
    // Kept handled until the load has failed.
    request.catch(() => undefined);
    await untilLoads(1);
    await redirect();
    loads[0]!('ana');
    expect((await request).rootHtml).toContain('page of ana');
  });

  describe.each([
    [0, 1],
    [1, 0],
  ])('request %i ends its load first', (first, second) => {
    async function interleave(routes: readonly CraftCompiledRoute[]) {
      const config = configFor(routes);
      const requests = [
        renderCraft({ config, url: '/home' }),
        renderCraft({ config, url: '/home' }),
      ];
      await untilLoads(2);
      const visitors: Visitor[] = ['ana', 'bob'];
      loads[first]!(visitors[first]!);
      await requests[first];
      loads[second]!(visitors[second]!);
      const [ana, bob] = await Promise.all(requests);
      expect(ana!.rootHtml).toContain('page of ana');
      expect(ana!.rootHtml).not.toContain('bob');
      expect(bob!.rootHtml).toContain('page of bob');
      expect(bob!.rootHtml).not.toContain('ana');
    }

    it('keeps the children computed for each request', async () => {
      const { lazyVisitorRoutes } = craftRoutes('lazyVisitor', [
        {
          path: '',
          loadChildren: async () => {
            const visitor = await load();
            return craftRoutes('lazyVisitorPages', [
              { path: 'home', component: pages[visitor] },
            ]).lazyVisitorPagesRoutes;
          },
        },
      ]);
      await interleave(lazyVisitorRoutes.toRoutes());
    });
  });

  it.each(['a route', 'a route that was itself loaded'])(
    'asks for the component of %s again for each request',
    async (kind) => {
      const visitors: Visitor[] = ['ana', 'bob'];
      const { lazyChoiceRoutes } = craftRoutes('lazyChoice', [
        { path: 'home', loadComponent: async () => pages[visitors.shift()!] },
      ]);
      const { lazyChoiceParentRoutes } = craftRoutes('lazyChoiceParent', [
        { path: '', loadChildren: async () => lazyChoiceRoutes },
      ]);
      const config = configFor(
        kind === 'a route'
          ? lazyChoiceRoutes.toRoutes()
          : lazyChoiceParentRoutes.toRoutes(),
      );
      const ana = await renderCraft({ config, url: '/home' });
      const bob = await renderCraft({ config, url: '/home' });
      expect(ana.rootHtml).toContain('page of ana');
      expect(bob.rootHtml).toContain('page of bob');
    },
  );

  it('hydrates a page whose route is lazy without rebuilding its DOM', async () => {
    const { lazyHydratedRoutes } = craftRoutes('lazyHydrated', [
      { path: '', loadChildren: async () => lazyFixedRoutes },
    ]);
    const config = configFor(lazyHydratedRoutes.toRoutes());
    const { html } = await renderCraft({ config, url: '/home' });
    window.history.replaceState(null, '', '/home');
    document.body.innerHTML = html;
    const host = document.querySelector('craft-root')!;
    const serverPage = host.querySelector('p');
    expect(serverPage?.textContent).toBe('page of ana');

    const hydrated = hydrateCraft({ config, host });
    await new Promise((resolve) => setTimeout(resolve));
    expect(host.querySelectorAll('p')).toHaveLength(1);
    expect(host.querySelector('p')).toBe(serverPage);
    expect(hydrated.mismatches).toEqual([]);
    hydrated.destroy();
    window.history.replaceState(null, '', '/');
  });
});
