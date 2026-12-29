// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  craftService,
  craftSignal,
  craftSleep,
  craftUntilSettled,
  provideCraftRouter,
  query,
  withCraftViewTransitions,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  craftComponent,
  CraftRouterOutlet,
  deferNode,
  div,
  hydrateCraft,
  ifNode,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { loadCraftComponent } from './bridge';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

/**
 * The answer of a chain started ahead of time is for an outlet mounted in the
 * same render as its parent page. An outlet opened later asks again.
 */
const signedIn = craftSignal(true);
const opened = craftSignal(false);

let created: string[] = [];
let asked: string[] = [];

const page = (name: string) =>
  craftComponent(`LateOutlet${name}`, () => {
    created.push(name);
    return p(name);
  });
const Child = page('CHILD');
const Login = craftComponent('LateOutletLogin', () => p('LOGIN'));
const Home = craftComponent('LateOutletHome', () => p('HOME'));
const Shell = craftComponent('LateOutletShell', () =>
  div([p('SHELL '), CraftRouterOutlet({})]),
);
const ClosedShell = craftComponent('LateOutletClosedShell', () =>
  div([
    p('SHELL '),
    ifNode(
      'opened',
      function* () {
        return opened();
      },
      () => CraftRouterOutlet({}),
    ),
  ]),
);
const Inner = craftComponent('LateOutletInner', () =>
  div([p('OUTLET '), CraftRouterOutlet({})]),
);
const DeferShell = craftComponent('LateOutletDeferShell', () =>
  div([
    p('SHELL '),
    ifNode(
      'opened',
      function* () {
        return opened();
      },
      () => deferNode(async () => Inner, { trigger: 'immediate' }),
    ),
  ]),
);

const { LateAccount } = craftService(
  { name: 'LateAccount', providedIn: 'global' },
  function* () {
    yield* query('lateAccount', {
      params: () => ({ signedIn: signedIn() }),
      loader: async ({ params }) => ({ allowed: params.signedIn }),
    });
  },
);
const { LateReport } = craftService(
  { name: 'LateReport', providedIn: 'global' },
  function* () {
    yield* query('lateReport', {
      params: () => true as const,
      loader: async () => 'report',
    });
  },
);

const denied = () => craftException({ _tag: 'Denied' as const }, {});
const toLogin = {
  Denied: craftExceptionHandler(function* ({ redirectUrl }) {
    return redirectUrl('/login');
  }),
};
const signalGuard = (name: string) =>
  function* () {
    asked.push(name);
    return signedIn() ? true : denied();
  };
const queryGuard = function* () {
  asked.push('child');
  const account = yield* craftUntilSettled((yield* LateAccount()).lateAccount);
  return account.allowed ? true : denied();
};
const hold = (name?: string, ms = 0) =>
  function* () {
    if (name) asked.push(`${name} starts`);
    if (ms) yield* craftSleep(ms);
    if (name) asked.push(`${name} ends`);
    return (yield* LateReport()).lateReport;
  };

let collections = 0;
function compile(...definitions: object[]): CraftCompiledRoute[] {
  const name = `lateOutlet${collections++}`;
  const exports = craftRoutes(name, definitions as never) as unknown as Record<
    string,
    { toRoutes(): CraftCompiledRoute[] }
  >;
  return exports[`${name}Routes`]!.toRoutes();
}

const guardedChild = (step: object, extra: object = {}) =>
  compile({
    path: 'page',
    component: Child,
    handleExceptions: toLogin,
    ...step,
    ...extra,
  });

/** Without the watcher a shown page adds: a count is a number of chain runs. */
const counted = (step: object) => guardedChild(step, { reactiveGuards: false });

const team = (shell: unknown, children: object) =>
  compile({
    path: 'team',
    component: shell,
    holdUntil: hold(),
    children,
  });

let destroy: (() => void) | undefined;
const vtDocument = document as unknown as { startViewTransition?: unknown };
beforeEach(() => {
  signedIn.set(true);
  opened.set(false);
  created = [];
  asked = [];
  window.history.replaceState(null, '', '/home');
});
afterEach(() => {
  destroy?.();
  destroy = undefined;
  delete vtDocument.startViewTransition;
});

async function mount(routes: unknown[], viewTransitions = false) {
  // A transition that runs its callback later, as a browser does.
  if (viewTransitions) {
    vtDocument.startViewTransition = (swap: () => void) =>
      void setTimeout(swap);
  }
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(
      [
        ...compile(
          { path: 'home', component: Home },
          { path: 'login', component: Login },
        ),
        ...routes,
      ] as never,
      ...((viewTransitions ? [withCraftViewTransitions()] : []) as never[]),
    ) as never,
  });
  destroy = () => view.destroy();
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  ) as unknown as {
    url: string;
    navigateByUrl(url: string): Promise<boolean>;
  };
  const settle = async (turns = 8) => {
    for (let turn = 0; turn < turns; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
      await view.flush();
    }
    return view.element.textContent ?? '';
  };
  const go = async (url: string) => {
    await router.navigateByUrl(url);
    return settle();
  };
  const open = async () => {
    opened.set(true);
    return settle();
  };
  await settle(2);
  return { router, settle, go, open };
}

