// @vitest-environment jsdom
import {
  CraftActivatedRoute,
  craftException,
  craftExceptionHandler,
  craftRoutes,
  craftService,
  provideCraftPublicOrigin,
  provideCraftRouter,
  query,
  craftRouteHead,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runInCraftContext, signal } from './host-runtime';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

const page = (name: string) =>
  craftComponent(`RouteHead${name}`, () => p(name));
const Home = page('HOME');
const Plain = page('PLAIN');
const Animal = page('ANIMAL');
const Failed = page('FAILED');

const label = signal('first');
const activeLanguage = signal('de');

/** A query each test decides the outcome of. */
let answer: (result: 'ok' | 'locked') => void = () => undefined;
const { Report } = craftService(
  { name: 'Report', providedIn: 'global' },
  function* () {
    yield* query('report', {
      params: () => true,
      loader: async () => {
        const result = await new Promise<'ok' | 'locked'>((resolve) => {
          answer = resolve;
        });
        return result === 'ok'
          ? { name: 'Annual report' }
          : craftException({ _tag: 'LOCKED' as const });
      },
    });
  },
);

const Shell = craftComponent('RouteHeadSHELL', () =>
  div([p('SHELL'), CraftRouterOutlet({})]),
);

const { docsRoutes } = craftRoutes('docs', [
  {
    path: 'intro',
    component: Animal,
    head: craftRouteHead(function* () {
      return { title: 'Intro', jsonLd: [{ level: 'child' }] };
    }),
  },
  { path: 'bare', component: Plain },
]);

const { nestRoutes } = craftRoutes('nest', [
  {
    path: 'open',
    component: Animal,
    head: craftRouteHead(function* () {
      return { description: `Open ${label()}` };
    }),
  },
  {
    path: 'shut',
    component: Animal,
    canActivate: function* () {
      return craftException({ _tag: 'SHUT' });
    },
    handleExceptions: {
      SHUT: craftExceptionHandler(function* ({ stay }) {
        return stay();
      }),
    },
  },
]);

const { graphRoutes } = craftRoutes('graph', [
  {
    path: 'animals/:id',
    component: Animal,
    head: craftRouteHead(function* () {
      const id = (yield* CraftActivatedRoute()).snapshot.params['id'];
      return {
        title: `Animal ${id} ${label()}`,
        canonical: `/graph/animals/${id}`,
        openGraph: { type: 'article' },
      };
    }),
  },
  {
    path: 'own',
    component: Animal,
    head: craftRouteHead(function* () {
      return {
        openGraph: {
          title: 'Shared title',
          description: 'Shared description',
          url: 'https://other.example/shared',
          image: 'javascript:alert(9)',
        },
      };
    }),
  },
]);

/** How many times the guard of `twice` ran: its first answer differs. */
let admissions = 0;

