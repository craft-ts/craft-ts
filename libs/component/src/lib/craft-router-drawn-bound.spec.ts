// @vitest-environment jsdom
import {
  CraftRouter,
  craftRoutes,
  craftUntilSettled,
  createBrowserHistory,
  provideCraftHistory,
  provideCraftRouter,
} from '@craft-ts/core';
import {
  ɵinjectCraftRouteActivationTracker,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const sleep = () => new Promise((resolve) => setTimeout(resolve, 15));
const waitTick = function* () {
  yield* craftUntilSettled(
    (function* () {
      return Promise.resolve();
    })(),
  );
};

let count = 0;
function compile(...routes: object[]) {
  const name = `bound${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}

/** A page that navigates to `address` at each drawing `goes` allows. */
function sending(text: string, address: string, goes: () => boolean) {
  return craftComponent(`Sending${count++}`, function* () {
    const router = yield* CraftRouter();
    if (goes()) void router.navigateByUrl(address);
    return p(text);
  });
}

const Other = craftComponent('BoundOther', () => p('OTHER'));
const Target = craftComponent('BoundTarget', () => p('TARGET'));

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
  vi.restoreAllMocks();
});

type History = ReturnType<typeof createBrowserHistory>;

async function start(
  routes: object[],
  address = '/other',
  wrap?: (history: History) => History,
) {
  window.history.replaceState(null, '', address);
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter([
        ...compile({ path: 'other', component: Other }),
        ...routes,
      ] as never),
      ...(wrap
        ? [
            provideCraftHistory((() =>
              wrap(createBrowserHistory(window))) as never),
          ]
        : []),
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
  const view = () => rendered.element.textContent ?? '';
  const go = async (url: string) => {
    await router.navigateByUrl(url);
    await settle();
    return [router.url, view()];
  };
  const tracker = runInCraftContext(rendered.injector, () =>
    ɵinjectCraftRouteActivationTracker(),
  );
  return { router, settle, view, go, tracker };
}

/** `/p` and `/q` send to each other, `limit` times in all. */
function pingPong(limit: number, guarded = false) {
  let sent = 0;
  const goes = () => sent < limit && ++sent > 0;
  const guard = guarded
    ? {
        canActivate: function* () {
          yield* waitTick();
          return true;
        },
      }
    : {};
  return {
    sent: () => sent,
    stop: () => (limit = 0),
    routes: compile(
      { path: 'p', component: sending('P', '/q', goes), ...guard },
      { path: 'q', component: sending('Q', '/p', goes), ...guard },
    ),
  };
}

/** Where `sent` navigations from `/p` end. */
const endOf = (sent: number) => (sent % 2 ? ['/q', 'Q'] : ['/p', 'P']);
const errorsOf = () =>
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
const bounded = (errors: ReturnType<typeof errorsOf>) =>
  errors.mock.calls.filter((call) =>
    String(call).includes('while being drawn'),
  );

describe.each([
  ['at a navigation', false, false],
  ['at the first load', true, false],
  ['behind a guard that waits', false, true],
])(
  'navigations called one after the other by drawings, %s',
  (_, load, guard) => {
    const run = async (limit: number) => {
      const errors = errorsOf();
      const loop = pingPong(limit, guard);
      const app = await start(loop.routes, load ? '/p' : '/other');
      if (!load) await app.go('/p');
      await app.settle();
      return { errors, loop, app };
    };

    it.each([3, 15, 19, 20])('all %i are followed', async (limit) => {
      const { errors, loop, app } = await run(limit);
      expect([loop.sent(), [app.router.url, app.view()]]).toEqual([
        limit,
        endOf(limit),
      ]);
      expect(bounded(errors)).toHaveLength(0);
    });

    it.each([21, 101, 1000])(
      'stop at the 21st of %i, on the page drawn last',
      async (limit) => {
        const { errors, loop, app } = await run(limit);
        expect([loop.sent(), [app.router.url, app.view()]]).toEqual([
          21,
          endOf(20),
        ]);
        expect(bounded(errors)).toHaveLength(1);
        loop.stop();
        expect(await app.go('/other')).toEqual(['/other', 'OTHER']);
        expect(await app.go('/p')).toEqual(['/p', 'P']);
      },
    );
  },
);

it('a page replaced while drawn leaves the next one waited for', async () => {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  let left = false;
  const app = await start([
    ...compile({
      path: 's',
      component: sending('SOURCE', '/t', () => !left && (left = true)),
      canActivate: function* () {
        yield* waitTick();
        return true;
      },
    }),
    ...compile({
      path: 't',
      component: Target,
      canActivate: function* () {
        yield* craftUntilSettled(
          (function* () {
            return gate;
          })(),
        );
        return true;
      },
    }),
  ]);
  const waits: boolean[] = [];
  const activations: string[] = [];
  app.tracker.subscribeWaiting((waiting) => waits.push(waiting));
  app.tracker.subscribe((event) =>
    activations.push(`${event.url} ${event.outcome}`),
  );

  await app.go('/s');
  expect(waits[waits.length - 1]).toBe(true);
  // The page left may be told as activated, the one still guarded may not.
  expect(activations).not.toContain('/t activated');

  open();
  await app.settle();
  expect([app.router.url, app.view()]).toEqual(['/t', 'TARGET']);
  expect(activations.filter((a) => a.startsWith('/t'))).toEqual([
    '/t activated',
  ]);
});

it('a page that writes its address at each new drawing is not cut off', async () => {
  const errors = errorsOf();
  let drawings = 0;
  const Paged = craftComponent('BoundPaged', function* () {
    const router = yield* CraftRouter();
    drawings++;
    if (router.url === '/paged') void router.navigateByUrl('/paged?page=1');
    return p('PAGED');
  });
  const app = await start(compile({ path: 'paged', component: Paged }));
  for (let turn = 0; turn < 25; turn++) {
    await app.go('/paged');
    await app.go('/other');
  }
  expect(drawings).toBeGreaterThanOrEqual(25);
  expect(bounded(errors)).toHaveLength(0);
});

describe('a server page that navigates at every drawing to a refused page', () => {
  it('answers, after the same bound', async () => {
    const errors = errorsOf();
    let guards = 0;
    const App = craftComponent('BoundSsrApp', () => div([CraftRouterOutlet()]));
    const { rootHtml } = await renderCraft({
      config: uncheckedAppConfig({
        providers: [
          provideCraftRootComponent(App),
          provideCraftRouter(
            compile(
              { path: 's', component: sending('START', '/r', () => true) },
              {
                path: 'r',
                component: Target,
                canActivate: function* () {
                  guards++;
                  yield* waitTick();
                  return false;
                },
              },
            ) as never,
          ),
        ],
      }),
      url: '/s',
      timeoutMs: 600,
    });

    expect(rootHtml).toContain('START');
    expect(guards).toBeLessThanOrEqual(21);
    expect(bounded(errors)).toHaveLength(1);
  });
});

describe('a history of the application', () => {
  it('that gives one object per address: a later visit is matched', async () => {
    const seen = new Map<string, object>();
    const same = <T extends object>(location: T): T => {
      const key = JSON.stringify(location);
      if (!seen.has(key)) seen.set(key, location);
      return seen.get(key) as T;
    };
    const app = await start(
      [
        ...compile({ path: 's', component: Target }),
        ...compile({ path: 'to-s', redirectTo: '/s' }),
      ],
      '/other',
      (history) => ({
        ...history,
        get: () => same(history.get()),
        listen: (listener) =>
          history.listen((location, state) => listener(same(location), state)),
      }),
    );
    expect(await app.go('/to-s')).toEqual(['/s', 'TARGET']);
    expect(await app.go('/other')).toEqual(['/other', 'OTHER']);
    expect(await app.go('/s')).toEqual(['/s', 'TARGET']);
  });

  it.each(['/other', '/to-s'])(
    'whose get() answers after its listeners: a redirectTo text is written (from %s)',
    async (first) => {
      const app = await start(
        [
          ...compile({ path: 's', component: Target }),
          ...compile({ path: 'to-s', redirectTo: '/s' }),
        ],
        first,
        (history) => {
          let shown = history.get();
          return {
            ...history,
            get: () => shown,
            listen: (listener) =>
              history.listen((location, state) => {
                listener(location, state);
                shown = location;
              }),
          };
        },
      );
      if (first === '/other') await app.go('/to-s');
      expect([window.location.pathname, app.view()]).toEqual(['/s', 'TARGET']);
    },
  );
});

const guardThatWaits = {
  canActivate: function* () {
    yield* waitTick();
    return true;
  },
};

/** A page of 25 components, each navigating when it is drawn. */
function crowd(to: (i: number) => string, answers: boolean[]) {
  const kids = Array.from({ length: 25 }, (_, i) =>
    craftComponent(`Kid${count++}`, function* () {
      const router = yield* CraftRouter();
      void router
        .navigateByUrl(to(i))
        .then((followed) => (answers[i] = followed));
      return p(`k${i}`);
    }),
  );
  return craftComponent(`Crowd${count++}`, () =>
    div(kids.map((kid) => kid({}))),
  );
}

/** Renders `address` on a server and answers the HTML. */
async function server(routes: object[], url: string) {
  const App = craftComponent(`BoundServerApp${count++}`, () =>
    div([CraftRouterOutlet()]),
  );
  const { rootHtml } = await renderCraft({
    config: uncheckedAppConfig({
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(routes as never),
      ],
    }),
    url,
    timeoutMs: 600,
  });
  return rootHtml;
}

const places = [
  ['at a navigation', false, false],
  ['at the first load', true, false],
  ['behind a guard that waits', false, true],
  ['at the first load behind a guard that waits', true, true],
] as const;

describe.each([
  // The last column is the navigation that has the outcome: the one that
  // replaces the others, or the first of those that ask for the same address.
  // At the address shown, that is the visit itself.
  ['each to its own query', (i: number) => `/w?n=${i}`, '/w?n=24', 24],
  ['all to the address shown', () => '/w', '/w', undefined],
  ['all to one other page', () => '/t', '/t', 0],
] as const)(
  '25 components drawn at once navigate, %s',
  (_, to, end, winner) => {
    const routes = (answers: boolean[], guard: boolean) => [
      ...compile({
        path: 'w',
        component: crowd(to, answers),
        ...(guard ? guardThatWaits : {}),
      }),
      ...compile({ path: 't', component: Target }),
    ];

    // A page behind a guard is drawn again for a new query: 25 queries written by
    // one page are then written again by the next, for ever.
    const loops = (guard: boolean) => guard && end === '/w?n=24';
    const every = Array.from({ length: 25 }, (_, i) => String(i));

    it.each(places.filter(([, , guard]) => !loops(guard)))(
      '%s: all are followed, at each visit',
      async (_, load, guard) => {
        const errors = errorsOf();
        const answers: boolean[] = [];
        const app = await start(routes(answers, guard), load ? '/w' : '/other');
        if (!load) await app.go('/w');
        await app.settle();

        // `false` also says "replaced" or "already on the way": what tells a call
        // was followed is that the bound refused none, and that all are answered.
        expect([app.router.url, Object.keys(answers)]).toEqual([end, every]);
        if (winner !== undefined) expect(answers[winner]).toBe(true);
        answers.length = 0;
        await app.go('/other');
        const visit = app.router.navigateByUrl('/w');
        await app.settle();
        expect([app.router.url, Object.keys(answers)]).toEqual([end, every]);
        expect(winner === undefined ? await visit : answers[winner]).toBe(true);
        expect(bounded(errors)).toHaveLength(0);
      },
    );

    if (end === '/w?n=24') {
      it.each(places.filter(([, , guard]) => guard))(
        '%s: the page drawn again for each query is cut',
        async (_, load) => {
          const errors = errorsOf();
          const app = await start(routes([], true), load ? '/w' : '/other');
          if (!load) await app.go('/w');
          await app.settle();

          expect(app.router.url).toBe('/w?n=24');
          expect(bounded(errors)).toHaveLength(1);
          expect(await app.go('/other')).toEqual(['/other', 'OTHER']);
        },
      );
    }

    it('on a server: nothing is refused', async () => {
      const errors = errorsOf();
      const answers: boolean[] = [];
      await server(routes(answers, false), '/w');

      expect(answers.includes(false)).toBe(false);
      expect(bounded(errors)).toHaveLength(0);
    });
  },
);

describe('a page that writes a new query at every drawing', () => {
  const routes = (drawings: number[], guard: boolean) => {
    const Counting = craftComponent(`Counting${count++}`, function* () {
      const router = yield* CraftRouter();
      drawings.push(0);
      // A run that never ends must not freeze the tests.
      if (drawings.length < 100) {
        void router.navigateByUrl(`/n?n=${drawings.length}`);
      }
      return p('N');
    });
    return compile({
      path: 'n',
      component: Counting,
      ...(guard ? guardThatWaits : {}),
    });
  };

  it.each(places.filter(([, , guard]) => guard))(
    '%s is cut after 20',
    async (_, load, guard) => {
      const errors = errorsOf();
      const drawings: number[] = [];
      const app = await start(routes(drawings, guard), load ? '/n' : '/other');
      if (!load) await app.go('/n');
      await app.settle();

      expect(drawings.length).toBeLessThanOrEqual(22);
      expect(bounded(errors)).toHaveLength(1);
      expect(app.router.url).toMatch(/^\/n\?n=2\d$/);
      expect(await app.go('/other')).toEqual(['/other', 'OTHER']);
    },
  );

  // Without a guard, the page of a new query is the one already shown.
  it.each(places.filter(([, , guard]) => !guard))(
    '%s is drawn once',
    async (_, load, guard) => {
      const errors = errorsOf();
      const drawings: number[] = [];
      const app = await start(routes(drawings, guard), load ? '/n' : '/other');
      if (!load) await app.go('/n');
      await app.settle();

      expect([drawings.length, app.router.url]).toEqual([1, '/n?n=1']);
      expect(bounded(errors)).toHaveLength(0);
    },
  );

  it('on a server is cut after 20', async () => {
    const errors = errorsOf();
    const drawings: number[] = [];
    expect(await server(routes(drawings, false), '/n')).toContain('N');

    expect(drawings.length).toBeLessThanOrEqual(22);
    expect(bounded(errors).length).toBeLessThanOrEqual(1);
  });
});

it.each(places)(
  'a page that navigates to its own address at every drawing settles, %s',
  async (_, load, guard) => {
    const errors = errorsOf();
    let drawings = 0;
    const Again = craftComponent(`Again${count++}`, function* () {
      const router = yield* CraftRouter();
      if (++drawings < 100) void router.navigateByUrl('/again');
      return p('AGAIN');
    });
    const app = await start(
      compile({
        path: 'again',
        component: Again,
        ...(guard ? guardThatWaits : {}),
      }),
      load ? '/again' : '/other',
    );
    if (!load) await app.go('/again');
    await app.settle();

    expect(drawings).toBeLessThan(5);
    expect(bounded(errors)).toHaveLength(0);
  },
);
