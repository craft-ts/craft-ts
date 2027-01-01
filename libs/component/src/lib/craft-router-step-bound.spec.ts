// @vitest-environment jsdom
// Navigations that guards and `redirectTo` functions call in a row are bounded.
import {
  craftException,
  craftExceptionHandler,
  craftRoutes,
  CraftRouter,
  craftUntilSettled,
  provideCraftRouter,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { runInCraftContext, signal } from './host-runtime';
import { p } from './hyperscript';
import { renderCraftComponent } from './testing';

const Home = craftComponent('StepHome', () => p('HOME'));
const Page = craftComponent('StepPage', () => p('PAGE'));

/** Past this a test stops navigating: an unbounded loop would freeze the worker. */
const SAFETY = 100;
const sleep = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

let count = 0;
function compile(...routes: object[]) {
  const name = `step${count++}`;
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

async function setup(routes: object[]) {
  window.history.replaceState(null, '', '/home');
  const errors = vi.spyOn(console, 'error').mockReturnValue(undefined);
  vi.spyOn(console, 'warn').mockReturnValue(undefined);
  const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
    providers: (provideCraftRouter as (...args: unknown[]) => unknown[])(
      compile({ path: 'home', component: Home }, ...routes),
    ) as never,
  });
  destroy = () => rendered.destroy();
  const router = runInCraftContext(
    rendered.injector,
    () => ɵinjectCraftRouterRuntime()!,
  );
  const settle = async () => {
    await sleep();
    await rendered.flush();
  };
  await settle();
  const stops = () =>
    errors.mock.calls.filter((call) => String(call).includes('is ignored'))
      .length;
  const text = () => rendered.element.textContent ?? '';
  return { router, settle, stops, text };
}

/** A route step that navigates, and counts how often it did. */
function navigating(target: string, calls: { count: number }) {
  return function* () {
    const router = yield* CraftRouter();
    if (++calls.count > SAFETY) return true;
    yield* craftUntilSettled(
      (function* () {
        return router.navigateByUrl(target);
      })(),
    );
    return true;
  };
}

describe('navigations called by route steps in a row', () => {
  it('stops a guard that awaits a redirectTo leading back to it', async () => {
    const calls = { count: 0 };
    const app = await setup([
      { path: 'p', component: Page, canActivate: navigating('/q', calls) },
      { path: 'q', redirectTo: () => '/p' },
    ]);
    void app.router.navigateByUrl('/p');
    await app.settle();
    expect(calls.count).toBeLessThanOrEqual(22);
    expect(app.stops()).toBe(1);

    expect(await app.router.navigateByUrl('/home')).toBe(true);

    // The row ended: the next loop is counted and reported again.
    const before = calls.count;
    void app.router.navigateByUrl('/p');
    await app.settle();
    expect(calls.count - before).toBeLessThanOrEqual(22);
    expect(app.stops()).toBe(2);
  });

  it('stops it when the guard waits before it navigates', async () => {
    const calls = { count: 0 };
    const guard = function* () {
      yield* craftUntilSettled(
        (function* () {
          return Promise.resolve();
        })(),
      );
      return yield* navigating('/q', calls)();
    };
    const app = await setup([
      { path: 'p', component: Page, canActivate: guard },
      { path: 'q', redirectTo: () => '/p' },
    ]);
    void app.router.navigateByUrl('/p');
    await app.settle();
    expect(calls.count).toBeLessThanOrEqual(22);
    expect(app.stops()).toBe(1);
  });

  it('stops it when a guard handler redirects on the way', async () => {
    const calls = { count: 0 };
    const app = await setup([
      { path: 'p', component: Page, canActivate: navigating('/q', calls) },
      {
        path: 'q',
        component: Page,
        canActivate: function* () {
          return craftException({ _tag: 'Denied' as const });
        },
        handleExceptions: {
          Denied: craftExceptionHandler(function* ({ redirectUrl }) {
            return redirectUrl('/p');
          }),
        },
      },
    ]);
    void app.router.navigateByUrl('/p');
    await app.settle();
    expect(calls.count).toBeLessThanOrEqual(22);
    expect(app.stops()).toBe(1);
  });

  it('counts anew once the router has rested', async () => {
    const flip = signal(0);
    const moves = { count: 0 };
    // A live guard moves the query each time what it reads changes.
    const guard = function* () {
      const router = yield* CraftRouter();
      const turn = flip();
      if (turn) {
        moves.count++;
        void router.navigateByUrl(`/p?turn=${turn}`);
      }
      return true;
    };
    const app = await setup([
      { path: 'p', component: Page, canActivate: guard },
    ]);
    await app.router.navigateByUrl('/p');
    for (let turn = 1; turn <= 30; turn++) {
      flip.set(turn);
      await app.settle();
      expect(app.router.url).toBe(`/p?turn=${turn}`);
    }
    expect(moves.count).toBeGreaterThanOrEqual(30);
    expect(app.stops()).toBe(0);
  });

  it('stops two redirectTo that navigate to each other', async () => {
    const calls = { count: 0 };
    const sendTo = (target: string) =>
      function* () {
        const router = yield* CraftRouter();
        if (++calls.count <= SAFETY) void router.navigateByUrl(target);
        return '';
      };
    const app = await setup([
      { path: 'p', redirectTo: sendTo('/q') },
      { path: 'q', redirectTo: sendTo('/p') },
    ]);
    void app.router.navigateByUrl('/p');
    await app.settle();
    expect(calls.count).toBeLessThanOrEqual(22);
    expect(app.stops()).toBe(1);
    expect(await app.router.navigateByUrl('/home')).toBe(true);
  });

  it('leaves alone someone who asks again while the page sent to is slow', async () => {
    const calls = { count: 0 };
    let open: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => (open = resolve));
    const app = await setup([
      { path: 'p', component: Page, canActivate: navigating('/slow', calls) },
      {
        path: 'slow',
        component: Page,
        canActivate: function* () {
          yield* craftUntilSettled(
            (function* () {
              return slow;
            })(),
          );
          return true;
        },
      },
    ]);
    for (let ask = 0; ask < 30; ask++) {
      void app.router.navigateByUrl('/p');
      await app.settle();
    }
    expect(app.router.url).toBe('/slow');
    expect(calls.count).toBe(30);
    expect(app.stops()).toBe(0);
    open();
    await app.settle();
    expect(app.text()).toContain('PAGE');
  });
});
