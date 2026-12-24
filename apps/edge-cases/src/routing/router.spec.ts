/**
 * Routage : paramètres et search typés, guards, redirections, pending UI,
 * loaders parallèles. Sources : TanStack/router examples/react/{kitchen-sink,
 * authenticated-routes,deferred-data,navigation-blocking,scroll-restoration,
 * search-validator-adapters} et packages/router-core/tests.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CraftRouterOutlet,
  craftComponent,
  loadCraftComponent,
  a,
  button,
  deferNode,
  div,
  ifNode,
  input,
  p,
  type Input,
} from '@craft-ts/component';
import {
  CraftRouterLink,
  CraftRouter,
  craftExpose,
  craftGen,
  craftRouteTarget,
  craftSleep,
  shouldHandleCraftRouterLinkClick,
  craftExceptionHandler,
  craftException,
  craftRoute,
  craftRoutes,
  craftService,
  craftSignal,
  query,
  queryParams,
  withProviders,
  withScrollRestoration,
} from '@craft-ts/core';
import { mountRouter, page, lazy, settleRouter } from '../support/router';

// Une query déjà réglée : le hold sous test n'a besoin que de quelque chose à nommer.
const { EdgeReady } = craftService(
  { name: 'EdgeReady', providedIn: 'global' },
  function* () {
    yield* query('edgeReady', {
      params: () => true,
      loader: async () => 'ready',
    });
  },
);

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('[ROUTE] paramètres de chemin et de recherche', () => {
  it('[ROUTE-01] un changement de paramètre seul garde le composant vivant et met à jour son input — TanStack router-core « same route, new params » / craft router-outlet.spec « keeps the live component when only a path param changes »', async () => {
    let instances = 0;
    const User = craftComponent(
      'User',
      function* (props: { userId: Input<string> }) {
        instances += 1;
        return p({ 'data-page': 'user' }, function* () {
          return `user ${yield* props.userId()}`;
        });
      },
    );
    const r = await mountRouter(
      [{ path: 'users/:userId', component: User as never }],
      '/users/1',
    );
    await r.go('/users/1');
    expect(r.text()).toBe('user 1');
    const node = r.rendered.element.querySelector('[data-page=user]');
    await r.go('/users/2');
    expect(r.rendered.element.querySelector('[data-page=user]')).toBe(node);
    expect(r.text()).toBe('user 2');
    expect(instances).toBe(1);
    r.rendered.destroy();
  });

  it('[ROUTE-02] navigation vers une route inconnue retombe sur `**` — TanStack « notFoundComponent »', async () => {
    const r = await mountRouter(
      [
        { path: 'home', component: page('Home') as never },
        { path: '**', component: page('NotFound') as never },
      ],
      '/home',
    );
    await r.go('/nowhere/at/all');
    expect(r.text()).toBe('NotFound');
    r.rendered.destroy();
  });

  it('[ROUTE-03] search typé : décodage via codec, repli sur la valeur par défaut si invalide — TanStack search-validator-adapters « zod validateSearch fallback »', async () => {
    const { PageService, providePageService } = craftService(
      { name: 'pageService', providedIn: 'toProvide' },
      function* () {
        const pagination = yield* queryParams('pagination', {
          state: {
            page: {
              fallbackValue: 1,
              codec: {
                decode: (value: string) => {
                  const n = Number.parseInt(value, 10);
                  if (Number.isNaN(n)) throw new Error('not a number');
                  return n;
                },
                encode: (value: number) => String(value),
              },
            },
          },
        });
        yield* craftExpose('page', pagination.page);
      },
    );
    const List = craftComponent('SearchList', function* () {
      const { page } = yield* PageService();
      return p({ 'data-page': 'list' }, function* () {
        return `page=${yield* page()}`;
      });
    }).pipe(withProviders(() => [providePageService()]));
    const r = await mountRouter(
      [{ path: 'list', component: List as never }],
      '/list?page=3',
    );
    await r.go('/list?page=3');
    expect(r.text()).toBe('page=3');
    await r.go('/list?page=abc');
    expect(r.text()).toBe('page=1');
    r.rendered.destroy();
  });

  it('[ROUTE-06] conserver / retirer des paramètres de recherche sur les liens — TanStack search-middleware « retainSearchParams / stripSearchParams »', async () => {
    const Items = craftComponent('EdgeSearchItems', () =>
      div([
        a({ 'data-link': 'items' }, 'items').pipe(
          CraftRouterLink({
            to: 'items',
            queryParams: { page: '1', q: 'a' },
          } as never),
        ),
        a({ 'data-link': 'plain' }, 'plain').pipe(
          CraftRouterLink({ to: 'plain', queryParams: { q: 'a' } } as never),
        ),
      ]),
    );
    const { edgeSearchRoutes } = craftRoutes('edgeSearch', [
      craftRoute('plain', { ...lazy('SearchPlain') }),
      craftRoute('items', {
        ...loadCraftComponent(async () => Items),
        retainSearchParams: ['theme'],
        stripSearchParams: { page: 1 },
      } as never),
    ]);
    const r = await mountRouter(
      edgeSearchRoutes.toRoutes(),
      '/items?theme=dark&debug=1',
    );
    await r.go('/items?theme=dark&debug=1');
    const href = (name: string) =>
      r.rendered.element
        .querySelector(`[data-link=${name}]`)!
        .getAttribute('href');
    // la route `items` reprend `theme` de l'URL courante et retire `page` quand il vaut son défaut…
    expect(href('items')).toBe('/items?q=a&theme=dark');
    // … une route sans middleware ne touche à rien.
    expect(href('plain')).toBe('/plain?q=a');
    r.rendered.destroy();
  });
});

describe('[GUARD] guards, redirections, routes authentifiées', () => {
  const buildApp = () => {
    const loggedIn = craftSignal(false);
    const { edgeGuardRoutes: appRoutes } = craftRoutes('edgeGuard', [
      craftRoute('login', { ...lazy('Login') }),
      craftRoute('public', { ...lazy('Public') }),
      craftRoute(
        'secret',
        {
          ...lazy('Secret'),
          canActivate: function* () {
            return loggedIn()
              ? true
              : craftException({ _tag: 'NOT_AUTHENTICATED' });
          },
        },
        {
          NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectUrl }) {
            return redirectUrl('/login');
          }),
        },
      ),
    ]);
    return { loggedIn, routes: appRoutes.toRoutes() };
  };

  it('[GUARD-01] route authentifiée : sans session, canActivate redirige vers /login et ne rend jamais la page — TanStack authenticated-routes « beforeLoad redirect »', async () => {
    const { routes } = buildApp();
    const r = await mountRouter(routes, '/public');
    await r.go('/public');
    await r.go('/secret');
    expect(r.text()).toBe('Login');
    expect(r.location()).toBe('/login');
    r.rendered.destroy();
  });

  it('[GUARD-02] route authentifiée : avec session, la page s’affiche — TanStack authenticated-routes « logged in »', async () => {
    const { routes, loggedIn } = buildApp();
    loggedIn.set(true);
    const r = await mountRouter(routes, '/public');
    await r.go('/public');
    await r.go('/secret');
    expect(r.text()).toBe('Secret');
    r.rendered.destroy();
  });
});

describe('[NAV] navigation : historique, redirections, liens, navigations concurrentes', () => {
  it('[NAV-01] redirectTo remplace l’entrée d’historique (pas d’entrée fantôme pour Back) — TanStack router-core « redirect replaces »', async () => {
    const r = await mountRouter(
      [
        { path: '', redirectTo: 'home', pathMatch: 'full' },
        { path: 'home', component: page('Home') as never },
      ],
      '/',
    );
    const before = window.history.length;
    await r.go('/');
    expect(r.text()).toBe('Home');
    expect(r.location()).toBe('/home');
    // Une seule entrée pour la navigation : la redirection remplace, elle n’empile pas.
    expect(window.history.length - before).toBeLessThanOrEqual(1);
    r.rendered.destroy();
  });

  it('[NAV-02] Back/Forward navigateur : popstate réaffiche la page précédente — TanStack « history back/forward »', async () => {
    const r = await mountRouter(
      [
        { path: 'a', component: page('A') as never },
        { path: 'b', component: page('B') as never },
      ],
      '/a',
    );
    await r.go('/a');
    await r.go('/b');
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await r.rendered.flush();
    expect(r.location()).toBe('/a');
    expect(r.text()).toBe('A');
    r.rendered.destroy();
  });

  it('[NAV-03] clic modifié (ctrl/meta/shift/alt, bouton milieu, target=_blank) non intercepté par le lien — TanStack Link « modified click »', () => {
    const anchor = document.createElement('a');
    const click = (init: MouseEventInit) =>
      shouldHandleCraftRouterLinkClick(
        new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          button: 0,
          ...init,
        }),
        anchor,
      );
    expect(click({})).toBe(true);
    expect(click({ ctrlKey: true })).toBe(false);
    expect(click({ metaKey: true })).toBe(false);
    expect(click({ shiftKey: true })).toBe(false);
    expect(click({ altKey: true })).toBe(false);
    expect(click({ button: 1 })).toBe(false);
    anchor.target = '_blank';
    expect(click({})).toBe(false);
  });

  it('[NAV-04] navigations concurrentes : la réponse tardive de l’ancienne navigation est ignorée — TanStack router-core « latest navigation wins » / craft router-outlet-cancel.spec', async () => {
    vi.useFakeTimers();
    const slow = craftGen(function* () {
      yield* craftSleep(500);
      return true;
    });
    const { edgeRaceRoutes } = craftRoutes('edgeRace', [
      craftRoute('slow', {
        ...lazy('Slow'),
        canActivate: function* () {
          return yield* slow();
        },
      }),
      craftRoute('fast', { ...lazy('Fast') }),
    ]);
    const r = await mountRouter(edgeRaceRoutes.toRoutes(), '/fast');
    const first = r.router.navigateByUrl('/slow');
    await vi.advanceTimersByTimeAsync(50);
    await r.router.navigateByUrl('/fast');
    await vi.advanceTimersByTimeAsync(1000);
    await first;
    await r.rendered.flush();
    expect(r.text()).toBe('Fast');
    expect(r.location()).toBe('/fast');
    r.rendered.destroy();
  });
});

const parentShell = craftComponent('EdgeParentShell', () =>
  div([p('ParentPage'), CraftRouterOutlet({})]),
);

describe('[LOAD] loaders, pending UI, données différées', () => {
  const holdFor = (ms: number) =>
    function* () {
      yield* craftSleep(ms);
      return (yield* EdgeReady()).edgeReady;
    };

  it('[LOAD-01] pending UI : la page quittée reste (stay), puis le pending apparaît, puis la cible — TanStack pendingMs/pendingMinMs « pending component »', async () => {
    vi.useFakeTimers();
    const { edgePendingRoutes } = craftRoutes('edgePending', [
      craftRoute('home', { ...lazy('Home') }),
      craftRoute('slow', {
        ...lazy('Target'),
        pendingComponent: craftRouteTarget(page('Pending') as never),
        stayMs: 100,
        blankMs: 100,
        holdUntil: holdFor(1000),
      }),
    ]);
    const r = await mountRouter(edgePendingRoutes.toRoutes(), '/home');
    await r.rendered.flush();
    const nav = r.router.navigateByUrl('/slow');
    await vi.advanceTimersByTimeAsync(50);
    expect(r.text()).toBe('Home');
    await vi.advanceTimersByTimeAsync(400);
    await r.rendered.flush();
    expect(r.text()).toBe('Pending');
    await vi.advanceTimersByTimeAsync(1500);
    await nav;
    await r.rendered.flush();
    expect(r.text()).toBe('Target');
    r.rendered.destroy();
  });

  it('[LOAD-02] navigation rapide (sous stayMs) : jamais de pending ni de page blanche — TanStack « pendingMs avoids flash »', async () => {
    vi.useFakeTimers();
    const { edgeFastRoutes } = craftRoutes('edgeFast', [
      craftRoute('home', { ...lazy('Home') }),
      craftRoute('quick', {
        ...lazy('QuickTarget'),
        pendingComponent: craftRouteTarget(page('QuickPending') as never),
        stayMs: 300,
        blankMs: 100,
        holdUntil: holdFor(50),
      }),
    ]);
    const r = await mountRouter(edgeFastRoutes.toRoutes(), '/home');
    const seen = new Set<string>();
    const nav = r.router.navigateByUrl('/quick');
    for (let i = 0; i < 20; i++) {
      await vi.advanceTimersByTimeAsync(25);
      await r.rendered.flush();
      seen.add(r.text());
    }
    await nav;
    expect(seen.has('QuickPending')).toBe(false);
    expect(seen.has('')).toBe(false);
    expect(r.text()).toBe('QuickTarget');
    r.rendered.destroy();
  });

  // Un parent et son enfant (compilé par son propre `craftRoutes`) : les holdUntil partent ensemble. FRICTION: F-15 (corrigé)
  it('[LOAD-03] holdUntil parent + enfant en parallèle : durée ≈ max, pas somme — TanStack « loaders run in parallel »', async () => {
    vi.useFakeTimers();
    const started: Array<[string, number]> = [];
    const tracked = (name: string, ms: number) =>
      function* () {
        started.push([name, Date.now()]);
        yield* craftSleep(ms);
        return (yield* EdgeReady()).edgeReady;
      };
    // Un niveau de route est une collection : l'enfant a son propre `craftRoutes`
    // (écrit en ligne dans `children`, il est refusé : F-25).
    const { edgeParallelChildRoutes } = craftRoutes('edgeParallelChild', [
      craftRoute('child', {
        ...lazy('ChildPage'),
        holdUntil: tracked('child', 400),
      }),
    ]);
    const { edgeParallelRoutes } = craftRoutes('edgeParallel', [
      craftRoute('home', { ...lazy('Home') }),
      craftRoute('parent', {
        ...loadCraftComponent(async () => parentShell),
        holdUntil: tracked('parent', 400),
        children: edgeParallelChildRoutes.toRoutes(),
      }),
    ]);
    const r = await mountRouter(edgeParallelRoutes.toRoutes(), '/home');
    await r.rendered.flush();
    const t0 = Date.now();
    const nav = r.router.navigateByUrl('/parent/child');
    await vi.advanceTimersByTimeAsync(1200);
    await nav;
    await r.rendered.flush();
    expect(started.map(([name]) => name).sort()).toEqual(['child', 'parent']);
    expect(Math.max(...started.map(([, at]) => at)) - t0).toBeLessThan(100);
    expect(r.text()).toBe('ParentPageChildPage');
    r.rendered.destroy();
  });

  it('[LOAD-04] données différées : le squelette s’affiche tout de suite, le contenu remplace à la résolution — TanStack deferred-data « defer + Await »', async () => {
    let resolveActivity!: (value: string) => void;
    const activity = new Promise<string>((resolve) => {
      resolveActivity = resolve;
    });
    const Invoice = craftComponent('EdgeInvoice', () =>
      deferNode(() => activity, {
        trigger: 'immediate',
        loading: () => p({ class: 'skeleton' }, 'loading…'),
        resolve: (value: string) => p({ class: 'activity' }, value),
      }),
    );
    const r = await mountRouter(
      [{ path: 'invoice', component: Invoice as never }],
      '/invoice',
    );
    await r.go('/invoice');
    expect(r.rendered.element.querySelector('.skeleton')).not.toBeNull();
    resolveActivity('3 events');
    await vi.waitFor(() =>
      expect(r.rendered.element.querySelector('.activity')?.textContent).toBe(
        '3 events',
      ),
    );
    r.rendered.destroy();
  });

  it('[BLOCK-01] bloquer la navigation tant qu’un formulaire est modifié (Stay / Leave, Back inclus) — TanStack navigation-blocking « useBlocker »', async () => {
    const dirty = craftSignal(false);
    const Editor = craftComponent('EdgeBlockEditor', function* () {
      const router = yield* CraftRouter();
      const leave = router.block({ when: () => dirty() });
      return div([
        input({ 'data-field': 'name', input: () => dirty.set(true) }),
        ifNode(
          'blocked',
          function* () {
            return leave.status() === 'blocked';
          },
          () =>
            div({ 'data-dialog': 'leave' }, [
              button(
                { 'data-action': 'stay', click: () => leave.reset() },
                'Stay',
              ),
              button(
                { 'data-action': 'leave', click: () => void leave.proceed() },
                'Leave',
              ),
            ]),
        ),
      ]);
    });
    const r = await mountRouter(
      [
        { path: 'edit', component: Editor as never },
        { path: 'home', component: page('BlockHome') as never },
        { path: 'help', component: page('BlockHelp') as never },
      ],
      '/home',
    );
    const dialog = () =>
      r.rendered.element.querySelector('[data-dialog=leave]');
    const click = async (action: string) => {
      (
        r.rendered.element.querySelector(
          `[data-action=${action}]`,
        ) as HTMLElement
      ).click();
      await settleRouter(r.rendered.flush);
    };
    await r.go('/home');
    await r.go('/edit');
    // Formulaire propre : on peut partir et revenir librement.
    await r.go('/help');
    expect(r.text()).toBe('BlockHelp');
    await r.go('/edit');

    // Formulaire modifié : le lien est retenu, le dialogue apparaît ; Stay reste sur la page.
    const field = r.rendered.element.querySelector(
      '[data-field=name]',
    ) as HTMLInputElement;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await r.go('/help');
    expect(r.location()).toBe('/edit');
    expect(dialog()).not.toBeNull();
    await click('stay');
    expect(dialog()).toBeNull();
    expect(r.location()).toBe('/edit');

    // Back est annulé aussi (l’entrée courante est remise), Leave laisse passer.
    window.history.back();
    await settleRouter(r.rendered.flush);
    expect(r.location()).toBe('/edit');
    expect(dialog()).not.toBeNull();
    await click('leave');
    expect(r.location()).toBe('/help');

    // La fermeture de l’onglet demande confirmation tant que le formulaire est modifié.
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false); // le composant est détruit : son blocage est levé
    r.rendered.destroy();
  });
  it('[SCROLL-01] restauration du scroll de la fenêtre au Back, et par élément (data-scroll-restoration-id) — TanStack scroll-restoration', async () => {
    // jsdom ne scrolle pas : une position de fenêtre simulée, et un conteneur dont on gère scrollTop.
    let windowY = 0;
    const scrollTo = vi.fn((_x: number, y: number) => {
      windowY = y;
    });
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => windowY,
    });
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      value: scrollTo,
    });
    const List = craftComponent('EdgeScrollList', () =>
      div({ 'data-scroll-restoration-id': 'panel' }, [p('list')]),
    );
    const r = await mountRouter(
      [
        { path: 'list', component: List as never },
        { path: 'detail', component: page('ScrollDetail') as never },
      ],
      '/list',
      { features: [withScrollRestoration()] },
    );
    await r.go('/list');
    const panel = () =>
      r.rendered.element.querySelector(
        '[data-scroll-restoration-id=panel]',
      ) as HTMLElement;
    // jsdom ne retient pas `scrollTop` : un stockage simple sur l'élément.
    const original = Object.getOwnPropertyDescriptor(
      Element.prototype,
      'scrollTop',
    )!;
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      get(this: { __top?: number }) {
        return this.__top ?? 0;
      },
      set(this: { __top?: number }, value: number) {
        this.__top = value;
      },
    });

    // L’utilisateur scrolle la fenêtre (480) et le conteneur (120) sur /list.
    windowY = 480;
    window.dispatchEvent(new Event('scroll'));
    panel().scrollTop = 120;
    panel().dispatchEvent(new Event('scroll'));

    // Une navigation vers une autre page repart du haut.
    await r.go('/detail');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    expect(r.text()).toBe('ScrollDetail');

    // Back : la page revient, la fenêtre et le conteneur retrouvent leur position.
    window.history.back();
    await settleRouter(r.rendered.flush);
    expect(r.text()).toBe('list');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 480);
    expect(panel().scrollTop).toBe(120);
    Object.defineProperty(Element.prototype, 'scrollTop', original);
    r.rendered.destroy();
  });
  it('[PRELOAD-01] précharger les données d’une route à l’intention (hover/focus) puis réutiliser à la navigation — TanStack Link preload="intent"', async () => {
    vi.useFakeTimers();
    let runs = 0;
    let loads = 0;
    const { EdgePreloadData } = craftService(
      { name: 'EdgePreloadData', providedIn: 'global' },
      function* () {
        yield* query('edgePreloadData', {
          params: () => true,
          loader: async () => {
            loads += 1;
            await new Promise((resolve) => setTimeout(resolve, 500));
            return 'ready';
          },
        });
      },
    );
    const Home = craftComponent('EdgePreloadHome', () =>
      a({ 'data-link': 'detail' }, 'detail').pipe(
        CraftRouterLink({ to: 'detail', preload: 'intent' } as never),
      ),
    );
    const { edgePreloadRoutes } = craftRoutes('edgePreload', [
      craftRoute('home', { ...loadCraftComponent(async () => Home) }),
      craftRoute('detail', {
        ...lazy('PreloadDetail'),
        holdUntil: function* () {
          runs += 1;
          return (yield* EdgePreloadData()).edgePreloadData;
        },
      }),
    ]);
    const r = await mountRouter(edgePreloadRoutes.toRoutes(), '/home');
    await vi.advanceTimersByTimeAsync(10);
    await r.rendered.flush();
    const link = r.rendered.element.querySelector(
      '[data-link=detail]',
    ) as HTMLElement;

    // L’intention (le pointeur se pose) lance le holdUntil, sans naviguer.
    link.dispatchEvent(new MouseEvent('mouseenter'));
    await vi.advanceTimersByTimeAsync(60);
    expect(runs).toBe(1);
    expect(loads).toBe(1);
    expect(r.location()).toBe('/home');

    // Le clic arrive une fois la donnée chargée : le holdUntil est relancé (un
    // préchargement n’autorise jamais), la query, elle, n’est pas rechargée.
    await vi.advanceTimersByTimeAsync(600);
    link.click();
    await vi.advanceTimersByTimeAsync(50);
    await r.rendered.flush();
    expect(runs).toBe(2);
    expect(loads).toBe(1);
    expect(r.text()).toBe('PreloadDetail');
    r.rendered.destroy();
  });
});
