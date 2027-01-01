// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  CraftRouter,
  craftRouteHead,
  craftRoutes,
  craftRouteTarget,
  craftUntilSettled,
  injectCraftGlobalError,
  provideCraftRouter,
  provideCraftViewTransitionsEnabled,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, div, p } from '../index';
import { runInCraftContext, signal } from './host-runtime';
import { renderCraftComponent } from './testing';

const sleep = () => new Promise((resolve) => setTimeout(resolve, 15));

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
  const name = `stale${count++}`;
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

const Other = craftComponent('StaleOther', () => p('OTHER'));
const Page = craftComponent('StalePage', () => p('PAGE'));
const Child = craftComponent('StaleChild', () => p('CHILD'));
const Parent = craftComponent('StaleParent', () =>
  div([p('PARENT '), CraftRouterOutlet({})]),
);
const Middle = craftComponent('StaleMiddle', () =>
  div([p('MIDDLE '), CraftRouterOutlet({})]),
);

const refusals = {
  'a guard answering false': (
    wait: () => Generator<unknown, void, unknown>,
  ) => ({
    canActivate: function* () {
      yield* wait();
      return false;
    },
  }),
  'a guard that redirects': (
    wait: () => Generator<unknown, void, unknown>,
  ) => ({
    canActivate: function* () {
      yield* wait();
      return craftException({ _tag: 'Denied' as const });
    },
    handleExceptions: {
      Denied: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/other');
      }),
    },
  }),
};

describe.each(Object.entries(refusals))(
  'a late refusal of %s in an outlet whose page is left',
  (_, refusal) => {
    it.each([1, 2])('changes nothing, %i outlet(s) down', async (depth) => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const child = gate();
      const next = gate();
      const leaf = compile({
        path: 'child',
        component: Child,
        ...refusal(child.wait),
      });
      const children =
        depth === 1
          ? leaf
          : compile({ path: 'm', component: Middle, children: leaf });
      window.history.replaceState(null, '', '/other');
      const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
        providers: [
          provideCraftRouter(
            compile(
              { path: 'other', component: Other },
              { path: 'n', component: Parent, children },
              {
                path: 'p',
                component: Page,
                canActivate: function* () {
                  yield* next.wait();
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
        for (let turn = 0; turn < 3; turn++) {
          await sleep();
          await rendered.flush();
        }
      };
      await settle();
      void router.navigateByUrl(depth === 1 ? '/n/child' : '/n/m/child');
      await settle();

      let answer: boolean | undefined;
      void router.navigateByUrl('/p').then((value) => (answer = value));
      await settle();
      child.open();
      await settle();

      expect([router.url, answer]).toEqual(['/p', undefined]);

      next.open();
      await settle();

      expect([router.url, answer, rendered.element.textContent]).toEqual([
        '/p',
        true,
        'PAGE',
      ]);
    });
  },
);

const Secret = craftComponent('StaleSecret', () => p('SECRET'));
const Login = craftComponent('StaleLogin', () => p('LOGIN'));

const liveOutcomes = ['redirect', 'stay', 'false', 'render', 'throw'] as const;

/** A child already on screen whose live guard refuses while `/p` is checked. */
async function refusedWhileLeaving(
  outcome: (typeof liveOutcomes)[number],
  {
    depth = 1,
    next = true,
    transitions = false,
  }: { depth?: number; next?: boolean; transitions?: boolean } = {},
) {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const allowed = signal(true);
  const departure = gate();
  const leaf = compile({
    path: 'child',
    component: Secret,
    errorComponent: { component: Failed },
    canActivate: function* () {
      if (allowed()) return true;
      if (outcome === 'throw') throw new Error('guard boom');
      return outcome === 'false'
        ? false
        : craftException({ _tag: 'Denied' as const });
    },
    ...(outcome === 'false' || outcome === 'throw'
      ? {}
      : {
          handleExceptions: {
            Denied: craftExceptionHandler(function* ({
              redirectUrl,
              renderComponent,
              stay,
            }) {
              return outcome === 'redirect'
                ? redirectUrl('/login')
                : outcome === 'render'
                  ? renderComponent({ component: Failed })
                  : stay();
            }),
          },
        }),
  });
  const children =
    depth === 1
      ? leaf
      : compile({ path: 'm', component: Middle, children: leaf });
  const swaps: (() => void)[] = [];
  window.history.replaceState(null, '', '/other');
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter(
        compile(
          { path: 'other', component: Other },
          { path: 'login', component: Login },
          { path: 'n', component: Parent, children },
          {
            path: 'p',
            component: Page,
            canActivate: function* () {
              yield* departure.wait();
              return next;
            },
          },
        ) as never,
      ),
      ...(transitions ? [provideCraftViewTransitionsEnabled(true)] : []),
    ] as never,
  });
  if (transitions) {
    // The swaps are held until the test runs them.
    Object.assign(document, {
      startViewTransition: (swap: () => void) => void swaps.push(swap),
    });
  }
  destroy = () => {
    Reflect.deleteProperty(document, 'startViewTransition');
    rendered.destroy();
  };
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = async () => {
    for (let turn = 0; turn < 4; turn++) {
      await sleep();
      swaps.splice(0).forEach((swap) => swap());
      await rendered.flush();
    }
  };
  await settle();
  void router.navigateByUrl(depth === 1 ? '/n/child' : '/n/m/child');
  await settle();
  expect(rendered.element.textContent).toContain('SECRET');

  let answer: boolean | undefined;
  void router.navigateByUrl('/p').then((value) => (answer = value));
  await settle();
  allowed.set(false);
  await settle();
  const during = {
    url: router.url,
    view: rendered.element.textContent,
    answer,
  };
  departure.open();
  await settle();
  return {
    during,
    after: {
      url: router.url,
      view: rendered.element.textContent,
      answer,
    },
  };
}

