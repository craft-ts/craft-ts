// @vitest-environment jsdom
// A page its live guard refuses does not stay on screen, whatever comes next.
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  craftUntilSettled,
  provideCraftRouter,
  provideCraftViewTransitionsEnabled,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent, CraftRouterOutlet, p } from '../index';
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
  transitions = false,
}: {
  target: '/login' | '/held' | '/nowhere';
  /** The handler renders a screen loaded on demand instead of redirecting. */
  screen?: 'loads' | 'fails';
  /** The handler answers `stay()`. */
  stays?: boolean;
  transitions?: boolean;
}) {
  const allowed = signal(true);
  /** The runs of the guard of `/n` whose scope has not ended. */
  let live = 0;
  let liveAtHandler: number | undefined;
  const held = gate();
  // `/back` lets its first visit through, and makes the next one wait.
  const back = gate();
  let visits = 0;
  let open!: () => void;
  const screenAsked = new Promise<void>((resolve) => (open = resolve));
  const page = (text: string) =>
    craftComponent(`Leaves${text}${count++}`, () => p(text));
  const ErrorScreen = page('ERROR');
  const name = `leaves${count++}`;
  const routes = craftRoutes(name, [
    { path: 'start', component: page('START') },
    { path: 'login', component: page('LOGIN') },
    { path: 'x', component: page('PLAIN') },
    // A redirection that reaches no address: the navigation leads nowhere.
    { path: 'gone', redirectTo: () => '' },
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
    {
      path: 'n',
      component: page('SECRET'),
      canActivate: function* () {
        live++;
        inject(DestroyRef).onDestroy(() => live--);
        return allowed() ? true : craftException({ _tag: 'Denied' as const });
      },
      handleExceptions: {
        Denied: craftExceptionHandler(function* ({
          redirectUrl,
          renderComponent,
          stay,
        }) {
          liveAtHandler = live;
          if (stays) return stay();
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
    },
  ]);
  const swaps: (() => void)[] = [];
  window.history.replaceState(null, '', '/start');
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
  await go('/n');
  const view = () => rendered.element.textContent ?? '';
  expect(view()).toBe('SECRET');
  const openScreen = async () => {
    open();
    await settle();
  };
  return {
    allowed,
    held,
    openScreen,
    router,
    settle,
    go,
    view,
    live: () => live,
    liveAtHandler: () => liveAtHandler,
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
});
