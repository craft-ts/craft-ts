// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftExpose,
  CraftRouter,
  craftRoutes,
  craftRouteTarget,
  craftService,
  craftUntilSettled,
  injectCraftGlobalError,
  provideCraftRouter,
  provideCraftViewTransitionsEnabled,
  query,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, div, p } from '../index';
import { DestroyRef, inject, runInCraftContext, signal } from './host-runtime';
import { provideCraftRouteLoadErrorComponent } from './bridge';
import { renderCraftComponent } from './testing';

/**
 * The live guards of a page stay active until the page is replaced: a refusal
 * takes the page off the screen, and moves nothing else.
 */

const sleep = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

function gate() {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => (open = resolve));
  function* wait() {
    yield* craftUntilSettled(
      (function* () {
        return promise;
      })(),
    );
  }
  return { open: () => open(), wait, promise };
}

let count = 0;
function compile(...routes: object[]) {
  const name = `left${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
  vi.restoreAllMocks();
});

type Refusal = 'false' | 'redirect' | 'render' | 'stay' | 'throw';

interface Setup {
  /** How the live guard of the page being left refuses. */
  readonly refusal?: Refusal;
  /** What the next page's guard answers. */
  readonly next?: boolean;
  readonly transitions?: boolean;
  /** The next page has a pending component, due at once or after this delay. */
  readonly pending?: boolean | number;
  /** The guarded page and the next one are sibling children of one layout. */
  readonly nested?: boolean;
  /** The layout has two outlets, each showing the same child. */
  readonly twin?: boolean;
  /** The layout is guarded by what guards its page. */
  readonly guardedLayout?: boolean;
  /** Where the redirection of the refusal goes. */
  readonly redirection?: string;
  /** The application names a screen for children that fail to load. */
  readonly errorScreen?: boolean;
  /** The nested pages sit under a second layout. */
  readonly deep?: boolean;
  /** What the live guard of the page creates fails to end. */
  readonly guardEndThrows?: boolean;
  /** Only the ends of these judgements fail. */
  readonly failingEnds?: readonly number[];
  /** A parent with no component guards the page too, on the same outlet. */
  readonly twoGuards?: boolean;
  /** The guarded route has an error component of its own. */
  readonly errorComponent?: boolean;
}

async function mount({
  refusal = 'redirect',
  next = true,
  transitions = false,
  pending = false,
  nested = false,
  twin = false,
  guardedLayout = false,
  redirection = '/login',
  errorScreen = false,
  deep = false,
  guardEndThrows = false,
  failingEnds,
  twoGuards = false,
  errorComponent = false,
}: Setup = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const allowed = signal(true);
  /** What the guard of the parent answers, under `twoGuards`. */
  const parentAllowed = signal(true);
  const departure = gate();
  const second = gate();
  /** Holds the children of `/late` back before they fail to load. */
  const late = gate();
  /** What ends, in order. */
  const log: string[] = [];
  /** The judgements of the guard whose resources are still alive. */
  const live = new Set<number>();
  let runs = 0;
  let handled = 0;
  const Secret = craftComponent(`LeftSecret${count++}`, function* () {
    inject(DestroyRef).onDestroy(() => log.push('-page'));
    return p('SECRET');
  });
  const Other = craftComponent(`LeftOther${count++}`, () => p('OTHER'));
  const Login = craftComponent(`LeftLogin${count++}`, () => p('LOGIN'));
  const Page = craftComponent(`LeftPage${count++}`, () => p('PAGE'));
  const Second = craftComponent(`LeftSecond${count++}`, () => p('SECOND'));
  const Failed = craftComponent(`LeftFailed${count++}`, () => p('FAILED'));
  const Waiting = craftComponent(`LeftWaiting${count++}`, () => p('WAITING'));
  const Broken = craftComponent(`LeftBroken${count++}`, () => p('BROKEN'));
  const Layout = craftComponent(`LeftLayout${count++}`, () =>
    div([
      p('LAYOUT '),
      CraftRouterOutlet({}),
      ...(twin ? [CraftRouterOutlet({})] : []),
    ]),
  );
  let block: CraftRouter['block'] | undefined;
  const Start = craftComponent(`LeftStart${count++}`, function* () {
    ({ block } = yield* CraftRouter());
    return p('START');
  });

  const guarded = {
    component: Secret,
    ...(errorComponent ? { errorComponent: { component: Failed } } : {}),
    canActivate: function* () {
      const run = ++runs;
      live.add(run);
      inject(DestroyRef).onDestroy(() => {
        live.delete(run);
        // The first judgement is the entry: what it creates goes with the route.
        // The next ones belong to the live guard.
        log.push(run === 1 ? '-route' : '-judgement');
        if (failingEnds?.includes(run) ?? (guardEndThrows && run > 1)) {
          throw new Error('guard end failed');
        }
      });
      if (allowed()) return true;
      if (refusal === 'throw') throw new Error('guard boom');
      return refusal === 'false'
        ? false
        : craftException({ _tag: 'Denied' as const });
    },
    ...(refusal === 'false' || refusal === 'throw'
      ? {}
      : {
          handleExceptions: {
            Denied: craftExceptionHandler(function* ({
              redirectUrl,
              renderComponent,
              stay,
            }) {
              handled++;
              return refusal === 'redirect'
                ? redirectUrl(redirection)
                : refusal === 'render'
                  ? renderComponent({ component: Failed })
                  : stay();
            }),
          },
        }),
  };
  const held = (
    path: string,
    component: object,
    opening: ReturnType<typeof gate>,
    extra: object = {},
  ) => ({
    path,
    component,
    canActivate: function* () {
      yield* opening.wait();
      return next;
    },
    ...extra,
  });
  const pages = [
    { path: 'n', ...guarded },
    held(
      'p',
      Page,
      departure,
      pending
        ? {
            pendingComponent: craftRouteTarget(Waiting),
            blankMs: 0,
            stayMs: pending === true ? 0 : pending,
            pendingMinMs: 0,
          }
        : {},
    ),
    held('q', Second, second),
    ...(twoGuards
      ? [
          {
            path: 'g',
            canActivate: function* () {
              return parentAllowed()
                ? true
                : craftException({ _tag: 'Closed' as const });
            },
            handleExceptions: {
              Closed: craftExceptionHandler(function* ({ redirectUrl }) {
                return redirectUrl(redirection);
              }),
            },
            children: compile({ path: 'n', ...guarded }),
          },
        ]
      : []),
  ];
  const inner = deep
    ? compile({ path: 's', component: Layout, children: compile(...pages) })
    : compile(...pages);
  const swaps: (() => void)[] = [];
  let holding = false;
  window.history.replaceState(null, '', '/start');
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter(
        compile(
          { path: 'start', component: Start },
          { path: 'other', component: Other },
          { path: 'login', component: Login },
          { path: 'gone', redirectTo: () => null },
          { path: 'closed', component: Other, canActivate: () => false },
          {
            path: 'late',
            loadChildren: () =>
              late.promise.then(() => Promise.reject(new Error('no chunk'))),
          },
          {
            path: 'broken',
            loadChildren: () => Promise.reject(new Error('no chunk')),
          },
          ...(nested
            ? [
                {
                  path: 's',
                  component: Layout,
                  children: inner,
                  ...(guardedLayout
                    ? {
                        canActivate: guarded.canActivate,
                        handleExceptions: guarded.handleExceptions,
                      }
                    : {}),
                },
              ]
            : pages),
          held('held', Page, departure),
        ) as never,
      ),
      ...(transitions ? [provideCraftViewTransitionsEnabled(true)] : []),
      ...(errorScreen ? [provideCraftRouteLoadErrorComponent(Broken)] : []),
    ] as never,
  });
  if (transitions) {
    Object.assign(document, {
      startViewTransition: (swap: () => void) => void swaps.push(swap),
    });
  }
  let destroyed = false;
  const end = () => {
    if (destroyed) return;
    destroyed = true;
    Reflect.deleteProperty(document, 'startViewTransition');
    rendered.destroy();
  };
  destroy = end;
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = async () => {
    for (let turn = 0; turn < 4; turn++) {
      await sleep();
      if (!holding) swaps.splice(0).forEach((swap) => swap());
      await rendered.flush();
    }
  };
  const base = deep ? '/s/s' : nested ? '/s' : twoGuards ? '/g' : '';
  await settle();
  void router.navigateByUrl(`${base}/n`);
  await settle();
  expect(rendered.element.textContent).toContain('SECRET');
  log.length = 0;

  /** Each answer a navigation gave, by path. */
  const answered: string[] = [];
  /** The addresses navigated to, from here on. */
  const navigations: string[] = [];
  const events = router.events?.subscribe((event) => {
    if (event.type === 'NavigationStart') navigations.push(event.url);
  });
  destroy = () => {
    events?.unsubscribe();
    end();
  };
  const answers: Record<string, boolean | undefined> = {};
  return {
    router,
    allowed,
    parentAllowed,
    departure,
    second,
    late,
    log,
    live,
    end,
    settle,
    swaps,
    hold: (value: boolean) => (holding = value),
    block: () => block,
    base,
    runs: () => runs,
    handled: () => handled,
    answers,
    answered,
    navigations,
    /** As `go`, to an address outside the pages. */
    async leave(path: string) {
      void router.navigateByUrl(path).then((value) => {
        answered.push(`${path} ${value}`);
      });
      await settle();
    },
    async go(path: string) {
      void router.navigateByUrl(`${base}${path}`).then((value) => {
        answered.push(`${path} ${value}`);
        answers[path] = value;
      });
      await settle();
    },
    screen: () => [router.url, rendered.element.textContent],
    globalError: () =>
      runInCraftContext(rendered.injector, () => injectCraftGlobalError()()),
  };
}

/** The judgement a change replaces, then the one that refused, then the page. */
const refusedLog = ['-judgement', '-judgement', '-page', '-route'];

const refusals = ['false', 'redirect', 'render', 'stay', 'throw'] as const;

describe.each(refusals)(
  'a live refusal (%s) of the page being left',
  (refusal) => {
    it.each([
      ['at the top', {}],
      ['between sibling pages', { nested: true }],
      ['with view transitions', { transitions: true }],
    ])(
      'takes the page off the screen and moves nothing, %s',
      async (_, options) => {
        const app = await mount({ refusal, ...options });
        const layout = app.base ? 'LAYOUT ' : '';
        await app.go('/p');

        app.allowed.set(false);
        await app.settle();

        expect([...app.screen(), app.answers['/p']]).toEqual([
          `${app.base}/p`,
          layout,
          undefined,
        ]);
        expect(app.handled()).toBe(0);
        expect(app.log).toEqual(refusedLog);
        expect([...app.live]).toEqual([]);
        expect(!!app.globalError()).toBe(false);

        app.departure.open();
        await app.settle();

        expect([...app.screen(), app.answers['/p']]).toEqual([
          `${app.base}/p`,
          `${layout}PAGE`,
          true,
        ]);
        expect(app.log).toEqual(refusedLog);
      },
    );
  },
);

it.each([
  ['at the top', {}],
  ['between sibling pages', { nested: true }],
  ['with view transitions', { transitions: true }],
])(
  'judges nothing again when nothing changes, and releases in order, %s',
  async (_, options) => {
    const app = await mount(options);
    const runs = app.runs();
    await app.go('/p');

    expect([app.runs(), app.log]).toEqual([runs, []]);

    app.departure.open();
    await app.settle();

    expect([app.runs(), app.log]).toEqual([
      runs,
      ['-judgement', '-page', '-route'],
    ]);
    expect([...app.live]).toEqual([]);
    // Replaced: the guard of the page gone judges nothing any more.
    app.allowed.set(false);
    await app.settle();
    expect([app.runs(), app.handled()]).toEqual([runs, 0]);
  },
);

/** One judgement of the page found again answers one change. */
async function expectWatchedOnce(app: Awaited<ReturnType<typeof mount>>) {
  await app.settle();
  expect(app.screen()).toEqual([
    `${app.base}/n`,
    expect.stringMatching('SECRET'),
  ]);
  const runs = app.runs();
  expect(app.live.size).toBeGreaterThan(0);
  app.allowed.set(false);
  await app.settle();
  expect([app.runs(), app.handled()]).toEqual([runs + 1, 1]);
  expect(app.screen()).toEqual(['/login', 'LOGIN']);
  expect([...app.live]).toEqual([]);
}

describe.each([
  ['at the top', {}],
  ['with view transitions', { transitions: true }],
])('a departure that does not happen, %s', (_, options) => {
  it('is refused: the page found again is watched once', async () => {
    const app = await mount({ ...options, next: false });
    await app.go('/p');
    app.departure.open();

    await expectWatchedOnce(app);
    expect(app.answers['/p']).toBe(false);
  });

  it('is cancelled: the page found again is watched once', async () => {
    const app = await mount(options);
    await app.go('/p');
    await app.go('/n');
    app.departure.open();

    await expectWatchedOnce(app);
  });

  it('is blocked: nothing changes, the page is watched once', async () => {
    const app = await mount(options);
    await app.go('/start');
    await app.go('/n');
    const blocker = app.block()!({ when: () => true, beforeUnload: false });
    await app.go('/p');
    blocker.reset();

    await expectWatchedOnce(app);
  });

  it('leads nowhere: the page left on screen is still watched', async () => {
    const app = await mount(options);
    await app.go('/p');
    // Its children do not load, and no screen says so: the page stays.
    await app.go('/broken/child');
    expect(app.screen()).toEqual(['/broken/child', 'SECRET']);

    app.allowed.set(false);
    await app.settle();

    expect([...app.screen(), app.handled()]).toEqual(['/login', 'LOGIN', 1]);
    expect([...app.live]).toEqual([]);
    expect(app.answered).toEqual(['/p false', '/broken/child false']);
  });
});

/**
 * A departure that ends nowhere leaves the page on screen: one a live guard has
 * taken off is gone back to, as when the departure is refused.
 */
const returns: Record<
  Refusal,
  { url: string; shows: string; handled: number }
> = {
  redirect: { url: '/login', shows: 'LOGIN', handled: 1 },
  render: { url: '/n', shows: 'FAILED', handled: 1 },
  stay: { url: '/n', shows: '', handled: 1 },
  false: { url: '/n', shows: '', handled: 0 },
  throw: { url: '/n', shows: '', handled: 0 },
};

const layouts: readonly [string, Setup][] = [
  ['at the top', {}],
  ['between sibling pages', { nested: true }],
  ['with view transitions', { transitions: true }],
  ['in two outlets at once', { nested: true, twin: true }],
];

const deadEnds = [
  ['children that do not load', '/late/child'],
  ['a redirection to nothing', '/gone'],
] as const;

describe.each(refusals)(
  'a live refusal (%s) of a page left for an address that leads nowhere',
  (refusal) => {
    const expected = returns[refusal];

    describe.each(layouts)('%s', (_, options) => {
      const screenOf = (app: Awaited<ReturnType<typeof mount>>) => {
        const [url, text] = app.screen();
        return [url, text!.replace(/LAYOUT /g, '')];
      };
      const url = (app: Awaited<ReturnType<typeof mount>>) =>
        expected.url === '/n' ? `${app.base}/n` : expected.url;
      // Both outlets of a layout still on screen show the error component.
      const shows =
        options.twin && refusal === 'render'
          ? expected.shows + expected.shows
          : expected.shows;

      it.each(deadEnds)(
        'is answered when the refusal comes after %s',
        async (_kind, address) => {
          const app = await mount({ refusal, ...options });
          await app.go('/p');
          await app.leave(address);
          app.late.open();
          await app.settle();
          app.navigations.length = 0;

          app.allowed.set(false);
          await app.settle();

          expect(screenOf(app)).toEqual([url(app), shows]);
          expect(
            app.navigations.filter((to) => to === `${app.base}/n`),
          ).toHaveLength(1);
          app.departure.open();
          await app.settle();
          expect(app.answered).toEqual(['/p false', `${address} false`]);
          // A refused entry keeps what its judgement created, as long as the
          // address stays on it.
          await app.leave('/start');
          expect([...app.live]).toEqual([]);
        },
      );

      it('is answered when the refusal comes before', async () => {
        const app = await mount({ refusal, ...options });
        await app.go('/p');
        await app.leave('/late/child');
        app.allowed.set(false);
        await app.settle();
        expect(app.screen()[0]).toBe('/late/child');
        app.navigations.length = 0;

        app.late.open();
        await app.settle();

        expect(screenOf(app)).toEqual([url(app), shows]);
        expect(
          app.navigations.filter((to) => to === `${app.base}/n`),
        ).toHaveLength(1);
        expect(app.answered).toEqual(['/p false', '/late/child false']);
        await app.leave('/start');
        expect([...app.live]).toEqual([]);
      });
    });
  },
);

describe.each(refusals)(
  'a live refusal (%s) in a child outlet of a page left for nowhere',
  (refusal) => {
    const expected = returns[refusal];

    it.each([
      ['in a child outlet', { nested: true }],
      ['two layouts down', { nested: true, deep: true }],
      ['in two outlets at once', { nested: true, twin: true }],
      ['with view transitions', { nested: true, transitions: true }],
      ['its guard failing to end', { nested: true, guardEndThrows: true }],
      ['at the top, its guard failing to end', { guardEndThrows: true }],
      [
        'on a layout, its guard failing to end',
        { nested: true, guardedLayout: true, guardEndThrows: true },
      ],
    ])('ends as at the top, %s', async (_, options) => {
      for (const order of ['before', 'after'] as const) {
        const app = await mount({ refusal, ...options });
        await app.leave('/held');
        if (order === 'before') {
          app.allowed.set(false);
          await app.settle();
        }
        await app.leave('/gone');
        if (order === 'after') {
          app.allowed.set(false);
          await app.settle();
        }

        const [url, text] = app.screen();
        expect([url, text!.replace(/LAYOUT /g, '')], order).toEqual([
          expected.url === '/n' ? `${app.base}/n` : expected.url,
          'twin' in options && refusal === 'render'
            ? expected.shows + expected.shows
            : expected.shows,
        ]);
        expect(app.answered, order).toEqual(['/held false', '/gone false']);
        try {
          destroy?.();
        } catch (error) {
          // Unmounting the application throws what fails to end.
          expect((error as Error).message).toBe('guard end failed');
        }
        destroy = undefined;
      }
    });
  },
);

it.each([
  ['at the top', {}],
  ['at the top, its guard failing to end', { guardEndThrows: true }],
  ['in a child outlet', { nested: true }],
  [
    'in a child outlet, its guard failing to end',
    { nested: true, guardEndThrows: true },
  ],
])('stays on the dead end a refusal redirects to, %s', async (_, options) => {
  for (const order of ['before', 'after'] as const) {
    const app = await mount({ ...options, redirection: '/gone' });
    await app.leave('/held');
    if (order === 'before') {
      app.allowed.set(false);
      await app.settle();
    }
    await app.leave('/gone');
    if (order === 'after') {
      app.allowed.set(false);
      await app.settle();
    }

    const [url, text] = app.screen();
    expect([url, text!.replace(/LAYOUT /g, '')], order).toEqual(['/gone', '']);
    try {
      destroy?.();
    } catch (error) {
      expect((error as Error).message).toBe('guard end failed');
    }
    destroy = undefined;
  }
});

it('runs the handler of a nested outlet in a page left, and drops its answer', async () => {
  const app = await mount({ nested: true });
  await app.leave('/held');

  app.allowed.set(false);
  await app.settle();

  expect([app.screen()[0], app.handled()]).toEqual(['/held', 1]);
  app.departure.open();
  await app.settle();
  expect(app.screen()).toEqual(['/held', 'PAGE']);
});

describe.each(refusals)(
  'a live refusal (%s) of a layout and its page, left for nothing',
  (refusal) => {
    it.each(['before', 'after'] as const)(
      'goes back once, refused %s it',
      async (order) => {
        const app = await mount({
          refusal,
          nested: true,
          guardedLayout: true,
        });
        await app.leave('/held');
        await app.leave('/late/child');
        if (order === 'before') app.allowed.set(false);
        await app.settle();
        app.navigations.length = 0;
        app.late.open();
        await app.settle();
        app.allowed.set(false);
        await app.settle();
        await app.settle();

        const { url, shows } = returns[refusal];
        const back = url === '/n' ? '/s/n' : url;
        expect(app.screen()).toEqual([back, shows]);
        expect(app.navigations).toEqual(
          back === '/s/n' ? ['/s/n'] : ['/s/n', back],
        );
        app.departure.open();
        await app.settle();
        expect(app.answered).toEqual(['/held false', '/late/child false']);
        await app.leave('/start');
        expect([...app.live]).toEqual([]);
      },
    );
  },
);

describe('a navigation newer than the one that leads nowhere', () => {
  it('is not replaced by the return, refused before', async () => {
    const app = await mount();
    await app.go('/p');
    await app.go('/late/child');
    app.allowed.set(false);
    await app.settle();
    await app.go('/q');
    app.late.open();
    await app.settle();

    expect(app.screen()).toEqual(['/q', '']);
    app.second.open();
    await app.settle();
    expect(app.screen()).toEqual(['/q', 'SECOND']);
  });

  it('is not replaced by the return, refused after', async () => {
    const app = await mount();
    await app.go('/p');
    await app.go('/gone');
    await app.go('/q');
    app.allowed.set(false);
    await app.settle();

    expect(app.screen()).toEqual(['/q', '']);
    app.second.open();
    await app.settle();
    expect([...app.screen(), app.answers['/q']]).toEqual([
      '/q',
      'SECOND',
      true,
    ]);
  });
});

it('goes back once when the redirection of the page found again leads nowhere', async () => {
  const app = await mount({ redirection: '/gone' });
  await app.go('/p');
  await app.go('/gone');
  const runs = app.runs();
  app.navigations.length = 0;

  app.allowed.set(false);
  await app.settle();
  await app.settle();

  expect(app.navigations).toEqual(['/n', '/gone']);
  expect([app.runs(), app.handled()]).toEqual([runs + 2, 1]);
  expect(app.screen()).toEqual(['/gone', '']);
  await app.leave('/start');
  expect([...app.live]).toEqual([]);
});

it.each(['before', 'after'] as const)(
  'keeps the screen of the load failure, refused %s it',
  async (order) => {
    const app = await mount({ errorScreen: true });
    await app.go('/p');
    await app.go('/late/child');
    if (order === 'before') app.allowed.set(false);
    await app.settle();
    app.navigations.length = 0;
    app.late.open();
    await app.settle();
    app.allowed.set(false);
    await app.settle();

    expect(app.screen()).toEqual(['/late/child', 'BROKEN']);
    expect(app.navigations).toEqual([]);
    expect([...app.live]).toEqual([]);
  },
);

it('does not bring the refused page back when the departure is refused', async () => {
  const app = await mount({ next: false });
  await app.go('/p');
  app.allowed.set(false);
  await app.settle();
  app.departure.open();
  await app.settle();

  expect(app.screen()[1]).not.toContain('SECRET');
  expect(app.answers['/p']).toBe(false);
  expect([...app.live]).toEqual([]);
});

it('keeps one watch through chained navigations', async () => {
  const app = await mount();
  const runs = app.runs();
  await app.go('/p');
  await app.go('/q');
  expect([app.runs(), app.log]).toEqual([runs, []]);

  app.allowed.set(false);
  await app.settle();

  expect(app.screen()).toEqual(['/q', '']);
  expect(app.log).toEqual(refusedLog);
  app.second.open();
  await app.settle();
  expect(app.screen()).toEqual(['/q', 'SECOND']);
  expect([...app.live]).toEqual([]);
});

it('releases the watch once when chained navigations change nothing', async () => {
  const app = await mount();
  await app.go('/p');
  await app.go('/q');
  app.second.open();
  await app.settle();

  expect(app.log).toEqual(['-judgement', '-page', '-route']);
  expect([...app.live]).toEqual([]);
});

it.each([
  ['at the top', {}],
  ['between sibling pages', { nested: true }],
])(
  'releases the watch before the page with an outlet destroyed during the departure, %s',
  async (_, options) => {
    const app = await mount(options);
    await app.go('/p');

    app.end();
    await sleep();

    expect([...app.live]).toEqual([]);
    expect(app.log).toEqual(['-judgement', '-page', '-route']);
    const runs = app.runs();
    app.allowed.set(false);
    await sleep();
    expect([app.runs(), app.handled()]).toEqual([runs, 0]);
  },
);

it('releases the watch when a pending component replaces the page', async () => {
  const app = await mount({ pending: true });
  await app.go('/p');

  expect(app.screen()).toEqual(['/p', 'WAITING']);
  expect(app.log).toEqual(['-judgement', '-page', '-route']);
  expect([...app.live]).toEqual([]);
});

it('drops no swap of the next page when it refuses during a View Transition', async () => {
  const app = await mount({ transitions: true });
  app.hold(true);
  app.departure.open();
  await app.go('/p');
  // The next page is let in, and the browser has not swapped yet.
  expect(app.screen()).toEqual(['/p', 'SECRET']);

  app.allowed.set(false);
  await app.settle();
  expect(app.screen()).toEqual(['/p', '']);
  app.hold(false);
  await app.settle();

  expect(app.screen()).toEqual(['/p', 'PAGE']);
  expect([...app.live]).toEqual([]);
});

it('judges nothing once the pending component has replaced the page', async () => {
  const app = await mount({ pending: true });
  await app.go('/p');
  expect(app.screen()).toEqual(['/p', 'WAITING']);
  const runs = app.runs();

  app.allowed.set(false);
  await app.settle();

  expect([...app.screen(), app.runs(), app.handled()]).toEqual([
    '/p',
    'WAITING',
    runs,
    0,
  ]);
  app.departure.open();
  await app.settle();
  expect(app.screen()).toEqual(['/p', 'PAGE']);
  expect([...app.live]).toEqual([]);
});

it('shows a pending component due after the refusal', async () => {
  const app = await mount({ pending: 300 });
  await app.go('/p');
  app.allowed.set(false);
  await app.settle();
  expect(app.screen()).toEqual(['/p', '']);

  await sleep(350);
  await app.settle();
  expect(app.screen()).toEqual(['/p', 'WAITING']);
  app.departure.open();
  await app.settle();
  expect([...app.screen(), app.answers['/p']]).toEqual(['/p', 'PAGE', true]);
  expect(app.log).toEqual(refusedLog);
});

/** Two judgements of one route, by its parameter. */
it.each([
  ['left', '1', ['/m/2', ''], ['/m/2', 'ITEM']],
  ['next', '2', ['/login', 'LOGIN'], ['/login', 'LOGIN']],
] as const)(
  'keeps apart the guards of one route, the %s one refusing',
  async (_, refusing, during, after) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const allowed = { '1': signal(true), '2': signal(true) };
    const opening = gate();
    const judged: string[] = [];
    const Item = craftComponent(`LeftItem${count++}`, () => p('ITEM'));
    const Login = craftComponent(`LeftItemLogin${count++}`, () => p('LOGIN'));
    const handleExceptions = {
      No: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/login');
      }),
    };
    window.history.replaceState(null, '', '/m/1');
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: [
        provideCraftRouter(
          compile(
            { path: 'login', component: Login },
            {
              path: 'm/:id',
              component: Item,
              canActivate: function* (route: {
                params: Record<string, string>;
              }) {
                const id = route.params['id'] as '1' | '2';
                if (id === '2') yield* opening.wait();
                judged.push(id);
                return allowed[id]()
                  ? true
                  : craftException({ _tag: 'No' as const });
              },
              handleExceptions,
            },
          ) as never,
        ),
      ] as never,
    });
    destroy = () => rendered.destroy();
    const router = runInCraftContext(
      rendered.injector,
      () => ɵinjectCraftRouterRuntime()!,
    );
    const settle = async () => {
      for (let turn = 0; turn < 4; turn++) {
        await sleep();
        await rendered.flush();
      }
    };
    const screen = () => [router.url, rendered.element.textContent];
    await settle();
    void router.navigateByUrl('/m/2');
    await settle();

    const before = judged.length;
    allowed[refusing].set(false);
    await settle();
    // Only the guard that reads what changed judges again.
    expect([screen(), judged.slice(before)]).toEqual(
      refusing === '1' ? [during, ['1']] : [['/m/2', 'ITEM'], []],
    );
    opening.open();
    await settle();

    expect(screen()).toEqual(after);
  },
);

describe('a guard of the page being left that reads a service of its route', () => {
  const session = signal(true);
  const { LeftSession, provideLeftSession } = craftService(
    { name: 'LeftSession', providedIn: 'toProvide' },
    function* () {
      inject(DestroyRef).onDestroy(() => ends.push('-service'));
      yield* craftExpose('open', session);
      yield* query('access', {
        params: () => String(session()),
        loader: async ({ params }) => params === 'true',
      });
    },
  );
  const ends: string[] = [];

  it.each([
    [
      'a value',
      function* () {
        return (yield* LeftSession.open())
          ? true
          : craftException({ _tag: 'No' as const });
      },
    ],
    [
      'a query',
      function* () {
        const service = yield* LeftSession();
        return (yield* craftUntilSettled(service.access))
          ? true
          : craftException({ _tag: 'No' as const });
      },
    ],
  ])('judges %s again during the departure', async (_, canActivate) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    session.set(true);
    ends.length = 0;
    const opening = gate();
    let handled = 0;
    const Secret = craftComponent(`LeftServed${count++}`, () => p('SECRET'));
    const Page = craftComponent(`LeftServedNext${count++}`, () => p('PAGE'));
    window.history.replaceState(null, '', '/n');
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: [
        provideCraftRouter(
          compile(
            {
              path: 'n',
              component: Secret,
              providersFn: () => [provideLeftSession()],
              canActivate,
              handleExceptions: {
                No: craftExceptionHandler(function* ({ stay }) {
                  handled++;
                  return stay();
                }),
              },
            },
            {
              path: 'p',
              component: Page,
              canActivate: function* () {
                yield* opening.wait();
                return true;
              },
            },
          ) as never,
        ),
      ] as never,
    });
    destroy = () => rendered.destroy();
    const router = runInCraftContext(
      rendered.injector,
      () => ɵinjectCraftRouterRuntime()!,
    );
    const settle = async () => {
      for (let turn = 0; turn < 4; turn++) {
        await sleep();
        await rendered.flush();
      }
    };
    await settle();
    expect(rendered.element.textContent).toBe('SECRET');
    void router.navigateByUrl('/p');
    await settle();
    expect(ends).toEqual([]);

    session.set(false);
    await settle();

    expect([router.url, rendered.element.textContent, handled]).toEqual([
      '/p',
      '',
      0,
    ]);
    // The route goes with its page.
    expect(ends).toEqual(['-service']);
    opening.open();
    await settle();
    expect(rendered.element.textContent).toBe('PAGE');
  });
});

const hollow = ['/gone', '/broken/child'] as const;

describe.each(hollow)(
  'a live refusal redirected to %s, which leads nowhere',
  (redirection) => {
    describe.each([
      ['in a nested outlet', { nested: true }, 'LAYOUT '],
      ['two layouts down', { nested: true, deep: true }, 'LAYOUT LAYOUT '],
    ] as const)('%s', (_, options, layouts) => {
      it.each(
        hollow.flatMap((departure) =>
          (['before', 'after'] as const).map(
            (order) => [departure, order] as const,
          ),
        ),
      )(
        'does not leave the page on screen: left for %s, refused %s the dead end',
        async (departure, order) => {
          const app = await mount({ ...options, redirection });
          await app.leave('/held');
          if (order === 'after') await app.leave(departure);
          app.allowed.set(false);
          await app.settle();
          if (order === 'before') await app.leave(departure);
          await app.settle();

          expect(app.screen()[1]).toBe(layouts);
          app.allowed.set(true);
          await app.settle();
          expect(app.screen()[1]).toBe(layouts);
        },
      );
    });

    it.each([
      ['at the top', {}, ''],
      ['in a nested outlet', { nested: true }, 'LAYOUT '],
    ] as const)(
      'does not leave the page on screen %s, without a departure',
      async (_, options, layouts) => {
        const app = await mount({ ...options, redirection });
        app.allowed.set(false);
        await app.settle();
        await app.settle();

        expect(app.screen()[1]).toBe(layouts);
        await app.leave('/start');
        expect([...app.live]).toEqual([]);
      },
    );
  },
);

describe('a guard of the page left that fails to end', () => {
  it.each([
    ['at the top', {}, 'PAGE'],
    ['at the top, with View Transitions', { transitions: true }, 'PAGE'],
    ['between siblings', { nested: true }, 'LAYOUT PAGE'],
  ] as const)(
    'reports it and answers the navigation %s',
    async (_, options, shown) => {
      const app = await mount({ ...options, guardEndThrows: true });
      const reported = vi.mocked(console.error);
      await app.go('/p');
      reported.mockClear();
      app.departure.open();
      await app.settle();

      expect(app.answers['/p']).toBe(true);
      expect(app.screen()[1]).toBe(shown);
      expect(reported.mock.calls.map(([error]) => String(error))).toEqual([
        'Error: guard end failed',
      ]);
      expect(app.log).toEqual(['-judgement', '-page', '-route']);
      expect([...app.live]).toEqual([]);
    },
  );
});

describe('a guard of a child outlet that fails to end as its parent leaves', () => {
  it.each([
    ['in a child outlet', {}],
    ['in a grandchild outlet', { deep: true }],
    ['with View Transitions', { transitions: true }],
  ] as const)('answers, and shows the next page, %s', async (_, options) => {
    const app = await mount({
      ...options,
      nested: true,
      guardEndThrows: true,
      failingEnds: [1],
    });
    await app.leave('/other');

    expect(app.answered).toEqual(['/other true']);
    expect(app.screen()).toEqual(['/other', 'OTHER']);
    const reported = vi
      .mocked(console.error)
      .mock.calls.map(([error]) => String(error));
    expect(reported).toEqual(['Error: guard end failed']);
  });
});

describe('a live guard that fails to end as it is judged again', () => {
  it.each([
    ['its page shown', undefined, '/login', 'LOGIN'],
    ['its page being left', '/held', '/held', ''],
  ] as const)(
    'reports it, and refuses all the same, %s',
    async (_, departure, url, shown) => {
      const app = await mount({ failingEnds: [2] });
      if (departure) await app.leave(departure);

      expect(() => app.allowed.set(false)).not.toThrow();
      await app.settle();

      expect(app.screen()).toEqual([url, shown]);
      expect(
        vi.mocked(console.error).mock.calls.map(([error]) => String(error)),
      ).toEqual(['Error: guard end failed']);
    },
  );
});

describe('a refused page its guard allows again', () => {
  it.each([
    ['at the top, towards a guard still waiting', {}, '/held', 'SECRET'],
    [
      'in a child outlet, towards a guard still waiting',
      { nested: true },
      '/held',
      'LAYOUT SECRET',
    ],
    ['at the top, towards children still loading', {}, '/late/child', 'SECRET'],
    [
      'in a child outlet, towards children still loading',
      { nested: true },
      '/late/child',
      'LAYOUT SECRET',
    ],
  ] as const)(
    'stays when a departure then leads nowhere, %s',
    async (_, options, redirection, shown) => {
      const app = await mount({ ...options, redirection });
      app.allowed.set(false);
      await app.settle();
      app.allowed.set(true);
      await app.settle();
      await app.leave('/gone');

      expect(app.screen()[1]).toBe(shown);
      expect(app.answered).toEqual(['/gone false']);
      expect(app.live.size).toBeGreaterThan(0);
    },
  );

  it.each([
    ['its own guard', 'allowed'],
    ['the guard of its parent', 'parentAllowed'],
  ] as const)(
    'goes while another guard still refuses it, %s open again',
    async (_, reopened) => {
      const app = await mount({ twoGuards: true, redirection: '/held' });
      app.allowed.set(false);
      await app.settle();
      app.parentAllowed.set(false);
      await app.settle();
      app[reopened].set(true);
      await app.settle();
      await app.leave('/gone');

      expect(app.screen()[1]).toBe('');
    },
  );

  it('stays when both guards allow it again', async () => {
    const app = await mount({ twoGuards: true, redirection: '/held' });
    app.allowed.set(false);
    await app.settle();
    app.parentAllowed.set(false);
    await app.settle();
    app.allowed.set(true);
    app.parentAllowed.set(true);
    await app.settle();
    await app.leave('/gone');

    expect(app.screen()[1]).toBe('SECRET');
  });
});

describe('a page refused, allowed again, then refused once more', () => {
  const places = [
    ['at the top', {}],
    ['in a child outlet', { nested: true }],
    ['with its layout guarded too', { nested: true, guardedLayout: true }],
  ] as const;
  const reopened = async (options: Setup) => {
    const app = await mount({ ...options, redirection: '/held' });
    app.allowed.set(false);
    await app.settle();
    app.allowed.set(true);
    await app.settle();
    return app;
  };

  it.each(places)(
    'goes, after a departure that led nowhere, %s',
    async (_, options) => {
      const app = await reopened(options);
      await app.leave('/gone');
      app.allowed.set(false);
      await app.settle();
      // A child outlet never left: its handler redirects, and the page stays
      // until the target is there, as at the first refusal.
      if ('nested' in options && !('guardedLayout' in options)) {
        app.departure.open();
        await app.settle();
      }

      expect(app.screen()[1]).not.toContain('SECRET');
    },
  );

  it.each(places)(
    'goes, during the departure that follows, %s',
    async (_, options) => {
      const app = await reopened(options);
      await app.leave('/gone');
      void app.router.navigateByUrl('/held?next');
      await app.settle();
      app.allowed.set(false);
      await app.settle();

      expect(app.screen()[1]).not.toContain('SECRET');
    },
  );
});

describe('a refused page whose redirection is refused too', () => {
  it('goes back to the page before it', async () => {
    const app = await mount({ redirection: '/closed' });

    app.allowed.set(false);
    await app.settle();

    expect(app.screen()[1]).toBe('START');
  });
});

describe('a refused page asked again once allowed, its guard failing to end', () => {
  it.each([
    ['at the top', {}, 'SECRET'],
    ['in a child outlet', { nested: true }, 'LAYOUT SECRET'],
  ] as const)('comes back %s', async (_, options, shown) => {
    const app = await mount({
      ...options,
      redirection: '/gone',
      // The end of a refusal's own judgement would also reject out of reach:
      // an older defect, not the one proved here.
      failingEnds: [2, 4],
    });
    const attempt = async (step: () => unknown) => {
      try {
        await step();
        await app.settle();
      } catch {
        // The failure of a guard that ends while it is judged again.
      }
    };
    await attempt(() => app.allowed.set(false));
    await attempt(() => app.allowed.set(true));
    await attempt(() => app.go('/n'));

    expect(app.screen()[1]).toBe(shown);
  });
});

describe.each([
  ['with no error component', false, ''],
  ['with an error component', true, 'FAILED'],
] as const)('a guard that throws an Error, %s', (_, errorComponent, shown) => {
  const reported = () =>
    vi
      .mocked(console.error)
      .mock.calls.map(([error]) => String(error))
      .filter((error) => error.includes('guard boom'));

  it.each([
    ['at the top', {}],
    ['in a child outlet', { nested: true }],
    ['with View Transitions', { transitions: true }],
  ])('is reported once as its page is asked, %s', async (_, options) => {
    const app = await mount({ ...options, errorComponent, refusal: 'throw' });
    await app.leave('/other');

    app.allowed.set(false);
    await app.go('/n');

    const layout = app.base ? 'LAYOUT ' : '';
    expect(app.screen()).toEqual([`${app.base}/n`, `${layout}${shown}`]);
    expect(reported()).toEqual(['Error: guard boom']);
  });

  it.each([
    ['its page shown', undefined],
    ['its page being left', '/p'],
  ])('is reported once as it is judged again, %s', async (_, departure) => {
    const app = await mount({ errorComponent, refusal: 'throw' });
    if (departure) await app.go(departure);

    app.allowed.set(false);
    await app.settle();
    app.departure.open();
    await app.settle();

    expect(reported()).toEqual(['Error: guard boom']);
  });
});

describe('a guard that fails to end as its refused page is replaced', () => {
  it.each([
    ['at the top', {}],
    ['in a child outlet', { nested: true }],
  ])('answers, and shows the page asked again, %s', async (_, options) => {
    const app = await mount({
      ...options,
      redirection: '/gone',
      failingEnds: [2, 4],
    });
    app.allowed.set(false);
    await app.settle();
    app.allowed.set(true);
    await app.settle();

    await app.go('/n');

    const layout = app.base ? 'LAYOUT ' : '';
    expect(app.answered).toEqual(['/n true']);
    expect(app.screen()).toEqual([`${app.base}/n`, `${layout}SECRET`]);
  });

  it.each([
    ['at the top', {}],
    ['in a child outlet', { nested: true }],
  ])('answers, and shows the next page, %s', async (_, options) => {
    const app = await mount({
      ...options,
      redirection: '/gone',
      failingEnds: [2, 3],
    });
    app.allowed.set(false);
    await app.settle();

    await app.leave('/other');

    expect(app.answered).toEqual(['/other true']);
    expect(app.screen()).toEqual(['/other', 'OTHER']);
  });
});
