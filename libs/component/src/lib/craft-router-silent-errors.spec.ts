// @vitest-environment jsdom
// An error nobody saw: thrown by a guard whose navigation has been replaced, or
// by a `redirectTo` string that leaves the application.
import {
  createMemoryHistory,
  craftRoutes,
  craftUntilSettled,
  createBrowserPlatform,
  provideCraftPlatform,
  provideCraftHistory,
  provideCraftRouter,
  TemporalCancelledError,
  withHashLocation,
} from '@craft-ts/core';
import {
  ɵCraftErrorHandler,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { runInCraftContext } from './host-runtime';
import { div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

/** The page jsdom runs these specs in. */
declare const jsdom: { reconfigure(options: { url: string }): void };

const sleep = () => new Promise((resolve) => setTimeout(resolve, 10));

function gate() {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => (open = resolve));
  return {
    open: () => open(),
    wait: () =>
      craftUntilSettled(
        (function* () {
          return promise;
        })(),
      ),
  };
}

let count = 0;
function compile(...routes: object[]) {
  const name = `silent${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}
const page = (text: string) =>
  craftComponent(`Silent${text}${count++}`, () => p(text));
const layout = () =>
  craftComponent(`SilentLayout${count++}`, () =>
    div([p('L '), CraftRouterOutlet({})]),
  );
const base = () => [
  { path: 'home', component: page('HOME') },
  { path: 'other', component: page('OTHER') },
  { path: 'gone', redirectTo: () => null },
];

let destroy: (() => void) | undefined;
let reports: unknown[] = [];
beforeEach(() => (reports = []));
afterEach(() => {
  destroy?.();
  destroy = undefined;
});

async function open(
  routes: object[],
  url: string,
  features: unknown[] = [],
  providers: unknown[] = [],
) {
  window.history.replaceState(null, '', url);
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      // A platform is read by the router: it comes first.
      ...(features.length ? browser() : []),
      ...(provideCraftRouter(
        compile(...base(), ...routes) as never,
        ...(features as never[]),
      ) as never as unknown[]),
      ...providers,
      {
        provide: ɵCraftErrorHandler,
        useValue: { handleError: (error: unknown) => reports.push(error) },
      },
    ] as never,
  });
  destroy = () => rendered.destroy();
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  ) as unknown as {
    navigateByUrl(url: string): Promise<boolean>;
    preload(url: string): Promise<void>;
  };
  const settle = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await sleep();
      await rendered.flush();
    }
  };
  await settle();
  const answers: boolean[] = [];
  const go = async (to: string) => {
    void router.navigateByUrl(to).then((answer) => answers.push(answer));
    await settle();
  };
  const text = () => rendered.element.textContent;
  const preload = async (to: string) => {
    await router.preload(to);
    await settle();
  };
  return { go, preload, settle, text, rendered, answers };
}

const boom = new Error('boom');
type Level = 'top' | 'layout' | 'child';
function guarded(level: Level, canActivate: unknown) {
  const secret = { path: 't', component: page('SECRET') };
  const plain = { path: 'x', component: page('PLAIN') };
  if (level === 'top') {
    return { url: '/s', route: { ...secret, path: 's', canActivate } };
  }
  return {
    url: '/s/t',
    route: {
      path: 's',
      component: layout(),
      ...(level === 'layout' ? { canActivate } : {}),
      children: compile(
        level === 'child' ? { ...secret, canActivate } : secret,
        plain,
      ),
    },
  };
}
const waiting = (end: () => unknown) => {
  const held = gate();
  const canActivate = function* () {
    yield* held.wait();
    return end();
  };
  return { canActivate, open: held.open };
};
const throwing = () =>
  waiting(() => {
    throw boom;
  });

describe('a guard that throws once its activation is outdated', () => {
  const scripts: [string, string | null, string[]][] = [
    ['left for another page', '/home', ['$', '/other']],
    ['left before the first page', null, ['/other']],
    ['left for an address that ends nowhere', '/home', ['$', '/gone']],
    ['a child left for another', '/s/x', ['$', '/other']],
    ['a child refused before it appeared', '/s/x', ['$', '/gone']],
  ];
  const cases = (['top', 'layout', 'child'] as const).flatMap((level) =>
    scripts
      .filter(([, start]) => level === 'child' || start !== '/s/x')
      .map(([name, start, steps]) => [level, name, start, steps] as const),
  );

  it.each(cases)(
    'is reported once, and moves nothing: %s, %s',
    async (level, _, start, steps) => {
      const held = throwing();
      const { url, route } = guarded(level, held.canActivate);
      const app = await open([route], start ?? url);
      for (const step of steps) await app.go(step === '$' ? url : step);
      const before = [window.location.pathname, app.text()];

      held.open();
      await app.settle();

      expect(reports).toEqual([boom]);
      expect([window.location.pathname, app.text()]).toEqual(before);
    },
  );

  it.each([
    ['accepts', () => true],
    ['refuses', () => false],
    [
      'is cancelled',
      () => {
        throw new TemporalCancelledError();
      },
    ],
  ])('says nothing when it %s', async (_, end) => {
    const held = waiting(end);
    const { url, route } = guarded('top', held.canActivate);
    const app = await open([route], '/home');
    await app.go(url);
    await app.go('/other');

    held.open();
    await app.settle();

    expect(reports).toEqual([]);
  });

  it('says nothing once the application is destroyed', async () => {
    const held = throwing();
    const { url, route } = guarded('top', held.canActivate);
    const app = await open([route], '/home');
    await app.go(url);
    app.rendered.destroy();
    destroy = undefined;

    held.open();
    await sleep();

    expect(reports).toEqual([]);
  });
});

const { host } = window.location;
// The history is behind a hash only on a browser platform.
const browser = () => [provideCraftPlatform(createBrowserPlatform(window))];
const leftBy = (target: string) =>
  expect.objectContaining({
    message: expect.stringMatching(
      new RegExp(
        `"/go" to "${target.replace(/[.*+?/]/g, '\\$&')}" (goes to another host|is not an address of the application): redirect to a path`,
      ),
    ),
  });

describe('a `redirectTo` string that leaves the application', () => {
  const targets = [
    'https://other.example/x',
    '//other.example/x',
    `http://user@${host}/other`,
    'mailto:a@b.c',
  ];

  it.each(
    targets.flatMap((target) => [
      [target, false] as const,
      [target, true] as const,
    ]),
  )('is reported once: %s, catch-all %s', async (target, any) => {
    const app = await open(
      [
        { path: 'go', redirectTo: target },
        ...(any ? [{ path: '**', component: page('ANY') }] : []),
      ],
      '/go',
    );

    expect(reports).toEqual([leftBy(target)]);
    expect(window.location.pathname).toBe('/go');
    expect(app.text()).toBe('');

    await app.go('/other');
    expect(app.text()).toBe('OTHER');
    reports = [];
    await app.go('/go');
    expect(reports).toEqual([leftBy(target)]);
    expect(app.text()).toBe('');
  });

  it('is reported through another `redirectTo` string', async () => {
    await open(
      [
        { path: 'first', redirectTo: '/go' },
        { path: 'go', redirectTo: 'https://other.example/x' },
      ],
      '/first',
    );

    expect(reports).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('"/go" to "https://other.example/x"'),
      }),
    ]);
  });

  it.each(['user:42', '/user:42', 'other'])(
    'leaves a path of the application alone: %s',
    async (target) => {
      const app = await open(
        [
          { path: 'go', redirectTo: target },
          { path: 'user:42', component: page('OTHER') },
        ],
        '/go',
      );

      expect(app.text()).toBe('OTHER');
      expect(reports).toEqual([]);
    },
  );

  it('is reported without asking a history that writes anything', async () => {
    const history = createMemoryHistory('/go');
    const target = 'https://other.example/x';
    await open(
      [{ path: 'go', redirectTo: target }],
      '/go',
      [],
      [provideCraftHistory(() => history)],
    );

    expect(reports).toEqual([leftBy(target)]);
    expect(history.get().pathname).toBe('/go');
  });

  // A page opened from a file, as a sandboxed frame, has no origin to read.
  it('is reported from an opaque origin, without throwing', async () => {
    const served = window.location.href;
    const file = 'file:///app/index.html';
    const target = 'https://other.example/x';
    jsdom.reconfigure({ url: file });
    try {
      expect(window.location.origin).toBe('null');
      // Not `open`: jsdom does not write the history of a file.
      const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
        providers: [
          ...(provideCraftRouter(
            compile({
              path: 'app/index.html',
              redirectTo: target,
            }) as never,
          ) as never as unknown[]),
          {
            provide: ɵCraftErrorHandler,
            useValue: {
              handleError: (error: unknown) => reports.push(error),
            },
          },
        ] as never,
      });
      destroy = () => rendered.destroy();
      await rendered.flush();

      expect(reports).toEqual([
        expect.objectContaining({
          message: expect.stringContaining(`"/app/index.html" to "${target}"`),
        }),
      ]);
    } finally {
      destroy?.();
      destroy = undefined;
      jsdom.reconfigure({ url: served });
    }
  });

  it('is reported behind a hash too', async () => {
    const target = 'https://other.example/x';
    const app = await open([{ path: 'go', redirectTo: target }], '/#/go', [
      withHashLocation(),
    ]);

    expect(reports).toEqual([leftBy(target)]);
    // The hash is what was read.
    await app.go('/other');
    expect(window.location.hash).toBe('#/other');
  });
});

