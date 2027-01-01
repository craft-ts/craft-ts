/**
 * Lien en attente : `data-status="pending"` sur un `CraftRouterLink` tant que sa
 * page n'est pas affichée. Source : TanStack Link `data-status`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CraftRouterOutlet,
  a,
  craftComponent,
  div,
  ifNode,
  loadCraftComponent,
  p,
  renderCraftComponent,
} from '@craft-ts/component';
import {
  CraftRouterLink,
  createServerPlatform,
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  craftSignal,
  provideCraftPlatform,
  provideCraftRouter,
  runInCraftContext,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { page, settleRouter } from '../support/router';

afterEach(() => {
  document.body.replaceChildren();
});

/** Un travail que le test termine quand il le décide. */
function deferred() {
  let done!: () => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<void>((resolve, reject) => {
    done = resolve;
    fail = reject;
  });
  return { promise, done, fail };
}

/** Une page dont le chargement se termine quand le test le décide. */
function slowPage(name: string) {
  const work = deferred();
  return {
    load: work.done,
    fail: work.fail,
    route: loadCraftComponent(async () => {
      await work.promise;
      return page(name) as never;
    }),
  };
}

type Answers = Readonly<
  Record<'stay' | 'globalError', () => unknown> &
    Record<'renderComponent' | 'redirectUrl', (input: never) => unknown>
>;

const home = () =>
  craftRoute(
    'home',
    loadCraftComponent(async () => page('Home') as never),
  );

/** Une route refusée par sa garde, après le chargement de sa page. */
function refused(
  slow: ReturnType<typeof slowPage>,
  answer: (context: never) => unknown,
) {
  return craftRoute(
    'secret',
    {
      ...slow.route,
      canActivate: function* () {
        return craftException({ _tag: 'REFUSED' });
      },
    },
    {
      REFUSED: craftExceptionHandler(function* (context) {
        return answer(context as never) as never;
      }),
    },
  );
}

let shells = 0;

/** Une coquille qui garde ses liens à l'écran, au-dessus de l'outlet. */
async function mountShell(
  routes: unknown[],
  links: Readonly<Record<string, object>>,
  { url = '/home', providers = [] as unknown[], outlet = true } = {},
) {
  window.history.replaceState(null, '', url);
  const Shell = craftComponent(`PendingLinkShell${++shells}`, () =>
    div([
      ...Object.entries(links).map(([name, input]) =>
        a({ 'data-link': name }, name).pipe(CraftRouterLink(input as never)),
      ),
      ...(outlet ? [CraftRouterOutlet({})] : []),
    ]),
  );
  const rendered = await renderCraftComponent(Shell as never, {
    providers: [
      ...(provideCraftRouter as unknown as (...args: unknown[]) => never[])(
        routes,
      ),
      ...(providers as never[]),
    ],
  });
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = () => settleRouter(rendered.flush);
  await settle();
  const link = (name: string) =>
    rendered.element.querySelector<HTMLAnchorElement>(`[data-link=${name}]`)!;
  return {
    rendered,
    router,
    settle,
    link,
    status: (name: string) => link(name).getAttribute('data-status'),
    text: () => rendered.element.textContent ?? '',
    go: async (to: string) => {
      // Pas attendue : la réponse vient avec la page, que le test retient.
      void router.navigateByUrl(to);
      await settle();
    },
    click: async (name: string) => {
      link(name).click();
      await settle();
    },
  };
}

