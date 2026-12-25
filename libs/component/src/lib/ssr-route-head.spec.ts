// @vitest-environment jsdom
import {
  CraftActivatedRoute,
  craftRoutes,
  provideCraftPublicOrigin,
  provideCraftRouter,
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

const App = craftComponent('SsrRouteHeadApp', () => div([CraftRouterOutlet()]));
const AnimalPage = craftComponent('SsrRouteHeadAnimal', () => p('animal'));

const { ssrHeadRoutes } = craftRoutes('ssrHead', [
  {
    path: 'animals/:id',
    component: AnimalPage,
    head: function* () {
      const route = yield* CraftActivatedRoute();
      const id = route.snapshot.params['id'];
      return { title: `Animal ${id}`, canonical: `/animals/${id}` };
    },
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
    head: function* () {
      const route = yield* CraftActivatedRoute();
      return { title: `Animal ${route.snapshot.params['id']}` };
    },
  },
]);

const { ssrHeadHostileRoutes } = craftRoutes('ssrHeadHostile', [
  {
    path: 'hostile',
    component: AnimalPage,
    head: function* () {
      return {
        title: '</title><script>alert(1)</script>',
        description: '"><script>alert(2)</script>',
        canonical: 'javascript:alert(3)',
        jsonLd: { name: '</script><script>alert(4)</script>\u2028' },
      };
    },
  },
]);

const hostile = {
  providers: [
    provideCraftRootComponent(App),
    provideCraftRouter(ssrHeadHostileRoutes.toRoutes()),
  ],
};

const config = {
  providers: [
    provideCraftRootComponent(App),
    provideCraftRouter(ssrHeadRoutes.toRoutes()),
    provideCraftPublicOrigin('https://refuge.example'),
  ],
};

describe('SSR head of a route', () => {
  it('renders the title and the canonical link of the params in the URL', async () => {
    const { headHtml } = await renderCraft({ config, url: '/animals/42' });

    expect(headHtml).toBe(
      '<title data-craft-head="title">Animal 42</title>' +
        '<link data-craft-head="canonical" rel="canonical" href="https://refuge.example/animals/42">',
    );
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
        ],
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
      ],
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
});
