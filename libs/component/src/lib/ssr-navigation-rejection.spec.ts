// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  craftService,
  craftUntilSettled,
  CraftRouter,
  provideCraftPublicOrigin,
  provideCraftRouter,
  provideCraftSsrPolicy,
  query,
  withErrorComponent,
} from '@craft-ts/core';
import { ɵCraftErrorHandler } from '@craft-ts/core/internal';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  provideCraftRootComponent,
  renderCraft,
  span,
} from '../index';
import { slotted } from './async-slot.fixture';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

const App = craftComponent('RejectApp', () => div([CraftRouterOutlet()]));
const Target = craftComponent('RejectTarget', () => p('page reached'));
const Screen = craftComponent('RejectScreen', () => p('error screen'));

const down = new Error('down');
const broken = new Error('broken');

const { RejectDown } = craftService(
  { name: 'RejectDown', providedIn: 'global' },
  function* () {
    yield* query('rejectFailed', {
      params: () => 'k' as const,
      loader: async (): Promise<string> => {
        throw down;
      },
    });
  },
);

function* readsDown() {
  return yield* craftUntilSettled((yield* RejectDown()).rejectFailed);
}

const throws = () => {
  throw broken;
};
const later = async () => {
  await new Promise((resolve) => setTimeout(resolve, 5));
  throw broken;
};
const denied = () => craftException({ _tag: 'Denied' as const }, {});
const answers = (answer: (helpers: any) => unknown) => ({
  Denied: craftExceptionHandler(function* (helpers) {
    return answer(helpers) as never;
  }),
});

let reports: unknown[] = [];
beforeEach(() => {
  reports = [];
});

let collections = 0;
function compile(definitions: unknown[]) {
  const name = `reject${collections++}`;
  const collection = craftRoutes(
    name,
    definitions as never,
  ) as unknown as Record<
    string,
    { toRoutes(): Parameters<typeof provideCraftRouter>[0] }
  >;
  return collection[`${name}Routes`].toRoutes();
}

/** An application whose root goes to `/target` while the first page loads. */
const Leaving = craftComponent('RejectLeavingApp', function* () {
  const { navigateByUrl } = yield* CraftRouter();
  setTimeout(() => void navigateByUrl('/target'), 5);
  return div([CraftRouterOutlet()]);
});

function render(
  definitions: unknown[],
  features: unknown[] = [],
  url = '/go',
  {
    root = App,
    handlerThrows = false,
    providers = [],
  }: {
    root?: typeof App | typeof Leaving | typeof Blocked;
    handlerThrows?: boolean;
    providers?: unknown[];
  } = {},
) {
  const config = uncheckedAppConfig({
    providers: [
      ...(providers as never[]),
      provideCraftRootComponent(root),
      provideCraftSsrPolicy({ mode: 'block' }),
      provideCraftRouter(
        compile([...definitions, { path: 'target', component: Target }]),
        ...(features as []),
      ),
      {
        provide: ɵCraftErrorHandler,
        useValue: {
          handleError: (error: unknown) => {
            reports.push(error);
            if (handlerThrows) throw handlerBroke;
          },
        },
      },
    ],
  });
  return renderCraft({ config, url, timeoutMs: 1_000 });
}

const outcome = (work: Promise<{ rootHtml: string }>) =>
  work.then(
    ({ rootHtml }) => ({ resolved: rootHtml }),
    (rejected: unknown) => ({ rejected }),
  );

const go = (definition: object) => [{ path: 'go', ...definition }];
const guarded = (canActivate: unknown, more: object = {}) =>
  go({ component: Target, canActivate, ...more });

