// @vitest-environment jsdom
import {
  craftRoute,
  craftRoutes,
  craftService,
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
import { div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

// An already-settled query: the hold under test only needs something to name.
const { GuardDataReady } = craftService(
  { name: 'GuardDataReady', providedIn: 'global' },
  function* () {
    yield* query('ready', {
      params: () => true as const,
      loader: async () => 'ready',
    });
  },
);

const Shell = craftComponent('GuardDataShell', () =>
  div([p('team'), CraftRouterOutlet({})]),
);
const Leaf = craftComponent('GuardDataLeaf', () => p('leaf'));
const Home = craftComponent('GuardDataHome', () => p('home'));

describe('the guard data of a parent read by a child chain that starts early', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/home');
  });
  afterEach(() => vi.useRealTimers());

  it('does not read the data of the previous activation of the parent', async () => {
    const seen: Array<[string, unknown]> = [];
    type GuardedData = () => Generator<unknown, () => unknown, unknown>;
    // The parent's service only exists once its collection is compiled, after the children.
    const parentGuard: { read?: GuardedData } = {};
    const readGuarded = (name: string) =>
      function* () {
        const guarded = yield* parentGuard.read!();
        seen.push([name, guarded()]);
        return (yield* GuardDataReady()).ready;
      };
    const { guardDataChildRoutes } = craftRoutes('guardDataChild', [
      craftRoute('a', {
        ...loadCraftComponent(async () => Leaf),
        holdUntil: readGuarded('a'),
      }),
      craftRoute('b', {
        ...loadCraftComponent(async () => Leaf),
        holdUntil: readGuarded('b'),
      }),
    ]);
    const guardData = craftRoutes('guardData', [
      craftRoute('home', { ...loadCraftComponent(async () => Home) }),
      craftRoute('team/:teamId', {
        ...loadCraftComponent(async () => Shell),
        canActivate: function* (route: { params: Record<string, string> }) {
          return { team: route.params['teamId'] };
        },
        holdUntil: function* () {
          yield* craftSleep(200);
          return (yield* GuardDataReady()).ready;
        },
        children: guardDataChildRoutes.toRoutes(),
      } as never),
    ]) as unknown as {
      guardDataRoutes: { toRoutes(): unknown[] };
      GuardDataTeamTeamIdGuardedData: GuardedData;
    };
    parentGuard.read = guardData.GuardDataTeamTeamIdGuardedData;
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(
        guardData.guardDataRoutes.toRoutes() as never,
      ) as never,
    });
    const router = runInCraftContext(
      rendered.injector,
      () => ɵinjectCraftRouterRuntime()!,
    );
    await rendered.flush();

    const first = router.navigateByUrl('/team/1/a');
    await vi.advanceTimersByTimeAsync(400);
    await first;
    await rendered.flush();
    const second = router.navigateByUrl('/team/2/b');
    await vi.advanceTimersByTimeAsync(400);
    await second;
    await rendered.flush();

    const readsOfB = seen.filter(([name]) => name === 'b').map(([, v]) => v);
    expect(readsOfB.length).toBeGreaterThan(0);
    // `b` runs for team 2: it may only ever see the data of team 2.
    expect(readsOfB).not.toContainEqual({ team: '1' });
    expect(readsOfB).not.toContainEqual(undefined);
    expect(
      seen.filter(([name]) => name === 'a').map(([, v]) => v),
    ).not.toContainEqual(undefined);
    rendered.destroy();
  });
});
