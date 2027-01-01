// @vitest-environment jsdom
// `navigate()` and `navigateByUrl()` answer once the navigation is over.
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  CraftRouter,
  craftUntilSettled,
  provideCraftRouter,
  provideCraftStartViewTransition,
  provideCraftViewTransitionsEnabled,
  withErrorComponent,
} from '@craft-ts/core';
import {
  ɵcraftBatch as craftBatch,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { runInCraftContext, signal } from './host-runtime';
import { div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

const Home = craftComponent('AwaitedHome', () => p('HOME'));
const Other = craftComponent('AwaitedOther', () => p('OTHER'));
const Page = craftComponent('AwaitedPage', () => p('PAGE'));
const Screen = craftComponent('AwaitedScreen', () => p('SCREEN'));
const Boom = craftComponent('AwaitedBoom', () => {
  throw new Error('render boom');
});

const sleep = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

function createGate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, open: () => resolve() };
}
let gate = createGate();
const wait = () =>
  craftUntilSettled(
    (function* () {
      return gate.promise;
    })(),
  );
const accept = function* () {
  yield* wait();
  return true;
};
const refuse = function* () {
  yield* wait();
  return false;
};
const denied = () => craftException({ _tag: 'Denied' as const });
const deny = function* () {
  yield* wait();
  return denied();
};
const screenOn = {
  Denied: craftExceptionHandler(function* ({ renderComponent }) {
    return renderComponent({ component: Screen });
  }),
};
const redirectOn = {
  Denied: craftExceptionHandler(function* ({ redirectUrl }) {
    return redirectUrl('/other');
  }),
};

let count = 0;
function compile(...routes: object[]) {
  const name = `awaited${count++}`;
  const compiled = craftRoutes(name, routes as never) as unknown as Record<
    string,
    { toRoutes(): object[] }
  >;
  return compiled[`${name}Routes`]!.toRoutes();
}
const page = (step: object) => compile({ path: 'p', component: Page, ...step });

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
  vi.restoreAllMocks();
});

async function setup(
  routes: object[],
  options: {
    outlet?: boolean;
    features?: unknown[];
    providers?: unknown[];
    root?: ReturnType<typeof craftComponent>;
  } = {},
) {
  window.history.replaceState(null, '', '/home');
  gate = createGate();
  vi.spyOn(console, 'error').mockReturnValue(undefined);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const Empty = craftComponent('AwaitedEmpty', () => p('NO OUTLET'));
  const rendered = await renderCraftComponent(
    (options.root ??
      (options.outlet === false ? Empty : CraftRouterOutlet)) as never,
    {
      providers: [
        ...(provideCraftRouter as (...args: unknown[]) => unknown[])(
          [
            ...compile(
              { path: 'home', component: Home },
              { path: 'other', component: Other },
            ),
            ...routes,
          ],
          ...(options.features ?? []),
        ),
        ...(options.providers ?? []),
      ] as never,
    },
  );
  let destroyed = false;
  destroy = () => {
    if (!destroyed) rendered.destroy();
    destroyed = true;
  };
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = async () => {
    await sleep();
    await rendered.flush();
  };
  await settle();
  const text = () => rendered.element.textContent ?? '';
  /** The answer, with what was on screen when it came. */
  const follow = (promise: Promise<boolean>) => {
    const seen: { value?: boolean; view?: string; url?: string } = {};
    void promise.then((value) => {
      seen.value = value;
      seen.view = text();
      seen.url = router.url;
    });
    return seen;
  };
  const go = (url: string) => follow(router.navigateByUrl(url));
  const open = async () => {
    gate.open();
    await settle();
    await settle();
  };
  return { router, settle, follow, go, open, text, destroy: () => destroy?.() };
}

/** How many microtasks passed before the answer. */
async function turns(promise: Promise<unknown>): Promise<number> {
  let done = false;
  let passed = 0;
  void promise.then(() => (done = true));
  while (!done && passed < 20) {
    passed++;
    await Promise.resolve();
  }
  return passed;
}

describe('nothing is waited for', () => {
  it.each<[string, string, boolean]>([
    ['a page', '/other', true],
    ['the address already shown', '/home', true],
    ['an address no route has', '/nope', false],
  ])('%s answers at once', async (_name, url, value) => {
    const app = await setup([]);
    const answer = app.router.navigateByUrl(url);
    expect(await turns(answer)).toBe(1);
    expect(await answer).toBe(value);
  });

  it('answers at once without an outlet', async () => {
    const app = await setup(page({ canActivate: accept }), { outlet: false });
    const answer = app.router.navigateByUrl('/p');
    expect(await turns(answer)).toBe(1);
    expect(await answer).toBe(true);
  });
});