describe.each(liveOutcomes)(
  'a live refusal (%s) in an outlet whose page is being left',
  (outcome) => {
    it.each([
      ['one outlet down', {}],
      ['two outlets down', { depth: 2 }],
      ['with view transitions', { transitions: true }],
    ])('takes the child off the screen at once, %s', async (_, options) => {
      const app = await refusedWhileLeaving(outcome, options);

      // The refused page is off the screen, and no error screen replaces it.
      expect(app.during).toEqual({
        url: '/p',
        view: expect.stringMatching(/^PARENT (MIDDLE )?$/),
        answer: undefined,
      });
      expect(app.after).toEqual({ url: '/p', view: 'PAGE', answer: true });
    });

    it('still refuses the child when the departure is refused', async () => {
      const app = await refusedWhileLeaving(outcome, { next: false });

      expect(app.during.view).toBe('PARENT ');
      expect(app.after.view).not.toContain('SECRET');
      expect(app.after.answer).toBe(false);
      expect(app.after.url).toBe(
        outcome === 'redirect' ? '/login' : '/n/child',
      );
    });
  },
);

const Failed = craftComponent('StaleFailed', () => p('FAILED'));
const Waiting = craftComponent('StaleWaiting', () => p('WAITING'));

const lateAnswers = [
  'an acceptance',
  'a thrown error',
  'a rendered exception',
  'a load error',
  'a pending component',
] as const;

