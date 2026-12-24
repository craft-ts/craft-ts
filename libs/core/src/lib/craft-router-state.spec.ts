// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { CraftActivatedRoute } from './craft-activated-route';
import { createBrowserPlatform, provideCraftPlatform } from './craft-platform';
import { CraftRouter, provideCraftRouter } from './craft-router';
import {
  ɵinjectCraftMatch,
  ɵinjectCraftPreparedRouteChains,
} from './craft-router-tokens';
import { craftRoutes } from './craft-routes';
import { craftUse } from './craft-use';
import { ɵinjectCraftViewTransition } from './craft-view-transition';
import {
  createCraftChildInjector,
  getCraftRootDefaultProviders,
} from './host/craft-compat';
import { createCraftInjector } from './host/craft-injector';

class BlankComponent {}

const { routerStateRoutes } = craftRoutes('routerState', [
  { path: 'users/:userId', component: BlankComponent },
  { path: 'list', component: BlankComponent },
]);

describe('the state of a router', () => {
  it('starts every application of one configuration without the navigation of another', () => {
    // A server builds the configuration once and answers each request with it.
    const providers = [provideCraftRouter(routerStateRoutes.toRoutes())];
    const start = (url: string) => {
      window.history.replaceState(null, '', url);
      return createCraftChildInjector(
        [
          ...getCraftRootDefaultProviders(),
          provideCraftPlatform(createBrowserPlatform(window)),
          ...providers,
        ],
        createCraftInjector([]),
        'application',
      );
    };
    const read = (application: ReturnType<typeof start>) =>
      application.run(() => ({
        params: craftUse(CraftActivatedRoute()).snapshot.params,
        navigating: craftUse(CraftRouter()).getCurrentNavigation() !== null,
        viewTransition: ɵinjectCraftViewTransition()(),
        chains: ɵinjectCraftPreparedRouteChains()?.size,
      }));

    const first = start('/users/42');
    first.run(() => {
      ɵinjectCraftMatch();
      (
        ɵinjectCraftViewTransition() as unknown as {
          set(payload: unknown): void;
        }
      ).set('photo of 42');
      ɵinjectCraftPreparedRouteChains()!.set({ path: 'users' }, {
        cancelExpiry: () => undefined,
        injector: { destroy: () => undefined },
      } as never);
      // Stopped at its first event: the navigation is still the current one.
      const router = craftUse(CraftRouter());
      router.events.subscribe((event) => {
        if (event.type === 'NavigationStart') throw new Error('stopped');
      });
      expect(() => router.navigateByUrl('/users/43')).toThrow('stopped');
    });
    const busy = {
      params: { userId: '42' },
      navigating: true,
      viewTransition: 'photo of 42',
      chains: 1,
    };
    expect(read(first)).toEqual(busy);

    const second = start('/list');
    expect(read(second)).toEqual({
      params: {},
      navigating: false,
      viewTransition: null,
      chains: 0,
    });
    second.run(() => ɵinjectCraftMatch());
    second.destroy();
    expect(read(first)).toEqual(busy);

    first.destroy();
    window.history.replaceState(null, '', '/');
  });
});
