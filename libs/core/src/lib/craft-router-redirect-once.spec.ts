// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftException } from './craft-exception';
import { ɵinjectCraftGlobalError } from './craft-route-exceptions';
import { CraftRouter, provideCraftRouter } from './craft-router';
import { ɵinjectCraftMatch } from './craft-router-tokens';
import { craftComputed } from './craft-computed';
import { craftService } from './craft-service';
import { craftUntilSettled } from './craft-until-settled';
import { craftUse } from './craft-use';
import { CraftErrorHandler } from './host/craft-compat';
import { craftSignal } from './host/craft-signal';
import { CraftTestBed } from './host/craft-test-bed';
import { mutation } from './mutation';
import { query } from './query';

class Page {}

const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const pause = () =>
  craftUntilSettled(
    (function* () {
      return after(1);
    })(),
  );

const reported: unknown[] = [];
const rejections: unknown[] = [];
const record = (reason: unknown) => rejections.push(reason);

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  window.history.replaceState(null, '', '/home');
  reported.length = 0;
  rejections.length = 0;
  process.on('unhandledRejection', record);
});
afterEach(() => {
  process.off('unhandledRejection', record);
  vi.restoreAllMocks();
});

const start = (routes: object[]) => {
  CraftTestBed.configureTestingModule({
    providers: [
      {
        provide: CraftErrorHandler,
        useValue: { handleError: (error: unknown) => reported.push(error) },
      },
      provideCraftRouter([
        { path: 'home', component: Page },
        { path: 'a', component: Page },
        ...routes,
      ] as never),
    ],
  });
  return CraftTestBed.runInCraftContext(() => {
    ɵinjectCraftMatch();
    return {
      router: craftUse(CraftRouter()),
      globalError: ɵinjectCraftGlobalError(),
    };
  });
};

/** Each `fetch` waits for the test to answer it. */
const source = () => {
  const answers: ((found: boolean) => void)[] = [];
  const params = craftSignal(1);
  const { Source } = craftService(
    { name: 'Source', providedIn: 'global' },
    function* () {
      const current = yield* query('current', {
        params: () => params(),
        loader: () =>
          new Promise<{ to: string } | ReturnType<typeof notFound>>(
            (resolve) => {
              answers.push((found) =>
                resolve(found ? { to: '/a' } : notFound()),
              );
            },
          ),
      });
      yield* craftComputed('target', function* () {
        return (yield* current.settledValue()).to;
      });
    },
  );
  const answer = (found = true) => answers.splice(0).forEach((a) => a(found));
  return { Source, params, answer, fetches: () => answers.length };
};
const notFound = () => craftException({ _tag: 'NOT_FOUND' });

const consume = () => {
  let posts = 0;
  const { Api } = craftService(
    { name: 'Api', providedIn: 'global' },
    function* () {
      yield* mutation('consume', {
        method: (token: string) => token,
        loader: async () => {
          posts++;
          await after(10);
          return { to: '/a' };
        },
      });
    },
  );
  return { Api, posts: () => posts };
};

describe('redirectTo waits where it stands', () => {
  it('writes once, then waits for the answer of the write', async () => {
    const { Api, posts } = consume();
    const { router } = start([
      {
        path: 'go',
        redirectTo: function* () {
          yield* Api.consume.mutate('once');
          return (yield* Api.consume.settledValue()).to;
        },
      },
    ]);

    await router.navigateByUrl('/go');
    await after(100);

    expect(posts()).toBe(1);
    expect(router.url).toBe('/a');
    expect(reported).toEqual([]);
    expect(rejections).toEqual([]);
  });

  it('writes once when the write changes a source it has read', async () => {
    const { Api, posts } = consume();
    const { router } = start([
      {
        path: 'go',
        redirectTo: function* () {
          yield* Api.consume.settledValue();
          yield* Api.consume.mutate('again');
          yield* pause();
          return (yield* Api.consume.settledValue()).to;
        },
      },
    ]);
    CraftTestBed.runInCraftContext(() => {
      craftUse(function* () {
        yield* Api.consume.mutate('first');
      });
    });
    await after(30);

    await router.navigateByUrl('/go');
    await after(200);

    expect(posts()).toBe(2);
    expect(router.url).toBe('/a');
    expect(reported).toEqual([]);
  });

  it('publishes the exception of a source that fails while it waits', async () => {
    const { Source, answer } = source();
    const { router, globalError } = start([
      {
        path: 'go',
        redirectTo: function* () {
          return (yield* Source.current.settledValue()).to;
        },
      },
    ]);

    const arrived = router.navigateByUrl('/go');
    await after(30);
    answer(false);
    await after(30);

    expect(await arrived).toBe(false);
    expect(router.url).toBe('/go');
    expect(globalError()).toMatchObject({ _tag: 'NOT_FOUND' });
    expect(reported).toEqual([]);
    expect(rejections).toEqual([]);
  });

  it.each([
    [
      'another navigation replaces it',
      async (router: { navigateByUrl(url: string): unknown }) => {
        await router.navigateByUrl('/home');
      },
    ],
    [
      'the application is destroyed',
      async () => {
        CraftTestBed.resetTestingModule();
      },
    ],
  ])('stops waiting when %s', async (_, leave) => {
    const { Source, answer } = source();
    let resumed = 0;
    const { router } = start([
      {
        path: 'go',
        redirectTo: function* () {
          const current = yield* Source.current.settledValue();
          resumed++;
          return current.to;
        },
      },
    ]);

    void router.navigateByUrl('/go');
    await after(30);
    await leave(router);
    answer();
    await after(30);

    expect(resumed).toBe(0);
    expect(window.location.pathname).not.toBe('/a');
    expect(reported).toEqual([]);
    expect(rejections).toEqual([]);
  });

  it.each([
    ['an ordinary function', false],
    ['an async function', true],
  ])(
    'says what to do when %s reads a source that has no value yet',
    async (_, asynchronous) => {
      const { Source, answer } = source();
      let runs = 0;
      const read = () => {
        runs++;
        return craftUse(craftUse(Source()).target());
      };
      const { router } = start([
        {
          path: 'go',
          redirectTo: asynchronous ? async () => read() : read,
        },
      ]);

      await router.navigateByUrl('/go');
      await after(30);
      answer();
      await after(30);

      expect(runs).toBe(1);
      expect(router.url).toBe('/go');
      expect(reported).toHaveLength(1);
      expect(String(reported[0])).toContain('redirectTo of "/go"');
      expect(String(reported[0])).toContain('"current"');
      expect(String(reported[0])).toContain('yield* source.settledValue()');
      expect(rejections).toEqual([]);
    },
  );

  it('does not run a redirectTo function to preload its address', async () => {
    let writes = 0;
    const { router } = start([
      {
        path: 'go',
        redirectTo: () => {
          writes++;
          return '/a';
        },
      },
      {
        path: 'lazy',
        loadChildren: async () => [
          {
            path: 'go',
            redirectTo: () => {
              writes++;
              return '/a';
            },
          },
        ],
      },
    ]);

    await router.preload('/go');
    await router.preload('/lazy/go');

    expect(writes).toBe(0);
  });
});