describe('the answer waits for the page', () => {
  it.each<[string, object]>([
    ['canMatch', { canMatch: accept }],
    ['canActivate', { canActivate: accept }],
  ])('true once the page let in by %s is on screen', async (_name, step) => {
    const app = await setup(page(step));
    const answer = app.go('/p');
    await app.settle();
    expect(answer.value).toBeUndefined();
    await app.open();
    expect(answer).toEqual({ value: true, view: 'PAGE', url: '/p' });
  });

  it('true at the end of a redirection by a guard', async () => {
    const app = await setup(
      page({ canActivate: deny, handleExceptions: redirectOn }),
    );
    const answer = app.go('/p');
    await app.settle();
    expect(answer.value).toBeUndefined();
    await app.open();
    expect(answer).toEqual({ value: true, view: 'OTHER', url: '/other' });
  });

  it('true when the refusal renders its own component', async () => {
    const app = await setup(
      page({ canActivate: deny, handleExceptions: screenOn }),
    );
    const answer = app.go('/p');
    await app.open();
    expect(answer).toEqual({ value: true, view: 'SCREEN', url: '/p' });
  });

  it.each<[string, object]>([
    ['the guard answers false', { canMatch: refuse }],
    ['the guard answers false once let through', { canActivate: refuse }],
    ['nothing handles the exception', { canActivate: deny }],
  ])('false when %s', async (_name, step) => {
    const app = await setup(page(step));
    const answer = app.go('/p');
    await app.settle();
    expect(answer.value).toBeUndefined();
    await app.open();
    expect(answer.value).toBe(false);
  });

  it.each<[string, object[]]>([
    [
      "a redirectTo that answers ''",
      [
        {
          path: 'p',
          redirectTo: function* () {
            yield* wait();
            return '';
          },
        },
      ],
    ],
    [
      'a redirectTo that answers its own address',
      [{ path: 'p', redirectTo: () => '/p' }],
    ],
    [
      'a loadChildren that fails',
      [
        {
          path: 'p',
          loadChildren: async () => {
            await gate.promise;
            throw new Error('chunk missing');
          },
        },
      ],
    ],
    [
      'a loadComponent that fails',
      [
        {
          path: 'p',
          loadComponent: async () => {
            await gate.promise;
            throw new Error('chunk missing');
          },
        },
      ],
    ],
  ])('false for %s', async (_name, routes) => {
    const app = await setup(compile(...routes));
    const answer = app.go('/p');
    await app.open();
    expect(answer.value).toBe(false);
  });

  it('answers at once for a redirectTo written as a text', async () => {
    const app = await setup([{ path: 'p', redirectTo: '/other' }]);
    const answer = app.go('/p');
    await app.settle();
    expect(answer).toEqual({ value: true, view: 'OTHER', url: '/other' });
  });

  it('waits for a redirectTo function', async () => {
    const app = await setup(
      compile({
        path: 'p',
        redirectTo: function* () {
          yield* wait();
          return '/other';
        },
      }),
    );
    const answer = app.go('/p');
    await app.settle();
    expect(answer.value).toBeUndefined();
    await app.open();
    expect(answer).toEqual({ value: true, view: 'OTHER', url: '/other' });
  });

  it('waits inside a craftBatch', async () => {
    const app = await setup(page({ canActivate: accept }));
    let answer!: { value?: boolean };
    craftBatch(() => {
      answer = app.go('/p');
    });
    await app.settle();
    expect(answer.value).toBeUndefined();
    await app.open();
    expect(answer.value).toBe(true);
  });

  it('waits for the swap of a View Transition', async () => {
    const swaps: (() => void)[] = [];
    const app = await setup(page({}), {
      providers: [
        provideCraftViewTransitionsEnabled(true),
        provideCraftStartViewTransition((swap) => void swaps.push(swap)),
      ],
    });
    const answer = app.go('/p');
    await app.settle();
    expect(answer.value).toBeUndefined();
    swaps.splice(0).forEach((swap) => swap());
    await app.settle();
    expect(answer).toEqual({ value: true, view: 'PAGE', url: '/p' });
  });

  it.each<[string, object, boolean, string]>([
    ['lets in', accept, true, 'PARENT PAGE'],
    ['refuses', refuse, false, 'PARENT '],
  ])('waits for a nested guard that %s', async (_name, guard, value, view) => {
    const Parent = craftComponent('AwaitedParent', () =>
      div([p('PARENT '), CraftRouterOutlet({})]),
    );
    const children = compile({
      path: 'child',
      component: Page,
      canActivate: guard,
    });
    const app = await setup(
      compile({ path: 'n', component: Parent, children }),
    );
    const answer = app.go('/n/child');
    await app.settle();
    expect(answer.value).toBeUndefined();
    await app.open();
    expect(answer.value).toBe(value);
    expect(answer.view).toBe(view);
  });

  it('true for a page that navigateWhen leaves on arrival', async () => {
    const gone = signal(false);
    const app = await setup(
      page({
        navigateWhen: { Gone: () => (gone() ? { to: 'other' } : false) },
      }),
    );
    const answer = app.go('/p');
    gone.set(true);
    await app.settle();
    expect(answer.value).toBe(true);
    expect(app.router.url).toBe('/other');
  });
});

