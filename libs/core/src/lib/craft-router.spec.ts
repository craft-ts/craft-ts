// @vitest-environment jsdom
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Equal, Expect } from 'test-type';
import type { ExtractDeps } from './branded-component/branded-component';
import { Console } from './browser-boundaries';
import { createBrowserPlatform, provideCraftPlatform } from './craft-platform';
import { craftMethod } from './craft-method';
import {
  CraftRouter,
  CraftRouterLink,
  provideCraftRouter,
  shouldHandleCraftRouterLinkClick,
  withHashLocation,
} from './craft-router';
import { ɵinjectCraftHistory, ɵinjectCraftMatch } from './craft-router-tokens';
import { CraftActivatedRoute } from './craft-activated-route';
import { craftWatch } from './host/craft-signal';
import { CRAFT_NODE_DIRECTIVE } from './craft-node-directive';
import { craftRoutes } from './craft-routes';
import type { GetServiceDependencies } from './craft-service';
import { queryParamCodec } from './query-param-codecs';
import { queryParams } from './query-params';
import { pathParams } from './path-params';
import { viewTransitionPayload } from './craft-view-transition';

class BlankComponent {}

const { craftRouterTestRoutes } = craftRoutes('craftRouterTest', [
  {
    path: '',
    component: BlankComponent,
  },
  {
    path: 'users/:userId',
    component: BlankComponent,
  },
  {
    path: 'users/:userId/page/:page',
    component: BlankComponent,
    pathParams: {
      page: pathParams('page', {
        fallbackValue: 1,
        codec: {
          decode: (value: string) => Number(value.replace(/^p-/, '')),
          encode: (value: number) => `p-${value}`,
        },
      }),
    },
  },
  {
    path: 'articles/:slug',
    component: BlankComponent,
    pathParams: { slug: pathParams('slug') },
  },
  {
    path: 'list',
    component: BlankComponent,
  },
  {
    path: 'auth/login',
    component: BlankComponent,
  },
  {
    path: 'query-params',
    component: BlankComponent,
    queryParams: [
      queryParams('pagination', {
        state: {
          page: {
            fallbackValue: 0,
            codec: queryParamCodec.index(),
          },
          pageSize: {
            fallbackValue: 10,
            codec: {
              decode: (value: string) => parseInt(value, 10),
              encode: (value: number) => String(value),
            },
          },
        },
      }),
    ],
  },
  {
    path: '**',
    component: BlankComponent,
  },
]);

type CraftRouterTestRoutesMetaData = typeof craftRouterTestRoutes.META_DATA;

const { craftRouterNestedTestRoutes } = craftRoutes('craftRouterNestedTest', [
  {
    // Opts into the outlet-driven view transition by DECLARING the payload
    // shape: navigations to it must pass a `viewTransition` payload of that shape
    // (or an explicit `null` opt-out).
    path: 'media/:mediaId',
    component: BlankComponent,
    withLoaderViewTransitionImage: viewTransitionPayload<{
      name: string;
      image: string | null;
    }>(),
  },
  {
    path: 'parent/:teamId',
    component: BlankComponent,
    loadChildren: () =>
      Promise.resolve(
        craftRoutes('craftRouterNestedTestChildren', [
          {
            path: 'child/:userId',
            component: BlankComponent,
          },
        ]).craftRouterNestedTestChildrenRoutes,
      ),
  },
  {
    path: 'parent-typed/:teamId',
    pathParams: {
      teamId: pathParams('teamId', {
        fallbackValue: 0,
        codec: {
          decode: (value: string) => Number(value),
          encode: (value: number) => String(value),
        },
      }),
    },
    loadChildren: () =>
      Promise.resolve(
        craftRoutes('craftRouterTypedNestedChildren', [
          {
            path: 'child/:userId',
            component: BlankComponent,
          },
        ]).craftRouterTypedNestedChildrenRoutes,
      ),
  },
]);

declare module './craft-router' {
  interface CraftRouterRoutesRegistry {
    CraftRouterTest: CraftRouterTestRoutesMetaData;
    CraftRouterNestedTest: typeof craftRouterNestedTestRoutes.META_PATHS;
  }
}

class CraftRouterLinkHostComponent {}

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  vi.useRealTimers();
});

