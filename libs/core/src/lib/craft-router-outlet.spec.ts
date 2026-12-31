// @vitest-environment jsdom
import {
  createCraftChildInjector,
  CraftInjector,
  inject,
  CraftToken,
  runInCraftContext,
  signal,
} from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { provideCraftA11yNavigationFocus } from './craft-a11y';
import { craftException } from './craft-exception';
import type { RouteChainOutcome } from './craft-guard-runtime';
import { ɵinjectCraftGlobalError } from './craft-route-exceptions';
import { CRAFT_ROUTE_META, type CraftRouteMeta } from './craft-route-meta';
import { CRAFT_ROUTE_SINKS, type CraftRouteSink } from './craft-route-sinks';
import { ɵinjectCraftAppState } from './host/craft-app-state';
import {
  ɵinjectCraftRouteActivationTracker,
  type CraftRouteActivationEvent,
} from './craft-route-activation';
import {
  craftRouteTarget,
  provideCraftRouteTarget,
} from './craft-route-target';
import {
  SERVICE_RUNTIME_OVERRIDES,
  type ServiceRuntimeOverride,
  craftService,
} from './craft-service';
import {
  collectMatchProps,
  createCraftRouterOutletController,
  type CraftRouterOutletController,
  resolveComponentInput,
} from './craft-router-outlet';
import type {
  CraftCompiledRoute,
  CraftMatch,
} from './host/craft-router-runtime';
import {
  provideCraftRouter,
  type CraftRouterNavigationApi,
} from './craft-router';
import type { CraftRouterEvent } from './craft-router-tokens';
import {
  ɵinjectCraftHistory,
  ɵinjectCraftMatch,
  ɵinjectCraftRouterRuntime,
  provideCraftRouterRuntimeValue,
} from './craft-router-tokens';
import { craftWatch } from './host/craft-signal';
import {
  CRAFT_VIEW_TRANSITION_STATE_KEY,
  ɵinjectCraftViewTransition,
} from './craft-view-transition';
import { craftExpose } from './craft-primitive-gen';

function craftHistory() {
  return CraftTestBed.runInCraftContext(() => ɵinjectCraftHistory()!);
}

function craftRouter() {
  return CraftTestBed.runInCraftContext(() => ɵinjectCraftRouterRuntime()!);
}

function serviceRuntimeOverrides(values: Readonly<Record<string, unknown>>) {
  const overrides = new Map<string, ServiceRuntimeOverride>(
    Object.entries(values).map(([name, value]) => [
      name,
      { kind: 'useValue', value },
    ]),
  );
  return { provide: SERVICE_RUNTIME_OVERRIDES, useValue: overrides };
}

// The outlet only ever stores and compares the component it is given — core
// has no renderer — so these are plain identities. They used to carry
// `@Component`, which is what made this whole file fail to load once the renderer was removed.
class TargetCmp {}
class ErrCmp {}
class ParentCmp {}
class ChildCmp {}

function dummyGen(): Generator<unknown, unknown, unknown> {
  return (function* () {
    return undefined;
  })();
}

/** What the outlet published in a sink, in the application under test. */
const readSink = (sink: CraftRouteSink): unknown =>
  ɵinjectCraftAppState(CRAFT_ROUTE_SINKS, CraftTestBed.rootInjector)(sink)();

function makeMeta(overrides: Partial<CraftRouteMeta> = {}): CraftRouteMeta {
  return {
    match: undefined,
    guard: () => dummyGen(),
    handleExceptions: {},
    guardDataSink: { initial: undefined },
    exceptionSinks: {},
    pendingComponent: undefined,
    errorComponent: undefined,
    stayMs: undefined,
    blankMs: undefined,
    pendingMinMs: undefined,
    reactiveGuards: false,
    ...overrides,
  };
}

function makeMatch(
  meta: CraftRouteMeta | undefined,
  component: unknown = TargetCmp,
  extras: Partial<CraftCompiledRoute> = {},
  location: { pathname?: string; search?: string } = {},
): CraftMatch {
  const data = meta ? { [CRAFT_ROUTE_META]: meta } : {};
  const route: CraftCompiledRoute = {
    path: 'a',
    component,
    data,
    ...extras,
  };
  const pathname = location.pathname ?? '/a';
  const search = location.search ?? '';
  return {
    pathname,
    search,
    hash: '',
    params: {},
    queryParams: {},
    route,
    routes: [route],
    data,
  };
}

type StubRouter = CraftRouterNavigationApi & {
  emitNavigationStart(navigationId: number): void;
};

