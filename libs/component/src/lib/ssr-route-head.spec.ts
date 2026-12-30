// @vitest-environment jsdom
import {
  CraftActivatedRoute,
  craftRoutes,
  provideCraftPublicOrigin,
  provideCraftRouter,
  craftRouteHead,
} from '@craft-ts/core';
import { describe, expect, it, vi } from 'vitest';
import { signal } from './host-runtime';
import {
  craftComponent,
  CraftRouterOutlet,
  div,
  hydrateCraft,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';

const App = craftComponent('SsrRouteHeadApp', () => div([CraftRouterOutlet()]));
const AnimalPage = craftComponent('SsrRouteHeadAnimal', () => p('animal'));

const { ssrHeadRoutes } = craftRoutes('ssrHead', [
  {
    path: 'animals/:id',
    component: AnimalPage,
    head: craftRouteHead(function* () {
      const route = yield* CraftActivatedRoute();
      const id = route.snapshot.params['id'];
      return { title: `Animal ${id}`, canonical: `/animals/${id}` };
    }),
  },
]);

/** The loads of the lazy page, in the order they started. */
let loads: Array<() => void> = [];

const { ssrHeadLazyRoutes } = craftRoutes('ssrHeadLazy', [
  {
    path: 'animals/:id',
    loadComponent: () =>
      new Promise<typeof AnimalPage>((resolve) => {
        loads.push(() => resolve(AnimalPage));
      }),
    head: craftRouteHead(function* () {
      const route = yield* CraftActivatedRoute();
      return { title: `Animal ${route.snapshot.params['id']}` };
    }),
  },
]);

/** The page of a lazy child, and how many times it was asked for. */
let childLoads = 0;
const zooChild = () => {
  childLoads += 1;
  return new Promise<typeof AnimalPage>((resolve) =>
    setTimeout(() => resolve(AnimalPage), 5),
  );
};
const ZooPage = craftComponent('SsrRouteHeadZoo', () =>
  div([p('zoo'), CraftRouterOutlet()]),
);
const zooLabel = signal('Zoo');
const ZooWithoutOutlet = craftComponent('SsrRouteHeadClosedZoo', () =>
  p('closed'),
);

/** Fresh routes each time: a lazy page stays on the route object once loaded. */
function zooConfig(parent: 'eager' | 'lazy' | 'closed') {
  const { zooChildRoutes } = craftRoutes('zooChild', [
    {
      path: ':id',
      loadComponent: zooChild,
      head: craftRouteHead(function* () {
        const id = (yield* CraftActivatedRoute()).snapshot.params['id'];
        return {
          title: `Animal ${id}`,
          description: `About ${id}`,
          canonical: `/zoo/${id}`,
          jsonLd: { name: id },
        };
      }),
    },
  ]);
  const page = parent === 'closed' ? ZooWithoutOutlet : ZooPage;
  const { zooRoutes } = craftRoutes('zoo', [
    {
      path: 'zoo',
      ...(parent === 'lazy'
        ? {
            loadComponent: () =>
              new Promise<typeof page>((resolve) =>
                setTimeout(() => resolve(page), 5),
              ),
          }
        : { component: page }),
      children: zooChildRoutes.toRoutes(),
      head: craftRouteHead(function* () {
        return {
          title: zooLabel(),
          description: 'All the animals',
          canonical: '/zoo',
          jsonLd: { name: 'zoo' },
        };
      }),
    },
  ]);
  return {
    providers: [
      provideCraftRootComponent(App),
      provideCraftRouter(zooRoutes.toRoutes()),
      provideCraftPublicOrigin('https://refuge.example'),
    ] as const,
  };
}

/** Renders on the server, then hydrates while watching every change of `<head>`. */
async function hydrateWatched(parent: 'eager' | 'lazy' | 'closed') {
  const { html, headHtml } = await renderCraft({
    config: zooConfig(parent),
    url: '/zoo/7',
  });
  window.history.replaceState(null, '', '/zoo/7');
  document.head.innerHTML = headHtml;
  document.body.innerHTML = html;
  const changes: MutationRecord[] = [];
  const observer = new MutationObserver((records) => changes.push(...records));
  observer.observe(document.head, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  const title = document.title;
  childLoads = 0;
  const hydrated = hydrateCraft({
    config: zooConfig(parent),
    host: document.querySelector('craft-root')!,
  });
  await new Promise((resolve) => setTimeout(resolve, 40));
  return {
    hydrated,
    title,
    changes: () => [...changes, ...observer.takeRecords()],
    end() {
      observer.disconnect();
      hydrated.destroy();
      window.history.replaceState(null, '', '/');
      document.head.innerHTML = '';
    },
  };
}

const { ssrHeadHostileRoutes } = craftRoutes('ssrHeadHostile', [
  {
    path: 'hostile',
    component: AnimalPage,
    head: craftRouteHead(function* () {
      return {
        title: '</title><script>alert(1)</script>',
        description: '"><script>alert(2)</script>',
        canonical: 'javascript:alert(3)',
        jsonLd: { name: '</script><script>alert(4)</script>\u2028' },
      };
    }),
  },
]);

const { ssrHeadGraphRoutes } = craftRoutes('ssrHeadGraph', [
  {
    path: 'graph',
    component: AnimalPage,
    head: craftRouteHead(function* () {
      return {
        title: '"><script>alert(1)</script>',
        canonical: '/graph',
        openGraph: { type: 'website', image: '//evil.example/x.png' },
      };
    }),
  },
]);

/** Routes whose head says nothing but the lang: no tag tells the browser. */
function langConfig() {
  const { ssrLangChildRoutes } = craftRoutes('ssrLangChild', [
    {
      path: ':id',
      loadComponent: zooChild,
      head: craftRouteHead(function* () {
        return { lang: 'fr' };
      }),
    },
  ]);
  const { ssrLangRoutes } = craftRoutes('ssrLang', [
    {
      path: 'zoo',
      component: ZooPage,
      children: ssrLangChildRoutes.toRoutes(),
      head: craftRouteHead(function* () {
        return { lang: 'en' };
      }),
    },
    { path: 'cart', component: AnimalPage },
  ]);
  return {
    providers: [
      provideCraftRootComponent(App),
      provideCraftRouter(ssrLangRoutes.toRoutes()),
    ] as const,
  };
}

const hostile = {
  providers: [
    provideCraftRootComponent(App),
    provideCraftRouter(ssrHeadHostileRoutes.toRoutes()),
  ] as const,
};

const config = {
  providers: [
    provideCraftRootComponent(App),
    provideCraftRouter(ssrHeadRoutes.toRoutes()),
    provideCraftPublicOrigin('https://refuge.example'),
  ] as const,
};

describe('SSR head of a route', () => {
  it('renders the title and the canonical link of the params in the URL', async () => {
    const { headHtml } = await renderCraft({ config, url: '/animals/42' });

    expect(headHtml).toBe(
      '<title data-craft-head="title">Animal 42</title>' +
        '<link data-craft-head="canonical" rel="canonical" href="https://refuge.example/animals/42">',
    );
  });

  it('renders Open Graph, escaped, with its defaults', async () => {
    const { headHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideCraftRouter(ssrHeadGraphRoutes.toRoutes()),
          provideCraftPublicOrigin('https://refuge.example'),
        ] as const,
      },
      url: '/graph',
    });

    expect(headHtml).toContain(
      '<meta data-craft-head="og:type" property="og:type" content="website">',
    );
    expect(headHtml).toContain(
      '<meta data-craft-head="og:url" property="og:url" content="https://refuge.example/graph">',
    );
    const head = new DOMParser().parseFromString(headHtml, 'text/html').head;
    expect(
      head.querySelector('[property="og:title"]')?.getAttribute('content'),
    ).toBe('"><script>alert(1)</script>');
    expect(head.querySelector('script')).toBeNull();
    expect(headHtml).not.toContain('evil.example');
  });

  it('escapes every value, and gives the JSON-LD the nonce of the request', async () => {
    const { headHtml } = await renderCraft({
      config: hostile,
      url: '/hostile',
      cspNonce: 'r4nd0m',
    });
    const head = new DOMParser().parseFromString(
      `<html><head>${headHtml}</head><body></body></html>`,
      'text/html',
    );

    expect(head.body.childElementCount).toBe(0);
    expect(head.querySelectorAll('script')).toHaveLength(1);
    expect(head.title).toBe('</title><script>alert(1)</script>');
    expect(head.querySelector('meta')?.getAttribute('content')).toBe(
      '"><script>alert(2)</script>',
    );
    expect(head.querySelector('link')).toBeNull();
    const jsonLd = head.querySelector('script')!;
    expect(jsonLd.getAttribute('type')).toBe('application/ld+json');
    expect(jsonLd.getAttribute('nonce')).toBe('r4nd0m');
    expect(jsonLd.textContent).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(jsonLd.textContent!).name).toBe(
      '</script><script>alert(4)</script>\u2028',
    );
  });

  it('omits a path without a configured origin, whatever the request says', async () => {
    const { headHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideCraftRouter(ssrHeadRoutes.toRoutes()),
        ] as const,
      },
      url: '/animals/42',
    });

    expect(headHtml).toBe('<title data-craft-head="title">Animal 42</title>');
  });

  it('counts the head in the size allowed for the answer', async () => {
    const { html, headHtml } = await renderCraft({
      config,
      url: '/animals/42',
    });
    const size = new TextEncoder().encode(html + headHtml).length;

    await expect(
      renderCraft({
        config,
        url: '/animals/42',
        securityPolicy: { ssr: { maxHtmlBytes: size - headHtml.length } },
      }),
    ).rejects.toThrow();
  });

  it('keeps the head of two simultaneous requests apart, lazy page included', async () => {
    loads = [];
    const lazy = {
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(ssrHeadLazyRoutes.toRoutes()),
      ] as const,
    };
    const first = renderCraft({ config: lazy, url: '/animals/1' });
    const second = renderCraft({ config: lazy, url: '/animals/2' });
    // One load of the module may serve both requests: end whatever started.
    const done = Promise.all([first, second]);
    let settled = false;
    void done.finally(() => (settled = true));
    while (!settled) {
      for (const end of loads.splice(0).reverse()) end();
      await new Promise((resolve) => setTimeout(resolve));
    }
    const [one, two] = await done;

    expect(one.headHtml).toBe(
      '<title data-craft-head="title">Animal 1</title>',
    );
    expect(two.headHtml).toBe(
      '<title data-craft-head="title">Animal 2</title>',
    );
  });

  it('hydrates on the tags of the server, without a duplicate', async () => {
    const { html, headHtml } = await renderCraft({
      config,
      url: '/animals/42',
    });
    window.history.replaceState(null, '', '/animals/42');
    document.head.innerHTML = headHtml;
    document.body.innerHTML = html;
    const tags = [...document.head.children];

    const hydrated = hydrateCraft({
      config,
      host: document.querySelector('craft-root')!,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect([...document.head.children]).toEqual(tags);
    expect(document.head.children[1]).toBe(tags[1]);
    expect(document.title).toBe('Animal 42');
    expect(hydrated.mismatches).toEqual([]);
    hydrated.destroy();
    window.history.replaceState(null, '', '/');
  });

  it.each(['eager', 'lazy'] as const)(
    'keeps what the server wrote until the lazy child page is hydrated (%s parent)',
    async (parent) => {
      const page = await hydrateWatched(parent);

      expect(childLoads).toBe(1);
      expect(page.title).toBe('Animal 7');
      expect(page.changes()).toEqual([]);
      expect(page.hydrated.mismatches).toEqual([]);
      page.end();
    },
  );

  it('takes the head over even when the parent page has no child outlet', async () => {
    zooLabel.set('Zoo');
    const page = await hydrateWatched('closed');
    expect(page.title).toBe('Zoo');
    expect(page.changes()).toEqual([]);

    zooLabel.set('Zoo, closed');
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(document.title).toBe('Zoo, closed');
    page.end();
  });

  it('writes the static title of a page under a route that declares head', async () => {
    const { rootedRoutes } = craftRoutes('rooted', [
      {
        path: 'shop',
        component: ZooPage,
        title: 'Shop',
        head: craftRouteHead(function* () {
          return {};
        }),
        children: craftRoutes('rootedChild', [
          { path: 'cart', component: AnimalPage, title: 'Cart' },
        ]).rootedChildRoutes.toRoutes(),
      },
    ]);

    const { headHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideCraftRouter(rootedRoutes.toRoutes()),
        ] as const,
      },
      url: '/shop/cart',
    });

    expect(headHtml).toBe('<title data-craft-head="title">Cart</title>');
  });

  it('writes nothing when no route of the page declares head', async () => {
    const { titledRoutes } = craftRoutes('titled', [
      { path: 'cart', component: AnimalPage, title: 'Cart' },
    ]);

    const { headHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideCraftRouter(titledRoutes.toRoutes()),
        ] as const,
      },
      url: '/cart',
    });

    expect(headHtml).toBe('');
  });

  it('evaluates head once per server render, without a warning', async () => {
    let heads = 0;
    const { onceRoutes } = craftRoutes('once', [
      {
        path: 'once',
        component: AnimalPage,
        title: 'Once',
        head: craftRouteHead(function* () {
          heads += 1;
          return { description: 'once' };
        }),
      },
    ]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { headHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(App),
          provideCraftRouter(onceRoutes.toRoutes()),
        ] as const,
      },
      url: '/once',
    });

    expect(headHtml).toContain('>Once</title>');
    expect(heads).toBe(1);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('returns the lang of the deepest route, outside of the document', async () => {
    const { htmlLang, headHtml, html } = await renderCraft({
      config: langConfig(),
      url: '/zoo/7',
    });

    expect(htmlLang).toBe('fr');
    expect(headHtml).toBe('');
    expect(html).not.toContain('lang=');
  });

  it('returns no lang when no route gives one', async () => {
    const { htmlLang } = await renderCraft({
      config: langConfig(),
      url: '/cart',
    });

    expect(htmlLang).toBeUndefined();
  });

  it('never rewrites the lang of the server while it hydrates', async () => {
    const { html, htmlLang } = await renderCraft({
      config: langConfig(),
      url: '/zoo/7',
    });
    window.history.replaceState(null, '', '/zoo/7');
    document.documentElement.lang = htmlLang ?? '';
    document.body.innerHTML = html;
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) =>
      changes.push(...records),
    );
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['lang'],
    });

    const hydrated = hydrateCraft({
      config: langConfig(),
      host: document.querySelector('craft-root')!,
    });
    await new Promise((resolve) => setTimeout(resolve, 40));

    expect([...changes, ...observer.takeRecords()]).toEqual([]);
    expect(document.documentElement.lang).toBe('fr');
    expect(hydrated.mismatches).toEqual([]);
    observer.disconnect();
    hydrated.destroy();
    window.history.replaceState(null, '', '/');
    document.documentElement.removeAttribute('lang');
  });
});