/** A child entered first, whose answer comes while `/p` is checked. */
async function answeringWhileLeaving(
  late: (typeof lateAnswers)[number],
  next: 'accepted' | 'refused' | 'blocked' | 'cancelled',
) {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const child = gate();
  const departure = gate();
  const route =
    late === 'a load error'
      ? {
          path: 'child',
          errorComponent: { component: Failed },
          loadComponent: async () => {
            await child.promise;
            throw new Error('chunk missing');
          },
        }
      : {
          path: 'child',
          component: Child,
          head: craftRouteHead(function* () {
            return { title: 'CHILD TITLE' };
          }),
          errorComponent: { component: Failed },
          ...(late === 'a pending component'
            ? {
                pendingComponent: craftRouteTarget(Waiting),
                stayMs: 0,
                blankMs: 120,
                pendingMinMs: 0,
              }
            : {}),
          canActivate: function* () {
            yield* child.wait();
            if (late === 'a thrown error') throw new Error('guard boom');
            return late === 'a rendered exception'
              ? craftException({ _tag: 'Denied' as const })
              : true;
          },
          ...(late === 'a rendered exception'
            ? {
                handleExceptions: {
                  Denied: craftExceptionHandler(function* ({
                    renderComponent,
                  }) {
                    return renderComponent({ component: Failed });
                  }),
                },
              }
            : {}),
        };
  window.history.replaceState(null, '', '/other');
  document.title = 'START';
  let block: CraftRouter['block'] | undefined;
  const Start = craftComponent(`StaleStart${count++}`, function* () {
    ({ block } = yield* CraftRouter());
    return p('OTHER');
  });
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter(
        compile(
          { path: 'other', component: Start },
          { path: 'n', component: Parent, children: compile(route) },
          {
            path: 'p',
            component: Page,
            canActivate: function* () {
              yield* departure.wait();
              return next !== 'refused';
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
    for (let turn = 0; turn < 3; turn++) {
      await sleep();
      await rendered.flush();
    }
  };
  const screen = () => ({
    url: router.url,
    view: rendered.element.textContent,
    title: document.title,
  });
  await settle();
  void router.navigateByUrl('/n/child');
  await settle();
  const before = screen();

  const blocker =
    next === 'blocked'
      ? block?.({ when: () => true, beforeUnload: false })
      : null;
  let answer: boolean | undefined;
  void router.navigateByUrl('/p').then((value) => (answer = value));
  await settle();
  // A pending component is due while its guard has not answered yet.
  if (late !== 'a pending component') child.open();
  else await new Promise((resolve) => setTimeout(resolve, 90));
  await settle();
  const during = { ...screen(), answer };
  const reported = runInCraftContext(
    rendered.injector,
    () => injectCraftGlobalError()()?.['_tag'],
  );
  child.open();
  await settle();
  if (next === 'cancelled') void router.navigateByUrl('/n/child');
  blocker?.reset();
  departure.open();
  await settle();
  return { before, during, reported, after: { ...screen(), answer } };
}

describe.each(lateAnswers)(
  '%s arriving in an outlet whose page is being left',
  (late) => {
    const shown = {
      'an acceptance': 'PARENT CHILD',
      'a thrown error': 'PARENT FAILED',
      'a rendered exception': 'PARENT FAILED',
      'a load error': 'PARENT FAILED',
      'a pending component': 'PARENT CHILD',
    }[late];

    it.each(['accepted', 'refused', 'cancelled'] as const)(
      'shows nothing new, the departure %s',
      async (next) => {
        const app = await answeringWhileLeaving(late, next);

        expect(app.during).toEqual({
          url: '/p',
          view: app.before.view,
          title: app.before.title,
          answer: undefined,
        });
        if (next === 'accepted') {
          expect([app.after.url, app.after.view, app.after.answer]).toEqual([
            '/p',
            'PAGE',
            true,
          ]);
        } else {
          // Back on the page left, complete.
          expect([app.after.url, app.after.view]).toEqual(['/n/child', shown]);
        }
      },
    );

    it('is shown when the departure is blocked', async () => {
      const app = await answeringWhileLeaving(late, 'blocked');

      expect([app.after.url, app.after.view]).toEqual(['/n/child', shown]);
    });
  },
);

it('drops the swap a View Transition runs after the page is left', async () => {
  const child = gate();
  const departure = gate();
  const swaps: (() => void)[] = [];
  window.history.replaceState(null, '', '/other');
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter(
        compile(
          { path: 'other', component: Other },
          {
            path: 'n',
            component: Parent,
            children: compile({
              path: 'child',
              component: Child,
              pendingComponent: craftRouteTarget(Waiting),
              stayMs: 0,
              blankMs: 20,
              pendingMinMs: 0,
              canActivate: function* () {
                yield* child.wait();
                return true;
              },
            }),
          },
          {
            path: 'p',
            component: Page,
            canActivate: function* () {
              yield* departure.wait();
              return true;
            },
          },
        ) as never,
      ),
      provideCraftViewTransitionsEnabled(true),
    ] as never,
  });
  // The swaps are held until the test runs them.
  Object.assign(document, {
    startViewTransition: (swap: () => void) => void swaps.push(swap),
  });
  destroy = () => {
    Reflect.deleteProperty(document, 'startViewTransition');
    rendered.destroy();
  };
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await sleep();
      await rendered.flush();
    }
  };
  const swap = async () => {
    swaps.splice(0).forEach((run) => run());
    await settle();
  };
  await settle();
  void router.navigateByUrl('/n/child');
  await settle();
  await swap();
  await swap();
  expect(rendered.element.textContent).toBe('PARENT WAITING');
  child.open();
  await settle();
  expect(swaps).toHaveLength(1);

  void router.navigateByUrl('/p');
  await settle();
  await swap();

  expect(rendered.element.textContent).toBe('PARENT WAITING');
  departure.open();
  await settle();
  await swap();
  expect(rendered.element.textContent).toBe('PAGE');
});

