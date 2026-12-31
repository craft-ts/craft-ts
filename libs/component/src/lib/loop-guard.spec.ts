// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  withProviders,
  craftRoutes,
  craftService,
  query,
} from '@craft-ts/core';
import { ɵloopGuardOf } from '@craft-ts/core/internal';
import { craftComponent } from './component';
import { div, p } from './hyperscript';
import { renderCraftComponent } from './testing';
import {
  expectPageToSettle,
  expectRouteToSettle,
  judgePageStability,
} from './testing-stability';
import {
  dismissLoopGuardBanner,
  provideCraftLoopGuard,
} from './loop-guard-banner';

let sequence = 0;

/** A page whose function declares a service with a query. */
function sessionsPage() {
  sequence += 1;
  const id = sequence;
  let loads = 0;
  const serviceName = `loopGuardSessions${id}`;
  const capitalizedServiceName =
    serviceName[0]!.toUpperCase() + serviceName.slice(1);
  const serviceApi = craftService(
    { name: serviceName, providedIn: 'toProvide' },
    function* () {
      yield* query('sessions', {
        params: () => true as const,
        loader: async () => {
          loads += 1;
          return [1, 2, 3];
        },
      });
    },
  ) as unknown as Record<string, unknown>;
  const service = serviceApi[capitalizedServiceName] as () => Generator<
    unknown,
    unknown,
    unknown
  >;
  const provideService = serviceApi[
    `provide${capitalizedServiceName}`
  ] as () => unknown;
  const Page = craftComponent(`LoopGuardPage${id}`, function* () {
    yield* service();
    return div([p('sessions')]);
  }).pipe(withProviders(() => [provideService()] as never));
  return { Page, loads: () => loads };
}

afterEach(() => document.body.replaceChildren());

describe('expectPageToSettle', () => {
  it('passes for a page that builds its query once', async () => {
    const { Page } = sessionsPage();
    const report = await expectPageToSettle(Page, { settleMs: 100 });
    expect(report.settled).toBe(true);
    expect(
      report.activity.some((entry) => entry.name === 'query:sessions'),
    ).toBe(true);
  });

  it('accepts an explicit per-key budget over the general one', async () => {
    const strict = sessionsPage();
    await expect(
      expectPageToSettle(strict.Page, {
        settleMs: 50,
        budget: { creations: 0, loaderRuns: 0 },
      }),
    ).rejects.toThrow(/did not settle/);
    const declared = sessionsPage();
    await expect(
      expectPageToSettle(declared.Page, {
        settleMs: 50,
        budget: {
          creations: 0,
          loaderRuns: 0,
          perKey: { 'query:sessions': { creations: 5, loaderRuns: 5 } },
        },
      }),
    ).resolves.toMatchObject({ settled: true });
  });
});

describe('judgePageStability', () => {
  it('judges creations, loader runs and requests against the budget', () => {
    const activity = [
      {
        kind: 'instantiation',
        name: 'query:a',
        key: 'p / query:a',
        total: 9,
        inWindow: 1,
        perSecond: 0,
        tripped: false,
      },
      {
        kind: 'loader-restart',
        name: 'asyncProcess:follow',
        key: 'p / asyncProcess:follow',
        total: 3,
        inWindow: 3,
        perSecond: 0,
        tripped: false,
      },
      {
        kind: 'http-burst',
        name: 'GET /api/x',
        key: 'GET /api/x',
        total: 4,
        inWindow: 4,
        perSecond: 0,
        tripped: false,
      },
    ] as const;
    const report = judgePageStability(activity, {
      perKey: {
        'asyncProcess:follow': { loaderRuns: 3 },
        'query:*': { creations: 9 },
      },
    });
    expect(report.offences.map((offence) => offence.key)).toEqual([
      'GET /api/x',
    ]);

    const overBudget = judgePageStability(activity.slice(1, 2), {
      perKey: { 'asyncProcess:follow': { loaderRuns: 2 } },
    });
    expect(overBudget.settled).toBe(false);
    expect(overBudget.offences.map(({ key }) => key)).toEqual([
      'p / asyncProcess:follow',
    ]);
  });
});

describe('expectRouteToSettle', () => {
  it('mounts the outlet on a url and judges the routed page', async () => {
    const { Page } = sessionsPage();
    const routes = [{ path: 'sessions', component: Page as never }];
    const report = await expectRouteToSettle(routes, '/sessions', {
      settleMs: 100,
    });
    expect(report.settled).toBe(true);
  });

  it('judges a page whose guard never answers', async () => {
    const { Page } = sessionsPage();
    const { heldSessionsRoutes } = craftRoutes('heldSessions', [
      {
        path: 'sessions',
        component: Page as never,
        canActivate: () => new Promise<boolean>(() => undefined),
      },
    ] as never) as unknown as {
      heldSessionsRoutes: { toRoutes(): object[] };
    };
    const routes = heldSessionsRoutes.toRoutes();
    const report = await expectRouteToSettle(routes as never, '/sessions', {
      settleMs: 100,
    });
    expect(report.settled).toBe(true);
  });
});

describe('provideCraftLoopGuard', () => {
  it('does not take a list rendered on a slow machine for a leak', async () => {
    const id = ++sequence;
    const rowService = craftService(
      { name: `loopGuardRow${id}`, providedIn: 'toProvide' },
      function* () {
        yield* query('detail', {
          params: () => true as const,
          loader: async () => 1,
        });
      },
    ) as unknown as Record<string, () => Generator<unknown, unknown, unknown>>;
    const Row = craftComponent(`LoopGuardRow${id}`, function* () {
      yield* rowService[`LoopGuardRow${id}`]!();
      return p('row');
    }).pipe(
      withProviders(() => [rowService[`provideLoopGuardRow${id}`]!()] as never),
    );
    const List = craftComponent(`LoopGuardList${id}`, function* () {
      return div(Array.from({ length: 30 }, () => Row({})));
    });
    let at = 0;
    const rendered = await renderCraftComponent(List, {
      providers: provideCraftLoopGuard({
        console: false,
        // Every reading of the clock is 5 ms after the previous one.
        now: () => (at += 5),
      }) as never,
    });
    const guard = ɵloopGuardOf(rendered.injector)!;
    expect(
      guard.activity().find((entry) => entry.kind === 'instantiation')?.total,
    ).toBe(30);
    // Each row ran its loader once: counted, but no restart.
    expect(
      guard.activity().find((entry) => entry.kind === 'loader-restart'),
    ).toMatchObject({ total: 30, inWindow: 0 });
    expect(guard.reports()).toEqual([]);
    dismissLoopGuardBanner();
    rendered.destroy();
  });

  it('shows an alert in the page when a suspicion is raised', async () => {
    const { Page } = sessionsPage();
    const rendered = await renderCraftComponent(Page, {
      providers: provideCraftLoopGuard({
        console: false,
        thresholds: { httpRequests: 3 },
      }) as never,
    });
    const guard = ɵloopGuardOf(rendered.injector)!;
    for (let request = 0; request < 4; request += 1) {
      guard.httpRequested('GET', '/api/sessions');
    }
    const banner = document.querySelector('[data-craft-loop-guard]');
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(banner?.textContent).toContain('GET /api/sessions');
    expect(
      (
        globalThis as { __CRAFT_LOOP_GUARD__?: { reports(): unknown[] } }
      ).__CRAFT_LOOP_GUARD__?.reports(),
    ).toHaveLength(1);
    dismissLoopGuardBanner();
    expect(document.querySelector('[data-craft-loop-guard]')).toBeNull();
    rendered.destroy();
  });
});
