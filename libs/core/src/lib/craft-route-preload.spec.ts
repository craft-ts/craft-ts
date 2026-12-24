import { describe, expect, it } from 'vitest';
import type { RouteChainOutcome } from './craft-guard-runtime';
import {
  discardPreparedChain,
  PREPARED_CHAIN_MAX_AGE_MS,
  prepareRouteChains,
  takePreparedChain,
} from './craft-route-preload';
import { CRAFT_ROUTE_META, type CraftRouteMeta } from './craft-route-meta';
import type { CraftRouter } from './craft-router';
import type { CraftPreparedRouteChains } from './craft-router-tokens';
import { CraftInjector } from './host/craft-compat';
import type {
  CraftCompiledRoute,
  CraftMatch,
} from './host/craft-router-runtime';
import type { CraftTemporalRuntime } from './temporal-runtime';

class Page {}

function resolveMeta(): CraftRouteMeta {
  return {
    match: undefined,
    guard: undefined,
    holdUntil: () =>
      (function* () {
        return undefined;
      })(),
    handleExceptions: {},
    guardDataSink: null,
    exceptionSinks: {},
    reactiveGuards: true,
  };
}

function route(path: string, withResolve = true): CraftCompiledRoute {
  return {
    path,
    component: Page,
    ...(withResolve ? { data: { [CRAFT_ROUTE_META]: resolveMeta() } } : {}),
  };
}

function matchOf(
  target: CraftCompiledRoute,
  params: Record<string, string> = {},
): CraftMatch {
  return {
    pathname: `/${target.path}`,
    search: '',
    hash: '',
    params,
    queryParams: {},
    route: target,
    routes: [target],
    data: {},
  };
}

function fakeTemporal() {
  const tasks: Array<{ run: () => void; delayMs: number; cancelled: boolean }> =
    [];
  const runtime = {
    now: () => 0,
    dateNow: () => 0,
    schedule(run: () => void, delayMs: number) {
      const task = { run, delayMs, cancelled: false };
      tasks.push(task);
      return {
        id: tasks.length,
        cancel: () => {
          task.cancelled = true;
          return true;
        },
        snapshot: () => ({}) as never,
      };
    },
    sleep: async () => undefined,
    pendingTasks: () => [],
    cancelAll: () => undefined,
  } satisfies CraftTemporalRuntime;
  return { runtime, tasks };
}

const sameActivation = (a: CraftMatch, b: CraftMatch) =>
  a.route === b.route && a.params['id'] === b.params['id'];

async function prepare(
  chains: CraftPreparedRouteChains,
  parent: CraftInjector,
  incoming: CraftMatch,
  url = '/admin',
  at = 0,
  // `null` stands for `router.preload`; by default the activation under way.
  isCurrentActivation: (() => boolean) | null = () => true,
) {
  const temporal = fakeTemporal();
  const runner = async (steps: {
    afterGuards?: (guardData: unknown) => void;
  }): Promise<RouteChainOutcome> => {
    steps.afterGuards?.(undefined);
    return { kind: 'noop' };
  };
  await prepareRouteChains(
    {
      runner: runner as never,
      router: { url } as unknown as CraftRouter,
      chains,
      url,
      now: () => at,
      temporal: temporal.runtime,
      isCurrentActivation,
    },
    incoming,
    parent,
    false,
  );
  return temporal;
}