describe('CraftRouter', () => {
  it('configures the link on the directive instead of the anchor props', () => {
    const directive = CraftRouterLink({ to: 'list' });

    expect(directive[CRAFT_NODE_DIRECTIVE].inputs).toEqual([]);
  });

  it('should expose type-safe route inputs', () => {
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter(craftRouterTestRoutes.toRoutes())],
    });

    CraftTestBed.runInCraftContext(() => {
      const router = craftUse(CraftRouter());

      if (false) {
        router.createUrlTree({ to: '' });
        router.navigateByUrl({
          to: 'users/:userId',
          params: { userId: '1' },
        });
        router.createUrlTree({
          to: 'users/:userId/page/:page',
          params: { userId: '1', page: '3' },
        });
        router.createUrlTree({
          to: 'articles/:slug',
          params: { slug: 'hello-world' },
        });
        // Router inputs remain URL strings; the route-scoped primitive decodes them.
        router.navigate({
          to: 'users/:userId/page/:page',
          params: { userId: '1', page: '3' },
        });
        router.navigate({
          to: 'users/:userId/page/:page',
          // @ts-expect-error router inputs are URL strings even when a route codec decodes numbers
          params: { userId: '1', page: 3 },
        });
        router.navigate({
          to: 'query-params',
          queryParams: {
            page: '2',
          },
        });

        // @ts-expect-error route is not registered
        router.navigateByUrl({ to: 'unknown' });

        // @ts-expect-error params are required for dynamic routes
        router.navigateByUrl({ to: 'users/:userId' });

        router.navigateByUrl({
          to: 'users/:userId',
          params: {
            userId: '1',
          },
        });

        router.navigateByUrl({
          to: 'users/:userId',
          params: {
            // @ts-expect-error route params must be strings
            userId: 1,
          },
        });

        router.navigateByUrl({
          to: 'users/:userId',
          params: {
            userId: '1',
            // @ts-expect-error extra route params are rejected
            teamId: '2',
          },
        });

        router.navigateByUrl({
          to: 'query-params',
          queryParams: {
            // @ts-expect-error page accepts numbers and raw strings
            page: true,
          },
        });

        router.navigateByUrl({
          to: 'query-params',
          queryParams: {
            page: '2',
            // @ts-expect-error unknown query params are rejected
            unknown: 'x',
          },
        });

        // @ts-expect-error routes without query params reject queryParams
        router.navigateByUrl({
          to: 'list',
          queryParams: {
            page: '2',
          },
        });

        router.navigate({
          to: 'list',
          // @ts-expect-error relative navigation is not supported in v1
          relativeTo: null,
        });

        // @ts-expect-error wildcard routes are not navigable through CraftRouter
        router.navigateByUrl({ to: '**' });
      }
    });
  }, 30_000);

  it('should create and navigate to typed absolute urls', async () => {
    await CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter(craftRouterTestRoutes.toRoutes())],
    }).compileComponents();

    const craftRouter = CraftTestBed.runInCraftContext(() =>
      craftUse(CraftRouter()),
    );

    const userTree = craftRouter.createUrlTree({
      to: 'users/:userId',
      params: { userId: '42' },
    });

    expect(craftRouter.serializeUrl(userTree)).toBe('/users/42');

    const pageTree = craftRouter.createUrlTree({
      to: 'users/:userId/page/:page',
      params: { userId: '42', page: '3' },
    });
    expect(craftRouter.serializeUrl(pageTree)).toBe('/users/42/page/p-3');

    await craftRouter.navigate({
      to: 'users/:userId/page/:page',
      params: { userId: '42', page: '3' },
    });
    expect(craftRouter.url).toBe('/users/42/page/p-3');

    const articleTree = craftRouter.createUrlTree({
      to: 'articles/:slug',
      params: { slug: 'hello-world' },
    });
    expect(craftRouter.serializeUrl(articleTree)).toBe('/articles/hello-world');

    const decodedTree = craftRouter.createUrlTree({
      to: 'query-params',
      queryParams: { page: 1, pageSize: 10 },
    });
    expect(craftRouter.serializeUrl(decodedTree)).toBe('/query-params?page=2');
    const queryTree = craftRouter.createUrlTree({
      to: 'query-params',
      queryParams: {
        page: '2',
        pageSize: '20',
      },
      fragment: 'top',
    });

    expect(craftRouter.serializeUrl(queryTree)).toBe(
      '/query-params?page=2&pageSize=20#top',
    );

    await craftRouter.navigateByUrl({
      to: 'users/:userId',
      params: { userId: '42' },
      replaceUrl: true,
    });
    expect(craftRouter.url).toBe('/users/42');

    await craftRouter.navigate({
      to: 'query-params',
      queryParams: {
        page: 2,
      },
    });
    expect(craftRouter.url).toBe('/query-params?page=3');
  });

  it('uses hash URLs for links, navigation and active checks', async () => {
    window.history.replaceState(null, '', '/');
    const platform = createBrowserPlatform(window);
    await CraftTestBed.configureTestingModule({
      providers: [
        provideCraftPlatform(platform),
        provideCraftRouter(
          craftRouterTestRoutes.toRoutes(),
          withHashLocation(),
        ),
      ],
    }).compileComponents();

    const router = CraftTestBed.runInCraftContext(() =>
      craftUse(CraftRouter()),
    );
    const userTree = router.createUrlTree({
      to: 'users/:userId',
      params: { userId: '42' },
    });

    expect(router.serializeUrl(userTree)).toBe('/#/users/42');
    await router.navigateByUrl('/#/users/42?page=2#profile');
    expect(router.url).toBe('/users/42?page=2#profile');
    expect(window.location.hash).toBe('#/users/42?page=2#profile');
    expect(router.isActive('/#/users/42?page=2')).toBe(true);

    await router.navigateByUrl('/users/7', { replaceUrl: true });
    expect(window.location.hash).toBe('#/users/7');
    expect(window.location.pathname).toBe('/');
    platform.history.dispose();
    window.history.replaceState(null, '', '/');
  });

  it('lets a reader of the activated route that ran before the first match follow it', () => {
    window.history.replaceState(null, '', '/users/42');
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter(craftRouterTestRoutes.toRoutes())],
    });

    // A root service reads the route before any outlet asked for the match:
    // it must run again once the match exists, not stay on the empty route.
    const seen: unknown[] = [];
    const watch = CraftTestBed.runInCraftContext(() => {
      const route = craftUse(CraftActivatedRoute());
      return craftWatch(() => {
        seen.push(route.snapshot.params['userId']);
      });
    });
    expect(seen).toEqual([undefined]);

    CraftTestBed.runInCraftContext(() => ɵinjectCraftMatch());
    expect(seen.at(-1)).toBe('42');

    watch.destroy();
    window.history.replaceState(null, '', '/');
  });

  it.each(['navigate', 'navigateByUrl'] as const)(
    'does not subscribe the effect calling %s to the URL',
    async (method) => {
      window.history.replaceState(null, '', '/');
      CraftTestBed.configureTestingModule({
        providers: [provideCraftRouter(craftRouterTestRoutes.toRoutes())],
      });
      const router = CraftTestBed.runInCraftContext(() =>
        craftUse(CraftRouter()),
      );

      let runs = 0;
      const watch = craftWatch(() => {
        // Capped so that a regression fails the test instead of looping.
        if (++runs > 10) return;
        if (method === 'navigate') {
          void router.navigate({ to: 'list' });
        } else {
          void router.navigateByUrl({ to: 'list' });
        }
      });
      await router.navigate({ to: 'auth/login' });

      expect(runs).toBe(1);
      expect(router.url).toBe('/auth/login');

      watch.destroy();
      window.history.replaceState(null, '', '/');
    },
  );

  it.each(['navigate', 'navigateByUrl'] as const)(
    'still wakes the readers of the URL when an effect calls %s',
    (method) => {
      window.history.replaceState(null, '', '/');
      CraftTestBed.configureTestingModule({
        providers: [provideCraftRouter(craftRouterTestRoutes.toRoutes())],
      });
      const router = CraftTestBed.runInCraftContext(() =>
        craftUse(CraftRouter()),
      );
      const seen: string[] = [];
      const reader = craftWatch(() => {
        seen.push(router.url);
      });

      const writer = craftWatch(() => {
        if (method === 'navigate') {
          void router.navigate({ to: 'list' });
        } else {
          void router.navigateByUrl({ to: 'list' });
        }
      });

      expect(seen).toEqual(['/', '/list']);

      reader.destroy();
      writer.destroy();
      window.history.replaceState(null, '', '/');
    },
  );

  it('skipLocationChange updates url without changing the address bar', async () => {
    window.history.replaceState(null, '', '/');
    await CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter(craftRouterTestRoutes.toRoutes())],
    }).compileComponents();

    const craftRouter = CraftTestBed.runInCraftContext(() =>
      craftUse(CraftRouter()),
    );

    await craftRouter.navigateByUrl('/users/42', { skipLocationChange: true });

    expect(craftRouter.url).toBe('/users/42');
    expect(window.location.pathname).toBe('/');
    expect(
      CraftTestBed.runInCraftContext(() => ɵinjectCraftHistory()!).get()
        .pathname,
    ).toBe('/users/42');
    expect(
      craftRouter.isActive(
        craftRouter.createUrlTree({
          to: 'users/:userId',
          params: { userId: '42' },
        }),
      ),
    ).toBe(true);
    window.history.replaceState(null, '', '/');
  });

  it('should expose CraftRouter dependency through ExtractDeps when a craftMethod yields CraftRouter', () => {
    // Regression test for a bug where `CraftRouterYieldRequest` was extracted
    // via `ReturnType<typeof CraftRouterInternal>` — `ReturnType` picks
    // the *last* overload, whose generator's yield collapsed to `unknown` once
    // the generic params were unbound. The result was that any craftMethod
    // delegating to `CraftRouter` had `Yielded = unknown`, so
    // `ExtractDeps<...>` returned `{}` instead of `{ CraftRouter: ... }`.
    class GoToHome {
      readonly navigate = craftUse(
        craftMethod('navigate', this, function* () {
          const router = yield* CraftRouter();
          return router.navigate({ to: '' });
        }),
      );
    }

    type _Check = Expect<
      Equal<keyof ExtractDeps<GoToHome['navigate']>, 'CraftRouter'>
    >;
  });

  it('should accept nested paths joined from loadChildren in craftRouterLink and navigate', () => {
    // Regression test: `META_PATHS` initially mapped only over the top-level
    // routes, so children loaded via `loadChildren` were missing from
    // `NavigableRoutePath`. Templates and shortcut calls using a joined path
    // such as `'parent/:teamId/child/:userId'` errored as "not assignable to
    // NavigableRoutePath" even though the route was registered.
    class NestedHost {}

    expect(NestedHost).toBeDefined();

    if (false) {
      CraftTestBed.runInCraftContext(() => {
        const router = craftUse(CraftRouter());
        // Joined path resolves at the type level
        router.navigate({
          to: 'parent/:teamId/child/:userId',
          params: { teamId: '1', userId: '42' },
        });
        router.navigate({
          to: 'parent-typed/:teamId/child/:userId',
          params: { teamId: '1', userId: '42' },
        });
        router.navigate({
          to: 'parent-typed/:teamId/child/:userId',
          // @ts-expect-error router inputs remain URL strings despite the route codec
          params: { teamId: 1, userId: '42' },
        });
        // @ts-expect-error params required for the joined path
        router.navigate({ to: 'parent/:teamId/child/:userId' });
        // @ts-expect-error params missing userId
        router.navigate({
          to: 'parent/:teamId/child/:userId',
          params: { teamId: '1' },
        });
        // @ts-expect-error typo in joined path
        router.navigate({ to: 'parent/:teamId/childz/:userId' });

        CraftRouter.createUrlTree({
          to: 'parent/:teamId/child/:userId',
          params: { teamId: '1', userId: '42' },
        });
        CraftRouter.navigate({
          to: 'parent/:teamId/child/:userId',
          params: { teamId: '1', userId: '42' },
        });
        CraftRouter.navigateByUrl({
          to: 'parent/:teamId/child/:userId',
          params: { teamId: '1', userId: '42' },
        });
        CraftRouter.createUrlTree({
          to: 'auth/login',
        });

        // A view-transition route REQUIRES a `viewTransition` payload.
        router.navigate({
          to: 'media/:mediaId',
          params: { mediaId: '1' },
          viewTransition: { name: 'photo-1', image: null },
        });
        // `null` is an accepted explicit opt-out.
        router.navigate({
          to: 'media/:mediaId',
          params: { mediaId: '1' },
          viewTransition: null,
        });
        // @ts-expect-error viewTransition is required for a view-transition route
        router.navigate({ to: 'media/:mediaId', params: { mediaId: '1' } });
        router.navigate({
          to: 'media/:mediaId',
          params: { mediaId: '1' },
          // @ts-expect-error viewTransition payload requires a `name`
          viewTransition: { image: null },
        });
        CraftRouter.createUrlTree({
          to: 'media/:mediaId',
          params: { mediaId: '1' },
          viewTransition: { name: 'photo-1', image: null },
        });
        // @ts-expect-error viewTransition is required for a view-transition route
        CraftRouter.createUrlTree({
          to: 'media/:mediaId',
          params: { mediaId: '1' },
        });
      });
    }
  });

  it('should keep per-service deps when a craftMethod yields multiple services alongside raw injector helpers', () => {
    // Regression test for a bug in `DependencyRecord` where raw yield helpers
    // (e.g. the ones inside `Console.*` boundary methods that use
    // `HostTag` / `TrackTags`) structurally matched
    // `ServiceYieldRequest<any, any, any>` despite carrying no explicit
    // metadata — so `Name` widened to `string` and `[Key in Name]` collapsed
    // the merged deps map to a `{ [x: string]: ... }` index signature instead
    // of preserving each service's literal name.
    class MultiYield {
      readonly run = craftUse(
        craftMethod('run', this, function* () {
          yield* Console.log('navigating');
          yield* CraftRouter();
        }),
      );
    }

    type _Check = Expect<
      Equal<
        keyof ExtractDeps<MultiYield['run']>,
        'ConsoleService' | 'CraftRouter'
      >
    >;
  });

  it('disposes the browser history popstate listener when the injector is destroyed', () => {
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([])],
    });
    CraftTestBed.runInCraftContext(() => ɵinjectCraftHistory());
    CraftTestBed.resetTestingModule();

    expect(removeSpy.mock.calls.some((call) => call[0] === 'popstate')).toBe(
      true,
    );
    removeSpy.mockRestore();
  });
});
