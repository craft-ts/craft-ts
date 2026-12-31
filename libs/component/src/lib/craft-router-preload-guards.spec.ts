// @vitest-environment jsdom
import {
  CraftRouterLink,
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  craftService,
  craftSignal,
  craftSleep,
  craftUntilSettled,
  provideCraftRouter,
  query,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { craftComponent, CraftRouterOutlet, a, div, p } from '../index';
import { loadCraftComponent } from './bridge';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

/**
 * A preload prepares a route, it never authorizes it: the guards answer again
 * when the navigation happens.
 */
const signedIn = craftSignal(true);

let created: string[] = [];
let asked: string[] = [];
let loads: string[] = [];
let built: string[] = [];

const page = (name: string) =>
  craftComponent(`PreloadGuard${name}`, () => {
    created.push(name);
    return p(name);
  });
const Page = page('PAGE');
const Child = page('CHILD');
const Other = page('OTHER');
const Login = craftComponent('PreloadGuardLogin', () => p('LOGIN'));
const Home = craftComponent('PreloadGuardHome', () =>
  div([
    p('HOME'),
    a({ 'data-link': 'intent' }, 'go').pipe(
      CraftRouterLink({ to: 'page', preload: 'intent' } as never),
    ),
  ]),
);
const EagerHome = craftComponent('PreloadGuardEagerHome', () =>
  div([
    p('EAGER'),
    a({ 'data-link': 'render' }, 'go').pipe(
      CraftRouterLink({ to: 'page', preload: 'render' } as never),
    ),
  ]),
);
const Shell = craftComponent('PreloadGuardShell', () => {
  created.push('SHELL');
  return div([p('SHELL '), CraftRouterOutlet({})]);
});

const denied = () => craftException({ _tag: 'Denied' as const }, {});
const toLogin = {
  Denied: craftExceptionHandler(function* ({ redirectUrl }) {
    return redirectUrl('/login');
  }),
};
const allow = (name: string) => {
  asked.push(name);
  return signedIn() ? true : denied();
};
const signalGuard = (name: string) =>
  function* () {
    return allow(name);
  };

const { PreloadAccount } = craftService(
  { name: 'PreloadAccount', providedIn: 'global' },
  function* () {
    yield* query('account', {
      params: () => ({ signedIn: signedIn() }),
      loader: async ({ params }) => {
        loads.push('account');
        return { allowed: params.signedIn };
      },
    });
  },
);
const queryGuard = function* () {
  asked.push('query');
  const account = yield* craftUntilSettled((yield* PreloadAccount()).account);
  return account.allowed ? true : denied();
};

const { PreloadReport } = craftService(
  { name: 'PreloadReport', providedIn: 'global' },
  function* () {
    yield* query('report', {
      params: () => true as const,
      loader: async () => {
        loads.push('report');
        return 'report';
      },
    });
  },
);

// A hold refuses through the query it names, which follows the session.
const { PreloadGate } = craftService(
  { name: 'PreloadGate', providedIn: 'global' },
  function* () {
    yield* query('gate', {
      params: () => ({ signedIn: signedIn() }),
      loader: async ({ params }) => (params.signedIn ? 'open' : denied()),
    });
  },
);
const gateHold = (name: string) =>
  function* () {
    asked.push(name);
    return (yield* PreloadGate()).gate;
  };

const { PreloadScoped, providePreloadScoped } = craftService(
  { name: 'PreloadScoped', providedIn: 'toProvide' },
  function* () {
    built.push('scoped');
    yield* query('scoped', {
      params: () => true as const,
      loader: async () => {
        loads.push('scoped');
        return 'scoped';
      },
    });
  },
);
const scopedHold = function* () {
  return (yield* PreloadScoped()).scoped;
};

let collections = 0;
function compile(...definitions: object[]): unknown[] {
  const name = `preloadGuard${collections++}`;
  const exports = craftRoutes(name, definitions as never) as unknown as Record<
    string,
    { toRoutes(): unknown[] }
  >;
  return exports[`${name}Routes`]!.toRoutes();
}

let destroy: (() => void) | undefined;
beforeEach(() => {
  signedIn.set(true);
  created = [];
  asked = [];
  loads = [];
  built = [];
  window.history.replaceState(null, '', '/home');
});
afterEach(() => {
  destroy?.();
  destroy = undefined;
});

async function mount(routes: unknown[], home: unknown = Home) {
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter([
      ...compile(
        { path: 'home', component: home },
        { path: 'login', component: Login },
      ),
      ...routes,
    ] as never) as never,
  });
  destroy = () => view.destroy();
  const router = runInCraftContext(
    view.injector,
    () => ɵinjectCraftRouterRuntime()!,
  ) as unknown as {
    url: string;
    navigateByUrl(url: string): Promise<boolean>;
    preload(url: string): Promise<void>;
  };
  const text = () => view.element.textContent ?? '';
  const settle = async (turns = 8) => {
    for (let turn = 0; turn < turns; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
      await view.flush();
    }
    return text();
  };
  const go = async (url: string) => {
    // The answer comes with the page, which some of these tests hold back.
    void router.navigateByUrl(url);
    return settle();
  };
  await settle(2);
  return { router, text, settle, go, element: view.element };
}

