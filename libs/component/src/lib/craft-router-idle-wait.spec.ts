// @vitest-environment jsdom
import {
  craftRoute,
  craftRoutes,
  craftComputed,
  craftRouteTarget,
  craftService,
  craftSignal,
  craftUntilSettled,
  provideCraftProduction,
  provideCraftRouter,
  query,
  withPendingComponent,
} from '@craft-ts/core';
import {
  ɵCraftErrorHandler,
  ɵinjectCraftRouterRuntime,
} from '@craft-ts/core/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';
import { runInCraftContext } from './host-runtime';
import { renderCraftComponent } from './testing';

const profileId = craftSignal<string | undefined>(undefined);
let loaderMs = 0;

const { IdleMe } = craftService(
  { name: 'IdleMe', providedIn: 'global' },
  function* () {
    yield* query('idleProfile', {
      params: () => profileId(),
      loader: async () => {
        await new Promise((resolve) => setTimeout(resolve, loaderMs));
        return { who: 'ada' };
      },
    });
  },
);

const otherId = craftSignal<string | undefined>(undefined);
const { IdleOther } = craftService(
  { name: 'IdleOther', providedIn: 'global' },
  function* () {
    yield* query('idleProfile', {
      params: () => otherId(),
      loader: async () => ({ who: 'grace' }),
    });
  },
);

// An identifier may refuse params which are there.
const { IdleById } = craftService(
  { name: 'IdleById', providedIn: 'global' },
  function* () {
    yield* query(
      'idleById',
      {
        params: () => 'ada',
        identifier: () => undefined as string | undefined as string,
        loader: async () => ({ who: 'ada' }),
      },
      function* ({ settledState }) {
        yield* craftComputed('who', function* () {
          return (yield* settledState()).who;
        });
      },
    );
  },
);

// A healthy application: a loader waits for something nobody started yet.
const { IdleSave } = craftService(
  { name: 'IdleSave', providedIn: 'global' },
  function* () {
    const draft = yield* query('idleDraft', {
      params: () => undefined as string | undefined,
      loader: async ({ params }) => params,
    });
    yield* query('idleAfterSave', {
      params: () => 'ada',
      loader: function* () {
        return yield* craftUntilSettled(draft);
      },
    });
  },
);

const Home = craftComponent('IdleHome', () => p('home'));
const Page = craftComponent('IdlePage', () => p('page'));
const Loading = craftComponent('IdleLoading', () => p('pending'));
const App = craftComponent('IdleApp', () => div([CraftRouterOutlet()]));
const afterSave = {
  component: Page,
  canActivate: function* () {
    yield* IdleSave();
    return true;
  },
};

const { idleChildRoutes } = craftRoutes('idleChild', [
  { path: '', component: Page },
]);

const waits = {
  craftUntilSettled: {
    component: Page,
    canActivate: function* () {
      yield* craftUntilSettled((yield* IdleMe()).idleProfile);
      return true;
    },
  },
  'settledValue()': {
    component: Page,
    canActivate: function* () {
      yield* (yield* IdleMe()).idleProfile.settledValue();
      return true;
    },
  },
  canMatch: {
    component: Page,
    canMatch: function* () {
      yield* craftUntilSettled((yield* IdleMe()).idleProfile);
      return true;
    },
  },
  holdUntil: {
    component: Page,
    holdUntil: function* () {
      return (yield* IdleMe()).idleProfile;
    },
  },
  loadChildren: {
    loadChildren: function* () {
      yield* craftUntilSettled((yield* IdleMe()).idleProfile);
      return idleChildRoutes;
    },
  },
};

const redirects = {
  craftUntilSettled: {
    redirectTo: function* () {
      yield* craftUntilSettled((yield* IdleMe()).idleProfile);
      return '/away';
    },
  },
  'settledValue()': {
    redirectTo: function* () {
      yield* (yield* IdleMe()).idleProfile.settledValue();
      return '/away';
    },
  },
};

