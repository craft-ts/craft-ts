/** The address a `redirectTo` function answers with, and the ones that lead nowhere. */
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftException } from './craft-exception';
import { CraftRouter, provideCraftRouter } from './craft-router';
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

const start = (routes: object[]) => {
  CraftTestBed.configureTestingModule({
    providers: [
      {
        provide: CraftErrorHandler,
        useValue: { handleError: (error: unknown) => reported.push(error) },
      },
      provideCraftRouter([
        { path: 'home', component: Page },
        { path: 'f/:x', component: Page },
        { path: 't/:x', component: Page },
        ...routes,
      ] as never),
    ],
  });
  return CraftTestBed.runInCraftContext(() => {
    const match = ɵinjectCraftMatch();
    return { match, router: craftUse(CraftRouter()) };
  });
};

type Form = [string, (to: string) => () => unknown];
const forms: Form[] = [
  ['an ordinary function', (to) => () => to],
  ['an async function', (to) => async () => to],
  [
    'a generator',
    (to) =>
      function* () {
        return to;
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

describe.each(forms)('%s', (_, form) => {
  describe.each(places)('%s', (_, prefix, place) => {
    it.each([
      ['/f/a%2Fb', '/f/a%2Fb', 'a/b'],
      ['/f/a%3Fb', '/f/a%3Fb', 'a?b'],
      ['/f/a%23b', '/f/a%23b', 'a#b'],
      ['f/a%3Fb', '/f/a%3Fb', 'a?b'],
      ['/t/:30', '/t/:30', ':30'],
      ['/t/12:30', '/t/12:30', '12:30'],
      ['/t/1?at=12:30&q=a%26b#h%23', '/t/1?at=12:30&q=a%26b#h%23', '1'],
    ])('keeps %s as it is', async (answer, url, x) => {
      const { router, match } = start(
        place([{ path: 'go', redirectTo: form(answer) }]),
      );

      await router.navigateByUrl(`${prefix}/go`);
      await after(30);

      expect(router.url).toBe(url);
      expect(match?.()?.params['x']).toBe(x);
      expect(reported).toEqual([]);
    });

    it('still fills the params of the route it leaves', async () => {
      const { router, match } = start(
        place([{ path: 'old/:id', redirectTo: form('/f/:id') }]),
      );

      await router.navigateByUrl(`${prefix}/old/a%3Fb`);
      await after(30);

      expect(router.url).toBe('/f/a%3Fb');
      expect(match?.()?.params['x']).toBe('a?b');
    });
  });
});

describe.each(places)(
  'a redirection that leads back, %s',
  (_, prefix, place) => {
    it.each(forms)(
      'is named when %s answers its own address',
      async (_, form) => {
        const { router } = start(
          place([{ path: 'a2', redirectTo: form(`${prefix}/a2`) }]),
        );

        await router.navigateByUrl(`${prefix}/a2`);
        await after(30);

        expect(reported).toHaveLength(1);
        expect(String(reported[0])).toContain(`${prefix}/a2 → ${prefix}/a2`);
        expect(router.getCurrentNavigation()).toBeNull();
      },
    );

    it.each(forms)(
      'is named when a string leads to %s that answers the start',
      async (_, form) => {
        const { router } = start(
          place([
            { path: 'a2', redirectTo: `${prefix}/b2` },
            { path: 'b2', redirectTo: form(`${prefix}/a2`) },
          ]),
        );

        await router.navigateByUrl(`${prefix}/a2`);
        await after(30);

        expect(reported).toHaveLength(1);
        expect(String(reported[0])).toContain(
          `${prefix}/a2 → ${prefix}/b2 → ${prefix}/a2`,
        );
        expect(router.getCurrentNavigation()).toBeNull();
      },
    );
  },
);

describe('a redirection that reaches no page leaves no navigation under way', () => {
  it.each([
    ['answers nothing', () => ''],
    ['answers an exception', () => craftException({ _tag: 'NO' })],
    [
      'throws',
      () => {
        throw new Error('down');
      },
    ],
  ])('when the function %s', async (_, redirectTo) => {
    const { router } = start([{ path: 'go', redirectTo }]);

    await router.navigateByUrl('/go');
    await after(30);

    expect(router.getCurrentNavigation()).toBeNull();
  });

  it('when two functions send to each other', async () => {
    const { router } = start([
      { path: 'a2', redirectTo: () => '/b2' },
      { path: 'b2', redirectTo: () => '/a2' },
    ]);

    await router.navigateByUrl('/a2');
    await after(200);

    expect(reported).toHaveLength(1);
    expect(router.getCurrentNavigation()).toBeNull();
  });
});