function stubRouter(): StubRouter {
  const listeners = new Set<(event: CraftRouterEvent) => void>();
  return {
    url: '/',
    events: {
      subscribe(listener) {
        listeners.add(listener);
        return { unsubscribe: () => listeners.delete(listener) };
      },
    },
    emitNavigationStart(navigationId) {
      for (const listener of listeners)
        listener({ type: 'NavigationStart', url: '/', navigationId });
    },
    createUrlTree: (input) => ({
      toString: () => `/${input.to}`,
      __craftUrlTree: true as const,
    }),
    navigate: vi.fn(async () => true),
    navigateByUrl: vi.fn(async () => true),
    serializeUrl: (tree) => tree.toString(),
    getCurrentNavigation: () => null,
  };
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

const flushChain = async () => {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
};

describe('CraftRouterOutlet', () => {
  let deferred: {
    promise: Promise<RouteChainOutcome>;
    resolve: (outcome: RouteChainOutcome) => void;
  };
  let runner: ReturnType<typeof vi.fn>;

  function setup(): {
    outlet: CraftRouterOutletController;
    router: StubRouter;
  } {
    let resolve!: (outcome: RouteChainOutcome) => void;
    const promise = new Promise<RouteChainOutcome>((r) => (resolve = r));
    deferred = { promise, resolve };
    runner = vi.fn(() => deferred.promise);
    const router = stubRouter();

    CraftTestBed.configureTestingModule({
      providers: [
        ...provideCraftRouter([]),
        provideCraftRouterRuntimeValue(router),
        serviceRuntimeOverrides({ CraftRouteChainRunner: runner }),
      ],
    });

    return {
      outlet: CraftTestBed.runInCraftContext(() =>
        createCraftRouterOutletController(),
      ),
      router,
    };
  }

  function activate(
    outlet: CraftRouterOutletController,
    meta: CraftRouteMeta | undefined,
  ) {
    outlet.activateMatch(makeMatch(meta), CraftTestBed.inject(CraftInjector));
  }

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders a plain route (no craft meta) immediately, like <router-outlet>', () => {
    const { outlet } = setup();
    activate(outlet, undefined);
    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
  });

  it('publishes route activation only after an asynchronous component is loaded', async () => {
    const { outlet } = setup();
    const tracker = CraftTestBed.runInCraftContext(() =>
      ɵinjectCraftRouteActivationTracker(),
    );
    let resolveComponent!: (component: typeof TargetCmp) => void;
    const loadComponent = vi.fn(
      () =>
        new Promise<typeof TargetCmp>((resolve) => {
          resolveComponent = resolve;
        }),
    );
    const waiter = tracker.waitFor('/', 500);
    let settled = false;
    void waiter.promise.then(() => {
      settled = true;
    });

    outlet.activateMatch(
      makeMatch(undefined, undefined, {
        component: undefined,
        loadComponent,
      }),
      CraftTestBed.inject(CraftInjector),
    );
    await flushChain();

    expect(loadComponent).toHaveBeenCalledOnce();
    expect(settled).toBe(false);

    resolveComponent(TargetCmp);
    await flushChain();

    await expect(waiter.promise).resolves.toMatchObject({
      url: '/',
      routePath: 'a',
      componentName: 'TargetCmp',
      outcome: 'activated',
    });
    expect(settled).toBe(true);
  });

  it('uses a nonzero default timeout when waiting for the next route activation', async () => {
    const tracker = CraftTestBed.runInCraftContext(() =>
      ɵinjectCraftRouteActivationTracker(),
    );
    const waiter = tracker.waitForNext('/query/1');

    await vi.advanceTimersByTimeAsync(0);
    tracker.publish({
      url: '/query/1',
      routePath: 'query/:id',
      outcome: 'activated',
    });

    await expect(waiter.promise).resolves.toMatchObject({
      url: '/query/1',
      outcome: 'activated',
    });
  });

  it('rejects the route activation barrier when asynchronous component loading fails', async () => {
    const { outlet } = setup();
    const tracker = CraftTestBed.runInCraftContext(() =>
      ɵinjectCraftRouteActivationTracker(),
    );
    const waiter = tracker.waitFor('/', 500);
    const loadComponent = vi.fn(async () => {
      throw new Error('component load failed');
    });

    outlet.activateMatch(
      makeMatch(undefined, undefined, {
        component: undefined,
        loadComponent,
      }),
      CraftTestBed.inject(CraftInjector),
    );
    await flushChain();

    await expect(waiter.promise).rejects.toThrow();
    expect(loadComponent).toHaveBeenCalledOnce();
    expect(outlet.state()).toBe('error');
  });

  it('correlates route activation with its router navigation id', () => {
    const { outlet, router } = setup();
    const tracker = CraftTestBed.runInCraftContext(() =>
      ɵinjectCraftRouteActivationTracker(),
    );
    const events: unknown[] = [];
    const unsubscribe = tracker.subscribe((event) => events.push(event));

    router.emitNavigationStart(42);
    activate(outlet, undefined);

    expect(events.at(-1)).toMatchObject({
      navigationId: 42,
      url: '/',
      routePath: 'a',
      outcome: 'activated',
    });
    unsubscribe();
  });

  it('publishes a routed target only after its injector and props are ready', () => {
    const { outlet } = setup();
    const observations: Array<{
      injector: unknown;
      props: Readonly<Record<string, unknown>>;
    }> = [];
    const watch = CraftTestBed.runInCraftContext(() =>
      craftWatch(() => {
        if (outlet.displayedTarget()) {
          observations.push({
            injector: outlet.displayedInjector(),
            props: outlet.displayedProps(),
          });
        }
      }),
    );

    activate(outlet, undefined);

    expect(observations[0]?.injector).toBeDefined();
    expect(observations[0]?.props).toEqual({});
    watch.destroy();
  });

  it('activates the matched route after a Craft history push', () => {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([{ path: 'a', component: TargetCmp }])],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    craftHistory().push('/a');
    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
  });

  it('replaces the URL for a compiled redirectTo and mounts the target', () => {
    window.history.replaceState(null, '', '/');
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: '', redirectTo: '/home' },
          { path: 'home', component: TargetCmp },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );

    expect(craftHistory().get().pathname).toBe('/home');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.state()).toBe('loaded');
    window.history.replaceState(null, '', '/');
  });

  it('follows a yielding redirectTo through the Craft injector', async () => {
    window.history.replaceState(null, '', '/');
    const { RedirectAuth, provideRedirectAuth } = craftService(
      { name: 'RedirectAuth', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('isAdmin', () => true);
      },
    );
    CraftTestBed.configureTestingModule({
      providers: [
        provideRedirectAuth(),
        provideCraftRouter([
          {
            path: '',
            redirectTo: function* () {
              const auth = yield* RedirectAuth();
              return auth.isAdmin() ? '/admin' : '/home';
            },
          },
          { path: 'admin', component: TargetCmp },
          { path: 'home', component: ParentCmp },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    // A function runs apart from the match of its address.
    await flushChain();

    expect(craftHistory().get().pathname).toBe('/admin');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.state()).toBe('loaded');
    window.history.replaceState(null, '', '/');
  });

  it('follows an inject-backed redirectTo through the Craft injector', async () => {
    window.history.replaceState(null, '', '/');
    const DEST = new CraftToken<string>('redirect-dest');
    CraftTestBed.configureTestingModule({
      providers: [
        { provide: DEST, useValue: '/home' },
        provideCraftRouter([
          {
            path: '',
            redirectTo: () => inject(DEST),
          },
          { path: 'home', component: TargetCmp },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    // A function runs apart from the match of its address.
    await flushChain();

    expect(craftHistory().get().pathname).toBe('/home');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.state()).toBe('loaded');
    window.history.replaceState(null, '', '/');
  });

  it('mounts a lazy loadComponent target after a compiled redirectTo', async () => {
    let resolveHome!: (mod: { default: typeof TargetCmp }) => void;
    const pending = new Promise<{ default: typeof TargetCmp }>((resolve) => {
      resolveHome = resolve;
    });
    window.history.replaceState(null, '', '/a');
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: 'a', component: ErrCmp },
          { path: '', redirectTo: '/home' },
          { path: 'home', loadComponent: () => pending },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    expect(outlet.targetComponent()).toBe(ErrCmp);

    craftHistory().push('/');
    resolveHome({ default: TargetCmp });
    await flush();

    expect(craftHistory().get().pathname).toBe('/home');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.state()).toBe('loaded');
    window.history.replaceState(null, '', '/');
  });

  it('keeps an in-flight loadComponent across match object reuse', async () => {
    let resolveHome!: (mod: { default: typeof TargetCmp }) => void;
    const pending = new Promise<{ default: typeof TargetCmp }>((resolve) => {
      resolveHome = resolve;
    });
    const { outlet } = setup();
    const injector = CraftTestBed.inject(CraftInjector);
    const first = makeMatch(undefined, TargetCmp, {
      component: undefined,
      loadComponent: () => pending,
    });
    outlet.activateMatch(first, injector);

    outlet.activateMatch({ ...first, pathname: '/home' }, injector);
    resolveHome({ default: TargetCmp });
    await flush();

    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.state()).toBe('loaded');
  });

  it('surfaces a recoverable error when loadComponent fails', async () => {
    const { outlet } = setup();
    outlet.activateMatch(
      makeMatch(
        makeMeta({ errorComponent: { component: ErrCmp } }),
        TargetCmp,
        {
          component: undefined,
          loadComponent: () => Promise.reject(new Error('chunk failed')),
        },
      ),
      CraftTestBed.inject(CraftInjector),
    );
    await flush();

    expect(outlet.state()).toBe('error');
    expect(outlet.errorComponent()).toBe(ErrCmp);
    expect(outlet.targetComponent()).toBeNull();
  });

  it('waits for redirected loadChildren before activating its target', async () => {
    let resolveChildren!: (routes: CraftCompiledRoute[]) => void;
    const pending = new Promise<CraftCompiledRoute[]>((resolve) => {
      resolveChildren = resolve;
    });
    window.history.replaceState(null, '', '/');
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: '', redirectTo: '/home' },
          { path: 'home', loadChildren: () => pending },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );

    expect(outlet.state()).toBe('idle');
    expect(outlet.targetComponent()).toBeNull();

    resolveChildren([{ path: '', component: TargetCmp }]);
    await flush();

    expect(craftHistory().get().pathname).toBe('/home');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.state()).toBe('loaded');
    window.history.replaceState(null, '', '/');
  });

  it('keeps the view-transition payload when loadChildren defers the match', async () => {
    let resolveChildren!: (routes: CraftCompiledRoute[]) => void;
    const pending = new Promise<CraftCompiledRoute[]>((resolve) => {
      resolveChildren = resolve;
    });
    window.history.replaceState(null, '', '/');
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          {
            path: 'view-transitions',
            loadChildren: () => pending,
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    const router = craftRouter();
    const payload = { name: 'photo-1', image: null };

    const arrived = router.navigateByUrl('/view-transitions/42', {
      state: { [CRAFT_VIEW_TRANSITION_STATE_KEY]: payload },
    });

    expect(
      (window.history.state as Record<string, unknown> | null)?.[
        CRAFT_VIEW_TRANSITION_STATE_KEY
      ],
    ).toEqual(payload);
    expect(
      router.getCurrentNavigation()?.extras?.state?.[
        CRAFT_VIEW_TRANSITION_STATE_KEY
      ],
    ).toEqual(payload);

    resolveChildren([{ path: ':photoId', component: TargetCmp }]);
    await flush();

    expect(await arrived).toBe(true);
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftViewTransition()()),
    ).toEqual(payload);
    window.history.replaceState(null, '', '/');
  });

  it('does not republish a view-transition payload on a later navigation without viewTransition', async () => {
    window.history.replaceState(null, '', '/');
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: 'photos', component: TargetCmp },
          { path: 'about', component: ParentCmp },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    const router = craftRouter();
    const payload = { name: 'photo-1', image: null };

    await router.navigateByUrl('/photos', {
      state: { [CRAFT_VIEW_TRANSITION_STATE_KEY]: payload },
    });
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftViewTransition()()),
    ).toEqual(payload);

    await router.navigateByUrl('/about');
    expect(outlet.targetComponent()).toBe(ParentCmp);
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftViewTransition()()),
    ).toBeNull();
    window.history.replaceState(null, '', '/');
  });

  it('does not republish a view-transition payload on skipLocationChange without viewTransition', async () => {
    window.history.replaceState(null, '', '/');
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: 'photos', component: TargetCmp },
          { path: 'about', component: ParentCmp },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    const router = craftRouter();
    const payload = { name: 'photo-1', image: null };

    await router.navigateByUrl('/photos', {
      state: { [CRAFT_VIEW_TRANSITION_STATE_KEY]: payload },
    });
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftViewTransition()()),
    ).toEqual(payload);

    await router.navigateByUrl('/about', { skipLocationChange: true });
    expect(outlet.targetComponent()).toBe(ParentCmp);
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftViewTransition()()),
    ).toBeNull();
    expect(window.location.pathname).toBe('/photos');
    window.history.replaceState(null, '', '/');
  });

  it('does not republish a view-transition payload on a query-only navigation', async () => {
    window.history.replaceState(null, '', '/');
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([{ path: 'photos', component: TargetCmp }]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    const router = craftRouter();
    const payload = { name: 'photo-1', image: null };

    await router.navigateByUrl('/photos', {
      state: { [CRAFT_VIEW_TRANSITION_STATE_KEY]: payload },
    });
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftViewTransition()()),
    ).toEqual(payload);

    await router.navigateByUrl('/photos?tab=info');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftViewTransition()()),
    ).toBeNull();
    window.history.replaceState(null, '', '/');
  });

  it('does not republish a view-transition payload on popstate back', async () => {
    window.history.replaceState(null, '', '/');
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: 'photos', component: TargetCmp },
          { path: 'about', component: ParentCmp },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    const router = craftRouter();
    const payload = { name: 'photo-1', image: null };

    await router.navigateByUrl('/about');
    await router.navigateByUrl('/photos', {
      state: { [CRAFT_VIEW_TRANSITION_STATE_KEY]: payload },
    });
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftViewTransition()()),
    ).toEqual(payload);

    window.history.replaceState(null, '', '/about');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    await flush();

    expect(craftHistory().get().pathname).toBe('/about');
    expect(outlet.targetComponent()).toBe(ParentCmp);
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftViewTransition()()),
    ).toBeNull();
    window.history.replaceState(null, '', '/');
  });

  it('activates the lazy child after resolving loadChildren for /slow-page', async () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          {
            path: 'slow-page',
            loadChildren: async () => [{ path: '', component: TargetCmp }],
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );

    craftHistory().push('/slow-page');
    await flush();

    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
  });

  it('activates a lazy child with remaining segments after loadChildren', async () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          {
            path: 'view-transitions',
            loadChildren: async () => [
              { path: '', component: ErrCmp },
              { path: ':photoId', component: TargetCmp },
            ],
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );

    craftHistory().push('/view-transitions/42');
    await flush();

    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
  });

  it('does not remount the outlet on a query-only history update', () => {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([{ path: 'a', component: TargetCmp }])],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    craftHistory().push('/a');
    expect(outlet.state()).toBe('loaded');
    const injector = outlet.displayedInjector();
    const matchSignal = injector
      ? runInCraftContext(injector, () => ɵinjectCraftMatch())
      : undefined;

    craftHistory().push('/a?tab=info');

    expect(outlet.displayedInjector()).toBe(injector);
    expect(outlet.displayedProps()).toEqual({ tab: 'info' });
    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    const liveMatch = matchSignal?.();
    expect(liveMatch?.queryParams).toEqual({ tab: 'info' });
  });

  it('keeps the previous page until loadChildren rematch', async () => {
    let resolveChildren!: (routes: CraftCompiledRoute[]) => void;
    const pending = new Promise<CraftCompiledRoute[]>((resolve) => {
      resolveChildren = resolve;
    });
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: 'a', component: TargetCmp },
          {
            path: 'slow-page',
            loadChildren: () => pending,
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );

    craftHistory().push('/a');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    const injector = outlet.displayedInjector();

    craftHistory().push('/slow-page');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.displayedInjector()).toBe(injector);
    expect(outlet.state()).toBe('loaded');

    resolveChildren([{ path: '', component: ErrCmp }]);
    await flush();

    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(ErrCmp);
  });

  it('keeps the previous page when loadChildren rematch has remaining segments', async () => {
    let resolveChildren!: (routes: CraftCompiledRoute[]) => void;
    const pending = new Promise<CraftCompiledRoute[]>((resolve) => {
      resolveChildren = resolve;
    });
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: 'a', component: TargetCmp },
          {
            path: 'view-transitions',
            loadChildren: () => pending,
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );

    craftHistory().push('/a');
    expect(outlet.targetComponent()).toBe(TargetCmp);

    craftHistory().push('/view-transitions/42');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.state()).toBe('loaded');

    resolveChildren([{ path: ':photoId', component: ErrCmp }]);
    await flush();

    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(ErrCmp);
  });

  it('keeps the previous page when loadChildren fails without an unhandled rejection', async () => {
    const rejections: unknown[] = [];
    const onUnhandled = (event: PromiseRejectionEvent) => {
      rejections.push(event.reason);
      event.preventDefault();
    };
    window.addEventListener('unhandledrejection', onUnhandled);

    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          { path: 'a', component: TargetCmp },
          {
            path: 'slow-page',
            loadChildren: async () => {
              throw new Error('chunk failed');
            },
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );

    craftHistory().push('/a');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    const injector = outlet.displayedInjector();

    craftHistory().push('/slow-page');
    await flush();

    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.displayedInjector()).toBe(injector);
    expect(outlet.state()).toBe('loaded');
    expect(rejections).toEqual([]);
    window.removeEventListener('unhandledrejection', onUnhandled);
  });

  it('mounts the parent at the root outlet and the child at the nested outlet', () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          {
            path: 'parent',
            component: ParentCmp,
            children: [{ path: 'child', component: ChildCmp }],
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    craftHistory().push('/parent/child');

    expect(outlet.targetComponent()).toBe(ParentCmp);

    const nested = runInCraftContext(outlet.displayedInjector()!, () =>
      createCraftRouterOutletController(),
    );

    expect(nested.targetComponent()).toBe(ChildCmp);
    expect(nested.targetComponent()).not.toBe(ParentCmp);
  });

  it('does not remount the parent in a nested outlet when only the layout matched', () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          {
            path: 'layout',
            component: ParentCmp,
            children: [{ path: 'child', component: ChildCmp }],
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    craftHistory().push('/layout');

    expect(outlet.targetComponent()).toBe(ParentCmp);

    const nested = runInCraftContext(outlet.displayedInjector()!, () =>
      createCraftRouterOutletController(),
    );

    expect(nested.targetComponent()).toBeNull();
  });

  it('loads a lazy empty-path child when the parent has a component', async () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          {
            path: 'layout',
            component: ParentCmp,
            loadChildren: async () => [{ path: '', component: ChildCmp }],
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );

    craftHistory().push('/layout');
    await flush();

    expect(outlet.targetComponent()).toBe(ParentCmp);

    const nested = runInCraftContext(outlet.displayedInjector()!, () =>
      createCraftRouterOutletController(),
    );

    expect(nested.targetComponent()).toBe(ChildCmp);
  });

  it('reuses the layout injector when only the child URL params change', () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          {
            path: 'layout/:teamId',
            component: ParentCmp,
            children: [{ path: 'users/:userId', component: ChildCmp }],
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    craftHistory().push('/layout/t1/users/1');

    expect(outlet.targetComponent()).toBe(ParentCmp);
    const injector = outlet.displayedInjector();
    const nested = runInCraftContext(injector!, () =>
      createCraftRouterOutletController(),
    );
    expect(nested.targetComponent()).toBe(ChildCmp);

    craftHistory().push('/layout/t1/users/2');

    expect(outlet.displayedInjector()).toBe(injector);
    expect(outlet.targetComponent()).toBe(ParentCmp);
    expect(nested.targetComponent()).toBe(ChildCmp);
    expect(nested.displayedProps()).toEqual(
      expect.objectContaining({ teamId: 't1', userId: '2' }),
    );
  });

  // The router decides a component's lifetime on the route config alone. Craft
  // used to fold the param values into that decision, so `/query/1` ->
  // `/query/2` tore the component down and every bit of state it held — a
  // `preservePreviousValue` query could never preserve anything.
  it('keeps the live component when only a path param changes', () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([{ path: 'query/:userId', component: TargetCmp }]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    craftHistory().push('/query/1');

    const injector = outlet.displayedInjector();
    expect(injector).toBeDefined();
    expect(outlet.displayedProps()).toEqual(
      expect.objectContaining({ userId: '1' }),
    );

    craftHistory().push('/query/2');

    // Same injector === same mounted component: the interpreter only reuses a
    // component node when the injector is identical.
    expect(outlet.displayedInjector()).toBe(injector);
    expect(outlet.displayedProps()).toEqual(
      expect.objectContaining({ userId: '2' }),
    );
  });

  it('activates afresh on a param change when the route has a holdUntil', async () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          {
            path: 'query/:userId',
            component: TargetCmp,
            data: {
              [CRAFT_ROUTE_META]: makeMeta({ holdUntil: () => dummyGen() }),
            },
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    craftHistory().push('/query/1');
    await flushChain();

    const injector = outlet.displayedInjector();
    expect(injector).toBeDefined();

    craftHistory().push('/query/2');
    await flushChain();

    // `meta.holdUntil` runs once, in the 'enter' phase, and nothing re-runs it
    // reactively — so reusing here would leave the hold on the old param.
    expect(outlet.displayedInjector()).not.toBe(injector);
  });

  it('publishes a route-scoped Craft target without replacing the Craft route config', () => {
    const { outlet } = setup();
    const component = { name: 'FunctionalRoute' };
    const routeInjector = createCraftChildInjector(
      [provideCraftRouteTarget(craftRouteTarget(component))],
      CraftTestBed.inject(CraftInjector),
    );

    outlet.activateMatch(makeMatch(undefined), routeInjector);

    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.displayedComponent()).toBe(TargetCmp);
    expect(outlet.displayedTarget()).toEqual({ kind: 'craft', component });
    routeInjector.destroy();
  });

  it('accepts Craft targets for pending and error surfaces', async () => {
    const { outlet } = setup();
    const pending = { name: 'FunctionalPending' };
    const error = { name: 'FunctionalError' };
    activate(
      outlet,
      makeMeta({
        stayMs: 0,
        blankMs: 0,
        pendingComponent: craftRouteTarget(pending),
      }),
    );
    await flush();
    vi.advanceTimersByTime(0);
    expect(outlet.pendingTarget()).toEqual({
      kind: 'craft',
      component: pending,
    });

    deferred.resolve({
      kind: 'render',
      component: { component: craftRouteTarget(error) },
      exception: craftException({ _tag: 'SPEC_ERROR' }),
    });
    await flush();
    expect(outlet.errorTarget()).toEqual({ kind: 'craft', component: error });
    expect(outlet.displayedTarget()).toEqual({
      kind: 'craft',
      component: error,
    });
  });

  it('starts in the stay phase, then renders the target on data', async () => {
    const { outlet } = setup();
    const meta = makeMeta();
    activate(outlet, meta);
    // Phase 1: previous page kept (no target yet).
    expect(outlet.state()).toBe('stay');
    expect(outlet.targetComponent()).toBeNull();

    deferred.resolve({
      kind: 'data',
      guardData: { u: 1 },
    });
    await flush();

    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(readSink(meta.guardDataSink!)).toEqual({ u: 1 });
  });

  it('a fast chain (within stay) never blanks nor shows the loader', async () => {
    const { outlet } = setup();
    activate(outlet, makeMeta({ stayMs: 300, blankMs: 300 }));
    deferred.resolve({
      kind: 'data',
      guardData: undefined,
    });
    await flush();
    expect(outlet.state()).toBe('loaded');
    // Timers are cleared on resolution — advancing does not flip state.
    vi.advanceTimersByTime(2000);
    expect(outlet.state()).toBe('loaded');
  });

  it('walks stay → blank → pending while the chain is in flight', async () => {
    const { outlet } = setup();
    activate(outlet, makeMeta({ stayMs: 300, blankMs: 300 }));
    expect(outlet.state()).toBe('stay');

    // Phase 1 → 2 at stayMs.
    vi.advanceTimersByTime(299);
    expect(outlet.state()).toBe('stay');
    vi.advanceTimersByTime(1);
    expect(outlet.state()).toBe('blank');

    // Phase 2 → 3 at stayMs + blankMs.
    vi.advanceTimersByTime(299);
    expect(outlet.state()).toBe('blank');
    vi.advanceTimersByTime(1);
    expect(outlet.state()).toBe('pending');

    deferred.resolve({
      kind: 'data',
      guardData: undefined,
    });
    await flush();
    expect(outlet.state()).toBe('loaded');
  });

  it('keeps the previously displayed page during the stay phase, then blanks it', () => {
    const { outlet } = setup();
    // Simulate a previously-loaded page rendered in the single outlet slot.
    outlet.displayedComponent.set(ErrCmp);

    activate(outlet, makeMeta({ stayMs: 300, blankMs: 300 }));
    // Phase 1: the PREVIOUS page is still what's on screen (no flash of blank).
    expect(outlet.state()).toBe('stay');
    expect(outlet.displayedComponent()).toBe(ErrCmp);

    // Phase 2: the previous page is dropped for a blank surface.
    vi.advanceTimersByTime(300);
    expect(outlet.state()).toBe('blank');
    expect(outlet.displayedComponent()).toBeNull();
  });

  it('anti-flicker: keeps the loader visible at least pendingMinMs', async () => {
    const { outlet } = setup();
    activate(
      outlet,
      makeMeta({ stayMs: 300, blankMs: 300, pendingMinMs: 400 }),
    );
    // Reach the pending (loader) phase at stayMs + blankMs.
    vi.advanceTimersByTime(600);
    expect(outlet.state()).toBe('pending');

    // Chain resolves only 50ms into the loader window.
    vi.advanceTimersByTime(50);
    deferred.resolve({
      kind: 'data',
      guardData: undefined,
    });
    await flush();
    // Still pending (must stay for 400ms total).
    expect(outlet.state()).toBe('pending');

    vi.advanceTimersByTime(350);
    expect(outlet.state()).toBe('loaded');
  });

  it('does not apply pendingMinMs when the chain resolves before pending appears', async () => {
    const { outlet } = setup();
    activate(
      outlet,
      makeMeta({ stayMs: 300, blankMs: 300, pendingMinMs: 400 }),
    );

    vi.advanceTimersByTime(599);
    deferred.resolve({
      kind: 'data',
      guardData: undefined,
    });
    await flush();

    expect(outlet.state()).toBe('loaded');
    vi.advanceTimersByTime(1000);
    expect(outlet.state()).toBe('loaded');
  });

  it.fails(
    'keeps pending visible for pendingMinMs before a final error',
    async () => {
      const { outlet } = setup();
      const exception = craftException({ _tag: 'LOAD_FAILED' });
      activate(
        outlet,
        makeMeta({
          stayMs: 300,
          blankMs: 300,
          pendingMinMs: 400,
          errorComponent: { component: ErrCmp },
        }),
      );

      vi.advanceTimersByTime(650);
      deferred.resolve({ kind: 'global', exception });
      await flush();

      expect(outlet.state()).toBe('pending');
      vi.advanceTimersByTime(350);
      await flush();
      expect(outlet.state()).toBe('error');
    },
  );

  it('ignores a late chain resolution after navigation cancellation', async () => {
    const { outlet } = setup();
    activate(outlet, makeMeta({ stayMs: 300, blankMs: 300 }));
    outlet.deactivate();
    await flush();

    deferred.resolve({
      kind: 'data',
      guardData: undefined,
    });
    await flush();

    expect(outlet.state()).toBe('idle');
    expect(outlet.targetComponent()).toBeNull();
    expect(outlet.displayedComponent()).toBeNull();
  });

  it('redirect outcome navigates and never renders the target', async () => {
    const { outlet, router } = setup();
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    activate(outlet, makeMeta());
    deferred.resolve({ kind: 'redirect', target: '/login' });
    await flush();
    expect(navigate).toHaveBeenCalledWith(
      '/login',
      expect.objectContaining({ replaceUrl: true }),
    );
    expect(outlet.targetComponent()).toBeNull();
    expect(outlet.state()).not.toBe('loaded');
  });

  it('stay outcome restores the previous URL', async () => {
    const { outlet, router } = setup();
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const previous = makeMatch(undefined);
    previous.pathname = '/home';
    (router as { url: string }).url = '/home';
    outlet.activateMatch(previous, CraftTestBed.inject(CraftInjector));
    expect(outlet.state()).toBe('loaded');

    (router as { url: string }).url = '/secret';
    outlet.activateMatch(
      makeMatch(makeMeta(), TargetCmp, {}, { pathname: '/secret' }),
      CraftTestBed.inject(CraftInjector),
    );
    deferred.resolve({ kind: 'stay' });
    await flush();
    expect(navigate).toHaveBeenCalledWith(
      '/home',
      expect.objectContaining({ replaceUrl: true }),
    );
    expect(navigate).not.toHaveBeenCalledWith('/secret');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.state()).toBe('stay');
  });

  it('global outcome feeds CRAFT_GLOBAL_ERROR and renders the error component', async () => {
    const { outlet } = setup();
    const exception = craftException({ _tag: 'USER_DISABLED' });
    activate(outlet, makeMeta({ errorComponent: { component: ErrCmp } }));
    deferred.resolve({ kind: 'global', exception });
    await flush();
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftGlobalError()()),
    ).toBe(exception);
    expect(outlet.errorComponent()).toBe(ErrCmp);
    expect(outlet.state()).toBe('error');
    expect(outlet.targetComponent()).toBeNull();
  });

  it('publishes a local rendered exception and clears it on navigation', async () => {
    const { outlet } = setup();
    const sink: CraftRouteSink = { initial: null };
    const exception = craftException(
      { _tag: 'USER_DISABLED' },
      { reason: 'policy' },
    );
    activate(outlet, makeMeta({ exceptionSinks: { USER_DISABLED: sink } }));
    deferred.resolve({
      kind: 'render',
      component: { component: ErrCmp },
      exception,
    });
    await flush();
    expect(readSink(sink)).toBe(exception);

    outlet.deactivate();
    expect(readSink(sink)).toBeNull();
  });

  describe('says in the activation event which handler component it mounted', () => {
    const exception = craftException({ _tag: 'REPORT_EMPTY' });

    async function publishedBy(
      outcome: RouteChainOutcome,
      meta: CraftRouteMeta = makeMeta(),
    ) {
      const { outlet } = setup();
      const tracker = CraftTestBed.runInCraftContext(() =>
        ɵinjectCraftRouteActivationTracker(),
      );
      const events: CraftRouteActivationEvent[] = [];
      tracker.subscribe((event) => events.push(event));
      activate(outlet, meta);
      deferred.resolve(outcome);
      await flushChain();
      return { outlet, events };
    }

    it('names the exception of a handler that rendered', async () => {
      const { events } = await publishedBy({
        kind: 'render',
        component: { component: ErrCmp },
        exception,
      });
      expect(events).toEqual([
        expect.objectContaining({
          outcome: 'failed',
          renderedException: 'REPORT_EMPTY',
        }),
      ]);
    });

    it('says nothing when the handler component cannot be loaded', async () => {
      const { events } = await publishedBy({
        kind: 'render',
        component: {
          loadComponent: () => Promise.reject(new Error('chunk gone')),
        },
        exception,
      });
      expect(events).toEqual([
        expect.objectContaining({ outcome: 'failed', error: 'chunk gone' }),
      ]);
      expect(events[0]).not.toHaveProperty('renderedException');
    });

    it('says nothing when the fallback error component renders for a crash', async () => {
      const { outlet, events } = await publishedBy(
        { kind: 'thrownError', error: exception },
        makeMeta({ errorComponent: { component: ErrCmp } }),
      );
      // A component IS on screen: only the handler's own one counts.
      expect(outlet.errorComponent()).toBe(ErrCmp);
      expect(events).toEqual([expect.objectContaining({ outcome: 'failed' })]);
      expect(events[0]).not.toHaveProperty('renderedException');
    });

    it('says nothing for a handler that asks for the global error component', async () => {
      const { outlet, events } = await publishedBy(
        { kind: 'global', exception },
        makeMeta({ errorComponent: { component: ErrCmp } }),
      );
      expect(outlet.errorComponent()).toBe(ErrCmp);
      expect(events).toEqual([expect.objectContaining({ outcome: 'failed' })]);
      expect(events[0]).not.toHaveProperty('renderedException');
    });
  });

  it('noop outcome renders the target', async () => {
    const { outlet } = setup();
    const meta = makeMeta();
    activate(outlet, meta);
    deferred.resolve({ kind: 'noop' });
    await flush();
    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
  });
});

