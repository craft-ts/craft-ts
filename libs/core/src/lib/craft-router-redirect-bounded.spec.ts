/** A redirection always ends, however the addresses it answers are written. */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createBrowserPlatform,
  createServerPlatform,
  provideCraftPlatform,
} from './craft-platform';
import {
  CraftRouter,
  provideCraftRouter,
  withHashLocation,
} from './craft-router';
import { ɵcraftPendingLinks } from './craft-router-link-pending';
import { provideCraftHistory, ɵinjectCraftMatch } from './craft-router-tokens';
import { craftUse } from './craft-use';
import { CraftErrorHandler } from './host/craft-compat';
import {
  createBrowserHistory,
  type CraftHistory,
} from './host/craft-router-runtime';
import { CraftTestBed } from './host/craft-test-bed';
import { ɵinjectCraftRouteActivationTracker } from './craft-route-activation';

class Page {}

const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const reported: unknown[] = [];

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  window.history.replaceState(null, '', '/home');
  reported.length = 0;
});
afterEach(() => vi.restoreAllMocks());

type Start = {
  /** Where the visitor arrives, when it is not `/home`. */
  at?: string;
  server?: boolean;
  history?: () => CraftHistory;
};

const start = (
  routes: object[],
  hash = false,
  { at, server, history }: Start = {},
) => {
  if (hash) window.history.replaceState(null, '', `/#${at ?? '/home'}`);
  // A whole URL: `//go` alone would name a host.
  else if (at) window.history.replaceState(null, '', location.origin + at);
  const all = [
    { path: 'home', component: Page },
    { path: 'a', component: Page },
    { path: 'f/:x', component: Page },
    ...routes,
  ] as never;
  CraftTestBed.configureTestingModule({
    providers: [
      {
        provide: CraftErrorHandler,
        useValue: { handleError: (error: unknown) => reported.push(error) },
      },
      ...(hash
        ? [
            provideCraftPlatform(createBrowserPlatform(window)),
            provideCraftRouter(all, withHashLocation()),
          ]
        : [
            ...(server
              ? [provideCraftPlatform(createServerPlatform({ url: at }))]
              : []),
            provideCraftRouter(all),
            ...(history ? [provideCraftHistory(history) as never] : []),
          ]),
    ],
  });
  return CraftTestBed.runInCraftContext(() => {
    const match = ɵinjectCraftMatch();
    return { match, router: craftUse(CraftRouter()) };
  });
};

/** A redirection that never ends must not freeze the run of the tests. */
const CUT = 60;
let runs = 0;
beforeEach(() => (runs = 0));
const counted = (to: string) => (runs++ < CUT ? to : '');

type Form = [string, (to: string) => () => unknown];
const forms: Form[] = [
  ['an ordinary function', (to) => () => counted(to)],
  ['an async function', (to) => async () => counted(to)],
  [
    'a generator',
    (to) =>
      function* () {
        return counted(to);
      },
  ],
];

type Place = [string, string, (routes: object[]) => object[]];
const places: Place[] = [
  ['at the root', '', (routes) => routes],
  [
    'under loadChildren',
    '/lazy',
    (routes) => [{ path: 'lazy', loadChildren: async () => routes }],
  ],
];

/** The address asked, the route, the address it answers. */
const itself: [string, string, string][] = [
  ['/go', 'go', '/go?'],
  ['/go', 'go', '/go#'],
  ['/go?x=a b', 'go', '/go?x=a b'],
  ['/go?x=é', 'go', '/go?x=é'],
  ['/é', 'é', '/é'],
  ['/q', 'q', '/x/../q'],
];

/** Two routes, and what each answers. */
const each: [string, [string, string], [string, string]][] = [
  ['an empty "?"', ['p', '/q?'], ['q', '/p?']],
  ['an empty "#"', ['p', '/q#'], ['q', '/p#']],
  ['a space', ['p', '/q?x=a b'], ['q', '/p?x=a b']],
  ['"é"', ['é', '/è'], ['è', '/é']],
  ['"/x/../"', ['p', '/x/../q'], ['q', '/x/../p']],
];

describe.each(forms)('%s', (_, form) => {
  describe.each(places)('%s', (_, prefix, place) => {
    it.each(itself)(
      'at %s, stops when %s answers %s',
      async (asked, path, answer) => {
        const { router } = start(
          place([{ path, redirectTo: form(`${prefix}${answer}`) }]),
        );

        await router.navigateByUrl(`${prefix}${asked}`);
        await after(50);

        expect(runs).toBe(1);
        expect(reported).toHaveLength(1);
        expect(router.getCurrentNavigation()).toBeNull();
      },
    );

    it.each(each)(
      'stops two routes that send to each other with %s',
      async (_, [path, answer], [other, back]) => {
        const { router } = start(
          place([
            { path, redirectTo: form(`${prefix}${answer}`) },
            { path: other, redirectTo: form(`${prefix}${back}`) },
          ]),
        );

        await router.navigateByUrl(`${prefix}/${path}`);
        await after(100);

        expect(runs).toBeLessThanOrEqual(21);
        expect(reported).toHaveLength(1);
        expect(router.getCurrentNavigation()).toBeNull();
      },
    );
  });
});

