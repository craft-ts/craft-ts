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
  transitions = false,
}: {
  target: '/login' | '/held';
  transitions?: boolean;
}) {
  const allowed = signal(true);
  const held = gate();
  const page = (text: string) =>
    craftComponent(`Leaves${text}${count++}`, () => p(text));
  const name = `leaves${count++}`;
  const routes = craftRoutes(name, [
    { path: 'start', component: page('START') },
    { path: 'login', component: page('LOGIN') },
    { path: 'x', component: page('PLAIN') },
    // A redirection that reaches no address: the navigation leads nowhere.
    { path: 'gone', redirectTo: () => '' },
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
        return allowed() ? true : craftException({ _tag: 'Denied' as const });
      },
      handleExceptions: {
        Denied: craftExceptionHandler(function* ({ redirectUrl }) {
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
  return { allowed, held, router, settle, go, view };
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
});