describe('CraftRouterOutlet (meta chain via activateMatch)', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(): {
    outlet: CraftRouterOutletController;
    router: CraftRouterNavigationApi;
  } {
    const router = stubRouter();
    CraftTestBed.configureTestingModule({
      providers: [
        ...provideCraftRouter([]),
        provideCraftRouterRuntimeValue(router),
      ],
    });
    return {
      outlet: CraftTestBed.runInCraftContext(() =>
        createCraftRouterOutletController(),
      ),
      router,
    };
  }

  it('writes guard data into the route sink via activateMatch', async () => {
    const { outlet } = setup();
    const meta = makeMeta({
      stayMs: 0,
      blankMs: 0,
      guard: function* () {
        return { id: 42, name: 'Alice' };
      },
    });

    outlet.activateMatch(makeMatch(meta), CraftTestBed.inject(CraftInjector));
    await flushChain();

    expect(readSink(meta.guardDataSink!)).toEqual({ id: 42, name: 'Alice' });
    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
  });

  it('blocks activation when the guard returns false', async () => {
    const { outlet, router } = setup();
    const meta = makeMeta({
      stayMs: 0,
      blankMs: 0,
      guard: function* () {
        return false;
      },
    });

    outlet.activateMatch(makeMatch(meta), CraftTestBed.inject(CraftInjector));
    await flushChain();

    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(outlet.targetComponent()).toBeNull();
    expect(outlet.state()).not.toBe('loaded');
  });

  it('does not loop when a guard returns false on the initial URL', async () => {
    window.history.replaceState(null, '', '/secret');
    let guardRuns = 0;
    const meta = makeMeta({
      stayMs: 0,
      blankMs: 0,
      guard: function* () {
        guardRuns += 1;
        if (guardRuns > 8) {
          throw new Error('stay loop: guard re-entered on the committed URL');
        }
        return false;
      },
    });
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          {
            path: 'secret',
            component: TargetCmp,
            data: { [CRAFT_ROUTE_META]: meta },
          },
        ]),
      ],
    });
    const router = craftRouter();
    const navigate = vi.spyOn(router, 'navigateByUrl');
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    await flushChain();
    await flushChain();

    expect(guardRuns).toBe(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(outlet.targetComponent()).toBeNull();
    expect(outlet.state()).not.toBe('loaded');
    window.history.replaceState(null, '', '/');
  });

  it('stays when a parent without a component has canActivate false', async () => {
    window.history.replaceState(null, '', '/admin');
    let parentGuardRuns = 0;
    let childGuardRuns = 0;
    const parentMeta = makeMeta({
      stayMs: 0,
      blankMs: 0,
      guard: function* () {
        parentGuardRuns += 1;
        return false;
      },
    });
    const childMeta = makeMeta({
      stayMs: 0,
      blankMs: 0,
      guard: function* () {
        childGuardRuns += 1;
        return true;
      },
    });
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([
          {
            path: 'admin',
            data: { [CRAFT_ROUTE_META]: parentMeta },
            children: [
              {
                path: '',
                component: TargetCmp,
                data: { [CRAFT_ROUTE_META]: childMeta },
              },
            ],
          },
        ]),
      ],
    });
    const outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    await flushChain();

    expect(parentGuardRuns).toBe(1);
    expect(childGuardRuns).toBe(0);
    expect(outlet.targetComponent()).toBeNull();
    expect(outlet.state()).not.toBe('loaded');
    window.history.replaceState(null, '', '/');
  });

  it('writes generator guard data after yielding a craft service', async () => {
    type User = { id: number; name: string };
    const { OutletAuth, provideOutletAuth } = craftService(
      { name: 'OutletAuth', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('currentUser', { id: 7, name: 'Bob' } as User);
      },
    );
    const { outlet } = setup();
    const meta = makeMeta({
      stayMs: 0,
      blankMs: 0,
      guard: function* () {
        const auth = yield* OutletAuth();
        return auth.currentUser;
      },
    });

    outlet.activateMatch(
      makeMatch(meta, TargetCmp, { providers: [provideOutletAuth()] }),
      CraftTestBed.inject(CraftInjector),
    );
    await flushChain();

    expect(readSink(meta.guardDataSink!)).toEqual({ id: 7, name: 'Bob' });
    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
  });
});

