// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  craftService,
  craftUntilSettled,
  CraftRouter,
  provideCraftRouter,
  provideCraftSsrPolicy,
  query,
  withErrorComponent,
} from '@craft-ts/core';
import { ɵCraftErrorHandler } from '@craft-ts/core/internal';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  CraftRouterOutlet,
  div,
  forNode,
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

function render(definitions: unknown[], features: unknown[] = [], url = '/go') {
  const config = uncheckedAppConfig({
    providers: [
      provideCraftRootComponent(App),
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
      ...guarded(function* () {
        const { createUrlTree } = yield* CraftRouter();
        return createUrlTree({ to: '/other' });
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
    0,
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
        forNode(store.rejectFailed.settledValue, { track: (x) => x }, () =>
          span('value'),
        ),
      ]);
    });

    const result = await outcome(render(go({ component: Shows })));

    expect(result).toEqual({
      resolved: expect.stringContaining('craft-async-state'),
    });
    expect(reports).toEqual([down]);
  });
});