describe('an absolute `redirectTo` string of the application', () => {
  const targets = [
    `http://${host}/echo?a=1#b`,
    `//${host}/echo?a=1#b`,
    `HTTP://${host}/echo?a=1#b`,
  ];

  it.each(
    targets.flatMap((target) => [
      [target, false] as const,
      [target, true] as const,
    ]),
  )('is followed as its path: %s, catch-all %s', async (target, any) => {
    const app = await open(
      [
        { path: 'go', redirectTo: target },
        { path: 'echo', component: page('ECHO') },
        ...(any ? [{ path: '**', component: page('ANY') }] : []),
      ],
      '/go',
    );

    const { pathname, search, hash } = window.location;
    expect(app.text()).toBe('ECHO');
    expect(`${pathname}${search}${hash}`).toBe('/echo?a=1#b');
    expect(reports).toEqual([]);
  });

  it('is followed behind a hash', async () => {
    const app = await open(
      [
        { path: 'go', redirectTo: `http://${host}/echo` },
        { path: 'echo', component: page('ECHO') },
      ],
      '/#/go',
      [withHashLocation()],
    );

    expect(app.text()).toBe('ECHO');
    expect(reports).toEqual([]);
  });
});

const functions: [string, (to: string) => () => unknown][] = [
  ['an ordinary function', (to) => () => to],
  ['an async function', (to) => async () => to],
  [
    'a generator',
    (to) =>
      function* () {
        return to;
      },
  ],
  [
    'a function answering an address tree',
    (to) => () => ({ toString: () => to }),
  ],
];

