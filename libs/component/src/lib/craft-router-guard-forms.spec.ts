// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftExpose,
  craftRoutes,
  craftService,
  provideCraftRouter,
  query,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

/**
 * Every form of route that can carry a step, in the four ways a route is
 * reached. For each: each step refuses in turn, then all of them allow.
 * A step that would not run, or whose refusal would be dropped, fails here.
 */
const Page = craftComponent('GuardFormsPage', () => p('PAGE'));
const Shell = craftComponent('GuardFormsShell', () =>
  div([p('SHELL '), CraftRouterOutlet()]),
);
const Child = craftComponent('GuardFormsChild', () => p('CHILD'));
const Home = craftComponent('GuardFormsHome', () => p('HOME'));
const Login = craftComponent('GuardFormsLogin', () => p('LOGIN'));
const Root = craftComponent('GuardFormsRoot', () => div([CraftRouterOutlet()]));

type Definition = Record<string, unknown> & { path: string };
type Step = 'canMatch' | 'canActivate' | 'holdUntil';

/** The steps that ran, and the one that refuses. */
let ran: string[] = [];
let refusing: string | null = null;
beforeEach(() => {
  ran = [];
  refusing = null;
});

const handleExceptions = {
  Denied: craftExceptionHandler(function* ({ redirectUrl }) {
    return redirectUrl('/login');
  }),
};

const denied = () => craftException({ _tag: 'Denied' as const }, {});

/** The query a `holdUntil` names; its loader refuses for the step that holds. */
let holding = '';
const { GuardFormsHeld } = craftService(
  { name: 'GuardFormsHeld', providedIn: 'global' },
  function* () {
    yield* query('held', {
      params: () => true as const,
      loader: async () => (refusing === holding ? denied() : 'held'),
    });
  },
);

/** A step called `name` on a route: it notes that it ran, then answers. */
const step = (kind: Step, name: string) => ({
  *[kind]() {
    ran.push(name);
    if (kind === 'holdUntil') {
      holding = name;
      return (yield* GuardFormsHeld()).held;
    }
    if (refusing === name) return denied();
    return kind === 'canMatch' ? true : { from: name };
  },
  handleExceptions,
});

let collections = 0;
/** What `craftRoutes(...).toRoutes()` compiles, under a name of its own. */
function compile(...definitions: Definition[]): unknown[] {
  const name = `guardForms${collections++}`;
  const collection = craftRoutes(
    name,
    definitions as never,
  ) as unknown as Record<string, { toRoutes(): unknown[] }>;
  return collection[`${name}Routes`].toRoutes();
}

const leaf = (kind: Step = 'canActivate'): Definition => ({
  path: 'y',
  data: { leaf: true },
  ...step(kind, 'leaf'),
});
const plainChild: Definition = { path: 'y', component: Child };
const guardedChild: Definition = {
  ...plainChild,
  ...step('canActivate', 'child'),
};
const data = { parent: true };