/** [case, routes, what is thrown (or how it reads), reports made] */
const REJECTS: [string, () => unknown[], unknown, number][] = [
  ['redirectTo that throws', () => go({ redirectTo: throws }), broken, 1],
  ['async redirectTo that throws', () => go({ redirectTo: later }), broken, 1],
  [
    'redirectTo that raises a craft exception',
    () => go({ redirectTo: denied }),
    expect.objectContaining({ _tag: 'Denied' }),
    0,
  ],
  [
    'redirectTo loop',
    () => [
      { path: 'go', redirectTo: () => '/other' },
      { path: 'other', redirectTo: () => '/go' },
    ],
    expect.any(Error),
    1,
  ],
  [
    'redirectTo that returns to itself',
    () => go({ redirectTo: () => '/go' }),
    expect.any(Error),
    1,
  ],
  [
    'redirectTo that reads a failed source',
    () => go({ redirectTo: readsDown }),
    down,
    1,
  ],
  ['canActivate that throws', () => guarded(throws), broken, 1],
  ['async canActivate that throws', () => guarded(later), broken, 1],
  [
    'canMatch that throws',
    () => go({ component: Target, canMatch: throws }),
    broken,
    1,
  ],
  [
    'guard that redirects to a failing redirection',
    () => [
      ...guarded(() => false, {
        canActivate: () => denied(),
        handleExceptions: answers(({ redirectUrl }) => redirectUrl('/other')),
      }),
      { path: 'other', redirectTo: throws },
    ],
    broken,
    1,
  ],
  [
    'guard that redirects to a guard that throws',
    () => [
      ...guarded(() => false, {
        canActivate: () => denied(),
        handleExceptions: answers(({ redirectUrl }) => redirectUrl('/other')),
      }),
      { path: 'other', component: Target, canActivate: throws },
    ],
    broken,
    1,
  ],
  [
    'guards that redirect to each other',
    () => [
      ...guarded(denied, {
        handleExceptions: answers(({ redirectUrl }) => redirectUrl('/other')),
      }),
      {
        path: 'other',
        component: Target,
        canActivate: denied,
        handleExceptions: answers(({ redirectUrl }) => redirectUrl('/go')),
      },
    ],
    expect.any(Error),
    1,
  ],
  [
    'guard that redirects to itself',
    () =>
      guarded(denied, {
        handleExceptions: answers(({ redirectUrl }) => redirectUrl('/go')),
      }),
    expect.any(Error),
    1,
  ],
  [
    'craft exception nothing handles',
    () => guarded(denied),
    expect.objectContaining({ _tag: 'Denied' }),
    0,
  ],
  [
    'handler that answers globalError() with no error component',
    () =>
      guarded(denied, {
        handleExceptions: answers(({ globalError }) => globalError()),
      }),
    expect.objectContaining({ _tag: 'Denied' }),
    0,
  ],
  [
    'handler that throws',
    () => guarded(denied, { handleExceptions: answers(throws) }),
    broken,
    1,
  ],
  ['guard that reads a failed source', () => guarded(readsDown), down, 1],
  [
    'holdUntil that throws',
    () => go({ component: Target, holdUntil: throws }),
    broken,
    1,
  ],
  [
    'holdUntil that reads a failed source',
    () => go({ component: Target, holdUntil: readsDown }),
    down,
    1,
  ],
  ['loadComponent that throws', () => go({ loadComponent: later }), broken, 0],
  [
    'guard that throws nothing at all',
    () =>
      guarded(() => {
        throw undefined;
      }),
    undefined,
    1,
  ],
  [
    'canActivate of a child route that throws',
    () =>
      go({
        component: craftComponent('RejectLayout', () =>
          div([CraftRouterOutlet()]),
        ),
        children: compile([
          { path: '', component: Target, canActivate: throws },
        ]),
      }),
    broken,
    1,
  ],
  [
    'redirectTo strings that loop',
    () => [
      { path: 'go', redirectTo: '/other' },
      { path: 'other', redirectTo: '/go' },
    ],
    expect.any(Error),
    1,
  ],
  // Rejected before this change.
  ['loadChildren that throws', () => go({ loadChildren: later }), broken, -1],
  [
    'page that throws',
    () =>
      go({
        component: craftComponent('RejectThrowingPage', () => {
          throw broken;
        }),
      }),
    broken,
    -1,
  ],
];

describe('renderCraft rejects when a navigation breaks', () => {
  it.each(REJECTS)('%s', async (_, routes, thrown, reported) => {
    const result = await outcome(render(routes()));

    expect(result).toEqual({ rejected: thrown });
    if (reported >= 0) expect(reports).toHaveLength(reported);
  });
});