it('counts again from zero at each navigation of the visitor', async () => {
  const { router } = start([{ path: 'go', redirectTo: () => counted('/a') }]);

  for (let visit = 0; visit < 25; visit++) {
    await router.navigateByUrl('/go');
    await after(5);
    expect(router.url).toBe('/a');
  }

  expect(reported).toEqual([]);
});

it.each([
  ['/f/a%20b', '/f/a%20b', 'a b'],
  ['/f/é', '/f/%C3%A9', 'é'],
])('follows %s to %s', async (answer, url, x) => {
  const { router, match } = start([{ path: 'go', redirectTo: () => answer }]);

  await router.navigateByUrl('/go');
  await after(30);

  expect(router.url).toBe(url);
  expect(match?.()?.params['x']).toBe(x);
  expect(reported).toEqual([]);
});

// A browser reads a host after two slashes, whatever their number.
it.each(['//a', '///f/1'])('does not follow %s', async (answer) => {
  const { router } = start([{ path: 'go', redirectTo: () => answer }]);

  await router.navigateByUrl('/go');
  await after(30);

  expect(router.url).toBe('/go');
  expect(reported).toHaveLength(1);
  expect(String(reported[0])).toContain(`"/go" to "${answer}"`);
  expect(router.getCurrentNavigation()).toBeNull();
});

it('reports once an address the history refuses', async () => {
  const replace = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, 'replaceState').mockImplementation(
    (state, title, url) => {
      if (url === '/a') throw new Error('refused');
      replace(state, title, url);
    },
  );
  const { router } = start([{ path: 'go', redirectTo: () => '/a' }]);

  await router.navigateByUrl('/go');
  await after(30);

  expect(router.url).toBe('/go');
  expect(reported).toEqual([new Error('refused')]);
  expect(router.getCurrentNavigation()).toBeNull();
});

describe('with hash addresses', () => {
  it('keeps the dots of an address: no route is there, so nothing loops', async () => {
    const { router, match } = start(
      [{ path: 'p', redirectTo: () => counted('/x/../a') }],
      true,
    );

    await router.navigateByUrl('/p');
    await after(50);

    expect(router.url).toBe('/x/../a');
    expect(match?.()).toBeNull();
    expect(runs).toBe(1);
    expect(reported).toEqual([]);
  });

  it.each([
    ['/f/a%3Fb', '/f/a%3Fb', 'a?b'],
    ['/f/é', '/f/%C3%A9', 'é'],
  ])('follows %s', async (answer, url, x) => {
    const { router, match } = start(
      [{ path: 'go', redirectTo: () => answer }],
      true,
    );

    await router.navigateByUrl('/go');
    await after(30);

    expect(window.location.hash).toBe(`#${url}`);
    expect(match?.()?.params['x']).toBe(x);
    expect(reported).toEqual([]);
  });

  it.each(each.filter(([name]) => name !== '"/x/../"'))(
    'stops two routes that send to each other with %s',
    async (_, [path, answer], [other, back]) => {
      const { router } = start(
        [
          { path, redirectTo: () => counted(answer) },
          { path: other, redirectTo: () => counted(back) },
        ],
        true,
      );

      await router.navigateByUrl(`/${path}`);
      await after(100);

      expect(runs).toBeLessThanOrEqual(21);
      expect(reported).toHaveLength(1);
    },
  );

  it.each(itself)(
    'at %s, stops when %s answers %s',
    async (asked, path, answer) => {
      const { router } = start(
        [{ path, redirectTo: () => counted(answer) }],
        true,
      );

      await router.navigateByUrl(asked);
      await after(100);

      expect(runs).toBeLessThanOrEqual(21);
      expect(reported).toHaveLength(1);
    },
  );
});

/** The address visited, the path of the redirection, what it answers. */
const slashes: [string, string, string][] = [
  ['//', '', '/a'],
  ['///', '', '/a'],
  ['//[', '**', '/a'],
  ['//a:b', '**', '/a'],
  ['//go', 'go', '/'],
];

describe.each([
  ['in a browser', false, false],
  ['with hash addresses', true, false],
  ['on a server', false, true],
])('an address visited with leading slashes, %s', (_, hash, server) => {
  describe.each(forms)('%s', (_, form) => {
    it.each(slashes)('follows %s', async (at, path, answer) => {
      const root = answer === '/' ? [{ path: '', component: Page }] : [];
      const { router } = start(
        [{ path, redirectTo: form(answer) }, ...root],
        hash,
        { at, server },
      );

      await after(50);

      expect(reported).toEqual([]);
      expect(router.url).toBe(answer);
      expect(runs).toBe(1);
    });
  });
});