/** An answer given by hand, one per question. */
function byHand() {
  const answers: ((value: unknown) => void)[] = [];
  return {
    answers,
    canActivate: () => new Promise((resolve) => answers.push(resolve)),
  };
}

describe('signed out between the preload and the navigation', () => {
  it.each<[string, object]>([
    ['a signal guard', { canActivate: signalGuard('guard') }],
    [
      'a signal guard with reactiveGuards: false',
      { canActivate: signalGuard('guard'), reactiveGuards: false },
    ],
    ['a guard waiting for a query', { canActivate: queryGuard }],
    ['canMatch', { canMatch: signalGuard('match') }],
    ['holdUntil', { holdUntil: gateHold('hold') }],
  ])('%s: the page is never created', async (_, step) => {
    const { router, go } = await mount(
      compile({
        path: 'page',
        component: Page,
        handleExceptions: toLogin,
        ...step,
      }),
    );
    await router.preload('/page');
    signedIn.set(false);

    expect(await go('/page')).toBe('LOGIN');
    expect(created).toEqual([]);
  });

  it('a guarded parent with a child: neither is created', async () => {
    const { router, go } = await mount(
      compile({
        path: 'team',
        component: Shell,
        canActivate: signalGuard('parent'),
        reactiveGuards: false,
        handleExceptions: toLogin,
        children: compile({ path: 'page', component: Child }),
      }),
    );
    await router.preload('/team/page');
    signedIn.set(false);

    expect(await go('/team/page')).toBe('LOGIN');
    expect(created).toEqual([]);
  });

  it.each<[string, object]>([
    ['a parent without step', { data: { shell: true } }],
    ['a parent holding a query', { holdUntil: scopedReportHold() }],
  ])('a guarded child under %s: it is never created', async (_, parent) => {
    const { router, go } = await mount(
      compile({
        path: 'team',
        component: Shell,
        ...parent,
        children: compile({
          path: 'page',
          component: Child,
          canActivate: signalGuard('child'),
          reactiveGuards: false,
          handleExceptions: toLogin,
        }),
      }),
    );
    await router.preload('/team/page');
    signedIn.set(false);
    await go('/team/page');

    expect(created).not.toContain('CHILD');
    expect(router.url).toBe('/login');
  });

  it('a route with its own providers: the page is never created', async () => {
    const { router, go } = await mount(
      compile(
        craftRoute(
          'page',
          {
            ...loadCraftComponent(async () => Page),
            canActivate: signalGuard('guard'),
            reactiveGuards: false,
            holdUntil: scopedHold,
          },
          toLogin as never,
        ).withProviders(() => [providePreloadScoped()]) as never,
      ),
    );
    await router.preload('/page');
    signedIn.set(false);

    expect(await go('/page')).toBe('LOGIN');
    expect(created).toEqual([]);
  });
});

function scopedReportHold() {
  return function* () {
    return (yield* PreloadReport()).report;
  };
}

describe('the navigation happens while the preload is still running', () => {
  it.each<[string, readonly number[]]>([
    ['the preload answers first', [0, 1]],
    ['the navigation answers first', [1, 0]],
  ])('%s: only the navigation decides', async (_, order) => {
    const { answers, canActivate } = byHand();
    const { router, go, settle } = await mount(
      compile({
        path: 'page',
        component: Page,
        canActivate,
        handleExceptions: toLogin,
      }),
    );
    const preloading = router.preload('/page');
    await settle(2);
    await go('/page');
    expect(answers).toHaveLength(2);

    for (const index of order) {
      answers[index]!(index === 0 ? true : denied());
      await settle();
    }
    await preloading;

    expect(router.url).toBe('/login');
    expect(created).toEqual([]);
  });
});

describe('signed in between the preload and the navigation', () => {
  it.each<[string, object]>([
    ['canActivate', { canActivate: signalGuard('guard') }],
    ['holdUntil', { holdUntil: gateHold('hold') }],
  ])('%s refused the preload: the page shows', async (_, step) => {
    const { router, go } = await mount(
      compile({
        path: 'page',
        component: Page,
        handleExceptions: toLogin,
        ...step,
      }),
    );
    signedIn.set(false);
    await router.preload('/page');
    signedIn.set(true);

    expect(await go('/page')).toBe('PAGE');
  });
});