describe('prepared route chains', () => {
  it('hands its injector to the outlet that activates the same route for the same URL under the same parent, once', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    const admin = route('admin');
    const { tasks } = await prepare(chains, parent, matchOf(admin));
    const prepared = chains.get(admin)!;

    const taken = takePreparedChain(
      chains,
      matchOf(admin),
      '/admin',
      10,
      sameActivation,
      parent,
    );

    expect(taken?.adopted).toBe(prepared);
    expect(taken?.outcome).toBe(prepared.outcome);
    expect(prepared.injector.destroyed).toBe(false);
    expect(prepared.injector.ɵparent).toBe(parent);
    expect(tasks[0]?.cancelled).toBe(true);
    // Adopted once: the cache no longer holds it.
    expect(
      takePreparedChain(
        chains,
        matchOf(admin),
        '/admin',
        10,
        sameActivation,
        parent,
      ),
    ).toBeNull();
    expect(prepared.injector.destroyed).toBe(false);
  });

  it.each([
    ['another URL', { url: '/admin?x=2' }],
    ['other params', { match: { id: '2' } }],
    ['an expired chain', { now: PREPARED_CHAIN_MAX_AGE_MS + 1 }],
  ])(
    'refuses %s and destroys the injector it did not hand over',
    async (_, change) => {
      const chains: CraftPreparedRouteChains = new Map();
      const parent = CraftInjector.create({ providers: [] });
      const admin = route('admin');
      await prepare(chains, parent, matchOf(admin, { id: '1' }));
      const prepared = chains.get(admin)!;

      const taken = takePreparedChain(
        chains,
        matchOf(
          admin,
          (change as { match?: Record<string, string> }).match ?? { id: '1' },
        ),
        (change as { url?: string }).url ?? '/admin',
        (change as { now?: number }).now ?? 0,
        sameActivation,
        parent,
      );

      expect(taken).toBeNull();
      expect(prepared.injector.destroyed).toBe(true);
      expect(chains.size).toBe(0);
    },
  );

  it('keeps the outcome of a route that declares nothing when only the parent differs, and destroys its injector once the chain settled', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    const admin = route('admin');
    await prepare(chains, parent, matchOf(admin));
    const prepared = chains.get(admin)!;

    const taken = takePreparedChain(
      chains,
      matchOf(admin),
      '/admin',
      0,
      sameActivation,
      CraftInjector.create({ providers: [] }),
    );

    expect(taken?.adopted).toBeNull();
    expect(taken?.outcome).toBe(prepared.outcome);
    await prepared.outcome;
    await Promise.resolve();
    expect(prepared.injector.destroyed).toBe(true);
  });

  it('does not keep the outcome of a route with providers of its own under another parent', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    const admin = { ...route('admin'), ɵownProviders: true };
    await prepare(chains, parent, matchOf(admin));
    const prepared = chains.get(admin)!;

    const taken = takePreparedChain(
      chains,
      matchOf(admin),
      '/admin',
      0,
      sameActivation,
      CraftInjector.create({ providers: [] }),
    );

    expect(taken).toBeNull();
    expect(prepared.injector.destroyed).toBe(true);
  });

  it.each<[string, (() => boolean) | null]>([
    ['a preload', null],
    ['an activation that was left', () => false],
  ])(
    'hands over the injector of %s without its outcome, nor what it read',
    async (_, origin) => {
      const chains: CraftPreparedRouteChains = new Map();
      const parent = CraftInjector.create({ providers: [] });
      const admin = route('admin');
      await prepare(chains, parent, matchOf(admin), '/admin', 0, origin);
      const prepared = chains.get(admin)!;
      prepared.scope.levels[0]!.reads.add('url');

      const taken = takePreparedChain(
        chains,
        matchOf(admin),
        '/admin',
        0,
        sameActivation,
        parent,
      );

      expect(taken?.outcome).toBeNull();
      expect(taken?.adopted?.injector).toBe(prepared.injector);
      expect(prepared.injector.destroyed).toBe(false);
      expect([...taken!.adopted!.scope.levels[0]!.reads]).toEqual([]);
    },
  );

  it.each([false, true])(
    'takes nothing from a preload made under another parent (own providers: %s)',
    async (ɵownProviders) => {
      const chains: CraftPreparedRouteChains = new Map();
      const parent = CraftInjector.create({ providers: [] });
      const admin = { ...route('admin'), ɵownProviders };
      await prepare(chains, parent, matchOf(admin), '/admin', 0, null);
      const prepared = chains.get(admin)!;

      const taken = takePreparedChain(
        chains,
        matchOf(admin),
        '/admin',
        0,
        sameActivation,
        CraftInjector.create({ providers: [] }),
      );

      expect(taken).toBeNull();
      expect(prepared.injector.destroyed).toBe(true);
    },
  );

  it('does not let a late preload replace the chain of the activation', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    const admin = route('admin');
    await prepare(chains, parent, matchOf(admin));
    const held = chains.get(admin)!;
    await prepare(chains, parent, matchOf(admin), '/admin', 0, null);

    expect(chains.get(admin)).toBe(held);
    expect(held.injector.destroyed).toBe(false);
  });

  it('prepares nothing under a route released while its steps ran', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    parent.destroy();
    await prepare(chains, parent, matchOf(route('admin')));
    expect(chains.size).toBe(0);
  });

  it('destroys a chain nobody adopted once it is too old', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    const admin = route('admin');
    const { tasks } = await prepare(chains, parent, matchOf(admin));
    const prepared = chains.get(admin)!;

    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.delayMs).toBe(PREPARED_CHAIN_MAX_AGE_MS);
    tasks[0]!.run();

    expect(prepared.injector.destroyed).toBe(true);
    expect(chains.size).toBe(0);
  });

  it('destroys the chain a newer preload of the same route replaces', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    const admin = route('admin');
    const first = await prepare(chains, parent, matchOf(admin), '/admin?a=1');
    const previous = chains.get(admin)!;
    await prepare(chains, parent, matchOf(admin), '/admin?a=2');

    expect(previous.injector.destroyed).toBe(true);
    expect(first.tasks[0]?.cancelled).toBe(true);
    expect(chains.get(admin)?.url).toBe('/admin?a=2');
    expect(chains.get(admin)?.injector.destroyed).toBe(false);
  });

  it('destroys what discardPreparedChain is given, with its timer', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    const admin = route('admin');
    const { tasks } = await prepare(chains, parent, matchOf(admin));
    const prepared = chains.get(admin)!;

    discardPreparedChain(prepared);

    expect(prepared.injector.destroyed).toBe(true);
    expect(tasks[0]?.cancelled).toBe(true);
  });

  it('prepares a route without guard or holdUntil only for its injector (no outcome)', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    const plain = route('plain', false);
    await prepare(chains, parent, matchOf(plain), '/plain');

    const taken = takePreparedChain(
      chains,
      matchOf(plain),
      '/plain',
      0,
      sameActivation,
      parent,
    );

    expect(taken?.outcome).toBeNull();
    expect(taken?.adopted?.injector.ɵparent).toBe(parent);
  });

  it('leaves what is under a level that produces guard data to its own outlets', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    const child = route('child');
    const team: CraftCompiledRoute = {
      ...route('team'),
      data: {
        [CRAFT_ROUTE_META]: {
          ...resolveMeta(),
          guardDataSink: { initial: undefined },
        },
      },
    };
    const incoming: CraftMatch = {
      ...matchOf(team),
      routes: [team, child],
    };
    await prepare(chains, parent, incoming, '/team/child');

    expect([...chains.keys()]).toEqual([team]);
  });

  it('prepares the levels below a level without guard data', async () => {
    const chains: CraftPreparedRouteChains = new Map();
    const parent = CraftInjector.create({ providers: [] });
    const child = route('child');
    const team = route('team');
    const incoming: CraftMatch = {
      ...matchOf(team),
      routes: [team, child],
    };
    await prepare(chains, parent, incoming, '/team/child');

    expect(new Set(chains.keys())).toEqual(new Set([team, child]));
  });
});
