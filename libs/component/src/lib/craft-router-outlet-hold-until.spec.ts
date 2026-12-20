// @vitest-environment jsdom
import {
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  craftService,
  craftSleep,
  craftRouteTarget,
  provideCraftRouter,
  query,
} from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { runInCraftContext } from './host-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { loadCraftComponent } from './bridge';
import { div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

// What the loaders do, per test.
const behavior = {
  loads: [] as string[],
  reportMs: 300,
  auditMs: 300,
  empty: false,
};

// The query judges its own result: an empty report is an exception of the
// query, valid for every consumer — not a decision of the route.
const { HoldReport } = craftService(
  { name: 'HoldReport', providedIn: 'global' },
  function* () {
    yield* query('holdReport', {
      params: () => true as const,
      loader: function* () {
        behavior.loads.push('report');
        yield* craftSleep(behavior.reportMs);
        return behavior.empty
          ? craftException({ _tag: 'REPORT_EMPTY' })
          : { totalUsers: 12 };
      },
    });
  },
);

const { HoldAudit } = craftService(
  { name: 'HoldAudit', providedIn: 'global' },
  function* () {
    yield* query('holdAudit', {
      params: () => true as const,
      loader: function* () {
        behavior.loads.push('audit');
        yield* craftSleep(behavior.auditMs);
        return { entries: 3 };
      },
    });
  },
);

// The same query, but PROVIDED BY THE ROUTE (`withProviders`) instead of global:
// its instance lives in the injector of the route, not in the root one.
const { HoldScoped, provideHoldScoped } = craftService(
  { name: 'HoldScoped', providedIn: 'toProvide' },
  function* () {
    yield* query('holdScoped', {
      params: () => true as const,
      loader: function* () {
        behavior.loads.push('scoped');
        yield* craftSleep(behavior.reportMs);
        return { totalUsers: 7 };
      },
    });
  },
);

let mounted: string[] = [];
let seenAtMount: string[] = [];

const ReportPage = craftComponent('HoldUntilReportPage', function* () {
  const { holdReport } = yield* HoldReport();
  mounted.push('report');
  // The guarantee of `holdUntil`: the query is already settled when the target
  // mounts, so this read never suspends.
  const report = yield* holdReport.settledValue();
  seenAtMount.push(`report:${report.totalUsers}`);
  return p({ 'data-page': 'report' }, `report ${report.totalUsers}`);
});
const ScopedPage = craftComponent('HoldUntilScopedPage', function* () {
  const { holdScoped } = yield* HoldScoped();
  mounted.push('scoped');
  const scoped = yield* holdScoped.settledValue();
  seenAtMount.push(`scoped:${scoped.totalUsers}`);
  return p(`scoped ${scoped.totalUsers}`);
});
const AuditPage = craftComponent('HoldUntilAuditPage', function* () {
  const { holdAudit } = yield* HoldAudit();
  mounted.push('audit');
  const audit = yield* holdAudit.settledValue();
  return p(`audit ${audit.entries}`);
});
const Shell = craftComponent('HoldUntilShell', () =>
  div([p('parent'), CraftRouterOutlet({})]),
);
const Leaf = craftComponent('HoldUntilLeaf', () => p('child'));
const Home = craftComponent('HoldUntilHome', () => p('home'));
const Login = craftComponent('HoldUntilLogin', () => p('login'));
const Pending = craftComponent('HoldUntilPending', () => p('pending'));

describe('holdUntil on the outlet', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/home');
    behavior.loads = [];
    behavior.reportMs = 300;
    behavior.auditMs = 300;
    behavior.empty = false;
    mounted = [];
    seenAtMount = [];
  });
  afterEach(() => vi.useRealTimers());

  type Router = {
    navigateByUrl(url: string): Promise<boolean>;
    preload(url: string): Promise<void>;
    url: string;
  };

  const mount = async (routes: unknown[]) => {
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter([
        { path: 'home', component: Home as never },
        { path: 'login', component: Login as never },
        ...(routes as never[]),
      ]) as never,
    });
    const router = runInCraftContext(
      rendered.injector,
      () => ɵinjectCraftRouterRuntime()! as never as Router,
    );
    await rendered.flush();
    return { rendered, router };
  };

  const reportRoutes = (extra: Record<string, unknown> = {}) =>
    craftRoutes('holdReport', [
      craftRoute(
        'report',
        {
          ...loadCraftComponent(async () => ReportPage),
          holdUntil: function* () {
            return (yield* HoldReport()).holdReport;
          },
          ...extra,
        },
        {
          REPORT_EMPTY: craftExceptionHandler(function* ({ redirectUrl }) {
            return redirectUrl('/login');
          }),
        },
      ),
    ]).holdReportRoutes.toRoutes();

  it('mounts the target only once the query is settled, and the read cannot suspend', async () => {
    const { rendered, router } = await mount(reportRoutes());

    const navigation = router.navigateByUrl('/report');
    await vi.advanceTimersByTimeAsync(250);
    expect(mounted).toEqual([]);
    expect(rendered.element.textContent).not.toContain('report');

    await vi.advanceTimersByTimeAsync(100);
    await navigation;
    await rendered.flush();

    expect(mounted).toEqual(['report']);
    expect(seenAtMount).toEqual(['report:12']);
    expect(rendered.element.textContent).toBe('report 12');
    rendered.destroy();
  });

  it('keeps the display phases: stay, blank, pending, then the target', async () => {
    const { rendered, router } = await mount(
      reportRoutes({
        pendingComponent: craftRouteTarget(Pending as never),
        stayMs: 100,
        blankMs: 100,
      }),
    );

    behavior.reportMs = 1000;
    const navigation = router.navigateByUrl('/report');
    await vi.advanceTimersByTimeAsync(50);
    expect(rendered.element.textContent).toBe('home');
    await vi.advanceTimersByTimeAsync(100); // 150ms: blank
    await rendered.flush();
    expect(rendered.element.textContent).toBe('');
    await vi.advanceTimersByTimeAsync(100); // 250ms: pending
    await rendered.flush();
    expect(rendered.element.textContent).toBe('pending');
    expect(mounted).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    await navigation;
    await rendered.flush();
    expect(rendered.element.textContent).toBe('report 12');
    rendered.destroy();
  });

  it('never shows the pending component for a navigation faster than stayMs', async () => {
    behavior.reportMs = 50;
    const { rendered, router } = await mount(
      reportRoutes({
        pendingComponent: craftRouteTarget(Pending as never),
        stayMs: 300,
        blankMs: 100,
      }),
    );
    const seen = new Set<string>();
    const navigation = router.navigateByUrl('/report');
    for (let step = 0; step < 20; step++) {
      await vi.advanceTimersByTimeAsync(25);
      await rendered.flush();
      seen.add(rendered.element.textContent ?? '');
    }
    await navigation;
    expect(seen.has('pending')).toBe(false);
    expect(seen.has('')).toBe(false);
    expect(rendered.element.textContent).toBe('report 12');
    rendered.destroy();
  });

  it('keeps the pending component on screen for pendingMinMs once shown', async () => {
    behavior.reportMs = 150;
    const { rendered, router } = await mount(
      reportRoutes({
        pendingComponent: craftRouteTarget(Pending as never),
        stayMs: 0,
        blankMs: 100,
        pendingMinMs: 400,
      }),
    );
    const navigation = router.navigateByUrl('/report');
    await vi.advanceTimersByTimeAsync(120);
    await rendered.flush();
    expect(rendered.element.textContent).toBe('pending');
    await vi.advanceTimersByTimeAsync(100); // settled at 150ms, but min 400ms of pending
    await rendered.flush();
    expect(rendered.element.textContent).toBe('pending');
    await vi.advanceTimersByTimeAsync(400);
    await navigation;
    await rendered.flush();
    expect(rendered.element.textContent).toBe('report 12');
    rendered.destroy();
  });

  it('routes an exception of the query to handleExceptions (redirect)', async () => {
    behavior.empty = true;
    const { rendered, router } = await mount(reportRoutes());

    const navigation = router.navigateByUrl('/report');
    await vi.advanceTimersByTimeAsync(400);
    await navigation;
    await rendered.flush();

    expect(mounted).toEqual([]);
    expect(rendered.element.textContent).toBe('login');
    expect(window.location.pathname).toBe('/login');
    rendered.destroy();
  });

  it('restores the previous URL when the handler answers stay()', async () => {
    behavior.empty = true;
    const routes = craftRoutes('holdStay', [
      craftRoute(
        'report',
        {
          ...loadCraftComponent(async () => ReportPage),
          holdUntil: function* () {
            return (yield* HoldReport()).holdReport;
          },
        },
        {
          REPORT_EMPTY: craftExceptionHandler(function* ({ stay }) {
            return stay();
          }),
        },
      ),
    ]).holdStayRoutes.toRoutes();
    const { rendered, router } = await mount(routes);

    const navigation = router.navigateByUrl('/report');
    await vi.advanceTimersByTimeAsync(400);
    await navigation;
    await rendered.flush();
    await vi.advanceTimersByTimeAsync(10);
    await rendered.flush();

    expect(mounted).toEqual([]);
    expect(window.location.pathname).toBe('/home');
    expect(rendered.element.textContent).toBe('home');
    rendered.destroy();
  });

  it('holds until every query of a list is settled', async () => {
    behavior.reportMs = 100;
    behavior.auditMs = 500;
    const routes = craftRoutes('holdList', [
      craftRoute(
        'audit',
        {
          ...loadCraftComponent(async () => AuditPage),
          holdUntil: function* () {
            const { holdReport } = yield* HoldReport();
            const { holdAudit } = yield* HoldAudit();
            return [holdReport, holdAudit];
          },
        },
        {
          REPORT_EMPTY: craftExceptionHandler(function* ({ redirectUrl }) {
            return redirectUrl('/login');
          }),
        },
      ),
    ]).holdListRoutes.toRoutes();
    const { rendered, router } = await mount(routes);

    const navigation = router.navigateByUrl('/audit');
    await vi.advanceTimersByTimeAsync(300);
    expect(mounted).toEqual([]);
    await vi.advanceTimersByTimeAsync(300);
    await navigation;
    await rendered.flush();
    expect(rendered.element.textContent).toBe('audit 3');
    rendered.destroy();
  });

  it('documents noop(): the target mounts even though the query is in exception', async () => {
    behavior.empty = true;
    const routes = craftRoutes('holdNoop', [
      craftRoute(
        'report',
        {
          ...loadCraftComponent(async () => Leaf),
          holdUntil: function* () {
            return (yield* HoldReport()).holdReport;
          },
        },
        {
          REPORT_EMPTY: craftExceptionHandler(function* ({ noop }) {
            return noop();
          }),
        },
      ),
    ]).holdNoopRoutes.toRoutes();
    const { rendered, router } = await mount(routes);

    const navigation = router.navigateByUrl('/report');
    await vi.advanceTimersByTimeAsync(400);
    await navigation;
    await rendered.flush();

    // The wait ENDS on an exception (it does not hang), `noop` then mounts the
    // target: its `settledValue` is NOT guaranteed in that case.
    expect(rendered.element.textContent).toBe('child');
    rendered.destroy();
  });

  it('renders the component a handler answers with renderComponent(), once', async () => {
    behavior.empty = true;
    let handlerCalls = 0;
    const EmptyReport = craftComponent('HoldUntilEmptyReport', () =>
      p('empty report'),
    );
    const routes = craftRoutes('holdRender', [
      craftRoute(
        'report',
        {
          ...loadCraftComponent(async () => ReportPage),
          holdUntil: function* () {
            return (yield* HoldReport()).holdReport;
          },
        },
        {
          REPORT_EMPTY: craftExceptionHandler(function* ({ renderComponent }) {
            handlerCalls++;
            return renderComponent({ component: EmptyReport as never });
          }),
        },
      ),
    ]).holdRenderRoutes.toRoutes();
    const { rendered, router } = await mount(routes);

    const navigation = router.navigateByUrl('/report');
    await vi.advanceTimersByTimeAsync(400);
    await navigation;
    await rendered.flush();
    await vi.advanceTimersByTimeAsync(100);
    await rendered.flush();

    expect(mounted).toEqual([]);
    expect(rendered.element.textContent).toBe('empty report');
    expect(handlerCalls).toBe(1);
    rendered.destroy();
  }, 5_000);

  it('renders the component a canActivate handler answers with renderComponent(), once', async () => {
    let handlerCalls = 0;
    const Forbidden = craftComponent('HoldUntilForbidden', () =>
      p('forbidden'),
    );
    const routes = craftRoutes('guardRender', [
      craftRoute(
        'secret',
        {
          ...loadCraftComponent(async () => Leaf),
          canActivate: function* () {
            return craftException({ _tag: 'FORBIDDEN' });
          },
        },
        {
          FORBIDDEN: craftExceptionHandler(function* ({ renderComponent }) {
            handlerCalls++;
            return renderComponent({ component: Forbidden as never });
          }),
        },
      ),
    ]).guardRenderRoutes.toRoutes();
    const { rendered, router } = await mount(routes);

    const navigation = router.navigateByUrl('/secret');
    await vi.advanceTimersByTimeAsync(100);
    await navigation;
    await rendered.flush();
    await vi.advanceTimersByTimeAsync(100);
    await rendered.flush();

    expect(rendered.element.textContent).toBe('forbidden');
    expect(handlerCalls).toBe(1);
    rendered.destroy();
  }, 5_000);

  const scopedRoutes = () =>
    craftRoutes('holdScoped', [
      craftRoute('scoped', {
        ...loadCraftComponent(async () => ScopedPage),
        holdUntil: function* () {
          return (yield* HoldScoped()).holdScoped;
        },
      }).withProviders(() => [provideHoldScoped()]),
    ]).holdScopedRoutes.toRoutes();

  it('a query provided by the route itself is the one the target reads', async () => {
    const { rendered, router } = await mount(scopedRoutes());

    const navigation = router.navigateByUrl('/scoped');
    await vi.advanceTimersByTimeAsync(400);
    await navigation;
    await rendered.flush();

    expect(behavior.loads).toEqual(['scoped']);
    expect(seenAtMount).toEqual(['scoped:7']);
    expect(rendered.element.textContent).toBe('scoped 7');
    rendered.destroy();
  });

  describe('preload (F-13)', () => {
    it('router.preload starts the query once; the navigation that follows reuses it', async () => {
      const { rendered, router } = await mount(reportRoutes());

      const preloading = router.preload('/report');
      await vi.advanceTimersByTimeAsync(350);
      await preloading;
      expect(behavior.loads).toEqual(['report']);
      expect(rendered.element.textContent).toBe('home');

      const navigation = router.navigateByUrl('/report');
      await vi.advanceTimersByTimeAsync(20);
      await navigation;
      await rendered.flush();

      expect(behavior.loads).toEqual(['report']);
      expect(rendered.element.textContent).toBe('report 12');
      rendered.destroy();
    });

    it('a preload that fails on a query exception is not adopted as data: the navigation still gets the handler outcome', async () => {
      behavior.empty = true;
      const { rendered, router } = await mount(reportRoutes());

      const preloading = router.preload('/report');
      await vi.advanceTimersByTimeAsync(350);
      await preloading;
      const navigation = router.navigateByUrl('/report');
      await vi.advanceTimersByTimeAsync(50);
      await navigation;
      await rendered.flush();

      expect(rendered.element.textContent).toBe('login');
      rendered.destroy();
    });
  });

  describe('nested chains (F-15)', () => {
    const nest = (name: string, child: unknown) =>
      craftRoutes(name, [child as never])[`${name}Routes` as never] as {
        toRoutes(): unknown[];
      };

    it('starts the child hold with the parent one: the cost is the slowest, not the sum', async () => {
      behavior.reportMs = 400;
      behavior.auditMs = 400;
      const children = nest(
        'holdParallelChild',
        craftRoute('child', {
          ...loadCraftComponent(async () => Leaf),
          holdUntil: function* () {
            return (yield* HoldAudit()).holdAudit;
          },
        }),
      );
      const { holdParallelRoutes } = craftRoutes('holdParallel', [
        craftRoute(
          'parent',
          {
            ...loadCraftComponent(async () => Shell),
            holdUntil: function* () {
              return (yield* HoldReport()).holdReport;
            },
            children: children.toRoutes(),
          } as never,
          {
            REPORT_EMPTY: craftExceptionHandler(function* ({ redirectUrl }) {
              return redirectUrl('/login');
            }),
          } as never,
        ),
      ]);
      const { rendered, router } = await mount(holdParallelRoutes.toRoutes());

      const t0 = Date.now();
      const navigation = router.navigateByUrl('/parent/child');
      await vi.advanceTimersByTimeAsync(450);
      await navigation;
      await rendered.flush();

      expect(behavior.loads.sort()).toEqual(['audit', 'report']);
      expect(Date.now() - t0).toBeLessThan(600);
      expect(rendered.element.textContent).toBe('parentchild');
      rendered.destroy();
    });

    it('resolveAfterParent keeps the cascade for a child that needs the parent displayed', async () => {
      behavior.reportMs = 400;
      behavior.auditMs = 400;
      const startedAt: Record<string, number> = {};
      const children = nest(
        'holdSerialChild',
        craftRoute('child', {
          ...loadCraftComponent(async () => Leaf),
          holdUntil: function* () {
            startedAt['child'] = Date.now();
            return (yield* HoldAudit()).holdAudit;
          },
          resolveAfterParent: true,
        }),
      );
      const { holdSerialRoutes } = craftRoutes('holdSerial', [
        craftRoute(
          'parent',
          {
            ...loadCraftComponent(async () => Shell),
            holdUntil: function* () {
              startedAt['parent'] = Date.now();
              return (yield* HoldReport()).holdReport;
            },
            children: children.toRoutes(),
          } as never,
          {
            REPORT_EMPTY: craftExceptionHandler(function* ({ redirectUrl }) {
              return redirectUrl('/login');
            }),
          } as never,
        ),
      ]);
      const { rendered, router } = await mount(holdSerialRoutes.toRoutes());

      const t0 = Date.now();
      const navigation = router.navigateByUrl('/parent/child');
      await vi.advanceTimersByTimeAsync(1000);
      await navigation;
      await rendered.flush();

      expect(startedAt['parent'] - t0).toBeLessThan(50);
      expect(startedAt['child'] - t0).toBeGreaterThanOrEqual(400);
      expect(rendered.element.textContent).toBe('parentchild');
      rendered.destroy();
    });

    it('does not start the child hold before the parent guards pass', async () => {
      const children = nest(
        'holdGuardChild',
        craftRoute('child', {
          ...loadCraftComponent(async () => Leaf),
          holdUntil: function* () {
            return (yield* HoldAudit()).holdAudit;
          },
        }),
      );
      const { holdGuardRoutes } = craftRoutes('holdGuard', [
        craftRoute(
          'parent',
          {
            ...loadCraftComponent(async () => Shell),
            canActivate: function* () {
              yield* craftSleep(100);
              return craftException({ _tag: 'DENIED' });
            },
            children: children.toRoutes(),
          } as never,
          {
            DENIED: craftExceptionHandler(function* ({ redirectUrl }) {
              return redirectUrl('/login');
            }),
          } as never,
        ),
      ]);
      const { rendered, router } = await mount(holdGuardRoutes.toRoutes());

      const navigation = router.navigateByUrl('/parent/child');
      await vi.advanceTimersByTimeAsync(600);
      await navigation;
      await rendered.flush();

      expect(behavior.loads).toEqual([]);
      expect(rendered.element.textContent).toBe('login');
      rendered.destroy();
    });
  });
});
