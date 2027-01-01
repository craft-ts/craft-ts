// @vitest-environment jsdom
import {
  craftAwait,
  CraftCompiledRoutes,
  craftComputed,
  craftException,
  craftExceptionHandler,
  CraftMatch,
  craftMethod,
  craftRoute,
  craftRoutes,
  CraftRouter,
  craftService,
  craftUntilSettled,
  craftUse,
  matchCraftRoutes,
  parseUrl,
  provideCraftRouter,
  query,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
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
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

interface Page {
  path: string;
  blocks?: string[];
  redirectTo?: string;
}

const PAGES: Page[] = [
  { path: 'cart', blocks: ['layout', 'cart'] },
  { path: 'shops/new', blocks: ['layout', 'new'] },
  { path: 'shops/:slug', blocks: ['layout', 'shop'] },
  { path: 'old', redirectTo: '/:locale/shops/new' },
  { path: '', blocks: ['layout', 'home'] },
];

/** The requests under way, in order: the test answers each one. */
let answers: Array<(pages: Page[] | null) => void> = [];
let signedIn = false;
let built = 0;

/** Reads the pages, and adds the language the address lacks. */
const { RuntimeBoot } = craftService(
  { name: 'RuntimeBoot', providedIn: 'global' },
  function* () {
    yield* query('runtimePages', {
      params: () => 'boot' as const,
      loader: function* () {
        const pages = yield* craftAwait(
          new Promise<Page[] | null>((resolve) => answers.push(resolve)),
        );
        if (!pages) return craftException({ _tag: 'UNKNOWN_DOMAIN' });
        const router = yield* CraftRouter();
        if (!router.url.startsWith('/fr')) {
          // Not awaited: the page it reaches waits for these very routes.
          void router.navigateByUrl(`/fr${router.url}`, { replaceUrl: true });
        }
        return pages;
      },
    });
  },
);

/** A query the test can end while nothing else asks for it. */
const { RuntimeGate } = craftService(
  { name: 'RuntimeGate', providedIn: 'global' },
  function* () {
    yield* query('runtimeGate', {
      params: () => 'gate' as const,
      loader: function* () {
        const pages = yield* craftAwait(
          new Promise<Page[] | null>((resolve) => answers.push(resolve)),
        );
        return pages ?? craftException({ _tag: 'UNKNOWN_DOMAIN' });
      },
    });
  },
);

const { RuntimePage, provideRuntimePage } = craftService(
  { name: 'RuntimePage', providedIn: 'toProvide' },
  function* () {
    const match = yield* CraftMatch();
    const compiled = yield* CraftCompiledRoutes();
    yield* craftMethod('blocksAt', (url: string) => {
      const target = matchCraftRoutes(compiled, parseUrl(url));
      return target?.data['blocks'] as string[] | undefined;
    });
    yield* craftComputed('blocks', () => {
      const blocks = match()?.data['blocks'] as string[] | undefined;
      return blocks?.join('>') ?? 'no block';
    });
  },
);

const App = craftComponent('RuntimeRoutesApp', () =>
  div([CraftRouterOutlet()]),
);
const PageView = craftComponent('RuntimeRoutesPage', () => {
  built += 1;
  return p([RuntimePage.blocks]);
});
const NotFound = craftComponent('RuntimeRoutesNotFound', () => p('not found'));

/** Outside the outlet: nothing is matched while the first route loads. */
let redirect: () => unknown;
const RedirectingApp = craftComponent('RuntimeRoutesRedirecting', function* () {
  const router = yield* CraftRouter();
  redirect = () => router.navigateByUrl('/home', { replaceUrl: true });
  return div([CraftRouterOutlet()]);
});

function pageRoutes(pages: Page[]) {
  const { runtimePageRoutes } = craftRoutes(
    'runtimePage',
    pages.map(({ path, blocks, redirectTo }) =>
      redirectTo
        ? craftRoute(path, { redirectTo })
        : craftRoute(path, { data: { blocks } }),
    ),
  );
  return craftRoutes('runtimeMarketplace', [
    craftRoute(
      'cart',
      {
        component: PageView,
        data: { blocks: pages.find(({ path }) => path === 'cart')?.blocks },
        canActivate: function* () {
          return signedIn || craftException({ _tag: 'ACCOUNT_REQUIRED' });
        },
      },
      {
        ACCOUNT_REQUIRED: craftExceptionHandler(function* ({ redirectUrl }) {
          return redirectUrl('/fr');
        }),
      },
    ),
    craftRoute('', {
      component: PageView,
      children: runtimePageRoutes.toRoutes(),
    }),
  ]).runtimeMarketplaceRoutes.toRoutes();
}

const { runtimeAppRoutes } = craftRoutes('runtimeApp', [
  {
    path: ':locale',
    loadChildren: function* () {
      const { runtimePages } = yield* RuntimeBoot();
      return pageRoutes(yield* craftUntilSettled(runtimePages));
    },
  },
  { path: '**', component: NotFound },
]);

const tick = () => new Promise<void>((resolve) => setTimeout(resolve));

async function untilAnswers(count: number): Promise<void> {
  while (answers.length < count) await tick();
}

async function open(
  url: string,
  routes: readonly CraftCompiledRoute[] = runtimeAppRoutes.toRoutes(),
) {
  window.history.replaceState(null, '', url);
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [provideCraftRouter(routes), provideRuntimePage()] as never,
  });
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const text = async () => {
    // A guard that redirects starts a second navigation.
    for (let turn = 0; turn < 3; turn += 1) await tick();
    await rendered.flush();
    return rendered.element.textContent;
  };
  return {
    router,
    text,
    go: async (next: string) => {
      await router.navigateByUrl(next);
      return text();
    },
    blocksAt: (next: string) =>
      runInCraftContext(rendered.injector, () =>
        craftUse(RuntimePage()).blocksAt(next),
      ),
    destroy: () => rendered.destroy(),
  };
}