const guards: [string, object][] = [
  ['a signal guard', { canActivate: signalGuard('child') }],
  [
    'a signal guard with reactiveGuards: false',
    { canActivate: signalGuard('child'), reactiveGuards: false },
  ],
  ['a guard waiting for a query', { canActivate: queryGuard }],
];

describe.each([
  ['without View Transition', false],
  ['with a View Transition', true],
])('an outlet opened after its parent page, %s', (_, viewTransitions) => {
  it.each(guards)(
    '%s: signed out before opening, the page is never created',
    async (_, step) => {
      const { router, go, open } = await mount(
        team(ClosedShell, guardedChild(step)),
        viewTransitions,
      );
      expect(await go('/team/page')).toBe('SHELL ');
      expect(asked).toEqual(['child']);
      signedIn.set(false);

      expect(await open()).toBe('LOGIN');
      expect(router.url).toBe('/login');
      expect(created).toEqual([]);
    },
  );

  it.each(guards)('%s: still signed in, the page shows', async (_, step) => {
    const { go, open } = await mount(
      team(ClosedShell, counted(step)),
      viewTransitions,
    );
    await go('/team/page');

    expect(await open()).toBe('SHELL CHILD');
    expect(asked).toEqual(['child', 'child']);
  });

  it('in a component loaded on demand by the parent page: asks again', async () => {
    const { router, go, open } = await mount(
      team(
        DeferShell,
        guardedChild({
          canActivate: signalGuard('child'),
          reactiveGuards: false,
        }),
      ),
      viewTransitions,
    );
    await go('/team/page');
    signedIn.set(false);

    expect(await open()).toBe('LOGIN');
    expect(router.url).toBe('/login');
    expect(created).toEqual([]);
  });

  it('two levels below: neither answer of the activation is used', async () => {
    const { router, go, open } = await mount(
      team(
        ClosedShell,
        compile({
          path: 'section',
          component: Shell,
          children: guardedChild({
            canActivate: signalGuard('leaf'),
            reactiveGuards: false,
          }),
        }),
      ),
      viewTransitions,
    );
    await go('/team/section/page');
    expect(asked).toEqual(['leaf']);
    signedIn.set(false);

    expect(await open()).toBe('LOGIN');
    expect(router.url).toBe('/login');
    expect(created).toEqual([]);
  });
});

describe.each([
  ['without View Transition', false],
  ['with a View Transition', true],
])('an outlet mounted with its parent page, %s', (_, viewTransitions) => {
  it.each(guards)('%s runs once', async (_, step) => {
    const { go } = await mount(team(Shell, counted(step)), viewTransitions);

    expect(await go('/team/page')).toBe('SHELL CHILD');
    expect(asked).toEqual(['child']);
  });

  it('runs the guard of a child loaded on demand once', async () => {
    const { go } = await mount(
      team(
        Shell,
        compile({
          path: 'page',
          ...loadCraftComponent(async () => Child),
          canActivate: signalGuard('child'),
          reactiveGuards: false,
        }),
      ),
      viewTransitions,
    );

    expect(await go('/team/page')).toBe('SHELL CHILD');
    expect(asked).toEqual(['child']);
  });

  it.each<[string, object]>([
    ['without step', {}],
    ['with a hold', { holdUntil: hold() }],
  ])('shows a page under a middle route %s', async (_, middle) => {
    const { go } = await mount(
      team(
        Shell,
        compile({
          path: 'section',
          component: Shell,
          ...middle,
          children: counted({ canActivate: signalGuard('leaf') }),
        }),
      ),
      viewTransitions,
    );

    expect(await go('/team/section/page')).toBe('SHELL SHELL CHILD');
  });

  it('still overlaps nested holds', async () => {
    const { go, settle } = await mount(
      compile({
        path: 'team',
        component: Shell,
        holdUntil: hold('parent', 30),
        children: compile({
          path: 'page',
          component: Child,
          holdUntil: hold('child', 30),
        }),
      }),
      viewTransitions,
    );
    await go('/team/page');

    expect(await settle(30)).toBe('SHELL CHILD');
    expect(asked).toHaveLength(4);
    expect(asked.slice(0, 2).sort()).toEqual(['child starts', 'parent starts']);
  });
});

describe('server render then hydration with a nested guard', () => {
  const App = craftComponent('LateOutletApp', () => div([CraftRouterOutlet()]));

  it('asks the guard of the child once on each side', async () => {
    const config = uncheckedAppConfig({
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(
          team(Shell, counted({ canActivate: signalGuard('child') })),
        ),
      ],
    });
    const { html } = await renderCraft({
      config,
      url: '/team/page',
      timeoutMs: 1_000,
    });
    expect(html).toContain('CHILD');
    expect(asked).toEqual(['child']);

    asked = [];
    window.history.replaceState(null, '', '/team/page');
    document.body.innerHTML = html;
    const host = document.querySelector('craft-root')!;
    const hydrated = hydrateCraft({ config, host });
    for (let turn = 0; turn < 8; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
    }

    expect(host.textContent).toBe('SHELL CHILD');
    expect(asked).toEqual(['child']);
    hydrated.destroy();
  });
});