describe.each(functions)('%s as `redirectTo`', (_, answering) => {
  it.each([
    'https://other.example/x',
    '//other.example/x',
    `http://user@${host}/other`,
    'mailto:a@b.c',
  ])('is not followed out of the application: %s', async (target) => {
    const app = await open(
      [
        { path: 'go', redirectTo: answering(target) },
        { path: '**', component: page('ANY') },
      ],
      '/home',
    );

    await app.go('/go');

    expect(reports).toEqual([leftBy(target)]);
    expect(app.answers).toEqual([false]);
    expect(window.location.pathname).toBe('/go');
    expect(app.text()).toBe('');
  });

  it.each([`http://${host}/f/:id?a=1#b`, `//${host}/f/:id?a=1#b`])(
    'follows an absolute address of the application: %s',
    async (target) => {
      const app = await open(
        [
          { path: 'old/:id', redirectTo: answering(target) },
          { path: 'f/:id', component: page('ECHO') },
        ],
        '/home',
      );

      await app.go('/old/7');

      const { pathname, search, hash } = window.location;
      expect(`${pathname}${search}${hash}`).toBe('/f/7?a=1#b');
      expect(app.text()).toBe('ECHO');
      expect(app.answers).toEqual([true]);
      expect(reports).toEqual([]);
    },
  );

  it('answers a path of the application as before', async () => {
    const app = await open(
      [{ path: 'go', redirectTo: answering('other') }],
      '/home',
    );

    await app.go('/go');

    expect(window.location.pathname).toBe('/other');
    expect(app.text()).toBe('OTHER');
    expect(reports).toEqual([]);
  });
});

const forms: [string, (to: string) => unknown][] = [
  ['a string', (to) => to],
  ['a function', (to) => () => to],
];
const origin = `http://${host}`;