describe('CraftRouterOutlet (view transitions)', () => {
  let deferred: {
    promise: Promise<RouteChainOutcome>;
    resolve: (outcome: RouteChainOutcome) => void;
  };
  let vtCalls: Array<() => void>;

  function setup(
    opts: {
      delayTransitions?: boolean;
      skipBlank?: boolean;
      a11yFocus?: boolean;
    } = {},
  ): {
    outlet: CraftRouterOutletController;
  } {
    let resolve!: (outcome: RouteChainOutcome) => void;
    const promise = new Promise<RouteChainOutcome>((r) => (resolve = r));
    deferred = { promise, resolve };
    vtCalls = [];

    CraftTestBed.configureTestingModule({
      providers: [
        ...provideCraftRouter([]),
        provideCraftRouterRuntimeValue(stubRouter()),
        ...(opts.a11yFocus ? [provideCraftA11yNavigationFocus(true)] : []),
        serviceRuntimeOverrides({
          CraftRouteChainRunner: () => deferred.promise,
          CraftViewTransitionsEnabled: true,
          CraftViewTransitionSkipBlank: opts.skipBlank ?? false,
          // Capture the swap callback, then run it (so the DOM still updates).
          CraftStartViewTransition: (cb: () => void) => {
            vtCalls.push(cb);
            if (!opts.delayTransitions) {
              cb();
            }
          },
        }),
      ],
    });

    return {
      outlet: CraftTestBed.runInCraftContext(() =>
        createCraftRouterOutletController(),
      ),
    };
  }

  function activate(outlet: CraftRouterOutletController, meta: CraftRouteMeta) {
    outlet.activateMatch(makeMatch(meta), CraftTestBed.inject(CraftInjector));
  }

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the first page without a view transition: nothing is on screen to animate from', async () => {
    const { outlet } = setup();
    activate(outlet, makeMeta());
    deferred.resolve({
      kind: 'data',
      guardData: undefined,
    });
    await flush();

    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    expect(outlet.displayedComponent()).toBe(TargetCmp);
    expect(vtCalls).toHaveLength(0);
  });

  it('routes the swap of a displayed page through CRAFT_START_VIEW_TRANSITION', async () => {
    const { outlet } = setup();
    outlet.activateMatch(
      makeMatch(undefined, ParentCmp, { path: '' }),
      CraftTestBed.inject(CraftInjector),
    );
    await flush();
    expect(outlet.displayedComponent()).toBe(ParentCmp);
    expect(vtCalls).toHaveLength(0);

    activate(outlet, makeMeta());
    deferred.resolve({
      kind: 'data',
      guardData: undefined,
    });
    await flush();

    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(TargetCmp);
    // The target mount went through the seam.
    expect(vtCalls.length).toBeGreaterThanOrEqual(1);
  });

  it('moves the focus after the swap, not when the transition is requested', async () => {
    const main = document.createElement('main');
    document.body.appendChild(main);
    const { outlet } = setup({ delayTransitions: true, a11yFocus: true });
    try {
      outlet.activateMatch(
        makeMatch(undefined, ParentCmp, { path: '' }),
        CraftTestBed.inject(CraftInjector),
      );
      await flush();
      // The first activation never moves the focus.
      expect(document.activeElement).not.toBe(main);

      outlet.activateMatch(
        makeMatch(undefined, TargetCmp),
        CraftTestBed.inject(CraftInjector),
      );
      await flush();
      // The browser has not swapped the page yet.
      expect(vtCalls).toHaveLength(1);
      expect(outlet.displayedComponent()).toBe(ParentCmp);
      expect(document.activeElement).not.toBe(main);

      vtCalls[0]!();
      await flush();
      expect(outlet.displayedComponent()).toBe(TargetCmp);
      expect(document.activeElement).toBe(main);
    } finally {
      main.remove();
    }
  });

  it('ignores a delayed swap from an activation that navigation already replaced', async () => {
    const { outlet } = setup({ delayTransitions: true });
    const first = {
      ...makeMatch(undefined, TargetCmp, { path: ':photoId' }),
      params: { photoId: 'aurora' },
    };
    const second = makeMatch(undefined, ParentCmp, { path: '' });

    // The first display is not a swap: it does not go through the seam.
    outlet.activateMatch(
      makeMatch(undefined, ChildCmp, { path: 'start' }),
      CraftTestBed.inject(CraftInjector),
    );
    await flush();
    expect(vtCalls).toHaveLength(0);

    outlet.activateMatch(first, CraftTestBed.inject(CraftInjector));
    await flush();
    outlet.activateMatch(second, CraftTestBed.inject(CraftInjector));
    await flush();

    expect(vtCalls).toHaveLength(2);
    vtCalls[1]!();
    vtCalls[0]!();

    expect(outlet.targetComponent()).toBe(ParentCmp);
    expect(outlet.displayedComponent()).toBe(ParentCmp);
    expect(outlet.displayedProps()).toEqual({});
  });

  it('animates the swap from the pending component of a first activation to its page', async () => {
    const pending = { name: 'FunctionalPending' };
    const { outlet } = setup();
    activate(
      outlet,
      makeMeta({
        stayMs: 0,
        blankMs: 0,
        pendingComponent: craftRouteTarget(pending),
      }),
    );
    await flush();
    vi.advanceTimersByTime(0);
    // Nothing was on screen before the pending component: a plain swap.
    expect(outlet.displayedTarget()).toEqual({
      kind: 'craft',
      component: pending,
    });
    expect(vtCalls).toHaveLength(0);

    deferred.resolve({ kind: 'data', guardData: undefined });
    await flush();
    expect(outlet.displayedComponent()).toBe(TargetCmp);
    expect(vtCalls).toHaveLength(1);
  });

  it('does not show a page whose live guard refuses before the browser swaps it in', async () => {
    const allowed = signal(true);
    const login = { __craftUrlTree: true as const, toString: () => '/login' };
    const { outlet } = setup({ delayTransitions: true });
    outlet.activateMatch(
      makeMatch(undefined, ParentCmp, { path: '' }),
      CraftTestBed.inject(CraftInjector),
    );
    await flush();

    activate(
      outlet,
      makeMeta({
        reactiveGuards: true,
        guard: function* () {
          return allowed() ? true : login;
        },
      }),
    );
    deferred.resolve({ kind: 'data', guardData: undefined });
    await flush();
    // Admitted, and waiting for the browser to swap it in.
    expect(vtCalls).toHaveLength(1);
    expect(outlet.displayedComponent()).toBe(ParentCmp);

    allowed.set(false);
    await flush();

    vtCalls[0]!();
    expect(outlet.displayedComponent()).toBe(ParentCmp);
    expect(outlet.state()).not.toBe('loaded');
  });

  it('leaves the focus where it is when the swap was overtaken', async () => {
    const main = document.createElement('main');
    const field = document.createElement('input');
    document.body.append(main, field);
    const { outlet } = setup({ delayTransitions: true, a11yFocus: true });
    try {
      outlet.activateMatch(
        makeMatch(undefined, ParentCmp, { path: '' }),
        CraftTestBed.inject(CraftInjector),
      );
      await flush();
      outlet.activateMatch(
        makeMatch(undefined, TargetCmp),
        CraftTestBed.inject(CraftInjector),
      );
      await flush();
      expect(vtCalls).toHaveLength(1);

      // The outlet is left before the browser swaps the page in.
      outlet.deactivate();
      await flush();
      field.focus();

      vtCalls[0]!();
      await flush();
      expect(outlet.displayedComponent()).toBeNull();
      expect(document.activeElement).toBe(field);
    } finally {
      main.remove();
      field.remove();
    }
  });

  it('does not run the swap of a pending component once the activation was refused', async () => {
    const pending = { name: 'FunctionalPending' };
    const { outlet } = setup({ delayTransitions: true });
    // At the address of the router: the refusal below has nowhere to go back to.
    outlet.activateMatch(
      makeMatch(undefined, ParentCmp, { path: '' }, { pathname: '/' }),
      CraftTestBed.inject(CraftInjector),
    );
    await flush();
    expect(outlet.displayedComponent()).toBe(ParentCmp);

    activate(
      outlet,
      makeMeta({
        stayMs: 0,
        blankMs: 0,
        pendingComponent: craftRouteTarget(pending),
      }),
    );
    await flush();
    vi.advanceTimersByTime(0);
    // The browser has not swapped the pending component in yet.
    expect(outlet.state()).toBe('pending');
    expect(vtCalls).toHaveLength(1);

    // Refused with nowhere to go back to: the outlet is left empty.
    deferred.resolve({ kind: 'stay' });
    await flush();
    expect(outlet.state()).toBe('idle');
    expect(outlet.displayedTarget()).toBeNull();

    vtCalls[0]!();
    expect(outlet.displayedTarget()).toBeNull();
    expect(outlet.displayedComponent()).toBeNull();
    expect(outlet.state()).toBe('idle');
  });

  it('skips the blank phase for a withLoaderViewTransitionImage route (stay → pending)', () => {
    const { outlet } = setup();
    activate(
      outlet,
      makeMeta({
        stayMs: 300,
        blankMs: 300,
        withLoaderViewTransitionImage: true,
      }),
    );
    expect(outlet.state()).toBe('stay');

    vi.advanceTimersByTime(299);
    expect(outlet.state()).toBe('stay');
    // At stayMs it jumps straight to pending — no blank in between.
    vi.advanceTimersByTime(1);
    expect(outlet.state()).toBe('pending');
  });

  it('still walks through blank for a route that did not opt in', () => {
    const { outlet } = setup();
    activate(outlet, makeMeta({ stayMs: 300, blankMs: 300 }));

    vi.advanceTimersByTime(300);
    expect(outlet.state()).toBe('blank');
    vi.advanceTimersByTime(300);
    expect(outlet.state()).toBe('pending');
  });

  it('skipBlank option skips blank for every route', () => {
    const { outlet } = setup({ skipBlank: true });
    activate(outlet, makeMeta({ stayMs: 300, blankMs: 300 }));

    vi.advanceTimersByTime(300);
    expect(outlet.state()).toBe('pending');
  });

  it('has already swapped the displayed DOM when the view-transition callback returns', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    // oxlint-disable-next-line prefer-const -- the provider callback closes over the controller before it is created.
    let outlet!: CraftRouterOutletController;
    let swaps = 0;

    CraftTestBed.configureTestingModule({
      providers: [
        ...provideCraftRouter([]),
        provideCraftRouterRuntimeValue(stubRouter()),
        serviceRuntimeOverrides({
          CraftViewTransitionsEnabled: true,
          CraftSyncTemplateFlush: () => {
            host.textContent =
              outlet.displayedComponent() === TargetCmp ? 'target' : 'before';
          },
          CraftStartViewTransition: (cb: () => void) => {
            expect(host.textContent).toBe('before');
            cb();
            swaps += 1;
            expect(host.textContent).toBe('target');
          },
        }),
      ],
    });

    outlet = CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
    // The first display is a plain swap: only the next one is a transition.
    outlet.activateMatch(
      makeMatch(undefined, ParentCmp, { path: '' }),
      CraftTestBed.inject(CraftInjector),
    );
    expect(host.textContent).toBe('before');
    expect(swaps).toBe(0);

    outlet.activateMatch(
      makeMatch(undefined),
      CraftTestBed.inject(CraftInjector),
    );
    expect(swaps).toBe(1);
    expect(host.textContent).toBe('target');
    host.remove();
  });
});