describe('what the preload prepared is kept', () => {
  it('loads the query holdUntil names once', async () => {
    const { router, go } = await mount(
      compile({
        path: 'page',
        component: Page,
        holdUntil: scopedReportHold(),
      }),
    );
    await router.preload('/page');

    expect(await go('/page')).toBe('PAGE');
    expect(loads).toEqual(['report']);
  });

  it('keeps one instance of the providers of the route', async () => {
    const { router, go } = await mount(
      compile(
        craftRoute('page', {
          ...loadCraftComponent(async () => Page),
          holdUntil: scopedHold,
        }).withProviders(() => [providePreloadScoped()]) as never,
      ),
    );
    await router.preload('/page');

    expect(await go('/page')).toBe('PAGE');
    expect(built).toEqual(['scoped']);
    expect(loads).toEqual(['scoped']);
  });

  it.each<[string, object]>([
    ['without step', { data: { shell: true } }],
    ['holding a query', { holdUntil: scopedReportHold() }],
  ])('loads the query of a child under a parent %s once', async (_, parent) => {
    const { router, go } = await mount(
      compile({
        path: 'team',
        component: Shell,
        ...parent,
        children: compile({
          path: 'page',
          component: Child,
          holdUntil: scopedReportHold(),
        }),
      }),
    );
    await router.preload('/team/page');

    expect(await go('/team/page')).toBe('SHELL CHILD');
    expect(loads).toEqual(['report']);
  });

  it('a preload that reaches the child late leaves the chain of the navigation in place', async () => {
    const { answers, canActivate } = byHand();
    const { router, go, settle } = await mount(
      compile({
        path: 'team',
        component: Shell,
        canActivate,
        holdUntil: function* () {
          yield* craftSleep(60);
          return (yield* PreloadReport()).report;
        },
        children: compile({
          path: 'page',
          component: Child,
          holdUntil: gateHold('child'),
          handleExceptions: toLogin,
        }),
      }),
    );
    const preloading = router.preload('/team/page');
    await settle(2);
    await go('/team/page');
    // The navigation first, so the preload reaches the child after it.
    answers[1]!(true);
    await settle(2);
    answers[0]!(true);
    await settle(60);
    await preloading;

    expect(await settle()).toBe('SHELL CHILD');
    expect(asked).toEqual(['child']);
  });
});

describe('without a preload', () => {
  it('runs each step once', async () => {
    const { go } = await mount(
      compile({
        path: 'page',
        component: Page,
        canMatch: signalGuard('match'),
        canActivate: signalGuard('guard'),
        reactiveGuards: false,
        holdUntil: gateHold('hold'),
        handleExceptions: toLogin,
      }),
    );

    expect(await go('/page')).toBe('PAGE');
    expect(asked).toEqual(['match', 'guard', 'hold']);
  });

  it('still overlaps nested holds', async () => {
    const hold = (name: string) =>
      function* () {
        asked.push(`${name} starts`);
        yield* craftSleep(30);
        asked.push(`${name} ends`);
        return (yield* PreloadReport()).report;
      };
    const { go, settle } = await mount(
      compile({
        path: 'team',
        component: Shell,
        holdUntil: hold('parent'),
        children: compile({
          path: 'page',
          component: Child,
          holdUntil: hold('child'),
        }),
      }),
    );
    await go('/team/page');

    expect(await settle(30)).toBe('SHELL CHILD');
    // Both started before either ended.
    expect(asked.slice(0, 2).sort()).toEqual(['child starts', 'parent starts']);
  });
});

describe('a link that preloads', () => {
  const guarded = () =>
    compile({
      path: 'page',
      component: Page,
      canActivate: signalGuard('guard'),
      reactiveGuards: false,
      handleExceptions: toLogin,
    });
  const click = (element: Element, kind: string) =>
    element
      .querySelector(`[data-link=${kind}]`)!
      .dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true }),
      );

  it("'intent': signed out after the hover, the click does not show the page", async () => {
    const { router, settle, element } = await mount(guarded());
    element
      .querySelector('[data-link=intent]')!
      .dispatchEvent(new MouseEvent('mouseenter'));
    await settle(40);
    expect(asked).toEqual(['guard']);
    signedIn.set(false);
    click(element, 'intent');

    expect(await settle()).toBe('LOGIN');
    expect(router.url).toBe('/login');
    expect(created).toEqual([]);
  });

  it("'render': signed out after the link was drawn, the click does not show the page", async () => {
    const { router, settle, element } = await mount(guarded(), EagerHome);
    await settle();
    expect(asked).toEqual(['guard']);
    signedIn.set(false);
    click(element, 'render');

    expect(await settle()).toBe('LOGIN');
    expect(router.url).toBe('/login');
    expect(created).toEqual([]);
  });
});

describe('a chain started by an activation that was left', () => {
  it('does not authorize the child of a later navigation', async () => {
    let held = true;
    const { go, settle, router } = await mount(
      compile({
        path: 'team',
        component: Shell,
        *holdUntil() {
          if (held) yield* craftSleep(1000);
          return (yield* PreloadReport()).report;
        },
        children: compile(
          {
            path: 'page',
            component: Child,
            canActivate: signalGuard('child'),
            reactiveGuards: false,
            handleExceptions: toLogin,
          },
          { path: 'other', component: Other },
        ),
      }),
    );
    // The child is asked while the parent is held, then the visitor leaves.
    await go('/team/page');
    expect(asked).toEqual(['child']);
    await go('/home');
    held = false;
    await go('/team/other');
    signedIn.set(false);
    await go('/team/page');
    await settle();

    expect(created).not.toContain('CHILD');
    expect(router.url).toBe('/login');
  });
});