const { headRoutes } = craftRoutes('head', [
  {
    path: 'nest',
    component: Shell,
    children: nestRoutes.toRoutes(),
    head: craftRouteHead(function* () {
      return { title: `Nest ${label()}` };
    }),
  },
  {
    path: 'twice',
    component: Animal,
    canActivate: function* () {
      admissions += 1;
      if (admissions === 1) return craftException({ _tag: 'FIRST' });
      return true;
    },
    head: craftRouteHead(function* () {
      const id = (yield* CraftActivatedRoute()).snapshot.queryParams['id'];
      return { title: `Twice ${id} ${label()}` };
    }),
    handleExceptions: {
      FIRST: craftExceptionHandler(function* ({ renderComponent }) {
        return renderComponent({ component: Failed });
      }),
    },
  },
  {
    path: 'docs',
    component: Shell,
    children: docsRoutes.toRoutes(),
    head: craftRouteHead(function* () {
      return {
        title: 'Docs',
        description: 'The documentation',
        jsonLd: { level: 'parent' },
      };
    }),
  },
  {
    path: 'graph',
    component: Shell,
    children: graphRoutes.toRoutes(),
    head: craftRouteHead(function* () {
      return {
        title: 'Graph',
        description: 'All of them',
        openGraph: {
          type: 'website',
          siteName: 'Refuge',
          image: '/cover.png',
          imageAlt: 'The "cover"',
        },
      };
    }),
  },
  {
    path: 'late',
    component: Animal,
    head: craftRouteHead(function* () {
      const report = yield* (yield* Report()).report.settledValue();
      return { title: report.name };
    }),
  },
  { path: 'home', title: 'Home', component: Home },
  { path: 'plain', component: Plain },
  {
    path: 'animals/:id',
    component: Animal,
    head: craftRouteHead(function* () {
      const id = (yield* CraftActivatedRoute()).snapshot.params['id'];
      return {
        title: `Animal ${id}`,
        description: `All about "${id}"`,
        canonical: `/animals/${id}`,
        alternates: { fr: `/fr/animals/${id}`, en: `https://en.example/${id}` },
        jsonLd: { '@type': 'Thing', name: `</script><b>&${id}` },
      };
    }),
  },
  {
    path: 'both',
    component: Animal,
    title: 'Static title',
    head: craftRouteHead(function* () {
      return { title: `Head ${label()}` };
    }),
  },
  {
    path: 'unsafe',
    component: Animal,
    head: craftRouteHead(function* () {
      return {
        title: 'Unsafe',
        canonical: 'javascript:alert(1)',
        alternates: {
          a: '//evil.example/a',
          b: '/\\evil.example',
          c: 'relative/path',
          d: 'data:text/html,x',
          e: '/\t/evil.example',
        },
      };
    }),
  },
  {
    path: 'broken',
    component: Animal,
    head: craftRouteHead(function* (): Generator<never, { title: string }> {
      throw new Error('broken head');
    }),
  },
  {
    path: 'held',
    component: Animal,
    holdUntil: function* () {
      return (yield* Report()).report;
    },
    head: craftRouteHead(function* () {
      const report = yield* (yield* Report()).report.settledValue();
      return { title: report.name };
    }),
    handleExceptions: {
      LOCKED: craftExceptionHandler(function* ({ noop }) {
        return noop();
      }),
    },
  },
  {
    path: 'guarded/:answer',
    component: Animal,
    canActivate: function* () {
      const answer = (yield* CraftActivatedRoute()).snapshot.params['answer'];
      if (answer === 'redirect') return craftException({ _tag: 'REDIRECT' });
      if (answer === 'render') return craftException({ _tag: 'RENDER' });
      if (answer === 'global') return craftException({ _tag: 'GLOBAL' });
      if (answer === 'stay') return craftException({ _tag: 'STAY' });
      return true;
    },
    head: craftRouteHead(function* () {
      return { title: 'Guarded', description: 'guarded' };
    }),
    handleExceptions: {
      REDIRECT: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/animals/7');
      }),
      RENDER: craftExceptionHandler(function* ({ renderComponent }) {
        return renderComponent({ component: Failed });
      }),
      GLOBAL: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
      STAY: craftExceptionHandler(function* ({ stay }) {
        return stay();
      }),
    },
  },
]);

let destroy: (() => void) | undefined;

async function open(url = '/home', providers: unknown[] = []) {
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      ...[provideCraftRouter(headRoutes.toRoutes())].flat(),
      provideCraftPublicOrigin('https://refuge.example'),
      ...providers,
    ] as never,
  });
  destroy = () => rendered.destroy();
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await rendered.flush();
  };
  const go = async (to: string) => {
    // The answer comes with the page, which some of these tests hold back.
    void router.navigateByUrl(to);
    await settle();
  };
  await settle();
  await go(url);
  return { go, settle, router, text: () => rendered.element.textContent };
}

const managed = () =>
  [...document.head.querySelectorAll('[data-craft-head]')].map((element) =>
    element.getAttribute('data-craft-head'),
  );
const attribute = (key: string, name: string) =>
  document.head.querySelector(`[data-craft-head="${key}"]`)?.getAttribute(name);

let warnings: string[] = [];

beforeEach(() => {
  window.history.replaceState(null, '', '/home');
  document.head.innerHTML =
    '<title>Shell</title><meta name="robots" content="index">';
  label.set('first');
  warnings = [];
  admissions = 0;
  vi.spyOn(console, 'warn').mockImplementation((message: string) => {
    warnings.push(message);
  });
});
afterEach(() => {
  destroy?.();
  destroy = undefined;
  vi.restoreAllMocks();
});

