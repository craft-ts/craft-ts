/** A redirection always ends, however the addresses it answers are written. */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBrowserPlatform, provideCraftPlatform } from './craft-platform';
import {
  CraftRouter,
  provideCraftRouter,
  withHashLocation,
} from './craft-router';
import { ɵinjectCraftMatch } from './craft-router-tokens';
import { craftUse } from './craft-use';
import { CraftErrorHandler } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';

class Page {}

const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const reported: unknown[] = [];

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  window.history.replaceState(null, '', '/home');
  reported.length = 0;
});
afterEach(() => vi.restoreAllMocks());

const start = (routes: object[], hash = false) => {
  if (hash) window.history.replaceState(null, '', '/#/home');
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
        : [provideCraftRouter(all)]),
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
  ['//a', '/a', undefined],
  ['///f/1', '/f/1', '1'],
])('follows %s to %s', async (answer, url, x) => {
  const { router, match } = start([{ path: 'go', redirectTo: () => answer }]);

  await router.navigateByUrl('/go');
  await after(30);

  expect(router.url).toBe(url);
  expect(match?.()?.params['x']).toBe(x);
  expect(reported).toEqual([]);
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