/** `loadChildren` as a generator: the routes come from a query of the app. */
describe('routes known only at run time', () => {
  beforeEach(() => {
    answers = [];
    signedIn = false;
    built = 0;
  });

  it('waits for the query, then matches the routes it gave', async () => {
    const page = await open('/fr/shops/12');
    expect(await page.text()).toBe('');
    answers[0]!(PAGES);
    expect(await page.text()).toBe('layout>shop');

    expect(await page.go('/fr/shops/new')).toBe('layout>new');
    expect(await page.go('/fr')).toBe('layout>home');
    // One component shows these pages: the layout stays in place.
    expect(built).toBe(1);

    expect(await page.go('/fr/old')).toBe('layout>new');
    expect(page.router.url).toBe('/fr/shops/new');
    expect(await page.go('/fr/unknown')).toBe('not found');
    // The page of another address is read without going there.
    expect(page.blocksAt('/fr/shops/7')).toEqual(['layout', 'shop']);
    expect(page.router.url).toBe('/fr/unknown');
    expect(answers).toHaveLength(1);
    page.destroy();
  });

  it('runs the guard of a route built at run time', async () => {
    const page = await open('/fr/cart');
    await untilAnswers(1);
    answers[0]!(PAGES);
    expect(await page.text()).toBe('layout>home');
    signedIn = true;
    expect(await page.go('/fr/cart')).toBe('layout>cart');
    page.destroy();
  });

  it('runs the guard of a route that only has data', async () => {
    const { runtimeLockedRoutes } = craftRoutes('runtimeLocked', [
      {
        path: ':locale',
        loadChildren: function* () {
          const { runtimePages } = yield* RuntimeBoot();
          const pages = yield* craftUntilSettled(runtimePages);
          return craftRoutes('runtimeLockedPages', [
            craftRoute('', {
              component: PageView,
              data: { blocks: ['layout'] },
              children: craftRoutes(
                'runtimeLockedPage',
                pages.map(({ path, blocks }) =>
                  craftRoute(
                    path,
                    {
                      data: { blocks },
                      canActivate: function* () {
                        return (
                          path !== 'cart' ||
                          signedIn ||
                          craftException({ _tag: 'ACCOUNT_REQUIRED' })
                        );
                      },
                    },
                    {
                      ACCOUNT_REQUIRED: craftExceptionHandler(function* ({
                        redirectUrl,
                      }) {
                        return redirectUrl('/fr');
                      }),
                    },
                  ),
                ),
              ).runtimeLockedPageRoutes.toRoutes(),
            }),
          ]).runtimeLockedPagesRoutes.toRoutes();
        },
      },
    ]);
    const page = await open('/fr/cart', runtimeLockedRoutes.toRoutes());
    await untilAnswers(1);
    answers[0]!(PAGES.filter(({ blocks }) => blocks));
    expect(await page.text()).toBe('layout>home');
    signedIn = true;
    expect(await page.go('/fr/cart')).toBe('layout>cart');
    page.destroy();
  });

  it('lets the query navigate before it gives the routes', async () => {
    const page = await open('/shops/12?from=qr');
    await untilAnswers(1);
    answers[0]!(PAGES);
    expect(await page.text()).toBe('layout>shop');
    expect(page.router.url).toBe('/fr/shops/12?from=qr');
    page.destroy();
  });

  it('asks again at the next navigation when the routes could not be built', async () => {
    let attempts = 0;
    const { runtimeRetryRoutes } = craftRoutes('runtimeRetry', [
      {
        path: ':locale',
        loadChildren: function* () {
          attempts += 1;
          if (attempts === 1) throw new Error('offline');
          return pageRoutes(PAGES);
        },
      },
    ]);
    const page = await open('/fr', runtimeRetryRoutes.toRoutes());
    expect(await page.text()).toBe('');
    expect(await page.go('/fr/shops/12')).toBe('layout>shop');
    expect(attempts).toBe(2);
    page.destroy();
  });

  describe('on a server', () => {
    const config = {
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(runtimeAppRoutes.toRoutes()),
        provideRuntimePage(),
      ] as const,
    };
    const render = (url: string) =>
      renderCraft({ config, url, timeoutMs: 1_000 });

    it('gives each request the routes of its own query', async () => {
      const ana = render('/fr/shops/12');
      const bob = render('/fr/shops/12');
      await untilAnswers(2);
      answers[1]!([{ path: 'shops/:slug', blocks: ['bob'] }]);
      expect((await bob).rootHtml).toContain('bob');
      answers[0]!([{ path: 'shops/:slug', blocks: ['ana'] }]);
      const { rootHtml } = await ana;
      expect(rootHtml).toContain('ana');
      expect(rootHtml).not.toContain('bob');
    });

    it('hydrates without rebuilding the page', async () => {
      const rendering = render('/fr/shops/12');
      await untilAnswers(1);
      answers[0]!(PAGES);
      const { html } = await rendering;
      window.history.replaceState(null, '', '/fr/shops/12');
      document.body.innerHTML = html;
      const host = document.querySelector('craft-root')!;
      const serverPage = host.querySelector('p');
      expect(serverPage?.textContent).toBe('layout>shop');

      const hydrated = hydrateCraft({ config, host });
      await untilAnswers(2);
      answers[1]!(PAGES);
      await tick();
      expect(host.querySelector('p')).toBe(serverPage);
      expect(hydrated.mismatches).toEqual([]);
      hydrated.destroy();
      window.history.replaceState(null, '', '/');
    });

    it.each([
      ['the generator throws', PAGES],
      ['its query fails', null],
    ])(
      'answers with the page asked for when a replaced load fails: %s',
      async (_, answer) => {
        const { runtimeLeftRoutes } = craftRoutes('runtimeLeft', [
          {
            path: 'gone',
            loadChildren: function* () {
              const { runtimeGate } = yield* RuntimeGate();
              yield* craftUntilSettled(runtimeGate);
              throw new Error('no route list');
            },
          },
          { path: 'home', component: NotFound },
        ]);
        const request = renderCraft({
          config: uncheckedAppConfig({
            providers: [
              provideCraftRootComponent(RedirectingApp),
              provideCraftRouter(runtimeLeftRoutes.toRoutes()),
            ],
          }),
          url: '/gone/away',
          timeoutMs: 1_000,
        });
        // Kept handled until the load has failed.
        request.catch(() => undefined);
        await untilAnswers(1);
        await redirect();
        answers[0]!(answer);
        expect((await request).rootHtml).toContain('not found');
      },
    );

    it('rejects with the exception of the query', async () => {
      const rendering = render('/fr');
      await untilAnswers(1);
      answers[0]!(null);
      await expect(rendering).rejects.toMatchObject({ _tag: 'UNKNOWN_DOMAIN' });
    });
  });
});
