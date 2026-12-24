// @vitest-environment jsdom
import {
  CraftRouterLink,
  craftRoute,
  craftRoutes,
  craftService,
  craftUse,
  craftSleep,
  provideCraftRouter,
  query,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { runInCraftContext } from './host-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { loadCraftComponent } from './bridge';
import { a, div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

// An already-settled query: the hold under test only needs something to name.
const { PreloadReady } = craftService(
  { name: 'PreloadReady', providedIn: 'global' },
  function* () {
    yield* query('ready', {
      params: () => true as const,
      loader: async () => 'ready',
    });
  },
);

const Shell = craftComponent('PreloadShell', () =>
  div([p('parent'), CraftRouterOutlet({})]),
);
const Leaf = craftComponent('PreloadLeaf', () => p('child'));
const Home = craftComponent('PreloadHome', () =>
  div([
    a({ 'data-link': 'intent' }, 'go').pipe(
      CraftRouterLink({ to: 'parent', preload: 'intent' } as never),
    ),
  ]),
);
const Eager = craftComponent('PreloadEager', () =>
  div([
    a({ 'data-link': 'render' }, 'rendered').pipe(
      CraftRouterLink({ to: 'other', preload: 'render' } as never),
    ),
  ]),
);
const Other = craftComponent('PreloadOther', () => p('other'));

describe('router.preload and Link preload (F-13)', () => {
  let started: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    started = [];
    window.history.replaceState(null, '', '/home');
  });
  afterEach(() => vi.useRealTimers());

  const slow = (name: string, ms: number) =>
    function* () {
      started.push(name);
      yield* craftSleep(ms);
      return (yield* PreloadReady()).ready;
    };

  const mount = async () => {
    const { preloadChildRoutes } = craftRoutes('preloadChild', [
      craftRoute('child', {
        ...loadCraftComponent(async () => Leaf),
        holdUntil: slow('child', 300),
      }),
    ]);
    const { preloadRoutes } = craftRoutes('preload', [
      craftRoute('home', { ...loadCraftComponent(async () => Home) }),
      craftRoute('eager', { ...loadCraftComponent(async () => Eager) }),
      craftRoute('other', {
        ...loadCraftComponent(async () => Other),
        holdUntil: slow('other', 100),
      }),
      craftRoute('parent', {
        ...loadCraftComponent(async () => Shell),
        holdUntil: slow('parent', 300),
        children: preloadChildRoutes.toRoutes(),
      } as never),
    ]);
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(preloadRoutes.toRoutes()) as never,
    });
    const router = runInCraftContext(
      rendered.injector,
      () =>
        ɵinjectCraftRouterRuntime()! as never as {
          preload(url: string): Promise<void>;
          navigateByUrl(url: string): Promise<boolean>;
        },
    );
    await rendered.flush();
    return { rendered, router };
  };

  it('router.preload runs the chains ahead; the navigation that follows runs them again', async () => {
    const { rendered, router } = await mount();

    const preloading = router.preload('/parent/child');
    await vi.advanceTimersByTimeAsync(350);
    await preloading;
    expect(started.sort()).toEqual(['child', 'parent']);
    expect(rendered.element.textContent).toBe('go'); // still on home: nothing was navigated

    const navigation = router.navigateByUrl('/parent/child');
    // These holds wait on their own, outside any query: they cost again.
    await vi.advanceTimersByTimeAsync(350);
    await navigation;
    await rendered.flush();
    expect(rendered.element.textContent).toBe('parentchild');
    expect(started.sort()).toEqual(['child', 'child', 'parent', 'parent']);
    rendered.destroy();
  });

  it('only reuses a preload made for the same URL', async () => {
    const { rendered, router } = await mount();

    const preloading = router.preload('/other?x=1');
    await vi.advanceTimersByTimeAsync(150);
    await preloading;
    const navigation = router.navigateByUrl('/other?x=2');
    await vi.advanceTimersByTimeAsync(150);
    await navigation;
    await rendered.flush();

    expect(started).toEqual(['other', 'other']);
    rendered.destroy();
  });

  it("a link with preload: 'intent' preloads once the pointer rests on it, not before", async () => {
    const { rendered, router } = await mount();
    await vi.advanceTimersByTimeAsync(10);
    await rendered.flush();
    const link = rendered.element.querySelector('[data-link=intent]')!;

    link.dispatchEvent(new MouseEvent('mouseenter'));
    await vi.advanceTimersByTimeAsync(20);
    link.dispatchEvent(new MouseEvent('mouseleave'));
    await vi.advanceTimersByTimeAsync(200);
    expect(started).not.toContain('parent');

    link.dispatchEvent(new MouseEvent('mouseenter'));
    await vi.advanceTimersByTimeAsync(60);
    expect(started).toContain('parent');
    await vi.advanceTimersByTimeAsync(400);

    const before = started.length;
    const navigation = router.navigateByUrl('/parent');
    await vi.advanceTimersByTimeAsync(350);
    await navigation;
    await rendered.flush();
    expect(started).toHaveLength(before + 1);
    expect(rendered.element.textContent).toContain('parent');
    rendered.destroy();
  });

  it("a link with preload: 'render' preloads as soon as it is drawn", async () => {
    const { rendered, router } = await mount();
    expect(started).toEqual([]);
    await router.navigateByUrl('/eager');
    await vi.advanceTimersByTimeAsync(10);
    await rendered.flush();
    expect(started).toEqual(['other']);
    rendered.destroy();
  });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

const adminLoads: string[] = [];
const { AdminConfig, provideAdminConfig } = craftService(
  { name: 'AdminConfig', providedIn: 'toProvide' },
  function* () {
    yield* query('config', {
      params: () => 'admin',
      loader: async ({ params }) => {
        adminLoads.push(params);
        return `config:${params}`;
      },
    });
  },
);
const AdminPage = craftComponent('PreloadAdminPage', function* () {
  const { config } = yield* AdminConfig();
  return p(() => String(craftUse(config.value)));
});
const AdminHome = craftComponent('PreloadAdminHome', () => p('home'));

describe('a preloaded route that declares its own providers', () => {
  beforeEach(() => {
    adminLoads.length = 0;
    window.history.replaceState(null, '', '/home');
  });

  const mount = async () => {
    const { adminPreloadRoutes } = craftRoutes('adminPreload', [
      craftRoute('home', { ...loadCraftComponent(async () => AdminHome) }),
      craftRoute('admin', {
        ...loadCraftComponent(async () => AdminPage),
        holdUntil: function* () {
          return (yield* AdminConfig()).config;
        },
      }).withProviders(() => [provideAdminConfig()]),
    ]);
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(adminPreloadRoutes.toRoutes()) as never,
    });
    const router = runInCraftContext(
      rendered.injector,
      () =>
        ɵinjectCraftRouterRuntime()! as never as {
          preload(url: string): Promise<void>;
          navigateByUrl(url: string): Promise<boolean>;
        },
    );
    await rendered.flush();
    return { rendered, router };
  };

  it('keeps one instance of the route providers between the preload and the navigation', async () => {
    const { rendered, router } = await mount();
    await router.preload('/admin');
    await settle();
    expect(adminLoads).toEqual(['admin']);

    const navigation = router.navigateByUrl('/admin');
    await settle();
    await navigation;
    await settle();
    await rendered.flush();
    await settle();
    await rendered.flush();

    expect(adminLoads).toEqual(['admin']);
    expect(rendered.element.textContent).toBe('config:admin');
    rendered.destroy();
  });
});
