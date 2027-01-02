// @vitest-environment jsdom
import {
  craftRoute,
  craftRoutes,
  craftRouteTarget,
  craftService,
  craftSignal,
  craftUntilSettled,
  provideCraftProduction,
  provideCraftRouter,
  query,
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

const Home = craftComponent('IdleHome', () => p('home'));
const Page = craftComponent('IdlePage', () => p('page'));
const Loading = craftComponent('IdleLoading', () => p('pending'));
const App = craftComponent('IdleApp', () => div([CraftRouterOutlet()]));
const { idleChildRoutes } = craftRoutes('idleChild', [
  craftRoute('', { component: Page }),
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

  const open = async (extra: object, more: unknown[] = []) => {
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
    ) as unknown as { navigateByUrl(url: string): Promise<boolean> };
    const after = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await view.flush();
    };
    await after(0);
    const navigation = { result: undefined as boolean | undefined };
    const go = (url: string) =>
      void router.navigateByUrl(url).then((ok) => (navigation.result = ok));
    go('/x');
    const text = () => view.element.textContent;
    return { warn, reports, after, go, text, navigation };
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
      expect(message).toContain('has no params');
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

  // The load of a collection is kept for the next visit: it still waits.
  it('still says the wait of a loadChildren left for another page', async () => {
    const page = await open(waits.loadChildren);
    await page.after(1_000);
    page.go('/away');
    await page.after(60_000);
    expect(page.text()).toBe('home');
    expect(page.warn).toHaveBeenCalledTimes(1);
  });

  it('says nothing in production', async () => {
    const page = await open(waits.craftUntilSettled, [
      provideCraftProduction(),
    ]);
    await page.after(60_000);
    expect(page.warn).not.toHaveBeenCalled();
  });

  it.each(Object.entries(waits))(
    'a server render held by %s names the query and why',
    async (_name, extra) => {
      vi.useRealTimers();
      await expect(
        renderCraft({
          config: uncheckedAppConfig({
            providers: [
              provideCraftRootComponent(App),
              provideCraftRouter(routesWith(extra)),
            ],
          }),
          url: '/x',
          timeoutMs: 200,
        }),
      ).rejects.toThrow(/"idleProfile".*is idle: it has no params/);
    },
  );
});

it('refuses a bare component as pendingComponent', () => {
  const { bareRoutes } = craftRoutes('bare', [
    craftRoute('x', { component: Page, pendingComponent: Loading }),
  ]);
  expect(() => bareRoutes.toRoutes()).toThrow(
    'pendingComponent takes craftRouteTarget(IdleLoading)',
  );
});

// `loadChildren` knows the path it is declared on, the others the address.
function routeIn(name: string): string {
  return name === 'loadChildren' ? 'x' : '/x';
}
