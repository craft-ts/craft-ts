// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftResolve,
  craftRoute,
  craftRoutes,
  craftSleep,
  provideCraftRouter,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { runInCraftContext } from './host-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { loadCraftComponent } from './bridge';
import { div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

const Shell = craftComponent('NestedResolveShell', () =>
  div([p('parent'), CraftRouterOutlet({})]),
);
const Leaf = craftComponent('NestedResolveLeaf', () => p('child'));
const Home = craftComponent('NestedResolveHome', () => p('home'));
const Login = craftComponent('NestedResolveLogin', () => p('login'));

describe('nested resolve (F-15)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/home');
  });
  afterEach(() => vi.useRealTimers());

  const mount = async (routes: unknown[]) => {
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter([
        { path: 'home', component: Home as never },
        ...(routes as never[]),
      ]) as never,
    });
    const router = runInCraftContext(
      rendered.injector,
      () => ɵinjectCraftRouterRuntime()!,
    );
    await rendered.flush();
    return { rendered, router };
  };

  // A nested route keeps its guards and resolve only when it is compiled by its
  // own craftRoutes(): children written inline in the parent are plain host routes.
  const nest = (name: string, child: unknown) =>
    craftRoutes(name, [child as never])[`${name}Routes` as never] as {
      toRoutes(): unknown[];
    };

  const timed = (log: Array<[string, number]>, name: string, ms: number) =>
    craftResolve(function* () {
      log.push([name, Date.now()]);
      yield* craftSleep(ms);
      return name;
    });

  it('starts the child resolve with the parent one: the cost is the slowest, not the sum', async () => {
    const log: Array<[string, number]> = [];
    const children = nest(
      'nestedParallelChild',
      craftRoute('child', {
        ...loadCraftComponent(async () => Leaf),
        resolve: timed(log, 'child', 400),
      }),
    );
    const { nestedParallelRoutes } = craftRoutes('nestedParallel', [
      craftRoute('parent', {
        ...loadCraftComponent(async () => Shell),
        resolve: timed(log, 'parent', 400),
        children: children.toRoutes(),
      } as never),
    ]);
    const { rendered, router } = await mount(nestedParallelRoutes.toRoutes());
    const t0 = Date.now();
    const navigation = router.navigateByUrl('/parent/child');
    await vi.advanceTimersByTimeAsync(450);
    await navigation;
    await rendered.flush();

    expect(log.map(([name]) => name).sort()).toEqual(['child', 'parent']);
    expect(Math.max(...log.map(([, at]) => at)) - t0).toBeLessThan(50);
    expect(rendered.element.textContent).toBe('parentchild');
    rendered.destroy();
  });

  it('does not start the child before the parent guards pass', async () => {
    const childStarted = vi.fn();
    const children = nest(
      'nestedGuardChild',
      craftRoute('child', {
        ...loadCraftComponent(async () => Leaf),
        resolve: craftResolve(function* () {
          childStarted();
          return 'child';
        }),
      }),
    );
    const { nestedGuardRoutes } = craftRoutes('nestedGuard', [
      craftRoute('login', { ...loadCraftComponent(async () => Login) }),
      craftRoute(
        'parent',
        {
          ...loadCraftComponent(async () => Shell),
          canActivate: function* () {
            yield* craftSleep(100);
            return craftException({ _tag: 'DENIED' });
          },
          resolve: craftResolve(function* () {
            return 'parent';
          }),
          children: children.toRoutes(),
        } as never,
        {
          DENIED: craftExceptionHandler(function* ({ redirectUrl }) {
            return redirectUrl('/login');
          }),
        } as never,
      ),
    ]);
    const { rendered, router } = await mount(nestedGuardRoutes.toRoutes());
    const navigation = router.navigateByUrl('/parent/child');
    await vi.advanceTimersByTimeAsync(500);
    await navigation;
    await rendered.flush();

    expect(childStarted).not.toHaveBeenCalled();
    expect(rendered.element.textContent).toBe('login');
    rendered.destroy();
  });

  it('resolveAfterParent keeps the cascade for a child that needs the parent displayed', async () => {
    const log: Array<[string, number]> = [];
    const children = nest(
      'nestedSerialChild',
      craftRoute('child', {
        ...loadCraftComponent(async () => Leaf),
        resolve: timed(log, 'child', 400),
        resolveAfterParent: true,
      }),
    );
    const { nestedSerialRoutes } = craftRoutes('nestedSerial', [
      craftRoute('parent', {
        ...loadCraftComponent(async () => Shell),
        resolve: timed(log, 'parent', 400),
        children: children.toRoutes(),
      } as never),
    ]);
    const { rendered, router } = await mount(nestedSerialRoutes.toRoutes());
    const t0 = Date.now();
    const navigation = router.navigateByUrl('/parent/child');
    await vi.advanceTimersByTimeAsync(1000);
    await navigation;
    await rendered.flush();

    const startOf = (name: string) =>
      log.find(([entry]) => entry === name)![1] - t0;
    expect(startOf('parent')).toBeLessThan(50);
    expect(startOf('child')).toBeGreaterThanOrEqual(400);
    expect(rendered.element.textContent).toBe('parentchild');
    rendered.destroy();
  });

  it('runs a child resolve again in its own outlet when the early run failed', async () => {
    let attempts = 0;
    const children = nest(
      'nestedRetryChild',
      craftRoute('child', {
        ...loadCraftComponent(async () => Leaf),
        resolve: craftResolve(function* () {
          attempts += 1;
          // e.g. a service only the parent component provides: missing in the early run.
          if (attempts === 1) throw new Error('early run cannot see the parent component');
          return 'child';
        }),
      }),
    );
    const { nestedRetryRoutes } = craftRoutes('nestedRetry', [
      craftRoute('parent', {
        ...loadCraftComponent(async () => Shell),
        resolve: craftResolve(function* () {
          yield* craftSleep(100);
          return 'parent';
        }),
        children: children.toRoutes(),
      } as never),
    ]);
    const { rendered, router } = await mount(nestedRetryRoutes.toRoutes());
    const navigation = router.navigateByUrl('/parent/child');
    await vi.advanceTimersByTimeAsync(500);
    await navigation;
    await rendered.flush();

    expect(attempts).toBe(2);
    expect(rendered.element.textContent).toBe('parentchild');
    rendered.destroy();
  });
});