const service = () => {
  const { Flag } = craftService(
    { name: 'Flag', providedIn: 'global' },
    function* () {
      yield* craftComputed('on', () => true);
    },
  );
  return Flag;
};

type Form = [string, (to: () => string) => () => unknown];

const forms: Form[] = [
  [
    'an ordinary function reading a service',
    (to) => {
      const Flag = service();
      return () => (craftUse(Flag()).on() ? to() : '/home');
    },
  ],
  [
    'a generator reading a service',
    (to) => {
      const Flag = service();
      return function* () {
        const flag = yield* Flag();
        return flag.on() ? to() : '/home';
      };
    },
  ],
  ['an async function', (to) => async () => to()],
  [
    'a generator that waits',
    (to) =>
      function* () {
        yield* pause();
        return to();
      },
  ],
];

describe.each([
  ['at the root', (routes: object[]) => routes, ''],
  [
    'under loadChildren',
    (routes: object[]) => [{ path: 'lazy', loadChildren: async () => routes }],
    '/lazy',
  ],
])('a redirectTo %s', (_, place, base) => {
  const child = [{ path: 'page', component: Page }];

  it.each(forms)('of %s reaches a lazy page', async (__, form) => {
    let runs = 0;
    const to = () => {
      runs++;
      return '/other/page';
    };
    const { router } = start([
      ...place([{ path: 'go', redirectTo: form(to) }]),
      { path: 'other', loadChildren: async () => child },
    ]);

    await router.navigateByUrl(`${base}/go`);
    await after(100);

    expect(router.url).toBe('/other/page');
    expect(runs).toBe(1);
    expect(reported).toEqual([]);
  });

  it.each(forms)('of %s is stopped in a loop', async (__, form) => {
    let runs = 0;
    // The hard stop keeps a failing run from looping for ever.
    const to = (next: string) => () => (++runs < 200 ? next : '/home');
    const { router } = start(
      place([
        { path: 'one', redirectTo: form(to(`${base}/two`)) },
        { path: 'two', redirectTo: form(to(`${base}/one`)) },
      ]),
    );

    await router.navigateByUrl(`${base}/one`);
    await after(300);

    expect(runs).toBe(21);
    expect(reported).toHaveLength(1);
    expect(String(reported[0])).toContain('20 redirections');
  });

  it.each(forms)(
    'of %s leading to ever new addresses is stopped',
    async (__, form) => {
      let runs = 0;
      const to = () => (++runs < 200 ? `${base}/go?n=${runs}` : '/home');
      const { router } = start(place([{ path: 'go', redirectTo: form(to) }]));

      await router.navigateByUrl(`${base}/go`);
      await after(300);

      expect(runs).toBe(21);
      expect(reported).toHaveLength(1);
    },
  );
});

describe('two tests in a row with a redirection', () => {
  const redirects = async () => {
    const Flag = service();
    const { router } = start([
      { path: 'go', redirectTo: () => (craftUse(Flag()).on() ? '/a' : '') },
    ]);

    await router.navigateByUrl('/go');
    await after(10);

    expect(router.url).toBe('/a');
  };

  it('redirects in the first one', redirects);
  it('redirects in the second one', redirects);
});