const RESOLVES: [string, () => unknown[], string, unknown[]?, string?][] = [
  [
    'error component of the router',
    () => guarded(throws),
    'error screen',
    [withErrorComponent({ component: Screen as never })],
  ],
  [
    'error component of the route',
    () => guarded(throws, { errorComponent: { component: Screen } }),
    'error screen',
  ],
  [
    'unhandled craft exception with an error component',
    () => guarded(denied),
    'error screen',
    [withErrorComponent({ component: Screen as never })],
  ],
  [
    'loadComponent that throws with an error component',
    () => go({ loadComponent: later }),
    'error screen',
    [withErrorComponent({ component: Screen as never })],
  ],
  [
    'handler that renders a component',
    () =>
      guarded(denied, {
        handleExceptions: answers(({ renderComponent }) =>
          renderComponent({ component: Screen }),
        ),
      }),
    'error screen',
  ],
  [
    'handler that redirects to a page',
    () =>
      guarded(denied, {
        handleExceptions: answers(({ redirectUrl }) => redirectUrl('/target')),
      }),
    'page reached',
  ],
  ['guard that answers false', () => guarded(() => false), '<div'],
  [
    'handler that answers stay()',
    () => guarded(denied, { handleExceptions: answers(({ stay }) => stay()) }),
    '<div',
  ],
  ['unknown address', () => [], '<div', [], '/nowhere'],
  [
    'redirectTo that answers nothing',
    () => go({ redirectTo: () => '' }),
    '<div',
  ],
  [
    'navigation abandoned for one that ends on a page',
    () =>
      guarded(function* () {
        const { navigateByUrl } = yield* CraftRouter();
        return (async () => {
          await new Promise((resolve) => setTimeout(resolve, 1));
          void navigateByUrl('/target');
          await new Promise((resolve) => setTimeout(resolve, 5));
          throw broken;
        })();
      }),
    'page reached',
  ],
];

describe('renderCraft resolves what the application handles', () => {
  it.each(RESOLVES)(
    '%s',
    async (_, routes, shown, features = [], url = '/go') => {
      const result = await outcome(render(routes(), features, url));

      expect(result).toEqual({ resolved: expect.stringContaining(shown) });
    },
  );

  it('a failed query the page shows through its own boundary', async () => {
    const Shows = craftComponent('RejectShows', function* () {
      const store = yield* RejectDown();
      return div([
        slotted(
          asyncStateNode(store.rejectFailed, {
            loading: () => span('waiting'),
          }),
        ),
        span(function* () {
          return String(yield* store.rejectFailed.settledValue());
        }),
      ]);
    });

    const result = await outcome(render(go({ component: Shows })));

    expect(result).toEqual({
      resolved: expect.stringContaining('craft-async-state'),
    });
    expect(reports).toEqual([down]);
  });
});

const handlerBroke = new Error('handler broke');
const drawBroke = new Error('screen broke');
const BadScreen = craftComponent('RejectBadScreen', () => {
  throw drawBroke;
});
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const after =
  <T>(ms: number, make: () => T) =>
  async () => {
    await wait(ms);
    return make();
  };
const failsLate = after(25, () => {
  throw broken;
});
const failsSoon = after(1, () => {
  throw broken;
});
const lazyScreen = (loadComponent: () => Promise<unknown>) => ({
  errorComponent: { loadComponent },
});
const renders = (target: object) =>
  guarded(denied, {
    handleExceptions: answers(({ renderComponent }) => renderComponent(target)),
  });
const layout = (child: object) =>
  go({
    component: craftComponent('RejectParent', () => div([CraftRouterOutlet()])),
    children: compile([{ path: '', component: Target, ...child }]),
  });
const isDenied = expect.objectContaining({ _tag: 'Denied' });

describe('renderCraft resolves when another navigation replaced the failed one', () => {
  it.each<[string, () => unknown[], unknown[]?]>([
    [
      'guard throws, lazy error component fails late',
      () => guarded(throws, lazyScreen(failsLate)),
    ],
    [
      'loadComponent fails, lazy error component fails late',
      () => go({ loadComponent: failsSoon, ...lazyScreen(failsLate) }),
    ],
    [
      'loadComponent fails, lazy error component answers null late',
      () =>
        go({ loadComponent: failsSoon, ...lazyScreen(after(25, () => null)) }),
    ],
    [
      'child guard throws, its lazy error component fails after the parent left',
      () => layout({ canActivate: throws, ...lazyScreen(failsLate) }),
    ],
    [
      'lazy error component of the router fails late',
      () => guarded(throws),
      [withErrorComponent({ loadComponent: failsLate } as never)],
    ],
  ])('%s', async (_, routes, features = []) => {
    const result = await outcome(
      render(routes(), features, '/go', { root: Leaving }),
    );

    expect(result).toEqual({
      resolved: expect.stringContaining('page reached'),
    });
  });
});