describe.each(forms)('where %s as `redirectTo` leads', (_, redirectTo) => {
  const targets = ['/other?a=1#frag', '/#/other', '/#/other?a=1#frag'];
  const address = () => {
    const { pathname, search, hash } = window.location;
    return `${pathname}${search}${hash}`;
  };
  const start = (to: string, hashed: boolean, extra: object[]) =>
    open(
      [{ path: 'go', redirectTo: redirectTo(to) }, ...extra],
      hashed ? '/#/home' : '/home',
      hashed ? [withHashLocation()] : [],
    );
  const roots: [string, () => object[]][] = [
    ['with', () => [{ path: '', component: page('ROOT') }]],
    ['without', () => []],
  ];

  describe.each(roots)('%s a `` route', (_, root) => {
    it.each(targets)('behind a hash, follows <origin>%s', async (target) => {
      const app = await start(`${origin}${target}`, true, root());

      await app.go('/go');

      expect(app.text()).toBe('OTHER');
      expect(address()).toBe(`/#${target.replace('/#', '')}`);
      expect(app.answers).toEqual([true]);
      expect(reports).toEqual([]);
    });

    it('on paths, follows <origin>/other', async () => {
      const app = await start(`${origin}/other?a=1#frag`, false, root());

      await app.go('/go');

      expect(app.text()).toBe('OTHER');
      expect(address()).toBe('/other?a=1#frag');
      expect(app.answers).toEqual([true]);
      expect(reports).toEqual([]);
    });

    // On paths, what follows `#` is a fragment of the root address.
    it.each(targets.slice(1))(
      'on paths, reads <origin>%s as the root',
      async (target) => {
        const app = await start(`${origin}${target}`, false, root());

        await app.go('/go');

        expect(app.text()).toBe(root().length ? 'ROOT' : '');
        expect(reports).toEqual([]);
      },
    );
  });

  it.each([false, true])(
    'preloads nothing the navigation refuses (behind a hash: %s)',
    async (hashed) => {
      let runs = 0;
      const app = await start('//prep', hashed, [guardedPrep(() => runs++)]);

      await app.preload('/go');

      expect(runs).toBe(0);
      expect(reports).toEqual([]);
    },
  );

  // A function is only run by a navigation.
  if (typeof redirectTo('') === 'string') {
    it.each([
      [false, '/prep'],
      [true, '/prep'],
      [true, '/#/prep'],
    ])(
      'preloads an absolute address (behind a hash: %s, %s)',
      async (hashed, target) => {
        let runs = 0;
        const app = await start(`${origin}${target}`, hashed as boolean, [
          guardedPrep(() => runs++),
        ]);

        await app.preload('/go');

        expect(runs).toBe(1);
        expect(reports).toEqual([]);
      },
    );
  }

  it('follows a declared route that reads like a scheme', async () => {
    const app = await start('data:5', false, [
      { path: 'data:5', component: page('DATA') },
    ]);

    await app.go('/go');

    expect(app.text()).toBe('DATA');
    expect(address()).toBe('/data:5');
    expect(app.answers).toEqual([true]);
    expect(reports).toEqual([]);
  });

  it.each(['data:6', 'mailto:a@b.c'])(
    'refuses %s, which only a parameter or `**` would take',
    async (target) => {
      const app = await start(target, false, [
        { path: 'data:5', component: page('DATA') },
        { path: ':slug', component: page('SLUG') },
        { path: '**', component: page('ANY') },
      ]);

      await app.go('/go');

      expect(reports).toEqual([leftBy(target)]);
      expect(app.text()).toBe('');
      expect(app.answers).toEqual([false]);
    },
  );

  it('lets Back return to the page left for another site', async () => {
    const app = await open(
      [{ path: 'go', redirectTo: redirectTo('https://other.example/x') }],
      '/home',
    );

    await app.go('/go');
    window.history.back();
    await app.settle();
    await app.settle();

    expect(address()).toBe('/home');
    expect(app.text()).toBe('HOME');
    expect(reports).toEqual([leftBy('https://other.example/x')]);
  });
});

function guardedPrep(ran: () => void) {
  return {
    path: 'prep',
    component: page('PREP'),
    canActivate: function* () {
      ran();
      return true;
    },
  };
}