describe('a wait closed by something else', () => {
  it('false once another navigation replaces it', async () => {
    const app = await setup(page({ canActivate: accept }));
    const first = app.go('/p');
    await app.settle();
    const second = app.go('/other');
    await app.settle();
    expect(first.value).toBe(false);
    expect(second.value).toBe(true);
  });

  it('false once the browser goes back', async () => {
    const app = await setup(page({ canActivate: accept }));
    await app.router.navigateByUrl('/other');
    const answer = app.go('/p');
    await app.settle();
    window.history.back();
    await app.settle();
    await app.settle();
    expect(answer.value).toBe(false);
  });

  it('goes on when only the anchor changes', async () => {
    const app = await setup(page({ canActivate: accept }));
    const answer = app.go('/p');
    await app.settle();
    window.location.hash = 'section';
    await sleep(30);
    expect(answer.value).toBeUndefined();
    await app.open();
    expect(answer.value).toBe(true);
  });

  it('false once the application is destroyed', async () => {
    const app = await setup(page({ canActivate: accept }));
    const answer = app.go('/p');
    await app.settle();
    app.destroy();
    await sleep();
    expect(answer.value).toBe(false);
  });

  it('false once the outlet that waits for the page is removed', async () => {
    const shown = signal(true);
    const Root = craftComponent('AwaitedRemovable', () =>
      div(shown() ? [CraftRouterOutlet({})] : []),
    );
    const app = await setup(page({ canActivate: refuse }), { root: Root });
    const answer = app.go('/p');
    await app.settle();
    shown.set(false);
    await app.settle();
    expect(answer.value).toBe(false);
  });

  it('true when another outlet takes over during the wait', async () => {
    const first = signal(true);
    const Root = craftComponent('AwaitedReplaced', () =>
      div(
        first()
          ? [div([CraftRouterOutlet({})])]
          : [p('moved'), div([CraftRouterOutlet({})])],
      ),
    );
    const app = await setup(page({ canActivate: accept }), { root: Root });
    const answer = app.go('/p');
    await app.settle();
    first.set(false);
    await app.settle();
    await app.open();
    expect(app.text()).toContain('PAGE');
    expect(answer.value).toBe(true);
  });

  it('true to the navigation shown when a listener navigates at NavigationStart', async () => {
    const app = await setup(page({}));
    let inner: ReturnType<typeof app.go> | undefined;
    const listening = app.router.events?.subscribe((event) => {
      if (event.type === 'NavigationStart' && event.url === '/p') {
        inner ??= app.go('/other');
      }
    });
    const outer = app.go('/p');
    await app.settle();
    listening?.unsubscribe();
    expect(outer).toEqual({ value: true, view: 'PAGE', url: '/p' });
    expect(inner?.value).toBe(false);
  });

  it('keeps the first wait when a listener throws on a second call', async () => {
    const app = await setup(page({ canActivate: accept }));
    const answer = app.go('/p');
    await app.settle();
    const listening = app.router.events?.subscribe(() => {
      throw new Error('listener boom');
    });
    expect(() => app.router.navigateByUrl('/p')).toThrow('listener boom');
    listening?.unsubscribe();
    await app.open();
    expect(answer.value).toBe(true);
  });

  it('false at once when a blocker holds, then proceed() waits', async () => {
    const app = await setup(page({ canActivate: accept }));
    // The runtime is the router of the application, typed as its navigation.
    const router = app.router as unknown as Pick<CraftRouter, 'block'>;
    const blocker = router.block({ when: () => true });
    expect(await app.router.navigateByUrl('/p')).toBe(false);
    const answer = app.follow(blocker.proceed());
    await app.settle();
    expect(answer.value).toBeUndefined();
    await app.open();
    expect(answer.value).toBe(true);
  });

  it('false for the wait a live guard redirects away from', async () => {
    const allowed = signal(true);
    const app = await setup([
      ...compile({
        path: 'a',
        component: Page,
        canActivate: () => (allowed() ? true : denied()),
        handleExceptions: redirectOn,
      }),
      ...compile({
        path: 'r',
        redirectTo: function* () {
          yield* wait();
          return '/home';
        },
      }),
    ]);
    await app.router.navigateByUrl('/a');
    await app.settle();
    const answer = app.go('/r');
    await app.settle();
    allowed.set(false);
    await app.settle();
    await app.settle();
    expect(answer.value).toBe(false);
    expect(app.router.url).toBe('/other');
  });
});