describe('renderCraft and an error component that cannot be shown', () => {
  it.each<[string, () => unknown[], unknown, unknown[]?]>([
    [
      'errorComponent that throws while drawing',
      () => guarded(throws, { errorComponent: { component: BadScreen } }),
      broken,
    ],
    [
      'withErrorComponent() that throws while drawing',
      () => guarded(denied),
      isDenied,
      [withErrorComponent({ component: BadScreen as never })],
    ],
    [
      'renderComponent() that throws while drawing',
      () => renders({ component: BadScreen }),
      isDenied,
    ],
    [
      'lazy errorComponent that throws while drawing',
      () =>
        go({
          loadComponent: later,
          ...lazyScreen(after(5, () => BadScreen)),
        }),
      broken,
    ],
  ])('rejects with the first cause: %s', async (_, routes, cause, features) => {
    const result = await outcome(render(routes(), features));

    expect(result).toEqual({ rejected: cause });
    expect(reports).toContain(drawBroke);
  });

  it('waits for a lazy renderComponent()', async () => {
    const result = await outcome(
      render(renders({ loadComponent: after(15, () => Screen) })),
    );

    expect(result).toEqual({
      resolved: expect.stringContaining('error screen'),
    });
  });

  it.each<[string, () => Promise<unknown>]>([
    ['fails', failsLate],
    ['answers null', after(15, () => null)],
  ])('rejects when a lazy renderComponent() %s', async (_, loadComponent) => {
    const result = await outcome(render(renders({ loadComponent })));

    expect(result).toEqual({ rejected: isDenied });
  });
});

describe('a CraftErrorHandler that throws during a server render', () => {
  it.each<[string, () => unknown[], unknown]>([
    ['guard that throws', () => guarded(throws), broken],
    [
      'guard that throws, with an error component',
      () => guarded(throws, { errorComponent: { component: Screen } }),
      broken,
    ],
    ['redirectTo that throws', () => go({ redirectTo: throws }), broken],
    ['guard that reads a failed source', () => guarded(readsDown), down],
    [
      'error component that throws while drawing',
      () => guarded(throws, { errorComponent: { component: BadScreen } }),
      broken,
    ],
  ])('rejects with the original error: %s', async (_, routes, thrown) => {
    const written = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    const result = await outcome(
      render(routes(), [], '/go', { handlerThrows: true }),
    );

    expect(result).toEqual({ rejected: thrown });
    expect(written).toHaveBeenCalledWith(handlerBroke);
    written.mockRestore();
  });
});

describe('a failure reported in one render is reported again in another', () => {
  const Shows = craftComponent('RejectShowsAgain', function* () {
    const store = yield* RejectDown();
    return div([
      slotted(
        asyncStateNode(store.rejectFailed, {
          loading: () => span('waiting'),
        }),
      ),
      span(function* () {
        return String(yield* store.rejectFailed.settledValue());
      }),
    ]);
  });
  const throwsDown = () => {
    throw down;
  };

  it.each<[string, () => unknown[]]>([
    ['a guard throws it', () => guarded(throwsDown)],
    ['a redirectTo throws it', () => go({ redirectTo: throwsDown })],
  ])('after a page that showed it: %s', async (_, routes) => {
    await outcome(render(go({ component: Shows })));
    await outcome(render(routes()));

    expect(reports).toEqual([down, down]);
  });

  it('in two concurrent renders', async () => {
    await Promise.all([
      outcome(render(guarded(readsDown))),
      outcome(render(guarded(readsDown))),
    ]);

    expect(reports).toEqual([down, down]);
  });
});

const unloaded = new Error('screen chunk');
const unloadable = (ms = 5) =>
  after(ms, () => {
    throw unloaded;
  });
const chunkReports = () => reports.filter((error) => error === unloaded);