describe('collectMatchProps', () => {
  it('merges parent params and data before the leaf segment', () => {
    const parent: CraftCompiledRoute = {
      path: 'team/:teamId',
      data: { someParentRouteData: 'foo' },
    };
    const leaf: CraftCompiledRoute = {
      path: 'user/:userId',
      data: { craftComponent: () => undefined },
    };
    const match: CraftMatch = {
      pathname: '/team/100/user/42',
      search: '?tab=info',
      hash: '',
      params: { teamId: '100', userId: '42' },
      queryParams: { tab: 'info' },
      route: leaf,
      routes: [parent, leaf],
      data: { someParentRouteData: 'foo', craftComponent: () => undefined },
    };

    expect(collectMatchProps(match)).toEqual({
      teamId: '100',
      someParentRouteData: 'foo',
      userId: '42',
      tab: 'info',
    });
  });

  it('falls back to the leaf params when there is a single route', () => {
    const route: CraftCompiledRoute = {
      path: 'user/:userId',
      data: { label: 'solo' },
    };
    const match: CraftMatch = {
      pathname: '/user/7',
      search: '',
      hash: '',
      params: { userId: '7' },
      queryParams: {},
      route,
      routes: [route],
      data: { label: 'solo' },
    };

    expect(collectMatchProps(match)).toEqual({
      userId: '7',
      label: 'solo',
    });
  });
});