describe('[LINK] lien en attente', () => {
  it('[LINK-01] les liens vers la page attendue sont marqués jusqu’à son affichage — TanStack Link data-status', async () => {
    const slow = slowPage('Slow');
    const { pendingBasicRoutes } = craftRoutes('pendingBasic', [
      craftRoute('home', {
        ...loadCraftComponent(async () => page('Home') as never),
      }),
      craftRoute('slow', { ...slow.route }),
    ]);
    const r = await mountShell(pendingBasicRoutes.toRoutes(), {
      slow: { to: 'slow' },
      again: { to: 'slow' },
      other: { to: 'home' },
    });
    expect(r.status('slow')).toBeNull();

    r.link('slow').focus();
    await r.click('slow');
    expect(r.status('slow')).toBe('pending');
    expect(r.status('again')).toBe('pending');
    expect(r.status('other')).toBeNull();
    expect(r.link('slow').getAttribute('aria-current')).toBe('page');
    expect(document.activeElement).toBe(r.link('slow'));

    slow.load();
    await r.settle();
    expect(r.text()).toContain('Slow');
    expect(r.status('slow')).toBeNull();
    expect(r.status('again')).toBeNull();
    r.rendered.destroy();
  });

  it('[LINK-02] une page affichée tout de suite ne rend jamais l’attribut — pas de clignotement', async () => {
    const { pendingFastRoutes } = craftRoutes('pendingFast', [
      home(),
      craftRoute(
        'fast',
        loadCraftComponent(async () => page('Fast') as never),
      ),
    ]);
    const r = await mountShell(pendingFastRoutes.toRoutes(), {
      fast: { to: 'fast' },
    });
    const seen: (string | null)[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records)
        seen.push((record.target as Element).getAttribute('data-status'));
    });
    observer.observe(r.link('fast'), { attributeFilter: ['data-status'] });
    await r.click('fast');
    expect(r.text()).toContain('Fast');
    expect(seen).toEqual([]);
    observer.disconnect();
    r.rendered.destroy();
  });

  it('[LINK-03] navigation dépassée : l’ancien lien est nettoyé et sa fin tardive ignorée', async () => {
    const first = slowPage('First');
    const second = slowPage('Second');
    const { pendingRaceRoutes } = craftRoutes('pendingRace', [
      home(),
      craftRoute('first', { ...first.route }),
      craftRoute('second', { ...second.route }),
    ]);
    const r = await mountShell(pendingRaceRoutes.toRoutes(), {
      first: { to: 'first' },
      second: { to: 'second' },
    });
    await r.click('first');
    await r.click('second');
    expect(r.status('first')).toBeNull();
    expect(r.status('second')).toBe('pending');

    first.load();
    await r.settle();
    expect(r.status('second')).toBe('pending');

    second.load();
    await r.settle();
    expect(r.status('second')).toBeNull();
    r.rendered.destroy();
  });

  it('[LINK-04] retour arrière et navigation par code marquent les liens de la même URL, paramètres et ancre compris', async () => {
    const slow = slowPage('Slow');
    const { pendingBackRoutes } = craftRoutes('pendingBack', [
      home(),
      craftRoute('slow', { ...slow.route }),
    ]);
    const r = await mountShell(pendingBackRoutes.toRoutes(), {
      plain: { to: 'slow' },
      sorted: { to: 'slow', queryParams: { a: '1', b: '2' } },
      anchor: { to: 'slow', fragment: 'end' },
    });
    await r.go('/slow?b=2&a=1');
    expect(r.status('sorted')).toBe('pending');
    expect(r.status('plain')).toBeNull();
    expect(r.status('anchor')).toBeNull();

    await r.go('/slow#end');
    expect(r.status('anchor')).toBe('pending');
    expect(r.status('sorted')).toBeNull();

    await r.go('/home');
    expect(r.status('anchor')).toBeNull();

    window.history.back();
    await r.settle();
    expect(r.status('anchor')).toBe('pending');

    slow.load();
    await r.settle();
    expect(r.status('anchor')).toBeNull();
    r.rendered.destroy();
  });

  it('[LINK-05] redirection d’une garde : le lien d’origine est nettoyé, celui de la cible prend le relais', async () => {
    const slow = slowPage('Secret');
    const login = slowPage('Login');
    const { pendingRedirectRoutes } = craftRoutes('pendingRedirect', [
      home(),
      craftRoute('login', { ...login.route }),
      refused(
        slow,
        ({ redirectUrl }: { redirectUrl: (to: string) => unknown }) =>
          redirectUrl('/login'),
      ),
    ]);
    const r = await mountShell(pendingRedirectRoutes.toRoutes(), {
      secret: { to: 'secret' },
      login: { to: 'login' },
    });
    await r.click('secret');
    slow.load();
    await r.settle();
    expect(r.status('secret')).toBeNull();
    expect(r.status('login')).toBe('pending');

    login.load();
    await r.settle();
    expect(r.status('login')).toBeNull();
    r.rendered.destroy();
  });

  it('[LINK-06] redirectTo calculé : seule la nouvelle cible reste en attente', async () => {
    const slow = slowPage('Target');
    const redirection = deferred();
    const { pendingComputedRoutes } = craftRoutes('pendingComputed', [
      home(),
      craftRoute('target', { ...slow.route }),
      craftRoute('old', {
        redirectTo: async () => {
          await redirection.promise;
          return '/target';
        },
      } as never),
    ]);
    const r = await mountShell(pendingComputedRoutes.toRoutes(), {
      old: { to: 'old' },
      target: { to: 'target' },
    });
    await r.click('old');
    expect(r.status('old')).toBe('pending');

    redirection.done();
    await r.settle();
    expect(r.status('old')).toBeNull();
    expect(r.status('target')).toBe('pending');

    slow.load();
    await r.settle();
    expect(r.status('target')).toBeNull();
    r.rendered.destroy();
  });

  it('[LINK-07] garde refusée : le lien est nettoyé, quelle que soit la réponse', async () => {
    const answers: readonly ((answers: Answers) => unknown)[] = [
      ({ stay }) => stay(),
      ({ renderComponent }) => renderComponent(page('Refused') as never),
      ({ globalError }) => globalError(),
      // Vers l’adresse quittée.
      ({ redirectUrl }) => redirectUrl('/home' as never),
    ];
    for (const answer of answers) {
      const slow = slowPage('Secret');
      const { pendingRefusedRoutes } = craftRoutes('pendingRefused', [
        home(),
        refused(slow, answer as never),
      ]);
      const r = await mountShell(pendingRefusedRoutes.toRoutes(), {
        secret: { to: 'secret' },
      });
      await r.click('secret');
      expect(r.status('secret')).toBe('pending');
      slow.load();
      await r.settle();
      expect(r.status('secret')).toBeNull();
      r.rendered.destroy();
      document.body.replaceChildren();
    }
  });

  it('[LINK-08] échec du chargement de la page, ou des routes enfants : le lien est nettoyé', async () => {
    const slow = slowPage('Broken');
    const children = deferred();
    const { pendingFailureRoutes } = craftRoutes('pendingFailure', [
      home(),
      craftRoute('broken', { ...slow.route }),
      craftRoute('area', {
        loadChildren: async () => {
          await children.promise;
          return [];
        },
      } as never),
    ]);
    const r = await mountShell(pendingFailureRoutes.toRoutes(), {
      broken: { to: 'broken' },
      area: { to: 'area' },
    });
    await r.click('broken');
    expect(r.status('broken')).toBe('pending');
    slow.fail(new Error('chunk'));
    await r.settle();
    expect(r.status('broken')).toBeNull();

    await r.click('area');
    expect(r.status('area')).toBe('pending');
    children.fail(new Error('chunk'));
    await r.settle();
    expect(r.status('area')).toBeNull();
    r.rendered.destroy();
  });

  it('[LINK-09] sans route correspondante, ou sans outlet, aucun lien ne reste en attente', async () => {
    const { pendingNowhereRoutes } = craftRoutes('pendingNowhere', [home()]);
    const unmatched = await mountShell(pendingNowhereRoutes.toRoutes(), {
      gone: { to: 'gone' },
    });
    await unmatched.click('gone');
    expect(unmatched.status('gone')).toBeNull();
    unmatched.rendered.destroy();

    const bare = await mountShell(
      pendingNowhereRoutes.toRoutes(),
      { home: { to: 'home' }, gone: { to: 'gone' } },
      { outlet: false },
    );
    await bare.click('gone');
    expect(bare.status('gone')).toBeNull();
    bare.rendered.destroy();
  });

  it('[LINK-10] une valeur `data-status` posée par l’application est conservée', async () => {
    const slow = slowPage('Slow');
    const { pendingOwnRoutes } = craftRoutes('pendingOwn', [
      home(),
      craftRoute('slow', { ...slow.route }),
    ]);
    const r = await mountShell(pendingOwnRoutes.toRoutes(), {
      own: { to: 'slow' },
    });
    r.link('own').setAttribute('data-status', 'draft');
    await r.click('own');
    expect(r.status('own')).toBe('draft');
    slow.load();
    await r.settle();
    expect(r.status('own')).toBe('draft');
    r.rendered.destroy();
  });

  it('[LINK-11] un lien détruit pendant l’attente n’empêche pas de nettoyer les autres', async () => {
    const slow = slowPage('Slow');
    const shown = craftSignal(true);
    const Menu = craftComponent('PendingMenu', () =>
      div([
        ifNode(
          'menu',
          function* () {
            return shown();
          },
          () =>
            a({ 'data-link': 'menu' }, 'menu').pipe(
              CraftRouterLink({ to: 'slow' } as never),
            ),
        ),
        a({ 'data-link': 'kept' }, 'kept').pipe(
          CraftRouterLink({ to: 'slow' } as never),
        ),
        CraftRouterOutlet({}),
      ]),
    );
    const { pendingGoneRoutes } = craftRoutes('pendingGone', [
      home(),
      craftRoute('slow', { ...slow.route }),
    ]);
    window.history.replaceState(null, '', '/home');
    const rendered = await renderCraftComponent(Menu as never, {
      providers: (
        provideCraftRouter as unknown as (...args: unknown[]) => never[]
      )(pendingGoneRoutes.toRoutes()),
    });
    const settle = () => settleRouter(rendered.flush);
    const link = (name: string) =>
      rendered.element.querySelector<HTMLAnchorElement>(`[data-link=${name}]`);
    await settle();
    const removed = link('menu')!;
    removed.click();
    await settle();
    expect(removed.getAttribute('data-status')).toBe('pending');

    shown.set(false);
    await settle();
    expect(link('menu')).toBeNull();
    slow.load();
    await settle();
    expect(link('kept')!.getAttribute('data-status')).toBeNull();
    rendered.destroy();
  });

  it('[LINK-12] outlet imbriqué : le lien attend la page enfant, pas seulement son parent', async () => {
    const slow = slowPage('Child');
    const Parent = craftComponent('PendingParent', () =>
      div([p('ParentPage'), CraftRouterOutlet({})]),
    );
    const { pendingChildRoutes } = craftRoutes('pendingChild', [
      craftRoute('child', { ...slow.route }),
    ]);
    const { pendingParentRoutes } = craftRoutes('pendingParent', [
      home(),
      craftRoute('parent', {
        ...loadCraftComponent(async () => Parent as never),
        children: pendingChildRoutes.toRoutes(),
      }),
    ]);
    const r = await mountShell(pendingParentRoutes.toRoutes(), {
      child: { to: 'parent/child' },
    });
    await r.click('child');
    expect(r.text()).toContain('ParentPage');
    expect(r.status('child')).toBe('pending');
    slow.load();
    await r.settle();
    expect(r.status('child')).toBeNull();
    r.rendered.destroy();
  });

  it('[LINK-13] côté serveur, l’attribut n’est jamais posé', async () => {
    const slow = slowPage('Slow');
    const { pendingServerRoutes } = craftRoutes('pendingServer', [
      home(),
      craftRoute('slow', { ...slow.route }),
    ]);
    const set = vi.spyOn(Element.prototype, 'setAttribute');
    const r = await mountShell(
      pendingServerRoutes.toRoutes(),
      { slow: { to: 'slow' } },
      {
        providers: [
          provideCraftPlatform(createServerPlatform({ url: '/home' })),
        ],
      },
    );
    await r.go('/slow');
    expect(set.mock.calls.filter(([name]) => name === 'data-status')).toEqual(
      [],
    );
    set.mockRestore();
    slow.load();
    r.rendered.destroy();
  });

  it('[LINK-14] routes enfants encore en chargement, navigation dépassée : la page affichée n’est pas en attente', async () => {
    const children = deferred();
    const { pendingLeftChildrenRoutes } = craftRoutes('pendingLeftChildren', [
      home(),
      craftRoute(
        'fast',
        loadCraftComponent(async () => page('Fast') as never),
      ),
      craftRoute('area', {
        loadChildren: async () => {
          await children.promise;
          return [];
        },
      } as never),
    ]);
    const r = await mountShell(pendingLeftChildrenRoutes.toRoutes(), {
      area: { to: 'area' },
      fast: { to: 'fast' },
    });
    await r.click('area');
    expect(r.status('area')).toBe('pending');

    await r.click('fast');
    expect(r.text()).toContain('Fast');
    expect(r.status('fast')).toBeNull();
    expect(r.status('area')).toBeNull();

    children.done();
    await r.settle();
    expect(r.status('fast')).toBeNull();
    expect(r.status('area')).toBeNull();
    r.rendered.destroy();
  });

  it('[LINK-15] redirectTo calculé encore en cours, navigation dépassée : la page affichée n’est pas en attente', async () => {
    const redirection = deferred();
    const { pendingLeftRedirectRoutes } = craftRoutes('pendingLeftRedirect', [
      home(),
      craftRoute(
        'fast',
        loadCraftComponent(async () => page('Fast') as never),
      ),
      craftRoute('old', {
        redirectTo: async () => {
          await redirection.promise;
          return '/home';
        },
      } as never),
    ]);
    const r = await mountShell(pendingLeftRedirectRoutes.toRoutes(), {
      old: { to: 'old' },
      fast: { to: 'fast' },
    });
    await r.click('old');
    expect(r.status('old')).toBe('pending');

    await r.click('fast');
    expect(r.text()).toContain('Fast');
    expect(r.status('fast')).toBeNull();
    expect(r.status('old')).toBeNull();

    redirection.done();
    await r.settle();
    expect(r.router.url).toBe('/fast');
    expect(r.status('fast')).toBeNull();
    r.rendered.destroy();
  });

  it('[LINK-16] retour vers une page dont les routes enfants chargent encore : son lien est de nouveau en attente', async () => {
    const children = deferred();
    const { pendingReturnRoutes } = craftRoutes('pendingReturn', [
      home(),
      craftRoute('area', {
        loadChildren: async () => {
          await children.promise;
          return [];
        },
      } as never),
    ]);
    const r = await mountShell(pendingReturnRoutes.toRoutes(), {
      area: { to: 'area' },
      home: { to: 'home' },
    });
    await r.click('area');
    await r.click('home');
    expect(r.status('area')).toBeNull();
    expect(r.status('home')).toBeNull();

    await r.click('area');
    expect(r.status('area')).toBe('pending');

    children.done();
    await r.settle();
    expect(r.status('area')).toBeNull();
    r.rendered.destroy();
  });
});
