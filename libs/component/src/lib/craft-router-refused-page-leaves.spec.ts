// @vitest-environment jsdom
// A page its live guard refuses does not stay on screen, whatever comes next.
import {
  CraftRouter,
  craftException,
  craftExceptionHandler,
  craftRoutes,
  craftUntilSettled,
  provideCraftRouter,
  provideCraftViewTransitionsEnabled,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, div, p } from '../index';
import { DestroyRef, inject, runInCraftContext, signal } from './host-runtime';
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
  return { open: () => open(), wait };
}

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  destroy = undefined;
  Reflect.deleteProperty(document, 'startViewTransition');
  vi.restoreAllMocks();
});

let count = 0;

async function mount({
  target,
  screen,
  stays = false,
  closes = false,
  transitions = false,
  nested = false,
  server = false,
  direct = false,
}: {
  target: '/login' | '/held' | '/nowhere' | '/hop';
  /** The handler renders a screen loaded on demand instead of redirecting. */
  screen?: 'loads' | 'fails' | 'ready';
  /** The handler answers `stay()`. */
  stays?: boolean;
  /** The guard answers `false`: no handler runs. */
  closes?: boolean;
  transitions?: boolean;
  /** `/n` is the child `/s/n` of a layout. */
  nested?: boolean;
  /** The guard of `/n`, once it has let a first visit through, waits then refuses. */
  server?: boolean;
  /** The address of `/n` is the one the application is opened at. */
  direct?: boolean;
}) {
  const allowed = signal(true);
  /** The runs of the guard of `/n` whose scope has not ended. */
  let live = 0;
  let liveAtHandler: number | undefined;
  let runs = 0;
  const held = gate();
  // Makes the next activation of `/n` wait before showing its page.
  const again = gate();
  let slowAgain = false;
  // The children of `/lazy` load, or fail to, when the test says so.
  let arrive!: () => void;
  let failToArrive!: () => void;
  const children = new Promise<void>((resolve, reject) => {
    arrive = resolve;
    failToArrive = () => reject(new Error('no children'));
  });
  children.catch(() => undefined);
  // `/back` lets its first visit through, and makes the next one wait.
  const back = gate();
  let visits = 0;
  let open!: () => void;
  const screenAsked = new Promise<void>((resolve) => (open = resolve));
  const page = (text: string) =>
    craftComponent(`Leaves${text}${count++}`, () => p(text));
  const ErrorScreen = page('ERROR');
  let block: CraftRouter['block'] | undefined;
  // Makes the next drawing of `/start` throw.
  let breaks = false;
  const Start = craftComponent(`LeavesStart${count++}`, function* () {
    ({ block } = yield* CraftRouter());
    if (breaks) {
      breaks = false;
      throw new Error('broken arrival');
    }
    return p('START');
  });
  const name = `leaves${count++}`;
  const secret = {
    path: 'n',
    component: page('SECRET'),
    canActivate: function* () {
      live++;
      const run = ++runs;
      inject(DestroyRef).onDestroy(() => live--);
      if (allowed()) {
        if (slowAgain) yield* again.wait();
        if (!server || run === 1) return true;
        yield* craftUntilSettled(
          (function* () {
            return sleep();
          })(),
        );
      }
      return closes ? false : craftException({ _tag: 'Denied' as const });
    },
    handleExceptions: {
      Denied: craftExceptionHandler(function* ({
        redirectUrl,
        renderComponent,
        stay,
      }) {
        liveAtHandler = live;
        if (stays) return stay();
        if (screen === 'ready') {
          return renderComponent({ component: ErrorScreen });
        }
        if (screen) {
          return renderComponent({
            loadComponent: () =>
              screenAsked.then(() =>
                screen === 'loads'
                  ? ErrorScreen
                  : Promise.reject(new Error('no screen')),
              ),
          });
        }
        return redirectUrl(target);
      }),
    },
  };
  // The same page under a layout, at `/s/n`.
  const layout = {
    path: 's',
    component: craftComponent(`LeavesLayout${count++}`, () =>
      div([p('A '), CraftRouterOutlet({})]),
    ),
    children: (
      craftRoutes(`${name}layout`, [secret]) as unknown as Record<
        string,
        { toRoutes(): never[] }
      >
    )[`${name}layoutRoutes`]!.toRoutes(),
  };
  const routes = craftRoutes(name, [
    { path: 'start', component: Start },
    { path: 'login', component: page('LOGIN') },
    { path: 'x', component: page('PLAIN') },
    {
      path: 'lazy',
      loadChildren: () =>
        children.then(
          () =>
            (
              craftRoutes(`${name}lazy`, [
                { path: 'child', component: page('LAZY') },
              ]) as unknown as Record<string, never>
            )[`${name}lazyRoutes`]!,
        ),
    },
    // A redirection that reaches no address: the navigation leads nowhere.
    { path: 'gone', redirectTo: () => '' },
    {
      // Its guard sends to a dead end itself, instead of answering with it.
      path: 'hop',
      component: page('HOP'),
      canActivate: function* () {
        void router.navigateByUrl('/gone');
        return false;
      },
    },
    {
      path: 'back',
      component: page('BACK'),
      canActivate: function* () {
        if (visits++) yield* back.wait();
        return true;
      },
    },
    {
      path: 'held',
      component: page('HELD'),
      canActivate: function* () {
        yield* held.wait();
        return true;
      },
    },
    secret,
    layout,
  ]);
  const swaps: (() => void)[] = [];
  const opened = nested ? '/s/n' : '/n';
  window.history.replaceState(null, '', direct ? opened : '/start');
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: [
      provideCraftRouter(
        (routes as unknown as Record<string, { toRoutes(): never[] }>)[
          `${name}Routes`
        ]!.toRoutes(),
      ),
      ...(transitions ? [provideCraftViewTransitionsEnabled(true)] : []),
    ] as never,
  });
  if (transitions) {
    Object.assign(document, {
      startViewTransition: (swap: () => void) => void swaps.push(swap),
    });
  }
  destroy = () => rendered.destroy();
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
  const go = async (url: string) => {
    void router.navigateByUrl(url);
    await settle();
  };
  await settle();
  if (!direct) await go(opened);
  const view = () => rendered.element.textContent ?? '';
  expect(view()).toBe(nested ? 'A SECRET' : 'SECRET');
  const openScreen = async () => {
    open();
    await settle();
  };
  return {
    allowed,
    held,
    back,
    again,
    slowAgain: () => (slowAgain = true),
    arrive: async () => {
      arrive();
      await settle();
    },
    failToArrive: async () => {
      failToArrive();
      await settle();
    },
    openScreen,
    router,
    settle,
    go,
    view,
    live: () => live,
    liveAtHandler: () => liveAtHandler,
    runs: () => runs,
    breakStart: () => (breaks = true),
    block: (...args: Parameters<CraftRouter['block']>) => {
      if (!block) throw new Error('The start page was never shown.');
      return block(...args);
    },
  };
}