describe('resolveComponentInput', () => {
  it('passes through an eager component type', async () => {
    expect(await resolveComponentInput({ component: TargetCmp })).toBe(
      TargetCmp,
    );
  });

  it('resolves a lazy () => import() loader to its default export', async () => {
    expect(
      await resolveComponentInput({
        loadComponent: () => Promise.resolve({ default: TargetCmp }),
      }),
    ).toBe(TargetCmp);
  });

  it('returns null for no component', async () => {
    expect(await resolveComponentInput(null)).toBeNull();
  });

  it('passes through an eager Craft target', async () => {
    const target = craftRouteTarget({ name: 'FunctionalError' });
    expect(await resolveComponentInput({ component: target })).toBe(target);
  });
});

// Effects run synchronously, so a state published as several writes wakes a reader on
// each one. Every case notes what an effect sees on each of its runs: a change of the
// outlet is ONE run, showing a state that exists, never a mixture of two.
describe('CraftRouterOutlet publishing a change', () => {
  let deferred: {
    promise: Promise<RouteChainOutcome>;
    resolve: (outcome: RouteChainOutcome) => void;
  };

  function setup(): CraftRouterOutletController {
    let resolve!: (outcome: RouteChainOutcome) => void;
    const promise = new Promise<RouteChainOutcome>((r) => (resolve = r));
    deferred = { promise, resolve };
    CraftTestBed.configureTestingModule({
      providers: [
        ...provideCraftRouter([]),
        provideCraftRouterRuntimeValue(stubRouter()),
        serviceRuntimeOverrides({
          CraftRouteChainRunner: () => deferred.promise,
        }),
      ],
    });
    return CraftTestBed.runInCraftContext(() =>
      createCraftRouterOutletController(),
    );
  }

  function witness(read: () => string): { seen: string[]; stop(): void } {
    const seen: string[] = [];
    const watch = CraftTestBed.runInCraftContext(() =>
      craftWatch(() => {
        seen.push(read());
      }),
    );
    seen.length = 0;
    return { seen, stop: () => watch.destroy() };
  }

  const name = (value: unknown) =>
    (value as { name?: string } | null | undefined)?.name ?? '-';

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('announces a plain route as loaded together with its component', () => {
    const outlet = setup();
    const { seen, stop } = witness(
      () => `${name(outlet.targetComponent())}:${outlet.state()}`,
    );

    outlet.activateMatch(
      makeMatch(undefined),
      CraftTestBed.inject(CraftInjector),
    );

    expect(seen).toEqual(['TargetCmp:loaded']);
    stop();
  });

  it('publishes the guard data of a route before the page uses it', async () => {
    const outlet = setup();
    const meta = makeMeta({ stayMs: 0, blankMs: 0 });
    outlet.activateMatch(makeMatch(meta), CraftTestBed.inject(CraftInjector));
    const { seen, stop } = witness(() => String(readSink(meta.guardDataSink!)));

    deferred.resolve({
      kind: 'data',
      guardData: 'guard',
    });
    await flush();

    expect(seen).toEqual(['guard']);
    stop();
  });

  it('clears every exception sink of a route as one step', () => {
    const outlet = setup();
    const first = { initial: 'first' };
    const second = { initial: 'second' };
    const meta = makeMeta({ exceptionSinks: { FIRST: first, SECOND: second } });
    const { seen, stop } = witness(
      () => `${String(readSink(first))}/${String(readSink(second))}`,
    );

    outlet.activateMatch(makeMatch(meta), CraftTestBed.inject(CraftInjector));

    expect(seen).toEqual(['null/null']);
    stop();
  });

  it('blanks the previous page and the state together', () => {
    const outlet = setup();
    outlet.displayedComponent.set(ErrCmp);
    outlet.activateMatch(
      makeMatch(makeMeta({ stayMs: 300, blankMs: 300 })),
      CraftTestBed.inject(CraftInjector),
    );
    const { seen, stop } = witness(
      () => `${outlet.state()}:${name(outlet.displayedComponent())}`,
    );

    vi.advanceTimersByTime(300);

    expect(seen).toEqual(['blank:-']);
    stop();
  });

  it('gives the error component and its target as one step', async () => {
    const outlet = setup();
    outlet.activateMatch(
      makeMatch(
        makeMeta({
          stayMs: 0,
          blankMs: 0,
          errorComponent: { component: ErrCmp },
        }),
      ),
      CraftTestBed.inject(CraftInjector),
    );
    const { seen, stop } = witness(
      () =>
        `${name(outlet.errorComponent())}:${outlet.errorTarget() ? 'target' : '-'}`,
    );

    deferred.resolve({
      kind: 'global',
      exception: craftException({ _tag: 'USER_DISABLED' }),
    });
    await flush();

    expect(seen).toEqual(['ErrCmp:target']);
    stop();
  });

  it('drops a deactivated page, its state and its components as one step', async () => {
    const outlet = setup();
    outlet.activateMatch(
      makeMatch(undefined),
      CraftTestBed.inject(CraftInjector),
    );
    const { seen, stop } = witness(() =>
      [
        outlet.state(),
        name(outlet.displayedComponent()),
        outlet.displayedTarget() ? 'target' : '-',
        name(outlet.targetComponent()),
      ].join(':'),
    );

    outlet.deactivate();
    await flush();

    expect(seen).toEqual(['idle:-:-:-']);
    stop();
  });
});