/** The route under `/x/y`, its steps in the order they must run, and the page. */
const FORMS: readonly [string, () => Definition, readonly string[], string][] =
  [
    [
      'a route without component, canActivate',
      () => ({ path: 'x', component: Page, data, children: compile(leaf()) }),
      ['leaf'],
      'PAGE',
    ],
    [
      'a route without component, canMatch',
      () => ({
        path: 'x',
        component: Page,
        data,
        children: compile(leaf('canMatch')),
      }),
      ['leaf'],
      'PAGE',
    ],
    [
      'a route without component, holdUntil',
      () => ({
        path: 'x',
        component: Page,
        data,
        children: compile(leaf('holdUntil')),
      }),
      ['leaf'],
      'PAGE',
    ],
    [
      'a route without component, under a parent without data',
      () => ({ path: 'x', component: Page, children: compile(leaf()) }),
      ['leaf'],
      'PAGE',
    ],
    [
      'a route without component, under a parent with an outlet',
      () => ({ path: 'x', component: Shell, data, children: compile(leaf()) }),
      ['leaf'],
      'SHELL ',
    ],
    [
      'a route without component, under a guarded parent',
      () => ({
        path: 'x',
        component: Page,
        ...step('canActivate', 'parent'),
        children: compile(leaf()),
      }),
      ['parent', 'leaf'],
      'PAGE',
    ],
    [
      'a route without component, from loadChildren',
      () => ({
        path: 'x',
        component: Page,
        data,
        loadChildren: async () => compile(leaf()),
      }),
      ['leaf'],
      'PAGE',
    ],
    [
      'a group and its route, both without component, under a component',
      () => ({
        path: 'x',
        component: Page,
        data,
        children: compile({
          path: '',
          ...step('canActivate', 'group'),
          children: compile(leaf('canMatch')),
        }),
      }),
      ['group', 'leaf'],
      'PAGE',
    ],
    [
      'a group, canActivate',
      () => ({
        path: 'x',
        ...step('canActivate', 'group'),
        children: compile(plainChild),
      }),
      ['group'],
      'CHILD',
    ],
    [
      'a group, canMatch',
      () => ({
        path: 'x',
        ...step('canMatch', 'group'),
        children: compile(plainChild),
      }),
      ['group'],
      'CHILD',
    ],
    [
      'a group, holdUntil',
      () => ({
        path: 'x',
        ...step('holdUntil', 'group'),
        children: compile(plainChild),
      }),
      ['group'],
      'CHILD',
    ],
    [
      'a group from loadChildren',
      () => ({
        path: 'x',
        ...step('canActivate', 'group'),
        loadChildren: async () => compile(plainChild),
      }),
      ['group'],
      'CHILD',
    ],
    [
      'a group, canActivate, above a guarded route',
      () => ({
        path: 'x',
        ...step('canActivate', 'group'),
        children: compile(guardedChild),
      }),
      ['group', 'child'],
      'CHILD',
    ],
    [
      'a group, canMatch, above a guarded route',
      () => ({
        path: 'x',
        ...step('canMatch', 'group'),
        children: compile(guardedChild),
      }),
      ['group', 'child'],
      'CHILD',
    ],
    [
      // The holds overlap with what is below them, as those of nested outlets do.
      'a group, holdUntil, above a guarded route',
      () => ({
        path: 'x',
        ...step('holdUntil', 'group'),
        children: compile(guardedChild),
      }),
      ['child', 'group'],
      'CHILD',
    ],
    [
      'two groups above a guarded route',
      () => ({
        path: 'x',
        ...step('canActivate', 'outer'),
        children: compile({
          path: '',
          ...step('canMatch', 'inner'),
          children: compile(guardedChild),
        }),
      }),
      ['outer', 'inner', 'child'],
      'CHILD',
    ],
    [
      'a group under a component with an outlet',
      () => ({
        path: 'x',
        component: Shell,
        data,
        children: compile({
          path: '',
          ...step('canActivate', 'group'),
          children: compile(guardedChild),
        }),
      }),
      ['group', 'child'],
      'SHELL CHILD',
    ],
    [
      'a guarded parent with an outlet and a guarded route',
      () => ({
        path: 'x',
        component: Shell,
        ...step('canActivate', 'parent'),
        children: compile(guardedChild),
      }),
      ['parent', 'child'],
      'SHELL CHILD',
    ],
    [
      'no component at all',
      () => ({
        path: 'x',
        ...step('canActivate', 'group'),
        children: compile(leaf()),
      }),
      ['group', 'leaf'],
      '',
    ],
  ];

const application = (route: Definition) =>
  compile(
    { path: 'home', component: Home },
    { path: 'login', component: Login },
    route,
  );

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
});

async function mount(routes: unknown[], url: string) {
  window.history.replaceState(null, '', url);
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter(routes as never) as never,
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
  /** Waits for `text`; gives every text shown on the way. */
  const show = async (text: string) => {
    const seen: string[] = [];
    for (let tries = 0; tries < 60; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
      await view.flush();
      seen.push(view.element.textContent ?? '');
      // Two reads in a row: the page is there to stay.
      if (tries > 1 && seen.at(-1) === text && seen.at(-2) === text) break;
    }
    return { shown: seen.at(-1), seen };
  };
  return { router, show };
}

/** How a route is reached: each answers the text at the end, and all the texts before it. */
const WAYS: Record<
  string,
  (
    routes: unknown[],
    text: string,
  ) => Promise<{ shown?: string; seen: string[] }>
> = {
  'first load': async (routes, text) =>
    (await mount(routes, '/x/y')).show(text),
  navigation: async (routes, text) => {
    const { router, show } = await mount(routes, '/home');
    await show('HOME');
    await router.navigateByUrl('/x/y');
    return show(text);
  },
  preload: async (routes, text) => {
    const { router, show } = await mount(routes, '/home');
    await router.preload('/x/y');
    expect((await show('HOME')).shown).toBe('HOME');
    await router.navigateByUrl('/x/y');
    return show(text);
  },
  server: async (routes) => {
    const { rootHtml } = await renderCraft({
      config: {
        providers: [
          provideCraftRootComponent(Root),
          provideCraftRouter(routes as never),
        ],
      },
      url: '/x/y',
      timeoutMs: 1000,
    });
    return { shown: rootHtml.replace(/<[^>]+>/g, ''), seen: [] };
  },
};