describe('renderCraft and a lazy error component that fails to load', () => {
  it.each<[string, () => unknown[], unknown, unknown[]?]>([
    ['errorComponent', () => guarded(throws, lazyScreen(unloadable())), broken],
    [
      'withErrorComponent()',
      () => guarded(throws),
      broken,
      [withErrorComponent({ loadComponent: unloadable() } as never)],
    ],
    [
      'globalError()',
      () =>
        guarded(denied, {
          handleExceptions: answers(({ globalError }) => globalError()),
        }),
      isDenied,
      [withErrorComponent({ loadComponent: unloadable() } as never)],
    ],
    [
      'renderComponent()',
      () => renders({ loadComponent: unloadable() }),
      isDenied,
    ],
  ])(
    'reports it once and rejects with the first cause: %s',
    async (_, routes, cause, features) => {
      const result = await outcome(render(routes(), features));

      expect(result).toEqual({ rejected: cause });
      expect(chunkReports()).toHaveLength(1);
    },
  );

  it.each<[string, () => unknown[]]>([
    ['guard throws', () => guarded(throws, lazyScreen(unloadable(25)))],
    [
      'child guard throws, then its parent is left',
      () => layout({ canActivate: throws, ...lazyScreen(unloadable(25)) }),
    ],
  ])(
    'reports it after another navigation replaced the failed one: %s',
    async (_, routes) => {
      const result = await outcome(
        render(routes(), [], '/go', { root: Leaving }),
      );

      expect(result).toEqual({
        resolved: expect.stringContaining('page reached'),
      });
      expect(chunkReports()).toHaveLength(1);
    },
  );

  it('rejects with the first cause when the handler throws', async () => {
    const written = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    const result = await outcome(
      render(guarded(throws, lazyScreen(unloadable())), [], '/go', {
        handlerThrows: true,
      }),
    );

    expect(result).toEqual({ rejected: broken });
    // The handler failed the render at the guard: the screen answers after it.
    await wait(30);
    expect(chunkReports()).toHaveLength(1);
    written.mockRestore();
  });
});

const Echo = craftComponent('RejectEcho', function* () {
  const router = yield* CraftRouter();
  return p(`at ${router.url}`);
});