describe('a page that throws while drawn', () => {
  let runnerListeners: NodeJS.UnhandledRejectionListener[] = [];
  const unhandled: unknown[] = [];
  const collect = (reason: unknown) => void unhandled.push(reason);
  // A page that throws after a wait has no caller left to get its error.
  beforeEach(() => {
    runnerListeners = process.listeners('unhandledRejection');
    process.removeAllListeners('unhandledRejection');
    process.on('unhandledRejection', collect);
  });
  afterEach(() => {
    process.off('unhandledRejection', collect);
    for (const listener of runnerListeners) {
      process.on('unhandledRejection', listener);
    }
    unhandled.length = 0;
  });

  it('false in front of the error component', async () => {
    const app = await setup(
      compile({ path: 'x', component: Boom, canActivate: accept }),
      { features: [withErrorComponent({ component: Screen } as never)] },
    );
    const answer = app.go('/x');
    await app.open();
    expect(answer.value).toBe(false);
    expect(unhandled).toHaveLength(1);
  });

  it('leaves no wait open behind a navigation that throws', async () => {
    const app = await setup(compile({ path: 'x', component: Boom }));
    let thrown: unknown;
    let answer: { value?: boolean } = {};
    try {
      answer = app.go('/x');
    } catch (error) {
      thrown = error;
    }
    await app.settle();
    if (!thrown) expect(answer.value).toBe(false);
    expect(await app.router.navigateByUrl('/other')).toBe(true);
  });
});

describe('navigations made on the way', () => {
  it('answers when the first step of a guard navigates elsewhere', async () => {
    const app = await setup(
      page({
        canActivate: function* () {
          const router = yield* CraftRouter();
          void router.navigateByUrl('/other');
          return true;
        },
      }),
    );
    const answer = app.go('/p');
    await app.settle();
    await app.settle();
    expect(answer.value).toBe(false);
    expect(app.text()).toBe('OTHER');
  });

  it('answers both sides of a navigation made while a page is drawn', async () => {
    let fire: () => void = () => undefined;
    const Self = craftComponent('AwaitedSelf', () => {
      fire();
      return p('SELF');
    });
    const app = await setup([
      ...compile({ path: 's', component: Self }),
      ...page({}),
    ]);
    let inner: { value?: boolean } = {};
    fire = () => {
      fire = () => undefined;
      inner = app.go('/p');
    };
    const outer = app.go('/s');
    await app.settle();
    expect(outer.value).toBe(false);
    expect(inner.value).toBe(true);
  });

  it('false to the second click, the first one has the outcome', async () => {
    const app = await setup(page({ canActivate: accept }));
    const first = app.go('/p');
    await app.settle();
    const second = app.go('/p');
    await app.settle();
    expect(second.value).toBe(false);
    expect(first.value).toBeUndefined();
    await app.open();
    expect(first.value).toBe(true);
  });

  it.each<[string, string]>([
    ['its own address', '/p'],
    ['its own address with another query', '/p?x=1'],
  ])('lets a guard await a navigation to %s', async (_name, target) => {
    const answers: boolean[] = [];
    const app = await setup([
      ...page({
        canActivate: function* () {
          const router = yield* CraftRouter();
          yield* craftUntilSettled(
            (function* () {
              return Promise.resolve();
            })(),
          );
          answers.push(
            yield* craftUntilSettled(
              (function* () {
                return router.navigateByUrl(target);
              })(),
            ),
          );
          return true;
        },
      }),
    ]);
    const answer = app.go('/p');
    await app.settle();
    await app.settle();
    expect(answer.value).toBeDefined();
    expect(answers).not.toHaveLength(0);
    expect(app.text()).toBe('PAGE');
  });
});