describe.each(FORMS)('%s', (_, form, steps, page) => {
  describe.each(Object.keys(WAYS))('%s', (way) => {
    it.each(steps)('is closed when %s refuses', async (name) => {
      refusing = name;
      const { shown, seen } = await WAYS[way](application(form()), 'LOGIN');

      expect(shown).toBe('LOGIN');
      // Not even for a moment.
      if (page) expect(seen.filter((text) => text === page)).toEqual([]);
      expect(ran).toContain(name);
    });

    it('opens when all allow, after they ran from the root to the leaf', async () => {
      const { shown } = await WAYS[way](application(form()), page);

      expect(shown).toBe(page);
      expect([...new Set(ran)]).toEqual(steps);
    });
  });
});

describe('what is attached to a route without component', () => {
  const { GuardFormsAccess, provideGuardFormsAccess } = craftService(
    { name: 'GuardFormsAccess', providedIn: 'toProvide' },
    function* (inputs: { $provided: boolean }) {
      yield* craftExpose('allowed', inputs.$provided);
    },
  );

  it.each([
    [true, 'CHILD'],
    [false, 'LOGIN'],
  ])(
    'gives its providers (%s) to its guard and to the page below',
    async (allowed, text) => {
      let readByChild: boolean | undefined;
      const Reader = craftComponent(
        `GuardFormsReader${String(allowed)}`,
        function* () {
          readByChild = (yield* GuardFormsAccess()).allowed;
          return p('CHILD');
        },
      );
      const { show } = await mount(
        application({
          path: 'x',
          *canActivate() {
            return (yield* GuardFormsAccess()).allowed ? true : denied();
          },
          handleExceptions,
          providersFn: () => [provideGuardFormsAccess(allowed)],
          children: compile({ path: 'y', component: Reader }),
        }),
        '/x/y',
      );

      expect((await show(text)).shown).toBe(text);
      expect(readByChild).toBe(allowed ? true : undefined);
    },
  );

  it.each<[string, () => Definition]>([
    [
      'above the page',
      () => ({
        path: 'x',
        ...step('canActivate', 'group'),
        handleExceptions: { Denied: renders('GROUP SAYS NO') },
        children: compile({
          ...guardedChild,
          handleExceptions: { Denied: renders('CHILD SAYS NO') },
        }),
      }),
    ],
    [
      'below the page',
      () => ({
        path: 'x',
        component: Page,
        ...step('canActivate', 'child'),
        handleExceptions: { Denied: renders('CHILD SAYS NO') },
        children: compile({
          path: 'y',
          ...step('canActivate', 'group'),
          handleExceptions: { Denied: renders('GROUP SAYS NO') },
        }),
      }),
    ],
  ])(
    'answers its own exceptions, in the place of the page: %s',
    async (_, form) => {
      refusing = 'group';
      const first = await mount(application(form()), '/x/y');
      expect((await first.show('GROUP SAYS NO')).shown).toBe('GROUP SAYS NO');
      destroy?.();

      refusing = 'child';
      const second = await mount(application(form()), '/x/y');
      expect((await second.show('CHILD SAYS NO')).shown).toBe('CHILD SAYS NO');
    },
  );
});

let screens = 0;
const renders = (text: string) => {
  const Screen = craftComponent(`GuardFormsScreen${screens++}`, () => p(text));
  return craftExceptionHandler(function* ({ renderComponent }) {
    return renderComponent({ component: Screen as never });
  });
};

describe('a step that could not run is refused with an error', () => {
  it.each<[string, () => unknown]>([
    ['a string', () => '/home'],
    [
      'a function',
      () =>
        function* () {
          return '/home';
        },
    ],
  ])('beside redirectTo, %s', (_, redirectTo) => {
    expect(() =>
      compile({
        path: 'x/y',
        redirectTo: redirectTo(),
        ...step('canActivate', 'redirection'),
      }),
    ).toThrow(/Route "x\/y" declares redirectTo with canActivate/);
  });

  it('on a route given to the router without craftRoutes', () => {
    expect(() =>
      provideCraftRouter([
        {
          path: 'x',
          children: [{ path: 'y', ...step('canMatch', 'raw') }],
        },
      ] as never),
    ).toThrow(/"y" declares canMatch outside a craftRoutes collection/);
  });

  it('on a route returned by loadChildren without craftRoutes', async () => {
    const { show } = await mount(
      application({
        path: 'x',
        loadChildren: async () => [
          { path: 'y', component: Child, ...step('canActivate', 'raw') },
        ],
      }),
      '/x/y',
    );

    expect((await show('CHILD')).seen).not.toContain('CHILD');
  });
});