describe('renderCraft and a guard that redirects to another host', () => {
  const away = (target: string) =>
    guarded(denied, {
      handleExceptions: answers(({ redirectUrl }) => redirectUrl(target)),
    });
  const declared = [provideCraftPublicOrigin('https://app.example')];

  // A target may hold a line break.
  const OTHER = /"\/go"[^]*\.example\/x" goes to another host.*does not leave/;
  const UNKNOWN =
    /"\/go".*".*\.example\/x" is an absolute address, and the server does not know the one it is served from.*provideCraftPublicOrigin.*does not leave/;
  const NOT_OURS =
    /"\/go".*is not an address of the application.*does not leave/;

  it.each<[string, string, RegExp, unknown[]?]>([
    ['the public origin not declared', 'https://other.example/x', UNKNOWN],
    ['not declared, without its scheme', '//other.example/x', UNKNOWN],
    ['another host', 'https://other.example/x', OTHER, declared],
    ['a tab in the slashes', '/\t/other.example/x', OTHER, declared],
    ['a line break in the scheme', 'ht\ntp://other.example/x', OTHER, declared],
    ['a leading control', '\u0001https://other.example/x', OTHER, declared],
    [
      'a leading control, not declared',
      '\u0001https://other.example/x',
      UNKNOWN,
    ],
    [
      'another scheme of the public host',
      'http://app.example/x',
      NOT_OURS,
      declared,
    ],
    [
      'a user and a password',
      'https://user:pw@app.example/echo',
      NOT_OURS,
      declared,
    ],
    ['a user', 'https://user@app.example/echo', NOT_OURS, declared],
    ['a mail address', 'mailto:a@b.c', NOT_OURS, declared],
    ['a script', 'javascript:alert(1)', NOT_OURS, declared],
    [
      'a blob of the public host',
      'blob:https://app.example/x',
      NOT_OURS,
      declared,
    ],
  ])(
    'rejects and reports once: %s',
    async (_, target, said, providers = []) => {
      const result = await outcome(
        render(away(target), [], '/go', { providers }),
      );

      expect(result).toEqual({
        rejected: expect.objectContaining({
          message: expect.stringMatching(said),
        }),
      });
      expect(reports).toEqual([(result as { rejected: unknown }).rejected]);
    },
  );

  it.each(
    ['http://', '//', 'https://['].flatMap((target) => [
      [target, 'declared', declared] as const,
      [target, 'not declared', []] as const,
    ]),
  )(
    'rejects and reports once an address nothing reads: "%s", origin %s',
    async (target, _, providers) => {
      const result = await outcome(
        render(away(target), [], '/go', { providers: [...providers] }),
      );

      expect(result).toEqual({
        rejected: expect.objectContaining({
          message: expect.stringContaining(
            `"/go" to "${target}" is not an address the router can read`,
          ),
        }),
      });
      expect(reports).toEqual([(result as { rejected: unknown }).rejected]);
    },
  );

  it.each<[string, RegExp, unknown[]?]>([
    ['https://other.example/x', OTHER, declared],
    ['//other.example/x', UNKNOWN],
  ])(
    'rejects and reports once a `redirectTo` string: %s',
    async (target, said, providers = []) => {
      const result = await outcome(
        render(go({ redirectTo: target }), [], '/go', { providers }),
      );

      expect(result).toEqual({
        rejected: expect.objectContaining({
          message: expect.stringMatching(said),
        }),
      });
      expect(reports).toEqual([(result as { rejected: unknown }).rejected]);
    },
  );

  it.each<[string, string, RegExp, unknown[]?]>([
    ['another host', 'https://other.example/x', OTHER, declared],
    ['without its scheme', '//other.example/x', UNKNOWN],
    ['a mail address', 'mailto:a@b.c', NOT_OURS, declared],
  ])(
    'rejects and reports once what a `redirectTo` function answers: %s',
    async (_, target, said, providers = []) => {
      for (const redirectTo of [() => target, async () => target]) {
        reports.length = 0;
        const result = await outcome(
          render(go({ redirectTo }), [], '/go', { providers }),
        );

        expect(result).toEqual({
          rejected: expect.objectContaining({
            message: expect.stringMatching(said),
          }),
        });
        expect(reports).toEqual([(result as { rejected: unknown }).rejected]);
      }
    },
  );

  it.each(['https://app.example/echo?a=1#b', '//app.example/echo?a=1#b'])(
    'renders the page a `redirectTo` function of the public host names: %s',
    async (target) => {
      for (const redirectTo of [() => target, async () => target]) {
        const result = await outcome(
          render(
            [...go({ redirectTo }), { path: 'echo', component: Echo }],
            [],
            '/go',
            { providers: declared },
          ),
        );

        expect(result).toEqual({
          resolved: expect.stringContaining('at /echo?a=1#b'),
        });
      }
      expect(reports).toEqual([]);
    },
  );

  it.each(['https://app.example/echo?a=1#b', '//app.example/echo?a=1#b'])(
    'renders the page a `redirectTo` string of the public host names: %s',
    async (target) => {
      const result = await outcome(
        render(
          [...go({ redirectTo: target }), { path: 'echo', component: Echo }],
          [],
          '/go',
          { providers: declared },
        ),
      );

      expect(result).toEqual({
        resolved: expect.stringContaining('at /echo?a=1#b'),
      });
      expect(reports).toEqual([]);
    },
  );

  it.each([
    'https://app.example/echo?a=1#b',
    '//app.example/echo?a=1#b',
    'HTTPS://APP.example:443/echo?a=1#b',
    '/echo?a=1#b',
    '\u0001https://app.example/echo?a=1#b',
    '/ec\tho?a=1#b',
  ])(
    'renders the page of an address of the public host: %s',
    async (target) => {
      const result = await outcome(
        render(
          [...away(target), { path: 'echo', component: Echo }],
          [],
          '/go',
          {
            providers: declared,
          },
        ),
      );

      expect(result).toEqual({
        resolved: expect.stringContaining('at /echo?a=1#b'),
      });
      expect(reports).toEqual([]);
    },
  );
});

const blocked = new DOMException('storage blocked', 'SecurityError');
/** An application whose listener throws as the guard's redirection starts. */
const Blocked = craftComponent('RejectBlockedApp', function* () {
  const { events } = yield* CraftRouter();
  events?.subscribe((event) => {
    if (event.type === 'NavigationStart' && event.url === '/target') {
      throw blocked;
    }
  });
  return div([CraftRouterOutlet()]);
});

// A server has no history that refuses an address.
it('rejects with a SecurityError thrown while a guard redirects', async () => {
  const result = await outcome(
    render(
      guarded(denied, {
        handleExceptions: answers(({ redirectUrl }) => redirectUrl('/target')),
      }),
      [],
      '/go',
      { root: Blocked },
    ),
  );

  expect(result).toEqual({ rejected: blocked });
  expect(reports).toEqual([blocked]);
});