const routesWith = (extra: object) =>
  (
    craftRoutes('idleWait', [
      craftRoute('', { component: Home }),
      craftRoute('x', {
        ...extra,
        pendingComponent: craftRouteTarget(Loading),
      } as never),
      craftRoute('away', { component: Home }),
    ] as never) as never as { idleWaitRoutes: { toRoutes(): never[] } }
  ).idleWaitRoutes.toRoutes();

const serverRender = (routes: never[], providers: unknown[] = []) =>
  renderCraft({
    config: uncheckedAppConfig({
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(routes),
        ...(providers as never[]),
      ],
    }),
    url: '/x',
    timeoutMs: 200,
  });

describe('a route waiting for an idle query', () => {
  let destroy: (() => void) | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/');
    profileId.set(undefined);
    loaderMs = 0;
  });
  afterEach(() => {
    destroy?.();
    destroy = undefined;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const open = async (
    extra: object,
    more: unknown[] = [],
    from?: string,
    how: 'navigate' | 'preload' = 'navigate',
  ) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const reports: unknown[] = [];
    const view = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: [
        ...(provideCraftRouter(routesWith(extra)) as never as unknown[]),
        {
          provide: ɵCraftErrorHandler,
          useValue: { handleError: (error: unknown) => reports.push(error) },
        },
        ...more,
      ] as never,
    });
    destroy = () => view.destroy();
    const router = runInCraftContext(
      view.injector,
      () => ɵinjectCraftRouterRuntime()!,
    ) as unknown as {
      navigateByUrl(url: string): Promise<boolean>;
      preload(url: string): Promise<void>;
    };
    const after = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await view.flush();
    };
    await after(0);
    const navigation = { result: undefined as boolean | undefined };
    const go = (url: string) =>
      void router.navigateByUrl(url).then((ok) => (navigation.result = ok));
    if (from) {
      go(from);
      await after(0);
      navigation.result = undefined;
    }
    if (how === 'preload') void router.preload('/x');
    else go('/x');
    const text = () => view.element.textContent;
    const preload = () => void router.preload('/x');
    return { warn, reports, after, go, preload, text, navigation };
  };

  it.each(Object.entries(waits))(
    '%s says it once, then still goes on when the params come',
    async (_name, extra) => {
      const page = await open(extra);
      await page.after(4_900);
      expect(page.warn).not.toHaveBeenCalled();
      await page.after(200);
      expect(page.warn).toHaveBeenCalledTimes(1);
      const [message] = page.warn.mock.calls[0]!;
      expect(message).toContain('"idleProfile"');
      expect(message).toContain(`route "${routeIn(_name)}"`);
      expect(message).toContain('it is idle, so nothing is loading it');
      await page.after(60_000);
      expect(page.warn).toHaveBeenCalledTimes(1);
      expect(page.navigation.result).toBeUndefined();

      profileId.set('ada');
      await page.after(1_000);
      expect(page.text()).toBe('page');
      expect(page.navigation.result).toBe(true);
      expect(page.reports).toEqual([]);
    },
  );

  it.each(Object.entries(waits))(
    '%s says nothing when the params come in time',
    async (_name, extra) => {
      const page = await open(extra);
      await page.after(4_000);
      profileId.set('ada');
      await page.after(60_000);
      expect(page.text()).toBe('page');
      expect(page.warn).not.toHaveBeenCalled();
    },
  );

  it('says nothing of a long loading wait', async () => {
    profileId.set('ada');
    loaderMs = 30_000;
    const page = await open(waits.craftUntilSettled);
    await page.after(29_000);
    expect(page.text()).toBe('pending');
    expect(page.warn).not.toHaveBeenCalled();
  });

  it('leaves no timer once the application is destroyed', async () => {
    const page = await open(waits.craftUntilSettled);
    await page.after(1_000);
    destroy!();
    destroy = undefined;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(page.warn).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(Object.entries(waits).filter(([name]) => name !== 'loadChildren'))(
    '%s says nothing of a navigation given up for another',
    async (_name, extra) => {
      const page = await open(extra);
      await page.after(1_000);
      page.go('/away');
      await page.after(60_000);
      expect(page.text()).toBe('home');
      expect(page.warn).not.toHaveBeenCalled();
    },
  );

  it.each(Object.entries(redirects))(
    'a redirectTo waiting by %s says it once',
    async (_name, extra) => {
      const page = await open(extra);
      await page.after(60_000);
      expect(page.warn).toHaveBeenCalledTimes(1);
      expect(page.warn.mock.calls[0]![0]).toContain('route "/x"');
    },
  );

  it.each(Object.entries(redirects))(
    'a redirectTo waiting by %s says nothing once left, however often',
    async (_name, extra) => {
      const page = await open(extra);
      for (let visit = 0; visit < 3; visit++) {
        await page.after(1_000);
        page.go('/away');
        await page.after(10);
        page.go('/x');
      }
      await page.after(1_000);
      page.go('/away');
      await page.after(60_000);
      expect(page.text()).toBe('home');
      expect(page.warn).not.toHaveBeenCalled();
    },
  );

  // Nothing of it is left behind by the preload which replaces it.
  it('says it once of a preload asked twice', async () => {
    const page = await open(waits.craftUntilSettled, [], '/away', 'preload');
    await page.after(1_000);
    page.preload();
    await page.after(60_000);
    expect(page.warn).toHaveBeenCalledTimes(1);
  });

  it('says nothing of a wait no route asked for', async () => {
    const page = await open(afterSave);
    await page.after(60_000);
    expect(page.text()).toBe('page');
    expect(page.warn).not.toHaveBeenCalled();
  });

  it('says nothing of it while the route waits for the loader', async () => {
    const page = await open({
      component: Page,
      canActivate: function* () {
        yield* craftUntilSettled((yield* IdleSave()).idleAfterSave);
        return true;
      },
    });
    await page.after(60_000);
    expect(page.text()).toBe('pending');
    expect(page.warn).not.toHaveBeenCalled();
  });

  it('says of a query by identifier that nothing is loading it', async () => {
    const page = await open({
      component: Page,
      canActivate: function* () {
        yield* (yield* IdleById()).idleById.who();
        return true;
      },
    });
    await page.after(6_000);
    expect(page.warn).toHaveBeenCalledTimes(1);
    const [message] = page.warn.mock.calls[0]!;
    expect(message).toContain('"idleById"');
    expect(message).toContain('nothing is loading it');
    expect(message).toContain('identifier()');
    expect(message).not.toContain('has no params');
  });

  // The diagnostic belongs to the routes: a resource does not carry it.
  it('a server render does not name a wait no route asked for', async () => {
    vi.useRealTimers();
    await expect(
      serverRender(
        routesWith({
          component: Page,
          canActivate: function* () {
            yield* craftUntilSettled((yield* IdleSave()).idleAfterSave);
            return true;
          },
        }),
      ),
    ).rejects.toThrow(/^Craft SSR timed out after 200ms\.$/);
  });

  // The load of a collection is kept for the next visit: it still waits.
  it('still says the wait of a loadChildren left for another page', async () => {
    const page = await open(waits.loadChildren);
    await page.after(1_000);
    page.go('/away');
    await page.after(60_000);
    expect(page.text()).toBe('home');
    expect(page.warn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['development', [], 1],
    ['production', [provideCraftProduction()], 0],
  ] as const)(
    'programs its timer in %s only when it may warn',
    async (_mode, providers, count) => {
      const timers = vi.spyOn(globalThis, 'setTimeout');
      const page = await open(waits.craftUntilSettled, [...providers]);
      await page.after(1_000);
      expect(
        timers.mock.calls.filter(([, delay]) => delay === 5_000),
      ).toHaveLength(count);
      await page.after(60_000);
      expect(page.warn).toHaveBeenCalledTimes(count);
    },
  );

  it('names the address asked for, not the page left', async () => {
    const page = await open(waits.craftUntilSettled, [], '/away');
    await page.after(6_000);
    expect(page.warn).toHaveBeenCalledTimes(1);
    expect(page.warn.mock.calls[0]![0]).toContain('route "/x"');
  });

  it('names the address preloaded, not the page shown', async () => {
    const page = await open(waits.craftUntilSettled, [], '/away', 'preload');
    await page.after(6_000);
    expect(page.text()).toBe('home');
    expect(page.warn).toHaveBeenCalledTimes(1);
    expect(page.warn.mock.calls[0]![0]).toContain('route "/x"');
  });

  it.each(Object.entries(waits))(
    'a server render held by %s names the query and why',
    async (_name, extra) => {
      vi.useRealTimers();
      await expect(serverRender(routesWith(extra))).rejects.toThrow(
        /"idleProfile".*is idle: nothing is loading it/,
      );
    },
  );

  it('a server render names the wait in production too', async () => {
    vi.useRealTimers();
    await expect(
      serverRender(routesWith(waits.craftUntilSettled), [
        provideCraftProduction(),
      ]),
    ).rejects.toThrow(/"idleProfile".*is idle: nothing is loading it/);
  });

  // A hold above and a guard below wait at once, for queries of one name.
  it('keeps naming a wait when another, worded alike, ends', async () => {
    vi.useRealTimers();
    const routes = (
      craftRoutes('idleTwice', [
        craftRoute('x', {
          component: App,
          holdUntil: function* () {
            return (yield* IdleOther()).idleProfile;
          },
          children: (
            craftRoutes('idleBelow', [
              craftRoute('', waits.craftUntilSettled as never),
            ] as never) as never as {
              idleBelowRoutes: { toRoutes(): never[] };
            }
          ).idleBelowRoutes.toRoutes(),
        } as never),
      ] as never) as never as { idleTwiceRoutes: { toRoutes(): never[] } }
    ).idleTwiceRoutes.toRoutes();
    setTimeout(() => otherId.set('grace'), 50);
    await expect(serverRender(routes)).rejects.toThrow(
      /"idleProfile".*is idle: nothing is loading it/,
    );
    expect(otherId()).toBe('grace');
  });
});

it.each<[string, object, unknown[]]>([
  ['its route', { pendingComponent: Loading }, []],
  [
    'its route, in production',
    { pendingComponent: Loading },
    [provideCraftProduction()],
  ],
  ['the application', {}, [withPendingComponent(Loading)]],
  [
    'a lazy import',
    { pendingComponent: async () => ({ default: Loading }) },
    [],
  ],
])(
  'shows a bare component given as pending screen to %s',
  async (_name, extra, features) => {
    profileId.set(undefined);
    window.history.replaceState(null, '', '/');
    const { bareRoutes } = craftRoutes('bare', [
      craftRoute('x', {
        component: Page,
        canActivate: waits.craftUntilSettled.canActivate,
        stayMs: 0,
        blankMs: 0,
        ...extra,
      } as never),
    ] as never) as never as { bareRoutes: { toRoutes(): never[] } };
    const view = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: [
        ...(provideCraftRouter(
          bareRoutes.toRoutes(),
          ...(features as never[]),
        ) as never as unknown[]),
      ] as never,
    });
    const router = runInCraftContext(
      view.injector,
      () => ɵinjectCraftRouterRuntime()!,
    ) as unknown as { navigateByUrl(url: string): Promise<boolean> };
    void router.navigateByUrl('/x');
    await vi.waitFor(async () => {
      await view.flush();
      expect(view.element.textContent).toBe('pending');
    });
    view.destroy();
  },
);

// `loadChildren` knows the path it is declared on, the others the address.
function routeIn(name: string): string {
  return name === 'loadChildren' ? 'x' : '/x';
}