describe('head of a route', () => {
  it('leaves the document alone while no route declares a head', async () => {
    const app = await open('/home');
    expect(document.title).toBe('Home');
    await app.go('/plain');
    expect(document.title).toBe('Home');
    expect(managed()).toEqual([]);
  });

  it('writes every field, then removes its tags when the route is left', async () => {
    const app = await open('/animals/42');
    expect(document.title).toBe('Animal 42');
    expect(managed()).toEqual([
      'description',
      'canonical',
      'alternate:fr',
      'alternate:en',
      'jsonld:0',
    ]);
    expect(attribute('description', 'content')).toBe('All about "42"');
    expect(attribute('canonical', 'href')).toBe(
      'https://refuge.example/animals/42',
    );
    expect(attribute('alternate:en', 'href')).toBe('https://en.example/42');
    expect(attribute('alternate:fr', 'hreflang')).toBe('fr');

    await app.go('/plain');
    expect(managed()).toEqual([]);
    // No title of its own: the document's original one comes back.
    expect(document.title).toBe('Shell');
    expect(document.querySelector('meta[name="robots"]')).not.toBeNull();
  });

  it('cannot be closed by what a jsonLd holds', async () => {
    await open('/animals/42');
    const text = document.head.querySelector('script')!.textContent!;
    expect(text).not.toMatch(/[<>&]/);
    expect(JSON.parse(text).name).toBe('</script><b>&42');
  });

  it('follows a param that changes without a remount, reusing the tags', async () => {
    const app = await open('/animals/1');
    const canonical = document.head.querySelector('link');
    await app.go('/animals/2');
    expect(document.title).toBe('Animal 2');
    expect(document.head.querySelector('link')).toBe(canonical);
    expect(canonical!.getAttribute('href')).toBe(
      'https://refuge.example/animals/2',
    );
    expect(managed()).toHaveLength(5);
  });

  it('prefers head.title to the static title, and follows it', async () => {
    const app = await open('/both');
    expect(document.title).toBe('Head first');
    label.set('second');
    await app.settle();
    expect(document.title).toBe('Head second');
    await app.go('/plain');
    expect(document.title).not.toContain('Head');
  });

  it('refuses a function title, and points to head', () => {
    expect(() =>
      craftRoutes('functionTitle', [
        {
          path: 'x',
          component: Animal,
          // @ts-expect-error a title is a string
          title: () => 'Computed',
        },
      ]),
    ).toThrow(/title must be a string, or use head/);
  });

  it('refuses a head generator that craftRouteHead does not wrap', () => {
    expect(() =>
      craftRoutes('bareHead', [
        {
          path: 'x',
          component: Animal,
          // @ts-expect-error a head is what craftRouteHead returns
          head: function* () {
            return { title: 'Bare' };
          },
        },
      ]),
    ).toThrow(/wrap head in craftRouteHead\(\)/);
  });

  it('refuses a URL that is not a path or http(s)', async () => {
    await open('/unsafe');
    expect(document.title).toBe('Unsafe');
    expect(managed()).toEqual([]);
    expect(warnings.join('\n')).toContain('javascript:alert(1)');
  });

  it('omits a path when no public origin is configured', async () => {
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(headRoutes.toRoutes()) as never,
    });
    destroy = () => rendered.destroy();
    const router = runInCraftContext(
      rendered.injector,
      () => ɵinjectCraftRouterRuntime()!,
    );
    await router.navigateByUrl('/animals/42');
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(managed()).not.toContain('canonical');
    expect(managed()).toContain('alternate:en');
    expect(warnings.join('\n')).toContain('provideCraftPublicOrigin');
  });

  it('refuses a public origin that is not one', () => {
    expect(() => provideCraftPublicOrigin('javascript:alert(1)')).toThrow();
    expect(() => provideCraftPublicOrigin('https://a.example/path')).toThrow();
  });

  it('never fails the page because of head', async () => {
    const app = await open('/animals/1');
    await app.go('/broken');
    expect(app.text()).toContain('ANIMAL');
    expect(managed()).toEqual([]);
    expect(warnings.join('\n')).toContain('"broken" is not published');
  });

  it('keeps the head of the page on screen while the next one waits', async () => {
    const app = await open('/animals/1');
    await app.go('/held');
    expect(document.title).toBe('Animal 1');
    expect(attribute('canonical', 'href')).toBe(
      'https://refuge.example/animals/1',
    );
    answer('ok');
    await app.settle();
    expect(document.title).toBe('Annual report');
    expect(managed()).toEqual([]);
  });

  it('discards the head of a navigation that was replaced', async () => {
    const app = await open('/animals/1');
    await app.go('/held');
    const late = answer;
    await app.go('/animals/3');
    late('ok');
    await app.settle();
    expect(document.title).toBe('Animal 3');
  });

  it('shows the page of a noop, without the head its query stops', async () => {
    const app = await open('/animals/1');
    await app.go('/held');
    answer('locked');
    await app.settle();
    expect(app.text()).toContain('ANIMAL');
    expect(document.title).not.toBe('Annual report');
    expect(managed()).toEqual([]);
    expect(warnings.join('\n')).toContain('"held" is not published');
  });

  it('publishes the head of the target only, after a redirection', async () => {
    await open('/guarded/redirect');
    expect(document.title).toBe('Animal 7');
    expect(attribute('description', 'content')).toBe('All about "7"');
  });

  it.each(['render', 'global'])(
    'does not evaluate the head of a route answered with %s',
    async (answer) => {
      const app = await open('/animals/1');
      await app.go(`/guarded/${answer}`);
      expect(document.title).not.toBe('Guarded');
      expect(managed()).toEqual([]);
    },
  );

  it('merges nested routes: the deepest wins field by field, jsonLd adds up', async () => {
    const app = await open('/docs/intro');
    const scripts = () =>
      [...document.head.querySelectorAll('script')].map(
        (script) => JSON.parse(script.textContent!).level,
      );
    expect(document.title).toBe('Intro');
    expect(attribute('description', 'content')).toBe('The documentation');
    expect(scripts()).toEqual(['parent', 'child']);

    await app.go('/docs/bare');
    expect(document.title).toBe('Docs');
    expect(scripts()).toEqual(['parent']);
  });

  it('publishes a value that was not held once it is ready', async () => {
    const app = await open('/animals/1');
    await app.go('/late');
    expect(app.text()).toContain('ANIMAL');
    expect(managed()).toEqual([]);
    expect(document.title).toBe('Shell');
    answer('ok');
    await app.settle();
    expect(document.title).toBe('Annual report');
  });

  const openGraph = () =>
    Object.fromEntries(
      [...document.head.querySelectorAll('meta[property^="og:"]')].map(
        (meta) => [meta.getAttribute('property'), meta.getAttribute('content')],
      ),
    );

  it('writes Open Graph, taking what is missing from the merged head', async () => {
    const app = await open('/graph/animals/1');
    expect(openGraph()).toEqual({
      'og:type': 'article',
      'og:title': 'Animal 1 first',
      'og:description': 'All of them',
      'og:url': 'https://refuge.example/graph/animals/1',
      'og:image': 'https://refuge.example/cover.png',
      'og:image:alt': 'The "cover"',
      'og:site_name': 'Refuge',
    });
    expect(attribute('og:title', 'property')).toBe('og:title');

    await app.go('/graph/animals/2');
    label.set('second');
    await app.settle();
    expect(openGraph()['og:title']).toBe('Animal 2 second');
    expect(openGraph()['og:url']).toBe(
      'https://refuge.example/graph/animals/2',
    );
    expect(document.head.querySelectorAll('meta[property]')).toHaveLength(7);

    await app.go('/plain');
    expect(openGraph()).toEqual({});
  });

  it('prefers the Open Graph fields, and refuses their unsafe URLs', async () => {
    await open('/graph/own');
    expect(openGraph()).toEqual({
      'og:type': 'website',
      'og:title': 'Shared title',
      'og:description': 'Shared description',
      'og:url': 'https://other.example/shared',
      'og:site_name': 'Refuge',
    });
    expect(warnings.join('\n')).toContain('javascript:alert(9)');
  });

  it('writes no Open Graph tag unless a route declares openGraph', async () => {
    await open('/animals/42');
    expect(openGraph()).toEqual({});
  });

  it('changes nothing on stay()', async () => {
    const app = await open('/animals/1');
    await app.go('/guarded/stay');
    expect(document.title).toBe('Animal 1');
    expect(managed()).toHaveLength(5);
  });

  it('follows the values of the page again after stay()', async () => {
    const app = await open('/both');
    await app.go('/guarded/stay');
    label.set('second');
    await app.settle();
    expect(document.title).toBe('Head second');
  });

  it('follows parent and child again after a child answers stay()', async () => {
    const app = await open('/nest/open');
    await app.go('/nest/shut');
    label.set('second');
    await app.settle();
    expect(document.title).toBe('Nest second');
    expect(attribute('description', 'content')).toBe('Open second');
  });

  it('keeps following an outlet that is not inside the one activating again', async () => {
    const Twins = craftComponent('RouteHeadTWINS', () =>
      div([CraftRouterOutlet({}), CraftRouterOutlet({})]),
    );
    window.history.replaceState(null, '', '/twice?id=1');
    const rendered = await renderCraftComponent(Twins as never, {
      providers: provideCraftRouter(headRoutes.toRoutes()) as never,
    });
    destroy = () => rendered.destroy();
    const router = runInCraftContext(
      rendered.injector,
      () => ɵinjectCraftRouterRuntime()!,
    );
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      await rendered.flush();
    };
    await settle();
    // One outlet was refused, the other shows the page.
    expect(rendered.element.textContent).toContain('FAILED');
    expect(rendered.element.textContent).toContain('ANIMAL');
    expect(document.title).toBe('Twice 1 first');

    await router.navigateByUrl('/twice?id=2');
    await settle();
    label.set('second');
    await settle();

    expect(document.title).toBe('Twice 2 second');
  });

  it('stops following the outlets inside the page being left', async () => {
    const app = await open('/nest/open');
    await app.go('/held');
    label.set('second');
    await app.settle();
    expect(document.title).toBe('Nest first');
    expect(attribute('description', 'content')).toBe('Open first');
  });
});