describe('a page refused leaves the screen', () => {
  it.each([false, true])(
    'while the page its refusal redirects to is waited for (view transitions: %s)',
    async (transitions) => {
      const app = await mount({ target: '/held', transitions });
      await app.go('/gone');

      app.allowed.set(false);
      await app.settle();

      expect(app.router.url).toBe('/held');
      expect(app.view()).not.toContain('SECRET');
      app.held.open();
      await app.settle();
      expect(app.view()).toBe('HELD');
    },
  );

  it.each([false, true])(
    'when left while its handler answers, then back to a dead end (view transitions: %s)',
    async (transitions) => {
      const app = await mount({ target: '/login', transitions });
      await app.go('/gone');

      app.allowed.set(false);
      void app.router.navigateByUrl('/x');
      window.history.back();
      await app.settle();

      expect(app.view()).not.toContain('SECRET');
    },
  );

  it.each([false, true])(
    'and comes back once allowed, after a navigation made while the redirection waited (view transitions: %s)',
    async (transitions) => {
      const app = await mount({ target: '/held', transitions });

      app.allowed.set(false);
      await app.settle();
      await app.go('/x');
      app.allowed.set(true);
      await app.go('/n');
      expect(app.view()).toBe('SECRET');
      app.allowed.set(false);
      await app.settle();
      app.allowed.set(true);
      await app.settle();
      await app.go('/gone');

      expect(app.view()).toBe('SECRET');
    },
  );

  it.each([false, true])(
    'and goes back to the previous page when refused again once allowed, then led nowhere (view transitions: %s)',
    async (transitions) => {
      const app = await mount({ target: '/held', transitions });

      app.allowed.set(false);
      await app.settle();
      app.allowed.set(true);
      await app.settle();
      app.allowed.set(false);
      await app.settle();
      await app.go('/gone');

      expect(app.router.url).toBe('/start');
      expect(app.view()).toBe('START');
    },
  );

  it('leaves before stay() goes back to a page that is waited for', async () => {
    const app = await mount({ target: '/login', stays: true });
    app.allowed.set(true);
    await app.go('/back');
    await app.go('/n');

    app.allowed.set(false);
    await app.settle();

    expect(app.router.url).toBe('/back');
    expect(app.view()).not.toContain('SECRET');
  });

  it('is not gone back to while still refused', async () => {
    const app = await mount({ target: '/held' });
    app.allowed.set(false);
    await app.settle();

    await app.go('/gone');

    expect(app.router.url).toBe('/gone');
  });

  it('keeps its scope for the handler when left before it runs', async () => {
    const app = await mount({ target: '/login' });
    await app.go('/back');
    await app.go('/n');

    app.allowed.set(false);
    void app.router.navigateByUrl('/back');
    expect(app.liveAtHandler()).toBeUndefined();
    await app.settle();

    expect(app.view()).not.toContain('SECRET');
    expect(app.liveAtHandler()).toBeGreaterThan(0);
  });

  it('ends the page refused when its redirection shows nothing', async () => {
    const app = await mount({ target: '/nowhere' });

    app.allowed.set(false);
    await app.settle();

    expect(app.view()).toBe('');
    expect(app.live()).toBe(0);
  });

  it('comes back once allowed again, even after being refused twice', async () => {
    const app = await mount({ target: '/held' });

    for (const allowed of [false, true, false, true]) {
      app.allowed.set(allowed);
      await app.settle();
    }
    await app.go('/gone');

    expect(app.view()).toBe('SECRET');
  });

  describe.each([false, true])(
    'for an error screen loaded on demand (view transitions: %s)',
    (transitions) => {
      const refused = async (screen: 'loads' | 'fails') => {
        const app = await mount({ target: '/login', screen, transitions });
        // Refused, the screen not there yet.
        app.allowed.set(false);
        await app.settle();
        expect(app.view()).not.toContain('SECRET');
        return app;
      };

      it('comes back when allowed before the screen fails to load', async () => {
        const app = await refused('fails');

        app.allowed.set(true);
        await app.settle();
        await app.openScreen();

        expect(app.view()).toBe('SECRET');
      });

      it('comes back when allowed after the screen failed to load', async () => {
        const app = await refused('fails');
        await app.openScreen();
        expect(app.view()).not.toContain('SECRET');

        app.allowed.set(true);
        await app.settle();

        expect(app.view()).toBe('SECRET');
      });

      it('comes back when allowed, then led nowhere before the screen', async () => {
        const app = await refused('loads');

        app.allowed.set(true);
        await app.settle();
        await app.go('/gone');
        await app.openScreen();

        expect(app.view()).toBe('SECRET');
      });

      it.each(['loads', 'fails'] as const)(
        'stays off when still refused, led nowhere (screen %s)',
        async (screen) => {
          const app = await refused(screen);

          await app.go('/gone');
          await app.openScreen();

          expect(app.view()).not.toContain('SECRET');
          if (screen === 'loads') expect(app.view()).toBe('ERROR');
        },
      );
    },
  );

  const answers = {
    false: { target: '/login', closes: true },
    'stay()': { target: '/login', stays: true },
    'a redirection': { target: '/held' },
    'an error screen': { target: '/login', screen: 'fails' },
  } as const;

  // The answer of the refusal is still awaited when the visitor navigates:
  // the page before for `false` and `stay()`, the target of the redirection,
  // or the error screen.
  const refusedThenAsked = async (answer: keyof typeof answers) => {
    const app = await mount(answers[answer]);
    app.allowed.set(true);
    await app.go('/back');
    await app.go('/n');
    app.allowed.set(false);
    await app.settle();
    expect(app.view()).toBe('');
    return app;
  };

  describe.each(Object.keys(answers) as (keyof typeof answers)[])(
    'refused with %s, the visitor asking for another page',
    (answer) => {
      it.each(['before', 'during', 'after'] as const)(
        'goes there when allowed %s the navigation, which succeeds',
        async (when) => {
          const app = await refusedThenAsked(answer);
          if (when === 'before') app.allowed.set(true);
          let answered: boolean | undefined;
          void app.router
            .navigateByUrl('/lazy/child')
            .then((value) => (answered = value));
          await app.settle();
          if (when === 'during') app.allowed.set(true);
          await app.settle();
          await app.arrive();
          if (when === 'after') app.allowed.set(true);
          await app.openScreen();

          expect(app.router.url).toBe('/lazy/child');
          expect(app.view()).toBe('LAZY');
          expect(answered).toBe(true);
        },
      );

      it.each(['before', 'during', 'after'] as const)(
        'waits for it when allowed %s the answer of the refusal',
        async (when) => {
          const app = await refusedThenAsked(answer);
          if (when === 'before') app.allowed.set(true);
          await app.go('/lazy/child');
          if (when === 'during') app.allowed.set(true);
          await app.settle();
          await app.openScreen();
          app.held.open();
          app.back.open();
          await app.settle();
          if (when === 'after') app.allowed.set(true);
          await app.settle();

          expect(app.router.url).toBe('/lazy/child');
          expect(app.view()).not.toContain('SECRET');
        },
      );

      it.each(['before', 'during', 'after'] as const)(
        'comes back when allowed %s the navigation, which leads nowhere',
        async (when) => {
          const app = await refusedThenAsked(answer);
          if (when === 'before') app.allowed.set(true);
          await app.go('/lazy/child');
          if (when === 'during') app.allowed.set(true);
          await app.settle();
          await app.failToArrive();
          if (when === 'after') app.allowed.set(true);
          await app.openScreen();

          expect(app.router.url).toBe('/n');
          expect(app.view()).toBe('SECRET');
        },
      );
    },
  );

  describe.each([false, true])(
    'for a screen that fails while the visitor is on the way (view transitions: %s)',
    (transitions) => {
      // A page whose guard waits, and one whose routes are still loading.
      describe.each([
        ['/held', 'HELD'],
        ['/lazy/child', 'LAZY'],
      ])('to %s', (destination, text) => {
        it.each(['screen first', 'guard first'] as const)(
          'leaves the visitor where they go (%s)',
          async (order) => {
            const app = await mount({
              target: '/login',
              screen: 'fails',
              transitions,
            });
            app.allowed.set(false);
            await app.settle();
            let answered: boolean | undefined;
            void app.router
              .navigateByUrl(destination)
              .then((value) => (answered = value));
            await app.settle();
            if (order === 'screen first') await app.openScreen();
            app.allowed.set(true);
            await app.settle();
            if (order === 'guard first') await app.openScreen();
            app.held.open();
            await app.arrive();

            expect(app.router.url).toBe(destination);
            expect(app.view()).toBe(text);
            expect(answered).toBe(true);
          },
        );
      });
    },
  );

  describe.each([false, true])(
    'refused, the page before still awaited (view transitions: %s)',
    (transitions) => {
      it.each(['false', 'stay()'] as const)(
        'comes back after %s when allowed and then led nowhere',
        async (answer) => {
          const app = await mount({ ...answers[answer], transitions });
          app.allowed.set(true);
          await app.go('/back');
          await app.go('/n');

          app.allowed.set(false);
          await app.settle();
          app.allowed.set(true);
          await app.settle();
          await app.go('/gone');
          app.back.open();
          await app.settle();

          expect(app.router.url).toBe('/n');
          expect(app.view()).toBe('SECRET');
        },
      );

      it.each(['false', 'stay()'] as const)(
        'comes back after %s when a dead end is asked before the page is there',
        async (answer) => {
          const app = await mount({ ...answers[answer], transitions });
          app.allowed.set(true);
          await app.go('/x');
          await app.go('/n');

          app.allowed.set(false);
          app.allowed.set(true);
          void app.router.navigateByUrl('/gone');
          await app.settle();

          expect(app.view()).not.toBe('');
        },
      );

      it.each(['false', 'stay()', 'a redirection'] as const)(
        'comes back after %s when a dead end is asked while its return waits',
        async (answer) => {
          const app = await mount({ ...answers[answer], transitions });
          app.allowed.set(true);
          await app.go('/back');
          await app.go('/n');

          app.allowed.set(false);
          await app.settle();
          app.allowed.set(true);
          app.slowAgain();
          await app.settle();
          expect(app.view()).toBe('');
          await app.go('/gone');
          app.again.open();
          app.back.open();
          app.held.open();
          await app.settle();

          expect(app.view()).toBe('SECRET');
        },
      );

      it.runIf(transitions).each([false, true])(
        'comes back when a dead end is asked while its return awaits a swap (under a layout: %s)',
        async (nested) => {
          const app = await mount({
            target: '/login',
            screen: 'ready',
            transitions,
            nested,
          });

          app.allowed.set(false);
          await sleep();
          app.allowed.set(true);
          await sleep();
          void app.router.navigateByUrl('/gone');
          await app.settle();

          expect(app.view()).toBe(nested ? 'A SECRET' : 'SECRET');
        },
      );

      it.each(['false', 'stay()'] as const)(
        'stays off after %s, still refused, led nowhere',
        async (answer) => {
          const app = await mount({ ...answers[answer], transitions });
          app.allowed.set(true);
          await app.go('/back');
          await app.go('/n');

          app.allowed.set(false);
          await app.settle();
          await app.go('/gone');
          app.back.open();
          await app.settle();

          expect(app.view()).not.toContain('SECRET');
        },
      );
    },
  );

  describe.each([
    ['top', false, false],
    ['top', false, true],
    ['under a layout', true, false],
    ['under a layout', true, true],
  ] as const)(
    'asked for again once (%s, nested: %s, view transitions: %s)',
    (_, nested, transitions) => {
      // The visit and its live guard, the refusal, the live guard once allowed
      // again, and the one return.
      const RUNS = 5;

      it('stops there when its own guard refuses the return', async () => {
        const app = await mount({
          target: '/login',
          screen: 'fails',
          server: true,
          nested,
          transitions,
        });
        app.allowed.set(false);
        await app.settle();
        await app.openScreen();
        app.allowed.set(true);
        await app.settle();
        await app.settle();

        expect(app.runs()).toBe(RUNS);

        await app.go('/gone');
        await app.settle();

        expect(app.runs()).toBe(RUNS);
        expect(app.view()).not.toContain('SECRET');
      });

      it('stops there when the redirection of its refusal navigates on', async () => {
        const app = await mount({
          target: '/hop',
          server: true,
          nested,
          transitions,
        });
        app.allowed.set(false);
        await app.settle();
        app.allowed.set(true);
        await app.settle();
        await app.settle();

        expect(app.runs()).toBe(RUNS);
        expect(app.view()).not.toContain('SECRET');
      });

      it('is not asked for again once dropped on the way', async () => {
        const app = await mount({
          target: '/login',
          screen: 'fails',
          server: true,
          nested,
          transitions,
        });
        app.allowed.set(false);
        await app.settle();
        await app.openScreen();
        app.allowed.set(true);
        // Its guard has not refused it yet when the visitor leaves.
        await new Promise((resolve) => setTimeout(resolve, 1));
        await app.go('/held');
        const runs = app.runs();

        await app.go('/gone');
        app.held.open();
        await app.settle();

        expect(app.runs()).toBe(runs);
        expect(app.view()).not.toContain('SECRET');
      });
    },
  );

  it.each([false, true])(
    'waits for its error screen before coming back (under a layout: %s)',
    async (nested) => {
      const app = await mount({ target: '/login', screen: 'loads', nested });
      app.allowed.set(false);
      await app.settle();

      app.allowed.set(true);
      await app.settle();
      expect(app.view()).not.toContain('SECRET');

      await app.openScreen();
      expect(app.view()).toBe(nested ? 'A ERROR' : 'ERROR');
    },
  );

  it.each([false, true])(
    'waits for it too on the page opened directly (under a layout: %s)',
    async (nested) => {
      const app = await mount({
        target: '/login',
        screen: 'loads',
        nested,
        direct: true,
      });
      app.allowed.set(false);
      await app.settle();

      app.allowed.set(true);
      await app.settle();
      expect(app.view()).not.toContain('SECRET');

      await app.openScreen();
      expect(app.view()).toBe(nested ? 'A ERROR' : 'ERROR');
    },
  );

  describe.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    'while a blocker holds a navigation (under a layout: %s, view transitions: %s)',
    (nested, transitions) => {
      const held = async () => {
        const app = await mount({
          target: '/login',
          screen: 'fails',
          nested,
          transitions,
        });
        app.allowed.set(false);
        await app.settle();
        await app.openScreen();
        const blocker = app.block({ when: ({ url }) => url === '/x' });
        await app.go('/x');
        app.allowed.set(true);
        await app.settle();

        expect(app.view()).toBe(nested ? 'A SECRET' : 'SECRET');
        expect(blocker.status()).toBe('blocked');
        return { app, blocker };
      };

      it('comes back, and the navigation held still goes on', async () => {
        const { app, blocker } = await held();

        let left: boolean | undefined;
        void blocker.proceed().then((value) => (left = value));
        await app.settle();

        expect(left).toBe(true);
        expect(app.router.url).toBe('/x');
        expect(app.view()).toBe('PLAIN');
      });

      it('makes a held Back again once, without a new entry', async () => {
        const app = await mount({
          target: '/login',
          screen: 'fails',
          nested,
          transitions,
        });
        const blocker = app.block({ when: ({ url }) => url === '/start' });
        const entries = window.history.length;
        const moves = vi.spyOn(window.history, 'go');
        window.history.back();
        await app.settle();
        app.allowed.set(false);
        await app.settle();
        await app.openScreen();
        app.allowed.set(true);
        await app.settle();
        expect(app.view()).toBe(nested ? 'A SECRET' : 'SECRET');
        expect(blocker.status()).toBe('blocked');
        moves.mockClear();

        let left: boolean | undefined;
        void blocker.proceed().then((value) => (left = value));
        await app.settle();

        expect(left).toBe(true);
        expect(moves.mock.calls).toEqual([[-1]]);
        expect(window.history.length).toBe(entries);
        expect(window.location.pathname).toBe('/start');
        expect(app.router.url).toBe('/start');
        expect(app.view()).toBe('START');
      });

      it('goes where proceed() leads when allowed while the Back is made again', async () => {
        const app = await mount({
          target: '/login',
          screen: 'fails',
          nested,
          transitions,
        });
        const blocker = app.block({ when: ({ url }) => url === '/start' });
        const entries = window.history.length;
        window.history.back();
        await app.settle();
        app.allowed.set(false);
        await app.settle();
        await app.openScreen();
        expect(blocker.status()).toBe('blocked');

        let left: boolean | undefined;
        void blocker.proceed().then((value) => (left = value));
        app.allowed.set(true);
        await app.settle();

        expect({
          left,
          history: window.location.pathname,
          url: app.router.url,
          view: app.view(),
          entries: window.history.length,
        }).toEqual({
          left: true,
          history: '/start',
          url: '/start',
          view: 'START',
          entries,
        });
      });

      // A view transition draws the page later: its error is not `proceed()`'s.
      it.each(
        transitions
          ? (['a listener'] as const)
          : (['a listener', 'the page'] as const),
      )(
        'still comes back once %s has thrown on a Back made again',
        async (thrower) => {
          const app = await mount({
            target: '/login',
            screen: 'fails',
            nested,
            transitions,
          });
          const blocker = app.block({ when: ({ url }) => url === '/start' });
          window.history.back();
          await app.settle();
          if (thrower === 'the page') app.breakStart();
          else {
            const stop = app.router.events!.subscribe(() => {
              stop.unsubscribe();
              throw new Error('broken arrival');
            });
          }
          void blocker.proceed().catch(() => undefined);
          await app.settle();
          blocker.dispose();
          await app.go(nested ? '/s/n' : '/n');
          app.allowed.set(false);
          await app.settle();
          await app.openScreen();

          app.allowed.set(true);
          await app.settle();

          expect(app.view()).toBe(nested ? 'A SECRET' : 'SECRET');
        },
      );

      it.each(['leads nowhere', 'is missed', 'is overtaken'] as const)(
        'still comes back when the Back made again %s',
        async (outcome) => {
          const app = await mount({
            target: '/login',
            screen: 'fails',
            nested,
            transitions,
          });
          const secret = nested ? '/s/n' : '/n';
          // `/gone` leads nowhere.
          const behind = outcome === 'is overtaken' ? '/start' : '/gone';
          if (behind === '/gone') {
            await app.go('/gone');
            await app.go(secret);
          }
          const blocker = app.block({ when: ({ url }) => url === behind });
          window.history.back();
          await app.settle();
          app.allowed.set(false);
          await app.settle();
          await app.openScreen();
          expect(blocker.status()).toBe('blocked');
          // The browser does not move.
          const stuck =
            outcome === 'is missed'
              ? vi
                  .spyOn(window.history, 'go')
                  .mockImplementation(() => undefined)
              : undefined;

          void blocker.proceed();
          app.allowed.set(true);
          if (outcome === 'is overtaken') {
            await Promise.resolve();
            await app.router.navigateByUrl('/gone');
          }
          if (stuck) {
            await new Promise((resolve) => setTimeout(resolve, 1100));
          }
          await app.settle();

          expect(app.view()).toBe(nested ? 'A SECRET' : 'SECRET');
        },
      );

      it('stays there once the navigation held is dropped', async () => {
        const { app, blocker } = await held();

        blocker.reset();
        await app.settle();

        expect(app.router.url).toBe(nested ? '/s/n' : '/n');
        expect(app.view()).toBe(nested ? 'A SECRET' : 'SECRET');
      });
    },
  );
});