it.each(['//', '//[', '//a:b'])(
  'keeps the links quiet while %s is redirected',
  async (at) => {
    const thrown: unknown[] = [];
    const catchIt = (event: ErrorEvent) => {
      thrown.push(event.error);
      event.preventDefault();
    };
    window.addEventListener('error', catchIt);
    const { router } = start([
      {
        path: at === '//' ? '' : '**',
        redirectTo: async () => (await after(20), '/a'),
      },
    ]);
    CraftTestBed.runInCraftContext(() =>
      ɵcraftPendingLinks(ɵinjectCraftRouteActivationTracker(), router).register(
        {
          href: () => '/a',
          element: document.createElement('a'),
          set: () => undefined,
        },
      ),
    );

    window.history.pushState(null, '', location.origin + at);
    window.dispatchEvent(new PopStateEvent('popstate'));
    await after(60);
    window.removeEventListener('error', catchIt);

    expect(thrown).toEqual([]);
    expect(reported).toEqual([]);
    expect(router.url).toBe('/a');
  },
);

/** What an application may give `provideCraftHistory`: less is promised. */
const histories: [string, (inner: CraftHistory) => Partial<CraftHistory>][] = [
  ['`get()` answers a copy', (inner) => ({ get: () => ({ ...inner.get() }) })],
  [
    '`listen` passes a copy on',
    (inner) => ({
      listen: (fn) => inner.listen((next, source) => fn({ ...next }, source)),
    }),
  ],
  [
    '`replace` is applied in a microtask',
    (inner) => ({
      replace: (url, state) => queueMicrotask(() => inner.replace(url, state)),
    }),
  ],
];

describe.each(histories)('with a history whose %s', (_, change) => {
  const history = () => {
    const inner = createBrowserHistory(window);
    return { ...inner, ...change(inner) };
  };

  describe.each(forms)('%s', (_, form) => {
    it('stops two routes that send to each other', async () => {
      const { router } = start(
        [
          { path: 'p', redirectTo: form('/q') },
          { path: 'q', redirectTo: form('/p') },
        ],
        false,
        { history },
      );

      await router.navigateByUrl('/p');
      await after(100);

      expect(runs).toBeLessThanOrEqual(21);
      expect(reported).toHaveLength(1);
    });
  });

  it('counts again from zero at each navigation of the visitor', async () => {
    const { router } = start(
      [{ path: 'go', redirectTo: () => counted('/a') }],
      false,
      { history },
    );

    for (let visit = 0; visit < 25; visit++) {
      await router.navigateByUrl('/go');
      await after(5);
      expect(router.url).toBe('/a');
    }

    expect(reported).toEqual([]);
  });
});

it('stops a function that navigates to a route that sends back', async () => {
  const { router } = start([
    {
      path: 'p',
      redirectTo: (): undefined => {
        if (runs++ < CUT) void router.navigateByUrl('/q');
      },
    },
    { path: 'q', redirectTo: () => counted('/p') },
  ]);

  await router.navigateByUrl('/p');
  await after(100);

  expect(runs).toBeLessThanOrEqual(2 * 21);
  expect(reported).toHaveLength(1);
});

it('counts nothing for a redirection the visitor interrupts', async () => {
  const { router } = start([
    { path: 'go', redirectTo: async () => (await after(10), '/a') },
  ]);

  for (let visit = 0; visit < 30; visit++) {
    void router.navigateByUrl('/go');
    await after(1);
  }
  await after(40);

  expect(router.url).toBe('/a');
  expect(reported).toEqual([]);
});

it('counts again from zero when a function answers nothing', async () => {
  const { router } = start([
    { path: 'p', redirectTo: () => '/q' },
    { path: 'q', redirectTo: () => '' },
  ]);

  for (let visit = 0; visit < 30; visit++) {
    await router.navigateByUrl('/p');
    await after(5);
  }

  expect(reported).toEqual([]);
});

// The limit of a count that only a page or an error ends: a chain the visitor
// cuts halfway, over and over, is taken for a loop.
it('reports a chain cut halfway more than 20 times in a row', async () => {
  const { router } = start([
    { path: 'p', redirectTo: () => '/q' },
    { path: 'q', redirectTo: async () => (await after(30), '/a') },
  ]);
  const cut = async () => {
    void router.navigateByUrl('/p');
    await after(5);
  };

  for (let visit = 0; visit < 20; visit++) await cut();
  expect(reported).toEqual([]);
  await cut();

  expect(reported).toHaveLength(1);
});

it.each([
  ['succeeds', '/lazy/a', async () => [{ path: 'a', component: Page }]],
  ['ends on no route', '/lazy/none', async () => []],
])(
  'has no navigation in progress once loadChildren %s',
  async (_, address, loadChildren) => {
    const { router } = start([{ path: 'lazy', loadChildren }]);

    await router.navigateByUrl(address);
    await after(30);

    expect(router.getCurrentNavigation()).toBeNull();
  },
);
