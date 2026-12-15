import { describe, expect, it } from 'vitest';
import { CraftNotSettled } from './craft-settled';
import { craftRoute, craftRoutes } from './craft-routes';
import { CRAFT_ROUTE_META, getCraftRouteMeta } from './craft-route-meta';
import { craftUse } from './craft-use';
import { CraftInjector, runInCraftContext } from './host/craft-compat';

describe('the guard data of a route', () => {
  const compile = () => {
    const { guardRoutes, GuardTeamGuardedData } = craftRoutes('guard', [
      craftRoute('team', {
        loadComponent: async () => null as never,
        canActivate: () => ({ team: 1 }),
      }),
    ]);
    const [route] = guardRoutes.toRoutes();
    return {
      route: route!,
      read: (injector: CraftInjector) =>
        runInCraftContext(injector, () => {
          const guarded = craftUse(GuardTeamGuardedData()) as () => unknown;
          return guarded();
        }),
    };
  };

  it('does not read as a value before the guards have produced it', () => {
    const { route, read } = compile();
    const injector = CraftInjector.create({
      providers: route.providers as never[],
    });

    expect(() => read(injector)).toThrow(CraftNotSettled);
  });

  it('reads as what the guards produced once it is published, and again as nothing produced is not a value', () => {
    const { route, read } = compile();
    const injector = CraftInjector.create({
      providers: route.providers as never[],
    });
    const meta = getCraftRouteMeta(
      route.data as Record<string | symbol, unknown>,
    )!;

    meta.guardDataSink!.set({ team: 2 });
    expect(read(injector)).toEqual({ team: 2 });
    // A guard that produces nothing (`undefined`) is still a produced value.
    meta.guardDataSink!.set(undefined);
    expect(read(injector)).toBeUndefined();
    expect(CRAFT_ROUTE_META in (route.data ?? {})).toBe(true);
  });
});