const { langRoutes } = craftRoutes('lang', [
  { path: '', component: Home },
  {
    path: 'site',
    component: Shell,
    head: craftRouteHead(function* () {
      return { lang: 'en' };
    }),
    children: craftRoutes('langSite', [
      { path: 'plain', component: Plain },
      {
        path: 'empty',
        component: Animal,
        head: craftRouteHead(function* () {
          return { lang: '' };
        }),
      },
      {
        path: 'french',
        component: Animal,
        head: craftRouteHead(function* () {
          return { lang: 'fr' };
        }),
      },
      {
        path: 'active',
        component: Animal,
        head: craftRouteHead(function* () {
          return { lang: activeLanguage() };
        }),
      },
    ]).langSiteRoutes.toRoutes(),
  },
]);

const LangApp = craftComponent('RouteHeadLangApp', () =>
  div([CraftRouterOutlet({})]),
);

describe('lang of a route', () => {
  const root = document.documentElement;
  let view: Awaited<ReturnType<typeof renderCraftComponent>>;

  beforeEach(async () => {
    activeLanguage.set('de');
    root.lang = 'es';
    window.history.replaceState(null, '', '/');
    view = await renderCraftComponent(LangApp, {
      providers: [provideCraftRouter(langRoutes.toRoutes())],
    });
  });

  afterEach(() => {
    view.destroy();
    root.removeAttribute('lang');
  });

  const visit = async (url: string) => {
    await runInCraftContext(
      view.injector,
      () => ɵinjectCraftRouterRuntime()!,
    ).navigateByUrl(url);
  };

  it('writes the lang of the deepest route that gives one', async () => {
    await visit('/site/plain');
    await vi.waitFor(() => expect(root.lang).toBe('en'));
    await visit('/site/french');
    await vi.waitFor(() => expect(root.lang).toBe('fr'));
    await visit('/site/empty');
    await vi.waitFor(() => expect(root.lang).toBe('en'));
  });

  it('brings the original lang back once no route gives one', async () => {
    await visit('/site/french');
    await vi.waitFor(() => expect(root.lang).toBe('fr'));

    await visit('/');

    await vi.waitFor(() => expect(root.lang).toBe('es'));
  });

  it('removes the attribute of a document that had none', async () => {
    root.removeAttribute('lang');
    await visit('/site/french');
    await vi.waitFor(() => expect(root.lang).toBe('fr'));

    await visit('/');

    await vi.waitFor(() => expect(root.hasAttribute('lang')).toBe(false));
  });

  it('follows a reactive lang', async () => {
    await visit('/site/active');
    await vi.waitFor(() => expect(root.lang).toBe('de'));

    activeLanguage.set('it');

    await vi.waitFor(() => expect(root.lang).toBe('it'));
  });

  it('leaves a lang written by the application while no route gives one', async () => {
    root.lang = 'pt';

    await visit('/');

    expect(root.lang).toBe('pt');
  });
});
