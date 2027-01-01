// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftMethod,
  craftRoutes,
  craftService,
  craftUntilDefined,
  craftUntilSettled,
  type CraftRouter,
  pathParams,
  provideCraftRouter,
  query,
  state,
} from '@craft-ts/core';
import {
  ɵinjectCraftRouteActivationTracker,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { button, craftComponent, CraftRouterOutlet, div, p } from '../index';
import type { Input } from './types';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

/**
 * A guard answers for one address. When a part of the address it depends on
 * changes, the page of the new address waits for a new answer.
 */
type Snapshot = {
  params: Record<string, string>;
  queryParams: Record<string, string>;
};
type Guard = (route: Snapshot, state: { url: string }) => unknown;
type Collection = Record<string, unknown> & { toRoutes(): unknown[] };

let mounts = 0;
/** What the page reads: its route's guard data. */
let readGuardData: (() => Generator<unknown, () => unknown, unknown>) | null;
const Page = craftComponent(
  'GuardReplayPage',
  function* (props: { slug: Input<string> }) {
    const mount = ++mounts;
    const data = readGuardData ? yield* readGuardData() : null;
    const slug = yield* props.slug();
    return p(
      data ? `PAGE ${slug} ${String(data())}` : `PAGE ${slug} mount ${mount}`,
    );
  },
);
const Shell = craftComponent('GuardReplayShell', () =>
  div([CraftRouterOutlet()]),
);
const Home = craftComponent('GuardReplayHome', () => p('HOME'));
const Login = craftComponent('GuardReplayLogin', () => p('LOGIN'));

let collections = 0;
function collect(...definitions: object[]): {
  name: string;
  exports: Record<string, unknown>;
  routes: unknown[];
} {
  const name = `guardReplay${collections++}`;
  const exports = craftRoutes(name, definitions as never) as unknown as Record<
    string,
    unknown
  >;
  return {
    name,
    exports,
    routes: (exports[`${name}Routes`] as Collection).toRoutes(),
  };
}

let destroy: (() => void) | undefined;
beforeEach(() => {
  mounts = 0;
  readGuardData = null;
  window.history.replaceState(null, '', '/home');
});
afterEach(() => {
  destroy?.();
  destroy = undefined;
});

const denied = () => craftException({ _tag: 'Denied' as const }, {});
const redirecting = (target: string) => ({
  handleExceptions: {
    Denied: craftExceptionHandler(function* ({ redirectUrl }) {
      return redirectUrl(target);
    }),
  },
});

async function mount(routes: unknown[]) {
  const view = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: provideCraftRouter([
      ...collect(
        { path: 'home', component: Home },
        { path: 'login', component: Login },
      ).routes,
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
  const text = () => view.element.textContent;
  const settle = async () => {
    for (let turn = 0; turn < 6; turn++) {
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
  return {
    router,
    text,
    settle,
    go,
    injector: view.injector,
    element: view.element,
  };
}

/** A guard that notes each address it is asked about; `answer` decides. */
function spy(answer: Guard) {
  const asked: string[] = [];
  const canActivate = function* (route: Snapshot, state: { url: string }) {
    asked.push(route.params['slug'] ?? '');
    return answer(route, state);
  };
  return { asked, canActivate };
}

/** An answer given by hand, one per question. */
function byHand() {
  const answers: ((value: unknown) => void)[] = [];
  return {
    answers,
    canActivate: () => new Promise((resolve) => answers.push(resolve)),
  };
}

describe('a path param changes', () => {
  it.each<[string, (guard: object) => object, (id: string) => string]>([
    [
      'of the route',
      (guard) => ({ path: 'page/:slug', component: Page, ...guard }),
      (id) => `/page/${id}`,
    ],
    [
      'of a route above, displayed by the same outlet',
      (guard) => ({
        path: 'org/:slug',
        children: collect({ path: 'page', component: Page, ...guard }).routes,
      }),
      (id) => `/org/${id}/page`,
    ],
    [
      'of a route above, displayed by another outlet',
      (guard) => ({
        path: 'org/:slug',
        component: Shell,
        data: { shell: true },
        children: collect({ path: 'page', component: Page, ...guard }).routes,
      }),
      (id) => `/org/${id}/page`,
    ],
  ])('%s: its guard answers again', async (_, form, url) => {
    const { asked, canActivate } = spy(({ params }) =>
      params['slug'] === '1' ? true : denied(),
    );
    const { go } = await mount(
      collect(form({ canActivate, ...redirecting('/login') })).routes,
    );

    expect(await go(url('1'))).toBe('PAGE 1 mount 1');
    expect(await go(url('2'))).toBe('LOGIN');
    expect(asked).toContain('2');
  });

  it.each(['canMatch', 'canActivate'])(
    'without %s reading it: it answers again all the same',
    async (step) => {
      let open = true;
      const { go } = await mount(
        collect({
          path: 'page/:slug',
          component: Page,
          [step]: function* () {
            return open ? true : denied();
          },
          ...redirecting('/login'),
        }).routes,
      );

      expect(await go('/page/1')).toBe('PAGE 1 mount 1');
      open = false;
      expect(await go('/page/2')).toBe('LOGIN');
    },
  );

  it('keeps the page left, as it was, until the answer comes', async () => {
    const { answers, canActivate } = byHand();
    const { go, settle } = await mount(
      collect({
        path: 'page/:slug',
        component: Page,
        stayMs: 5000,
        reactiveGuards: false,
        canActivate,
      }).routes,
    );
    await go('/page/1');
    answers.shift()!(true);
    expect(await settle()).toBe('PAGE 1 mount 1');

    expect(await go('/page/2')).toBe('PAGE 1 mount 1');
    answers.shift()!(true);
    expect(await settle()).toBe('PAGE 2 mount 2');
  });

  it('gives the page the data of its own address', async () => {
    const page = collect({
      path: 'page/:slug',
      component: Page,
      *canActivate({ params }: Snapshot) {
        return [`data ${params['slug']}`];
      },
    });
    const helper = Object.keys(page.exports).find((key) =>
      key.endsWith('GuardedData'),
    )!;
    readGuardData = page.exports[helper] as typeof readGuardData;
    const { go } = await mount(page.routes);

    expect(await go('/page/1')).toBe('PAGE 1 data 1');
    expect(await go('/page/2')).toBe('PAGE 2 data 2');
  });

  it('ignores the answer about an address that has been left', async () => {
    const { answers, canActivate } = byHand();
    const { go, settle, router } = await mount(
      collect({
        path: 'page/:slug',
        component: Page,
        canActivate,
        ...redirecting('/login'),
      }).routes,
    );
    await go('/page/1');
    await go('/page/2');
    const [first, second] = answers;
    second!(true);
    expect(await settle()).toBe('PAGE 2 mount 1');
    first!(denied());

    expect(await settle()).toBe('PAGE 2 mount 1');
    expect(router.url).toBe('/page/2');
  });

  it('keeps the page of a route that only decodes its params', async () => {
    const { go, element } = await mount(
      collect({
        path: 'page/:slug',
        component: Page,
        pathParams: { slug: pathParams('slug') },
      }).routes,
    );
    await go('/page/1');
    const page = element.querySelector('p');

    expect(await go('/page/2')).toMatch('PAGE 2');
    expect(element.querySelector('p')).toBe(page);
  });

  it('does not hand the page a param that no longer decodes', async () => {
    const number = pathParams('slug', {
      codec: {
        decode: (raw: string) =>
          /^\d+$/.test(raw) ? raw : craftException({ _tag: 'NotANumber' }, {}),
        encode: (value: string) => value,
      },
    } as never);
    const { go } = await mount(
      collect({
        path: 'page/:slug',
        component: Page,
        pathParams: { slug: number },
        handleExceptions: {
          NotANumber: craftExceptionHandler(function* ({ redirectUrl }) {
            return redirectUrl('/login');
          }),
        },
      }).routes,
    );

    expect(await go('/page/1')).toMatch('PAGE 1');
    expect(await go('/page/one')).toBe('LOGIN');
  });
});

describe('the query changes', () => {
  it.each<[string, Guard]>([
    [
      'the param it reads',
      ({ queryParams }) => (queryParams['plan'] === 'free' ? denied() : true),
    ],
    [
      'all the params',
      ({ queryParams }) =>
        Object.values(queryParams).includes('free') ? denied() : true,
    ],
    ['the url', (_, { url }) => (url.includes('plan=free') ? denied() : true)],
  ])('a guard that reads %s answers again', async (_, answer) => {
    const { canActivate } = spy(answer);
    const { go } = await mount(
      collect({
        path: 'page/:slug',
        component: Page,
        canActivate,
        ...redirecting('/login'),
      }).routes,
    );

    expect(await go('/page/1?plan=pro')).toBe('PAGE 1 mount 1');
    expect(await go('/page/1?plan=free')).toBe('LOGIN');
  });

  it('a param no step reads leaves the page in place', async () => {
    const { asked, canActivate } = spy(({ queryParams }) =>
      queryParams['plan'] === 'free' ? denied() : true,
    );
    const { go } = await mount(
      collect({ path: 'page/:slug', component: Page, canActivate }).routes,
    );
    await go('/page/1?plan=pro&sort=asc');
    const before = asked.length;

    expect(await go('/page/1?plan=pro&sort=desc#top')).toBe('PAGE 1 mount 1');
    expect(asked).toHaveLength(before);
  });

  it('a param the guard may still read is not changed under it', async () => {
    let next: (() => void) | undefined;
    const { go, settle } = await mount(
      collect({
        path: 'page/:slug',
        component: Page,
        canActivate: async ({ queryParams }: Snapshot) => {
          await new Promise<void>((resolve) => (next = resolve));
          return queryParams['plan'] === 'free' ? denied() : true;
        },
        ...redirecting('/login'),
      }).routes,
    );
    await go('/page/1?plan=pro');
    await go('/page/1?plan=free');
    next!();

    expect(await settle()).toBe('LOGIN');
  });
});

describe('a refusal ends somewhere', () => {
  const refuses = (id: string, target: string, asked: string[] = []) =>
    collect({
      path: 'page/:slug',
      component: Page,
      *canActivate({ params }: Snapshot) {
        asked.push(params['slug']!);
        return params['slug'] === id ? denied() : true;
      },
      ...redirecting(target),
    }).routes;

  it('redirects to another address of the same route', async () => {
    const { go, router } = await mount(refuses('2', '/page/3'));
    await go('/page/1');

    expect(await go('/page/2')).toBe('PAGE 3 mount 2');
    expect(router.url).toBe('/page/3');
  });

  it('stops when it redirects to the address it refuses', async () => {
    const asked: string[] = [];
    const { go } = await mount(refuses('2', '/page/2', asked));
    await go('/page/1');

    expect(await go('/page/2')).toBe('');
    expect(asked.filter((id) => id === '2')).toHaveLength(1);
  });

  it('stops when a redirectTo brings it back', async () => {
    const asked: string[] = [];
    const { go } = await mount([
      ...refuses('2', '/back', asked),
      ...collect({ path: 'back', redirectTo: '/page/2' }).routes,
    ]);

    expect(await go('/page/2')).toBe('');
    expect(asked.filter((id) => id === '2')).toHaveLength(1);
  });

  it('goes back once, to an address that was let in', async () => {
    const asked: string[] = [];
    let open = true;
    const { go, router } = await mount(
      collect({
        path: 'page/:slug',
        component: Page,
        reactiveGuards: false,
        *canActivate({ params }: Snapshot) {
          asked.push(params['slug']!);
          return open;
        },
      }).routes,
    );
    await go('/page/1');
    open = false;

    // 2 is refused, and so is 1 now: neither is displayed, and it does not go on.
    expect(await go('/page/2')).toBe('');
    expect(router.url).toBe('/page/1');
    expect(asked).toEqual(['1', '2', '1']);
    open = true;
    expect(await go('/page/2')).toBe('PAGE 2 mount 2');
  });

  it('is asked again when the refused address is asked for again', async () => {
    let open = false;
    const { go } = await mount(
      collect({
        path: 'page/:slug',
        component: Page,
        *canActivate() {
          return open ? true : denied();
        },
        ...redirecting('/page/1'),
      }).routes,
    );
    expect(await go('/page/1')).toBe('');
    open = true;

    expect(await go('/page/1?again=1')).toBe('PAGE 1 mount 1');
  });
});

describe('a preload', () => {
  it('asks the guard about the address preloaded', async () => {
    const urls: string[] = [];
    const attempted: string[] = [];
    const { router, go } = await mount(
      collect({
        path: 'page/:slug',
        component: Page,
        *canActivate(_: Snapshot, state: { url: string }) {
          urls.push(state.url);
          return denied();
        },
        handleExceptions: {
          Denied: craftExceptionHandler(function* ({
            attemptedUrl,
            redirectUrl,
          }) {
            attempted.push(attemptedUrl);
            return redirectUrl('/login');
          }),
        },
      }).routes,
    );
    await router.preload('/page/1?from=menu');

    expect(urls).toEqual(['/page/1?from=menu']);
    expect(attempted).toEqual(['/page/1?from=menu']);
    expect(await go('/page/1?from=menu')).toBe('LOGIN');
    // Asked again at the navigation, about the same address.
    expect(urls).toEqual(['/page/1?from=menu', '/page/1?from=menu']);
  });

  it('remembers what the guard read', async () => {
    const { router, go } = await mount(
      collect({
        path: 'page/:slug',
        component: Page,
        reactiveGuards: false,
        *canActivate({ queryParams }: Snapshot) {
          return queryParams['plan'] === 'free' ? denied() : true;
        },
        ...redirecting('/login'),
      }).routes,
    );
    await router.preload('/page/1?plan=pro');
    await go('/page/1?plan=pro');

    expect(await go('/page/1?plan=free')).toBe('LOGIN');
  });
});

it('announces an address as activated only once its guard let it in', async () => {
  const { answers, canActivate } = byHand();
  const { go, settle, injector } = await mount(
    collect({ path: 'page/:slug', component: Page, canActivate }).routes,
  );
  const activated: string[] = [];
  runInCraftContext(injector, () =>
    ɵinjectCraftRouteActivationTracker(),
  ).subscribe(({ url, outcome }) => {
    if (outcome === 'activated') activated.push(url);
  });
  await go('/page/1');
  await go('/page/2');
  expect(activated).toEqual([]);
  answers.at(-1)!(true);
  await settle();

  expect(activated).toEqual(['/page/2']);
});

describe('a live guard redirects once', () => {
  const { GuardReplayDoor: Door } = craftService(
    { name: 'GuardReplayDoor', providedIn: 'global' },
    function* () {
      yield* state('open', true, function* ({ set }) {
        yield* craftMethod('close', () => set(false));
        yield* craftMethod('reopen', () => set(true));
      });
    },
  );
  const Panel = craftComponent('GuardReplayPanel', () => p('PANEL'));

  it.each<[string, () => object]>([
    ['with no child route', () => ({ component: Panel })],
    [
      'with a child displayed by a nested outlet, without data of its own',
      () => ({
        component: Shell,
        children: collect({ path: '', component: Panel }).routes,
      }),
    ],
    [
      'with a child and a lazy redirection target',
      () => ({
        component: Shell,
        children: collect({ path: '', component: Panel }).routes,
        target: 'lazy',
      }),
    ],
  ])('%s', async (_, form) => {
    const { target, ...route } = form() as { target?: string };
    const attempted: string[] = [];
    let asked = 0;
    const view = await renderCraftComponent(
      craftComponent(`GuardReplayDoorApp${collections++}`, () =>
        div([
          button('shut', { click: Door.open.close }, 'shut'),
          button('reopen', { click: Door.open.reopen }, 'reopen'),
          CraftRouterOutlet(),
        ]),
      ) as never,
      {
        providers: provideCraftRouter(
          collect(
            target
              ? {
                  path: 'login',
                  loadComponent: () =>
                    new Promise((resolve) =>
                      setTimeout(() => resolve(Login), 20),
                    ),
                }
              : { path: 'login', component: Login },
            {
              path: 'home',
              ...route,
              *canActivate() {
                asked++;
                return (yield* Door.open()) ? true : denied();
              },
              handleExceptions: {
                Denied: craftExceptionHandler(function* ({
                  attemptedUrl,
                  redirectUrl,
                }) {
                  attempted.push(attemptedUrl);
                  if (attempted.length > 10) throw new Error('loops');
                  return redirectUrl('/login');
                }),
              },
            },
          ).routes as never,
        ) as never,
      },
    );
    destroy = () => view.destroy();
    const settle = async () => {
      for (let turn = 0; turn < 12; turn++) {
        await new Promise((resolve) => setTimeout(resolve, 4));
        await view.flush();
      }
    };
    await settle();
    const before = asked;

    view.element.querySelector('button')!.click();
    await settle();

    expect(view.element.textContent).toBe('shutreopenLOGIN');
    expect(attempted).toEqual(['/home']);
    // Once for the change, and no more: the child does not run it again.
    expect(asked).toBe(before + 1);
    view.element.querySelectorAll('button')[1]!.click();
    await settle();
  });
});

describe('going down to a child address with its own param', () => {
  it('keeps the guarded parent mounted and does not ask it again', async () => {
    let parentMounts = 0;
    const Items = craftComponent('GuardReplayItems', function* () {
      parentMounts++;
      return div([p('ITEMS'), CraftRouterOutlet()]);
    });
    const Edit = craftComponent('GuardReplayEdit', () => p('EDIT'));
    const { asked, canActivate } = spy(() => true);
    const { go } = await mount(
      collect({
        path: 'items',
        component: Items,
        canActivate,
        children: collect({ path: ':itemId/edit', component: Edit }).routes,
      }).routes,
    );
    expect(await go('/items')).toBe('ITEMS');
    const before = asked.length;

    expect(await go('/items/1/edit')).toBe('ITEMSEDIT');
    expect(await go('/items/2/edit')).toBe('ITEMSEDIT');
    expect(await go('/items')).toBe('ITEMS');
    expect(await go('/items/3/edit')).toBe('ITEMSEDIT');

    expect(parentMounts).toBe(1);
    expect(asked).toHaveLength(before);
  });
});

describe('craftUntilDefined given a reader', () => {
  it('waits for the value of a state, then hands it to the guard', async () => {
    const { GuardReplayWho } = craftService(
      { name: 'GuardReplayWho', providedIn: 'global' },
      function* () {
        yield* state(
          'user',
          undefined as string | undefined,
          function* ({ set }) {
            yield* craftMethod('signIn', () => set('romain'));
          },
        );
      },
    );
    let waited: string | undefined;
    const view = await renderCraftComponent(
      craftComponent('GuardReplayWhoApp', () =>
        div([
          button('in', { click: GuardReplayWho.user.signIn }, 'in'),
          CraftRouterOutlet(),
        ]),
      ) as never,
      {
        providers: provideCraftRouter(
          collect({
            path: 'home',
            component: Home,
            *canActivate() {
              waited = yield* craftUntilDefined((yield* GuardReplayWho()).user);
              return true;
            },
          }).routes as never,
        ) as never,
      },
    );
    destroy = () => view.destroy();
    const settle = async () => {
      for (let turn = 0; turn < 6; turn++) {
        await new Promise((resolve) => setTimeout(resolve, 2));
        await view.flush();
      }
    };
    await settle();
    expect(view.element.textContent).toBe('in');

    view.element.querySelector('button')!.click();
    await settle();

    expect(view.element.textContent).toBe('inHOME');
    expect(waited).toBe('romain');
  });
});

describe('a live guard that waited first', () => {
  async function open(canActivate: () => unknown, app: () => unknown[]) {
    const view = await renderCraftComponent(
      craftComponent(`GuardReplayWaited${collections++}`, () =>
        div([...app(), CraftRouterOutlet()] as never),
      ) as never,
      {
        providers: provideCraftRouter(
          collect(
            { path: 'login', component: Login },
            {
              path: 'home',
              component: Home,
              canActivate,
              ...redirecting('/login'),
            },
          ).routes as never,
        ) as never,
      },
    );
    destroy = () => view.destroy();
    const settle = async () => {
      for (let turn = 0; turn < 12; turn++) {
        await new Promise((resolve) => setTimeout(resolve, 3));
        await view.flush();
      }
    };
    await settle();
    const click = async (index: number) => {
      view.element.querySelectorAll('button')[index]!.click();
      await settle();
    };
    const page = () => view.element.querySelector('p')?.textContent;
    return { click, page };
  }

  let restored = 0;
  let answer = 'ok';
  const { GuardReplayAccount: Account } = craftService(
    { name: 'GuardReplayAccount', providedIn: 'global' },
    function* () {
      yield* query(
        'restore',
        {
          params: () => true,
          loader: async () => {
            restored++;
            return { answer };
          },
        },
        function* ({ reload }) {
          yield* craftMethod('again', () => reload());
        },
      );
      yield* state('signedIn', true, function* ({ set }) {
        yield* craftMethod('signOut', () => set(false));
        yield* craftMethod('signIn', () => set(true));
      });
    },
  );
  beforeEach(() => {
    restored = 0;
    answer = 'ok';
  });
  const controls = () => [
    button('out', { click: Account.signedIn.signOut }, ''),
  ];

  it('still follows what it reads after a shared resource', async () => {
    const { click, page } = await open(function* () {
      yield* craftUntilSettled((yield* Account()).restore);
      return (yield* Account.signedIn()) ? true : denied();
    }, controls);
    expect(page()).toBe('HOME');

    await click(0);

    expect(page()).toBe('LOGIN');
  });

  it('follows the shared resource itself when it reloads', async () => {
    const { click, page } = await open(
      function* () {
        const account = yield* Account();
        const restored = yield* craftUntilSettled(account.restore);
        return restored.answer === 'ok' ? true : denied();
      },
      () => [button('reload', { click: Account.restore.again }, '')],
    );
    await click(0);
    expect(page()).toBe('HOME');
    expect(restored).toBe(2);

    answer = 'revoked';
    await click(0);
    expect(page()).toBe('LOGIN');
  });

  it('never loops on a query of its own, waited for after a shared one', async () => {
    let own = 0;
    const { click, page } = await open(
      function* () {
        yield* craftUntilSettled((yield* Account()).restore);
        const signedIn = yield* Account.signedIn();
        yield* craftUntilSettled(
          query('guardReplayOwn', {
            params: () => signedIn,
            loader: async () => ++own,
          }),
        );
        return true;
      },
      () => [
        ...controls(),
        button('in', { click: Account.signedIn.signIn }, ''),
      ],
    );
    expect(page()).toBe('HOME');
    const before = own;
    expect(before).toBeLessThanOrEqual(2);

    await click(0);
    await click(1);

    expect(page()).toBe('HOME');
    // At most one more request per change, then it stops.
    expect(own).toBeLessThanOrEqual(before + 2);
  });

  it('goes on once a resource holds a value set by hand', async () => {
    const { GuardReplayLocal: Local } = craftService(
      { name: 'GuardReplayLocal', providedIn: 'global' },
      function* () {
        yield* query(
          'profile',
          {
            params: () => true,
            loader: () => new Promise<{ name: string }>(() => undefined),
          },
          function* ({ set }) {
            yield* craftMethod('restore', () => set({ name: 'cached' }));
          },
        );
      },
    );
    const { click, page } = await open(
      function* () {
        const profile = yield* craftUntilSettled((yield* Local()).profile);
        return profile.name === 'cached' ? true : denied();
      },
      () => [button('restore', { click: Local.profile.restore }, '')],
    );
    expect(page()).toBeUndefined();

    await click(0);

    expect(page()).toBe('HOME');
  });
});

describe('what a refusal does to the history', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(['redirect', 'stay'])(
    '%s replaces the refused entry instead of adding one',
    async (kind) => {
      const { go, router } = await mount(
        collect({
          path: 'closed',
          component: Page,
          *canActivate() {
            return denied();
          },
          handleExceptions: {
            Denied: craftExceptionHandler(function* ({ redirectUrl, stay }) {
              return kind === 'stay' ? stay() : redirectUrl('/login');
            }),
          },
        }).routes,
      );
      await go('/home');
      const push = vi.spyOn(window.history, 'pushState');

      await go('/closed');

      expect(router.url).toBe(kind === 'stay' ? '/home' : '/login');
      // Only the navigation that was asked for adds an entry.
      expect(push).toHaveBeenCalledTimes(1);
    },
  );

  it('redirects past a blocker, so that no blank page is left', async () => {
    const { go, settle, router, injector } = await mount(
      collect({
        path: 'closed',
        component: Page,
        *canActivate() {
          return denied();
        },
        ...redirecting('/login'),
      }).routes,
    );
    await go('/home');
    const blocker = runInCraftContext(
      injector,
      () => ɵinjectCraftRouterRuntime()!,
    ) as unknown as Pick<CraftRouter, 'block'>;
    const leave = blocker.block({ when: () => true, beforeUnload: false });
    await go('/closed');
    await leave.proceed();
    // Read once the redirection had time to run, with no other navigation.
    for (let turn = 0; turn < 6; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
    }

    expect(router.url).toBe('/login');
    expect(leave.status()).toBe('idle');
    expect(await settle()).toBe('LOGIN');
  });

  it('a blocker holds neither the refusal of a live guard nor its page', async () => {
    const { GuardReplaySession: Session } = craftService(
      { name: 'GuardReplaySession', providedIn: 'global' },
      function* () {
        yield* state('open', true, function* ({ set }) {
          yield* craftMethod('close', () => set(false));
        });
      },
    );
    const Private = craftComponent('GuardReplayPrivate', () =>
      div([p('PRIVATE'), button('end', { click: Session.open.close }, 'end')]),
    );
    const { go, settle, router, injector, element } = await mount(
      collect({
        path: 'private',
        component: Private,
        *canActivate() {
          return (yield* Session.open()) ? true : denied();
        },
        ...redirecting('/login'),
      }).routes,
    );
    await go('/private');
    const when = vi.fn(() => true);
    const runtime = runInCraftContext(
      injector,
      () => ɵinjectCraftRouterRuntime()!,
    ) as unknown as Pick<CraftRouter, 'block'>;
    const leave = runtime.block({ when, beforeUnload: false });
    // The blocker does hold an ordinary navigation.
    await go('/home');
    expect(router.url).toBe('/private');
    leave.reset();
    when.mockClear();

    element.querySelector('button')!.click();

    expect(await settle()).toBe('LOGIN');
    expect(router.url).toBe('/login');
    expect(when).not.toHaveBeenCalled();
  });
});