it('still reports the load error of a child whose page is being left', async () => {
  const app = await answeringWhileLeaving('a load error', 'accepted');

  expect(app.reported).toBeDefined();
});

const deadEnds = [
  'children that cannot be loaded',
  'a redirection to children that cannot be loaded',
  'a redirectTo that answers nothing',
  'children that cannot be loaded, between two pages of a nested outlet',
] as const;

const answersBefore = [
  'an acceptance',
  'a thrown error',
  'a rendered exception',
  'a load error',
  'an acceptance after its pending component',
] as const;

describe.each(deadEnds)(
  'a departure abandoned for %s, the page left still on screen',
  (deadEnd) => {
    it.each(answersBefore)(
      'shows what its child outlet answered meanwhile: %s',
      async (late) => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const child = gate();
        const departure = gate();
        const redirects = deadEnd.startsWith('a redirection');
        const nested = deadEnd.endsWith('a nested outlet');
        const base = nested ? '/s' : '';
        const frame = nested ? 'MIDDLE ' : '';
        const slow = late === 'an acceptance after its pending component';
        const route =
          late === 'a load error'
            ? {
                path: 'child',
                errorComponent: { component: Failed },
                loadComponent: async () => {
                  await child.promise;
                  throw new Error('no chunk');
                },
              }
            : {
                path: 'child',
                component: Child,
                errorComponent: { component: Failed },
                ...(slow
                  ? {
                      pendingComponent: craftRouteTarget(Waiting),
                      blankMs: 0,
                      stayMs: 0,
                      pendingMinMs: 0,
                    }
                  : {}),
                canActivate: function* () {
                  yield* child.wait();
                  if (late === 'a thrown error') throw new Error('boom');
                  return late === 'a rendered exception'
                    ? craftException({ _tag: 'Denied' as const })
                    : true;
                },
                ...(late === 'a rendered exception'
                  ? {
                      handleExceptions: {
                        Denied: craftExceptionHandler(function* ({
                          renderComponent,
                        }) {
                          return renderComponent({ component: Failed });
                        }),
                      },
                    }
                  : {}),
              };
        window.history.replaceState(null, '', '/other');
        const pages = [
          {
            path: 'n',
            component: Parent,
            children: compile(route),
          },
          {
            path: 'p',
            component: Page,
            canActivate: function* () {
              yield* departure.wait();
              return redirects
                ? craftException({ _tag: 'Away' as const })
                : true;
            },
            handleExceptions: {
              Away: craftExceptionHandler(function* ({ redirectUrl }) {
                return redirectUrl('/broken/child');
              }),
            },
          },
          {
            path: 'broken',
            loadChildren: () => Promise.reject(new Error('no chunk')),
          },
          { path: 'gone', redirectTo: () => null },
        ];
        const rendered = await renderCraftComponent(
          CraftRouterOutlet as never,
          {
            providers: [
              provideCraftRouter(
                compile(
                  { path: 'other', component: Other },
                  ...(nested
                    ? [
                        {
                          path: 's',
                          component: Middle,
                          children: compile(...pages),
                        },
                      ]
                    : pages),
                ) as never,
              ),
            ] as never,
          },
        );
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
        void router.navigateByUrl(`${base}/n/child`);
        await settle();
        void router.navigateByUrl(`${base}/p`);
        await settle();
        child.open();
        await settle();
        // Not while the departure is still under way.
        expect(rendered.element.textContent).toBe(
          `${frame}PARENT ${slow ? 'WAITING' : ''}`,
        );

        if (redirects) departure.open();
        else {
          void router.navigateByUrl(
            deadEnd.startsWith('children') ? `${base}/broken/child` : '/gone',
          );
        }
        await settle();

        expect(rendered.element.textContent).toBe(
          `${frame}PARENT ${
            late === 'an acceptance' || slow ? 'CHILD' : 'FAILED'
          }`,
        );
      },
    );
  },
);
