// @vitest-environment jsdom
import {
  CraftRouteContext,
  CraftNavigationEnd,
  type CraftRouteSnapshot,
  type CraftCanActivate,
  type CraftCanMatch,
  type Data,
  type CraftGuardResult,
  type CraftRouteParams,
  type CraftPartialRouteSnapshot,
  type CraftRouteConfig,
  type CraftRouterState,
  type CraftUrlSegment,
} from './host/craft-router-model';

/**
 * A stand-in DI token. These specs never drove a real router — they only
 * needed some external service to adapt through the removed adapter.
 */
class Router {
  readonly url: string = '/';
  navigateByUrl(_url: string): Promise<boolean> {
    return Promise.resolve(true);
  }
}
import {
  computed,
  CraftInjector,
  inject,
  CraftToken,
  runInCraftContext,
  signal,
  Type,
  type Provider,
  type Signal,
} from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import {
  BehaviorSubject,
  combineLatest,
  EMPTY,
  firstValueFrom,
  isObservable,
  map,
  Subject,
  type Observable,
} from 'rxjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  beforeAll,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';
import { Console } from './browser-boundaries';
import type { ValidateCascadeRoutesFile } from './route-checked-di';
import { FN_WRAP_OBSERVER, FN_WRAPPER } from './fn-wrapper';
import { craftMethod } from './craft-method';
import {
  abstract,
  craftService,
  GetServiceDependencies,
  SERVICE_RUNTIME_OVERRIDES,
  ɵcreateHostTaggedInjector,
  type CraftServiceApi,
} from './craft-service';
import { CraftHttpClient, type CraftHttpRequest } from './craft-http-client';
import { queryParams, type QueryParamsServiceName } from './query-params';
import { pathParams } from './path-params';
import { craftRouteTarget } from './craft-route-target';
import {
  CraftRouteYieldHelper,
  craftRoutes,
  craftRoute,
  type CraftRoutesPublicPropertiesErrors,
  type ResolveCraftRouteComponentDeps,
} from './craft-routes';
import { craftGen } from './craft-gen';
import {
  runCraftGenerator,
  SERVICE_YIELD_WRAPPER,
} from './craft-generator-runtime';
import {
  craftException,
  isCraftException,
  type AnyCraftException,
} from './craft-exception';
import { craftExceptionHandler } from './craft-route-exceptions';
import { GetDeps } from './branded-component/branded-component';
import { HOST_TAG_LIST, HostName, provideHostName } from './host-tag';
import { craftUse } from './craft-use';
import { provideCraftActivatedRoute } from './craft-activated-route';
import {
  provideCraftMatch,
  ɵinjectCraftHistory,
  ɵinjectCraftRouterRuntime,
} from './craft-router-tokens';
import { provideCraftSsrPolicy, ɵinjectCraftSsrPolicy } from './craft-ssr';
import { craftUntilSettled } from './craft-until-settled';
import {
  matchCraftRoutes,
  provideCraftRouter,
  type CraftRouterNavigationApi,
  type CraftCompiledRoute,
  type CraftMatch,
} from './craft-router';
import { createCraftRouterOutletController } from './craft-router-outlet';
import { CRAFT_ROUTE_META, getCraftRouteMeta } from './craft-route-meta';
import { craftSignal, type CraftWritableSignal } from './host/craft-signal';
import { withTransitionTimings } from './craft-pending';
import { craftExpose } from './craft-primitive-gen';
import type { ComponentDepsCarrier } from './branded-component/branded-component';

const flushChain = async () => {
  for (let i = 0; i < 20; i += 1) {
    await Promise.resolve();
  }
};

function activateCraftRoutes(
  routes: readonly CraftCompiledRoute[],
  url: string,
) {
  window.history.replaceState(null, '', url);
  CraftTestBed.configureTestingModule({
    providers: [
      provideCraftRouter(
        routes,
        withTransitionTimings({ stayMs: 0, blankMs: 0, pendingMinMs: 0 }),
      ),
    ],
  });
  return CraftTestBed.runInCraftContext(() =>
    createCraftRouterOutletController(),
  );
}

function _demoUserIdParams(): Signal<string> {
  throw new Error('Type-only helper');
}

function _demoTeamIdParams(): Signal<string> {
  throw new Error('Type-only helper');
}

function _injectDemoCraftLazyLayoutTeamIdData(): Signal<{
  readonly someParentRouteData: 'foo';
}> {
  throw new Error('Type-only helper');
}

function resolveRouteYield<T>(
  iterator: Generator<unknown, T, unknown>,
  injector: CraftInjector,
): T {
  return runCraftGenerator({
    iterator,
    injector,
    hostScope: 'function',
    invalidYieldErrorMessage: 'invalid route yield',
    multipleAppStartErrorMessage: 'multiple route app start yields',
  }).value as T;
}

function createActivatedRouteStub(
  initial: {
    params?: CraftRouteParams;
    data?: Data;
    queryParams?: CraftRouteParams;
  } = {},
) {
  const paramsSubject = new BehaviorSubject<CraftRouteParams>(
    initial.params ?? {},
  );
  const dataSubject = new BehaviorSubject<Data>(initial.data ?? {});
  const queryParamsSubject = new BehaviorSubject<CraftRouteParams>(
    initial.queryParams ?? {},
  );
  const navigationEvents = new Subject<unknown>();

  const snapshot = {
    params: paramsSubject.value,
    data: dataSubject.value,
    queryParams: queryParamsSubject.value,
  };

  const route = {
    params: paramsSubject.asObservable(),
    data: dataSubject.asObservable(),
    queryParams: queryParamsSubject.asObservable(),
    events: navigationEvents.asObservable(),
    snapshot,
    parent: null,
  } as unknown as ActivatedRouteWithCraftMatch;
  const match = craftSignal(buildStubMatch(route, ''));
  route.__craftMatch = match;

  return {
    route,
    setParams(params: CraftRouteParams) {
      snapshot.params = params;
      paramsSubject.next(params);
      navigationEvents.next(new CraftNavigationEnd(1, '/', '/'));
      match.update((current) => ({
        ...current,
        params: params as Record<string, string>,
      }));
    },
    setData(data: Data) {
      snapshot.data = data;
      dataSubject.next(data);
      navigationEvents.next(new CraftNavigationEnd(1, '/', '/'));
      match.update((current) => {
        const nextData = data as Record<string | symbol, unknown>;
        const nextRoute = { ...current.route, data: nextData };
        return {
          ...current,
          data: nextData,
          route: nextRoute,
          routes: current.routes.map((candidate) =>
            candidate.path === current.route.path ? nextRoute : candidate,
          ),
        };
      });
    },
    setQueryParams(queryParams: CraftRouteParams) {
      snapshot.queryParams = queryParams;
      queryParamsSubject.next(queryParams);
      navigationEvents.next(new CraftNavigationEnd(1, '/', '/'));
      match.update((current) => ({
        ...current,
        queryParams: queryParams as Record<string, string>,
      }));
    },
  };
}

function createNestedActivatedRouteStub(config: {
  parentPath: string;
  childPath: string;
  parentParams?: CraftRouteParams;
  parentData?: Data;
  parentQueryParams?: CraftRouteParams;
  childParams?: CraftRouteParams;
  childData?: Data;
  childQueryParams?: CraftRouteParams;
}) {
  const parentParamsSubject = new BehaviorSubject<CraftRouteParams>(
    config.parentParams ?? {},
  );
  const parentDataSubject = new BehaviorSubject<Data>(config.parentData ?? {});
  const parentQueryParamsSubject = new BehaviorSubject<CraftRouteParams>(
    config.parentQueryParams ?? {},
  );
  const childParamsSubject = new BehaviorSubject<CraftRouteParams>(
    config.childParams ?? {},
  );
  const childDataSubject = new BehaviorSubject<Data>(config.childData ?? {});
  const childQueryParamsSubject = new BehaviorSubject<CraftRouteParams>(
    config.childQueryParams ?? {},
  );

  const childRoute = {
    routeConfig: {
      path: config.childPath,
    },
    params: childParamsSubject.asObservable(),
    data: childDataSubject.asObservable(),
    queryParams: childQueryParamsSubject.asObservable(),
    snapshot: {
      params: childParamsSubject.value,
      data: childDataSubject.value,
      queryParams: childQueryParamsSubject.value,
    },
    children: [],
  } as unknown as CraftRouteContext;

  const parentRoute = {
    routeConfig: {
      path: config.parentPath,
    },
    params: parentParamsSubject.asObservable(),
    data: parentDataSubject.asObservable(),
    queryParams: parentQueryParamsSubject.asObservable(),
    snapshot: {
      params: parentParamsSubject.value,
      data: parentDataSubject.value,
      queryParams: parentQueryParamsSubject.value,
    },
    children: [childRoute],
    parent: null,
  } as unknown as CraftRouteContext;

  (childRoute as CraftRouteContext & { parent?: CraftRouteContext }).parent =
    parentRoute;

  return {
    route: parentRoute,
    childRoute,
  };
}

function flattenProviders(
  providers: readonly unknown[] | undefined,
): unknown[] {
  if (!providers) {
    return [];
  }

  return providers.flatMap((provider) =>
    Array.isArray(provider) ? flattenProviders(provider) : [provider],
  );
}

type ActivatedRouteWithCraftMatch = CraftRouteContext & {
  __craftMatch?: CraftWritableSignal<CraftMatch>;
};

function buildStubMatch(
  activatedRoute: CraftRouteContext,
  routePath: string,
  pathname = '/',
): CraftMatch {
  const data = (activatedRoute.snapshot.data ?? {}) as Record<
    string | symbol,
    unknown
  >;
  const route = { path: routePath, data };
  return {
    pathname,
    search: '',
    hash: '',
    params: (activatedRoute.snapshot.params ?? {}) as Record<string, string>,
    queryParams: (activatedRoute.snapshot.queryParams ?? {}) as Record<
      string,
      string
    >,
    route,
    routes: [route],
    data,
  };
}

function createRouteInjector(
  providers: readonly unknown[] | undefined,
  activatedRoute: CraftRouteContext,
  parent?: CraftInjector,
  routePath = '',
  pathname = '/',
): CraftInjector {
  return CraftInjector.create({
    parent,
    providers: [
      provideCraftActivatedRoute(activatedRoute),
      ...(parent
        ? []
        : [
            {
              provide: Router,
              useValue: {
                routerState: {
                  snapshot: {
                    root: {
                      get params() {
                        return activatedRoute.snapshot.params;
                      },
                      get data() {
                        return activatedRoute.snapshot.data;
                      },
                      get queryParams() {
                        return activatedRoute.snapshot.queryParams;
                      },
                      routeConfig: { path: routePath },
                      children: [],
                    },
                  },
                },
                events:
                  (
                    activatedRoute as CraftRouteContext & {
                      events?: Observable<unknown>;
                    }
                  ).events ?? EMPTY,
              },
            },
          ]),
      {
        provide: SERVICE_RUNTIME_OVERRIDES,
        useValue: new Map(),
      },
      {
        provide: FN_WRAPPER,
        useValue: [],
      },
      {
        provide: FN_WRAP_OBSERVER,
        useValue: [],
      },
      {
        provide: SERVICE_YIELD_WRAPPER,
        useValue: [],
      },
      provideCraftMatch(() => {
        const hostRoute = activatedRoute as ActivatedRouteWithCraftMatch;
        const matchSignal =
          hostRoute.__craftMatch ??
          craftSignal(buildStubMatch(activatedRoute, routePath));
        matchSignal.set(buildStubMatch(activatedRoute, routePath, pathname));
        hostRoute.__craftMatch = matchSignal;
        return matchSignal;
      }),
      ...flattenProviders(providers),
    ] as never[],
  });
}

function configureRouteTestingModule(
  providers: readonly unknown[] | undefined,
  activatedRoute: CraftRouteContext,
) {
  CraftTestBed.configureTestingModule({
    providers: [
      provideCraftActivatedRoute(activatedRoute),
      {
        provide: SERVICE_RUNTIME_OVERRIDES,
        useValue: new Map(),
      },
      {
        provide: SERVICE_YIELD_WRAPPER,
        useValue: [],
      },
      ...flattenProviders(providers),
    ] as never[],
  });
}

const activatedRouteSnapshotStub = {} as CraftRouteSnapshot;
const routerStateSnapshotStub = {} as CraftRouterState;
const partialMatchRouteSnapshotStub = {} as CraftPartialRouteSnapshot;
const urlSegmentsStub = [] as CraftUrlSegment[];

function getCanActivateGuard(
  route: CraftRouteConfig | CraftCompiledRoute,
): CraftCanActivate {
  const guard = route.canActivate?.[0];

  if (typeof guard !== 'function') {
    throw new Error('Expected route.canActivate[0] to be a function.');
  }

  return guard as CraftCanActivate;
}

function getCanMatchGuard(
  route: CraftRouteConfig | CraftCompiledRoute,
): CraftCanMatch {
  const guard = route.canMatch?.[0];

  if (typeof guard !== 'function') {
    throw new Error('Expected route.canMatch[0] to be a function.');
  }

  return guard as CraftCanMatch;
}

function fakeHttpCall<T>(
  resolved: PromiseLike<T>,
): Generator<unknown, PromiseLike<T>, unknown> {
  return (function* () {
    return resolved;
  })();
}

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  window.history.replaceState(null, '', '/');
});

describe('craftRoutes', () => {
  it('types pathParams keys and decode exceptions against the route path', () => {
    if (false) {
      const pagePathParam = pathParams('page');
      expectTypeOf(pagePathParam).toBeFunction();
      craftRoute('page/:page', {
        pathParams: { page: pagePathParam },
      });

      const lazyPage = (component: Type<unknown>) => ({
        loadComponent: async () => component,
      });
      const lazyPageWithPathParams = craftRoute('page/:page', {
        ...lazyPage(class Page {}),
        pathParams: { page: pagePathParam },
        pendingComponent: craftRouteTarget(null),
        holdUntil: function* () {
          return null as never;
        },
      });
      expectTypeOf(lazyPageWithPathParams).toMatchTypeOf<{
        loadComponent: (...args: any[]) => unknown;
        path: 'page/:page';
        pathParams: { page: typeof pagePathParam };
        pendingComponent: NonNullable<unknown>;
      }>();

      craftRoute(
        'page/:page',
        {
          pathParams: {
            page: pathParams('page', {
              codec: {
                decode: (_raw: string) => {
                  throw new Error('invalid page');
                },
                encode: (value: number) => String(value),
              },
            }),
          },
        },
        {
          PathParamDecodeError: craftExceptionHandler(function* ({
            globalError,
          }) {
            return globalError();
          }),
        },
      );

      // @ts-expect-error pathParams keys must name a segment in the route path
      craftRoute('page/:page', {
        pathParams: { other: pathParams('other') },
      });
      // @ts-expect-error the declaration's name must match its record key
      craftRoute('page/:page', {
        pathParams: { page: pathParams('other') },
      });

      craftRoutes('mismatchedPathParams', [
        // @ts-expect-error pathParams keys must name a segment in the route path
        {
          path: 'page/:page',
          loadComponent: async () => null as unknown as Type<unknown>,
          pathParams: { other: pathParams('other') },
        },
      ]);

      // @ts-expect-error optional path segments are not supported by pathParams yet
      craftRoute('page/:page?', {
        pathParams: { page: pathParams('page') },
      });
    }
  });

  it('does not import @angular/router at runtime', () => {
    const source = readFileSync(
      join(import.meta.dirname, 'craft-routes.ts'),
      'utf8',
    );
    expect(source).not.toMatch(
      /^import\s+(?!type\b)[^;]*from ['"]@angular\/router['"]/m,
    );
  });

  it('compiles a route SSR default into its route injector providers', () => {
    const policy = { mode: 'block' as const, timeoutMs: 2_500 };
    const { appRoutes } = craftRoutes('app', [
      {
        path: 'dashboard',
        loadComponent: async () => null as unknown as Type<unknown>,
        ssr: policy,
      },
    ]);

    const route = appRoutes.toRoutes()[0];
    expect(route.providers).toBeDefined();
    const injector = createRouteInjector(
      route.providers,
      createActivatedRouteStub().route,
    );
    expect(runInCraftContext(injector, () => ɵinjectCraftSsrPolicy())).toEqual(
      policy,
    );
  });

  it('should expose a yieldable service helper for params', () => {
    const routes = craftRoutes('player', [
      {
        path: 'mutation/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        data: {
          myCustomData: 'test',
        },
      },
    ]);

    expect(routes.playerRoutes.name).toBe('player');
    expectTypeOf(routes.playerRoutes.name).toEqualTypeOf<'player'>();

    expectTypeOf(routes.PlayerUserIdParams).toEqualTypeOf<
      CraftRouteYieldHelper<'PlayerUserIdParams', Signal<string>>
    >();
    // @ts-expect-error path params no longer expose synchronous inject helpers
    routes.injectPlayerUserIdParams;
    expect('injectPlayerUserIdParams' in routes).toBe(false);

    // Route data is consumed through route inputs or the route-local `Data`
    // generator in `withProviders`, never through a collection-level helper.
    // @ts-expect-error route data inject helpers are intentionally not public
    routes.injectPlayerMutationData;
  });

  it('should yield route params through the service-shaped helper', () => {
    const { playerRoutes, PlayerUserIdParams } = craftRoutes('player', [
      {
        path: 'mutation/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);
    const routeConfig = playerRoutes.toRoutes()[0];
    const activatedRoute = createActivatedRouteStub({
      params: { userId: '12' },
    });
    const injector = createRouteInjector(
      routeConfig.providers,
      activatedRoute.route,
      undefined,
      routeConfig.path,
    );

    const userId = resolveRouteYield(PlayerUserIdParams(), injector);

    expectTypeOf(userId).toEqualTypeOf<Signal<string>>();
    expect(userId()).toBe('12');
  });

  it('creates a route-scoped pathParams primitive and navigates with its codec', async () => {
    const pagePathParam = pathParams(
      'page',
      {
        fallbackValue: 1,
        codec: {
          decode: (raw: string) => {
            if (!/^\d+$/.test(raw)) {
              return craftException(
                { _tag: 'INVALID_PAGE', scope: 'parse' },
                { raw },
              );
            }
            return Number(raw);
          },
          encode: (value: number) => String(value),
        },
      },
      function* ({ value, set }) {
        yield* craftMethod('nextPage', function* () {
          const current = value();
          if (isCraftException(current)) return current;
          return yield* set(current + 1);
        });
      },
    );
    const { playerRoutes } = craftRoutes('player', [
      craftRoute('users/:userId/page/:page', {
        loadComponent: async () => null as unknown as Type<unknown>,
        pathParams: { page: pagePathParam },
      }),
    ]);

    const routeConfig = playerRoutes.toRoutes()[0];
    const activatedRoute = createActivatedRouteStub({
      params: { userId: '42', page: 'invalid' },
    });
    await CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([])],
    }).compileComponents();
    const injector = createRouteInjector(
      routeConfig.providers,
      activatedRoute.route,
      CraftTestBed.inject(CraftInjector),
      routeConfig.path,
      '/users/42/page/invalid',
    );
    const page = resolveRouteYield(pagePathParam(), injector);

    expect(craftUse(page.value())).toBe(1);
    expect(craftUse(page.hasException())).toBe(true);
    expect(craftUse(page.exception())?._tag).toBe('INVALID_PAGE');
    resolveRouteYield(page.nextPage(), injector);
    expect(
      runInCraftContext(injector, () => ɵinjectCraftHistory()!.get().pathname),
    ).toBe('/users/42/page/2');
  });

  it('keeps path parameters as strings when no codec is declared', async () => {
    const slugPathParam = pathParams('slug');
    const { rawRoutes } = craftRoutes('raw', [
      craftRoute('items/:slug', {
        loadComponent: async () => null as unknown as Type<unknown>,
        pathParams: { slug: slugPathParam },
      }),
    ]);
    const route = rawRoutes.toRoutes()[0];
    const activatedRoute = createActivatedRouteStub({
      params: { slug: 'first' },
    });
    await CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([])],
    }).compileComponents();
    const injector = createRouteInjector(
      route.providers,
      activatedRoute.route,
      CraftTestBed.inject(CraftInjector),
      route.path,
      '/items/first',
    );
    const slug = resolveRouteYield(slugPathParam(), injector);

    expect(craftUse(slug.value())).toBe('first');
    resolveRouteYield(slug.set('second'), injector);
    expect(
      runInCraftContext(injector, () => ɵinjectCraftHistory()!.get().pathname),
    ).toBe('/items/second');
  });

  it('returns path decoding exceptions through the route match stage without a fallback', () => {
    const routes = craftRoutes('invalidPathParam', [
      {
        path: 'page/:page',
        loadComponent: async () => null as unknown as Type<unknown>,
        pathParams: {
          page: pathParams('page', {
            codec: {
              decode: (raw: string): number | AnyCraftException =>
                craftException(
                  { _tag: 'INVALID_PAGE', scope: 'parse' },
                  { raw },
                ),
              encode: (value: number) => String(value),
            },
          }),
        },
      },
    ]);
    const route = routes.invalidPathParamRoutes.toRoutes()[0];
    const meta = getCraftRouteMeta(route.data);
    const activatedRoute = createActivatedRouteStub({
      params: { page: 'not-a-number' },
    });
    const injector = createRouteInjector(
      route.providers,
      activatedRoute.route,
      undefined,
      route.path,
      '/page/not-a-number',
    );

    const exception = resolveRouteYield(
      meta!.match!(activatedRoute.route.snapshot as never, {} as never),
      injector,
    ) as AnyCraftException;
    expect(exception._tag).toBe('INVALID_PAGE');
    expect(exception.scope).toBe('parse');
    expect(exception.identifier).toBe('page');

    const throwingRoutes = craftRoutes('throwingPathParam', [
      {
        path: 'page/:page',
        loadComponent: async () => null as unknown as Type<unknown>,
        pathParams: {
          page: pathParams('page', {
            codec: {
              decode: () => {
                throw new Error('bad page');
              },
              encode: String,
            },
          }),
        },
      },
    ]);
    const throwingRoute = throwingRoutes.throwingPathParamRoutes.toRoutes()[0];
    const throwingMeta = getCraftRouteMeta(throwingRoute.data);
    const throwingInjector = createRouteInjector(
      throwingRoute.providers,
      activatedRoute.route,
      undefined,
      throwingRoute.path,
      '/page/not-a-number',
    );
    const normalizedException = resolveRouteYield(
      throwingMeta!.match!(activatedRoute.route.snapshot as never, {} as never),
      throwingInjector,
    ) as AnyCraftException;
    expect(normalizedException._tag).toBe('PathParamDecodeError');
    expect(normalizedException.scope).toBe('parse');
  });

  it('should type a queryParams definition by its service name and the keys it owns', () => {
    const listQueryParams = queryParams('list', {
      state: {
        page: {
          fallbackValue: 1,
          codec: {
            decode: (value: string) => parseInt(value, 10),
            encode: (value: number) => String(value),
          },
        },
        pageSize: {
          fallbackValue: 10,
          codec: {
            decode: (value: string) => parseInt(value, 10),
            encode: (value: number) => String(value),
          },
        },
      },
    });

    expectTypeOf<
      QueryParamsServiceName<'list'>
    >().toEqualTypeOf<'ListQueryParams'>();
    expectTypeOf(listQueryParams).toBeFunction();

    const { playerRoutes, ListQueryParams } = craftRoutes('player', [
      {
        path: 'list',
        loadComponent: async () => null as unknown as Type<unknown>,
        queryParams: [listQueryParams],
      },
    ]);

    type ListEntry = (typeof playerRoutes.META_DATA)[0];
    expectTypeOf<keyof ListEntry['queryParams']>().toEqualTypeOf<
      'page' | 'pageSize'
    >();
    expectTypeOf(ListQueryParams).toEqualTypeOf(listQueryParams);
    expect(playerRoutes.toRoutes().map((route) => route.path)).toEqual([
      'list',
    ]);
  });

  it('should yield route queryParams and keep them reactive with router updates', async () => {
    vi.useFakeTimers();

    try {
      const listQueryParams = queryParams(
        'pagination',
        {
          state: {
            page: {
              fallbackValue: 1,
              codec: {
                decode: (value: string) => parseInt(value, 10),
                encode: (value: number) => String(value),
              },
            },
            pageSize: {
              fallbackValue: 10,
              codec: {
                decode: (value: string) => parseInt(value, 10),
                encode: (value: number) => String(value),
              },
            },
          },
        },
        function* ({ set, update, patch, reset }) {
          yield* craftExpose('set', set);
          yield* craftExpose('update', update);
          yield* craftExpose('patch', patch);
          yield* craftExpose('reset', reset);
        },
      );
      const { playerRoutes: appRoutes } = craftRoutes('player', [
        {
          path: 'list',
          loadComponent: async () => null as unknown as Type<unknown>,
          queryParams: [listQueryParams],
        },
      ]);
      const compiledRoutes = appRoutes.toRoutes();

      await CraftTestBed.configureTestingModule({
        providers: [provideCraftRouter(compiledRoutes)],
      }).compileComponents();

      const router = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftRouterRuntime()! as CraftRouterNavigationApi,
      );
      const routeConfig = compiledRoutes[0];

      await router.navigateByUrl('/list?page=2');
      await vi.runAllTimersAsync();

      const injector = createRouteInjector(
        routeConfig.providers,
        createActivatedRouteStub().route,
        CraftTestBed.inject(CraftInjector),
        routeConfig.path,
      );
      const address = resolveRouteYield(
        runInCraftContext(injector, () => listQueryParams()),
        injector,
      );

      expect(craftUse(address.page())).toBe(2);
      expect(craftUse(address.pageSize())).toBe(10);

      address.set({
        page: 5,
        pageSize: 50,
      });
      await vi.runAllTimersAsync();
      expect(craftUse(address.page())).toBe(5);
      expect(craftUse(address.pageSize())).toBe(50);
      expect(router.url).toContain('page=5');
      expect(router.url).toContain('pageSize=50');

      address.update((current) => ({
        ...current,
        page: current.page + 1,
      }));
      await vi.runAllTimersAsync();
      expect(craftUse(address.page())).toBe(6);
      expect(router.url).toContain('page=6');

      address.patch({
        pageSize: 25,
      });
      await vi.runAllTimersAsync();
      expect(craftUse(address.pageSize())).toBe(25);
      expect(router.url).toContain('pageSize=25');

      await router.navigateByUrl('/list?page=3&pageSize=20');
      await vi.runAllTimersAsync();
      expect(craftUse(address.page())).toBe(3);
      expect(craftUse(address.pageSize())).toBe(20);

      address.reset();
      await vi.runAllTimersAsync();
      expect(craftUse(address.page())).toBe(1);
      expect(craftUse(address.pageSize())).toBe(10);
      expect(router.url).toBe('/list');
    } finally {
      vi.useRealTimers();
    }
  });

  it('should resolve parent route queryParams from a deeper lazy child context', async () => {
    vi.useFakeTimers();

    try {
      const childRoutes = craftRoutes('child', [
        {
          path: 'details',
          loadComponent: async () => null as unknown as Type<unknown>,
        },
      ]);
      const layoutQueryParams = queryParams(
        'pagination',
        {
          state: {
            page: {
              fallbackValue: 1,
              codec: {
                decode: (value: string) => parseInt(value, 10),
                encode: (value: number) => String(value),
              },
            },
          },
        },
        function* ({ patch }) {
          yield* craftExpose('patch', patch);
        },
      );
      const { parentRoutes } = craftRoutes('parent', [
        {
          path: 'layout',
          queryParams: [layoutQueryParams],
          loadChildren: () => childRoutes.childRoutes,
        },
      ]);
      const parentCompiledRoutes = parentRoutes.toRoutes();

      await CraftTestBed.configureTestingModule({
        providers: [provideCraftRouter(parentCompiledRoutes)],
      }).compileComponents();

      const router = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftRouterRuntime()! as CraftRouterNavigationApi,
      );

      await router.navigateByUrl('/layout/details?page=4');
      await vi.runAllTimersAsync();

      const parentInjector = createRouteInjector(
        parentCompiledRoutes[0]?.providers,
        createActivatedRouteStub().route,
        CraftTestBed.inject(CraftInjector),
        parentCompiledRoutes[0]?.path,
      );
      const childRouteConfig = childRoutes.childRoutes.toRoutes()[0];
      const childInjector = createRouteInjector(
        childRouteConfig.providers,
        createActivatedRouteStub().route,
        parentInjector,
        childRouteConfig.path,
      );
      const address = resolveRouteYield(
        runInCraftContext(childInjector, () => layoutQueryParams()),
        childInjector,
      );

      expect(craftUse(address.page())).toBe(4);

      address.patch({
        page: 5,
      });
      await vi.runAllTimersAsync();

      expect(craftUse(address.page())).toBe(5);
      expect(router.url).toContain('page=5');
    } finally {
      vi.useRealTimers();
    }
  });

  it('should allow paramsProvider to transform the injected param type', () => {
    const { testRoutes: appRoutes, TestUserIdParams } = craftRoutes('test', [
      {
        path: 'query/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        paramsProvider: (params) => ({
          userId: computed(() => Number(params().userId)),
        }),
      },
    ]);

    const routeConfig = appRoutes.toRoutes()[0];
    const activatedRoute = createActivatedRouteStub({
      params: {
        userId: '12',
      },
    });
    const injector = createRouteInjector(
      routeConfig.providers,
      activatedRoute.route,
      undefined,
      routeConfig.path,
    );
    const userId = resolveRouteYield(TestUserIdParams(), injector);

    expectTypeOf(userId).toEqualTypeOf<Signal<number>>();
    expect(userId()).toBe(12);
  });

  it('should accept craft-aware loadChildren and defer lazy route conversion', async () => {
    let loaded = false;
    const childRoutes = craftRoutes('child', [
      {
        path: 'details/:teamId',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);
    const { parentRoutes: appRoutes } = craftRoutes('parent', [
      {
        path: 'users/:userId',
        loadChildren: () => {
          loaded = true;
          return childRoutes.childRoutes;
        },
      },
    ]);

    const routeConfig = appRoutes.toRoutes()[0];

    expect(loaded).toBe(false);
    expect(routeConfig.loadChildren).toBeTypeOf('function');

    const lazyRoutes = (await routeConfig.loadChildren?.()) as
      | CraftRouteConfig[]
      | undefined;

    expect(loaded).toBe(true);
    expect(lazyRoutes).toHaveLength(1);
    expect(lazyRoutes?.[0]?.path).toBe('details/:teamId');
  });

  it('types the links of a loadChildren generator', async () => {
    const pages: { path: string }[] = [{ path: 'shops/:slug' }];
    const { generatorRoutes } = craftRoutes('generator', [
      {
        path: 'known',
        // oxlint-disable-next-line require-yield -- Only its type matters here.
        loadChildren: function* () {
          return craftRoutes('generatorChild', [
            {
              path: 'details/:teamId',
              loadComponent: async () => null as unknown as Type<unknown>,
            },
          ]).generatorChildRoutes;
        },
      },
      {
        path: 'runtime',
        // oxlint-disable-next-line require-yield -- Only its type matters here.
        loadChildren: function* () {
          return craftRoutes(
            'generatorPage',
            pages.map(({ path }) => craftRoute(path, { data: { path } })),
          ).generatorPageRoutes.toRoutes();
        },
      },
    ]);

    // Known routes keep typed links. Routes built at run time add none, and
    // above all no `string`, which would accept any link of the application.
    type Paths = (typeof generatorRoutes.META_PATHS)[number]['path'];
    expectTypeOf<Paths>().toEqualTypeOf<
      'known' | 'known/details/:teamId' | 'runtime'
    >();

    await expect(
      generatorRoutes.toRoutes()[0].loadChildren?.(),
    ).rejects.toThrow('needs the injector of an application');
  });

  it('should accept component routes that also lazy-load children', async () => {
    let loaded = false;
    const childRoutes = craftRoutes('child', [
      {
        path: 'details/:teamId',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);
    const { parentRoutes: appRoutes, ParentUserIdParams } = craftRoutes(
      'parent',
      [
        {
          path: 'users/:userId',
          loadComponent: async () => null as unknown as Type<unknown>,
          loadChildren: () => {
            loaded = true;
            return childRoutes.childRoutes;
          },
        },
      ],
    );

    const routeConfig = appRoutes.toRoutes()[0];

    expectTypeOf(ParentUserIdParams).toEqualTypeOf<
      CraftRouteYieldHelper<'ParentUserIdParams', Signal<string>>
    >();
    expect(routeConfig.loadComponent).toBeTypeOf('function');
    expect(routeConfig.loadChildren).toBeTypeOf('function');
    expect(loaded).toBe(false);

    const lazyRoutes = (await routeConfig.loadChildren?.()) as
      | CraftRouteConfig[]
      | undefined;

    expect(loaded).toBe(true);
    expect(lazyRoutes).toHaveLength(1);
    expect(lazyRoutes?.[0]?.path).toBe('details/:teamId');
  });

  it('should accept plain Craft route config arrays from loadChildren and defer execution', async () => {
    let loaded = false;
    const plainRoutes: CraftRouteConfig[] = [{ path: 'child', children: [] }];
    const { parentRoutes: appRoutes } = craftRoutes('parent', [
      {
        path: 'profile',
        loadChildren: () => {
          loaded = true;
          return plainRoutes;
        },
      },
    ]);

    const routeConfig = appRoutes.toRoutes()[0];

    expect(loaded).toBe(false);
    expect(routeConfig.loadChildren).toBeTypeOf('function');

    const result = await routeConfig.loadChildren?.();

    expect(loaded).toBe(true);
    expect(result).toEqual(plainRoutes);
  });

  describe('a child route declared inline in `children`', () => {
    const load = async () => null as unknown as Type<unknown>;

    it('is refused when the routes are compiled, naming the route and what to write', () => {
      const { parentRoutes } = craftRoutes('parent', [
        // @ts-expect-error ERROR_inline_route_children_are_not_compiled
        craftRoute('parent', {
          loadComponent: load,
          children: [craftRoute('child', { loadComponent: load })],
        }),
      ]);

      expect(() => parentRoutes.toRoutes()).toThrowError(
        /Route "parent" declares the child route "child" inline[\s\S]*children: childRoutes\.toRoutes\(\)/,
      );
    });

    it('is refused in a plain route object as well', () => {
      const { parentRoutes } = craftRoutes('parent', [
        // @ts-expect-error ERROR_inline_route_children_are_not_compiled
        {
          path: 'parent',
          loadComponent: load,
          children: [{ path: 'child', loadComponent: load }],
        },
      ]);

      expect(() => parentRoutes.toRoutes()).toThrowError(
        /Route "parent" declares the child route "child" inline/,
      );
    });

    it('accepts the routes a neighbouring craftRoutes compiled', () => {
      const { childRoutes } = craftRoutes('child', [
        craftRoute('child', { loadComponent: load }),
      ]);
      const { parentRoutes } = craftRoutes('parent', [
        craftRoute('parent', {
          loadComponent: load,
          children: childRoutes.toRoutes(),
        }),
      ]);

      expect(() => parentRoutes.toRoutes()).not.toThrow();
    });
  });

  describe('the providers of child routes', () => {
    const { provideChildMarker } = craftService(
      { name: 'ChildMarker', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );
    const load = async () => null as unknown as Type<unknown>;
    const child = () =>
      craftRoute('child', { loadComponent: load }).withProviders(() => [
        provideChildMarker(),
      ]);
    const providersOf = (route: unknown) =>
      (route as { providers?: readonly unknown[] }).providers ?? [];

    it('keeps the providers of a route that is already compiled', () => {
      const { childRoutes } = craftRoutes('child', [child()]);
      const compiled = childRoutes.toRoutes();
      expect(providersOf(compiled[0]).length).toBeGreaterThan(0);

      const { parentRoutes } = craftRoutes('parent', [
        {
          path: 'parent',
          loadComponent: load,
          children: compiled,
        },
      ]);
      const [parent] = parentRoutes.toRoutes();
      const [nested] = (parent as { children: unknown[] }).children;
      expect(providersOf(nested)).toEqual(providersOf(compiled[0]));
    });

    it.each([
      ['an array of builders', () => [child()]],
      [
        'an array of compiled routes',
        () => craftRoutes('c', [child()]).cRoutes.toRoutes(),
      ],
    ])(
      'wires the providers of %s returned by loadChildren',
      async (_name, make) => {
        const { parentRoutes } = craftRoutes('parent', [
          craftRoute('parent', { loadChildren: async () => make() as never }),
        ]);
        const [parent] = parentRoutes.toRoutes();
        const lazy = (await parent.loadChildren?.()) as unknown[];
        expect(providersOf(lazy[0]).length).toBeGreaterThan(0);
      },
    );
  });

  it('should accept plain Craft route config arrays wrapped in a Promise from loadChildren', async () => {
    const plainRoutes: CraftRouteConfig[] = [
      { path: 'async-child', children: [] },
    ];
    const { parentRoutes: appRoutes } = craftRoutes('parent', [
      {
        path: 'profile',
        loadChildren: () => Promise.resolve(plainRoutes),
      },
    ]);

    const routeConfig = appRoutes.toRoutes()[0];
    const result = await routeConfig.loadChildren?.();

    expect(result).toEqual(plainRoutes);
  });

  it('should support canActivate generator alongside Craft loadChildren — outlet-driven guards', async () => {
    const { Auth, provideAuth } = craftService(
      { name: 'Auth', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('currentUser', { id: 1 });
      },
    );
    const plainRoutes: CraftRouteConfig[] = [{ path: 'child', children: [] }];
    const { testRoutes: appRoutes } = craftRoutes('test', [
      craftRoute('profile', {
        loadComponent: async () => null as unknown as Type<unknown>,
        loadChildren: () => plainRoutes,
        canActivate: function* () {
          const auth = yield* Auth();
          return !!auth.currentUser;
        },
      }).withProviders(() => [provideAuth()]),
    ]);

    const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/profile');
    await flushChain();

    expect(outlet.state()).toBe('loaded');
  });

  it('should support a redirectTo generator that yields tracked dependencies', () => {
    const { Auth, provideAuth } = craftService(
      { name: 'Auth', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('isAdmin', () => true);
      },
    );
    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: function* () {
          const auth = yield* Auth();
          return auth.isAdmin() ? '/pizzerias/admin' : '/pizzerias';
        },
        providersFn: () => [provideAuth()],
      },
    ]);

    const routeConfig = appRoutes.toRoutes()[0];
    const activatedRoute = createActivatedRouteStub();
    const injector = createRouteInjector(
      routeConfig.providers,
      activatedRoute.route,
      undefined,
      routeConfig.path,
    );

    expect(typeof routeConfig.redirectTo).toBe('function');

    const produced = (
      routeConfig.redirectTo as (
        snapshot: CraftPartialRouteSnapshot,
      ) => Generator<unknown, string, unknown>
    )(partialMatchRouteSnapshotStub);

    const result = runInCraftContext(
      injector,
      () =>
        runCraftGenerator({
          iterator: produced,
          injector,
          hostScope: 'function',
          invalidYieldErrorMessage: 'invalid redirect yield',
          multipleAppStartErrorMessage: 'multiple redirect app start',
        }).value,
    );

    expect(result).toBe('/pizzerias/admin');
  });

  it('should pass a plain string redirectTo straight through', () => {
    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: '/pizzerias',
      },
    ]);

    expect(appRoutes.toRoutes()[0].redirectTo).toBe('/pizzerias');
  });

  it('follows a craftRoutes-compiled function redirectTo through the matcher', () => {
    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: () => '/home',
      },
      {
        path: 'home',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);

    const match = matchCraftRoutes(appRoutes.toRoutes(), {
      pathname: '/',
      search: '',
      hash: '',
    });

    expect(match?.pathname).toBe('/home');
    expect(match?.route.path).toBe('home');
  });

  it('follows a craftRoutes-compiled generator redirectTo through the matcher', () => {
    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: function* () {
          return '/home';
        },
      },
      {
        path: 'home',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);

    const match = matchCraftRoutes(appRoutes.toRoutes(), {
      pathname: '/',
      search: '',
      hash: '',
    });

    expect(match?.pathname).toBe('/home');
    expect(match?.route.path).toBe('home');
  });

  it('should resolve params from the matching child CraftRouteContext in lazy contexts', () => {
    const routes = craftRoutes('test', [
      {
        path: 'users/:userId',
        data: {
          title: 'Lazy route',
        },
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);
    const { testRoutes: appRoutes, TestUserIdParams } = routes;
    const routeConfig = appRoutes.toRoutes()[0];
    const activatedRoute = createNestedActivatedRouteStub({
      parentPath: 'craft/lazy-layout',
      childPath: 'users/:userId',
      childParams: {
        userId: '42',
      },
      childData: {
        title: 'Lazy route',
      },
    });
    const injector = createRouteInjector(
      routeConfig.providers,
      activatedRoute.childRoute,
      undefined,
      routeConfig.path,
    );

    const userId = resolveRouteYield(TestUserIdParams(), injector);

    expect(userId()).toBe('42');
    expect('injectTestUsersUserIdData' in routes).toBe(false);
  });

  it('should accept craft canActivate/canMatch guard contracts', () => {
    const pending = signal<CraftGuardResult | undefined>(undefined);

    craftRoutes('test', [
      {
        path: 'signal-guard',
        loadComponent: async () => null as unknown as Type<unknown>,
        canActivate: () => pending,
      },
      {
        path: 'observable-guard',
        loadComponent: async () => null as unknown as Type<unknown>,
        canActivate: () => {
          return new BehaviorSubject<CraftGuardResult | undefined>(
            undefined,
          ).asObservable();
        },
      },
      {
        path: 'match-guard',
        loadComponent: async () => null as unknown as Type<unknown>,
        canMatch: () => {
          return true;
        },
      },
      {
        path: 'invalid-match-guard',
        loadComponent: async () => null as unknown as Type<unknown>,
        // @ts-expect-error canMatch does not accept Observable results
        canMatch: () => new BehaviorSubject(true).asObservable(),
      },
    ]);
  });

  it('should accept a component route whose component carries no dependency', () => {
    const { testRoutes } = craftRoutes('test', [
      {
        path: 'query/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);

    expect(testRoutes.META_DATA).toEqual([{ path: 'query/:userId' }]);
  });

  it('should keep lazy child inject helpers scoped to the lazy module result', () => {
    const childRoutes = craftRoutes('child', [
      {
        path: 'details/:teamId',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);
    const parentRoutes = craftRoutes('parent', [
      {
        path: 'users',
        loadChildren: () => childRoutes.childRoutes,
      },
    ]);

    expect(childRoutes.ChildTeamIdParams).toBeTypeOf('function');
    type _LazyHelperShouldStayLocal =
      // @ts-expect-error lazy child helpers should stay scoped to the lazy routes module
      typeof parentRoutes.ParentTeamIdParams;
  });

  it('should keep parent route helper scoping inside lazy child metadata', () => {
    const parentRoutes = craftRoutes('parent', [
      {
        path: 'layout/:teamId',
        data: {
          title: 'Layout',
        },
        loadChildren: () => childRoutes.childRoutes,
      },
      {
        path: 'other/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);

    type ChildRouteDeps = GetDeps<{
      deps: {};
      propertiesDeps: {
        parentTeamId: {
          ParentTeamIdParams: ReturnType<typeof _demoTeamIdParams>;
        };
        invalidUserId: {
          ParentUserIdParams: ReturnType<typeof _demoUserIdParams>;
        };
      };
      provided: {};
      publicProperties: {};
    }>;

    const childRoutes = craftRoutes('child', [
      {
        path: 'users/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ChildRouteDeps>),
      },
    ]);

    expectTypeOf(parentRoutes.parentRoutes.META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'layout/:teamId';
        },
        {
          path: 'layout/:teamId/users/:userId';
          provided: {};
          deps: {};
          publicProperties: {};
        },
        {
          path: 'other/:userId';
        },
      ]
    >();
  });

  it('should keep parent route helper scoping inside async lazy child metadata', () => {
    const parentRoutes = craftRoutes('parent', [
      {
        path: 'layout/:teamId',
        data: {
          title: 'Layout',
        },
        loadChildren: async () => childRoutes.childRoutes,
      },
      {
        path: 'other/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);

    type ChildRouteDeps = GetDeps<{
      deps: {};
      propertiesDeps: {
        parentTeamId: {
          ParentTeamIdParams: ReturnType<typeof _demoTeamIdParams>;
        };
        invalidUserId: {
          ParentUserIdParams: ReturnType<typeof _demoUserIdParams>;
        };
      };
      provided: {};
      publicProperties: {};
    }>;

    const childRoutes = craftRoutes('child', [
      {
        path: 'users/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ChildRouteDeps>),
      },
    ]);

    expectTypeOf(parentRoutes.parentRoutes.META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'layout/:teamId';
        },
        {
          path: 'layout/:teamId/users/:userId';
          provided: {};
          deps: {};
          publicProperties: {};
        },
        {
          path: 'other/:userId';
        },
      ]
    >();
  });

  it('should keep parent route helper scoping with destructured lazy route apps', () => {
    const parentRoutes = craftRoutes('parent', [
      {
        path: 'layout/:teamId',
        data: {
          title: 'Layout',
        },
        loadChildren: async () => lazyRoutes,
      },
      {
        path: 'other/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);

    type ChildRouteDeps = GetDeps<{
      deps: {};
      propertiesDeps: {
        parentTeamId: {
          ParentTeamIdParams: ReturnType<typeof _demoTeamIdParams>;
        };
        invalidUserId: {
          ParentUserIdParams: ReturnType<typeof _demoUserIdParams>;
        };
      };
      provided: {};
      publicProperties: {};
    }>;

    const { childRoutes: lazyRoutes } = craftRoutes('child', [
      {
        path: 'users/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ChildRouteDeps>),
      },
    ]);

    expectTypeOf(parentRoutes.parentRoutes.META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'layout/:teamId';
        },
        {
          path: 'layout/:teamId/users/:userId';
          provided: {};
          deps: {};
          publicProperties: {};
        },
        {
          path: 'other/:userId';
        },
      ]
    >();
  });

  it('should preserve demo lazy child missing providers in flattened metadata', () => {
    type DemoLazyLayoutChildDeps = GetDeps<{
      deps: {};
      provided: {};
      publicProperties: {};
      missingProvider: {
        DemoUserIdParams: ReturnType<typeof _demoUserIdParams>;
      };
    }>;

    const { lazyLayoutRoutes } = craftRoutes('lazyLayout', [
      {
        path: 'users/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<DemoLazyLayoutChildDeps>),
      },
    ]);

    const { demoRoutes: _demoRoutes } = craftRoutes('demo', [
      {
        path: 'craft/lazy-layout/:teamId',
        loadChildren: async () => lazyLayoutRoutes,
      },
    ]);

    type DemoLazyLayoutChildMeta = Extract<
      (typeof _demoRoutes.META_DATA)[number],
      {
        path: 'craft/lazy-layout/:teamId/users/:userId';
      }
    >;

    expectTypeOf<DemoLazyLayoutChildMeta>().toEqualTypeOf<{
      path: 'craft/lazy-layout/:teamId/users/:userId';
      deps: {};
      provided: {};
      publicProperties: {};
      missingProvider: {
        DemoUserIdParams: ReturnType<typeof _demoUserIdParams>;
      };
    }>();
  });

  it('should remove lazy child missing providers satisfied by the direct parent route providers', () => {
    const { provideCounter, Counter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    type ChildRouteDeps = GetDeps<{
      deps: {};
      provided: {};
      publicProperties: {};
      missingProvider: {
        Counter: ReturnType<typeof Counter>;
      };
    }>;

    const { childRoutes } = craftRoutes('child', [
      {
        path: 'users/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ChildRouteDeps>),
      },
    ]);

    const { parentRoutes } = craftRoutes('parent', [
      craftRoute('layout/:teamId', {
        loadComponent: async () => null as unknown as Type<unknown>,
        loadChildren: async () => childRoutes,
      }).withProviders(() => [provideCounter()]),
    ]);

    expectTypeOf(parentRoutes.META_PATHS).toEqualTypeOf<
      readonly [
        { path: 'layout/:teamId' },
        { path: 'layout/:teamId/users/:userId' },
      ]
    >();
  });

  it('should not treat sibling route providers as covering lazy child missing providers', () => {
    const { provideCounter, Counter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    type ChildRouteDeps = GetDeps<{
      deps: {};
      provided: {};
      publicProperties: {};
      missingProvider: {
        Counter: ReturnType<typeof Counter>;
      };
    }>;

    const { childRoutes } = craftRoutes('child', [
      {
        path: 'users/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ChildRouteDeps>),
      },
    ]);

    const { parentRoutes } = craftRoutes('parent', [
      craftRoute('other', {
        loadComponent: async () => null as unknown as Type<unknown>,
      }).withProviders(() => [provideCounter()]),
      {
        path: 'layout/:teamId',
        loadComponent: async () => null as unknown as Type<unknown>,
        loadChildren: async () => childRoutes,
      },
    ]);

    expectTypeOf(parentRoutes.META_PATHS).toEqualTypeOf<
      readonly [
        { path: 'other' },
        { path: 'layout/:teamId' },
        { path: 'layout/:teamId/users/:userId' },
      ]
    >();
  });

  it('should merge parent loadComponent missing providers with lazy child missing providers', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );
    const { Permissions } = craftService(
      { name: 'Permissions', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('allow', true);
      },
    );

    type ParentRouteDeps = GetDeps<{
      deps: {};
      provided: {};
      publicProperties: {};
      missingProvider: {
        Counter: GetServiceDependencies<typeof Counter>;
      };
    }>;

    type ChildRouteDeps = GetDeps<{
      deps: {};
      provided: {};
      publicProperties: {};
      missingProvider: {
        Permissions: GetServiceDependencies<typeof Permissions>;
      };
    }>;

    const { childRoutes } = craftRoutes('child', [
      {
        path: 'users/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ChildRouteDeps>),
      },
    ]);

    const { parentRoutes } = craftRoutes('parent', [
      {
        path: 'layout/:teamId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ParentRouteDeps>),
        loadChildren: async () => childRoutes,
      },
    ]);

    expectTypeOf(parentRoutes.META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'layout/:teamId';
          deps: {};
          provided: {};
          publicProperties: {};
          missingProvider: {
            Counter: GetServiceDependencies<typeof Counter>;
          };
        },
        {
          path: 'layout/:teamId/users/:userId';
          deps: {};
          provided: {};
          publicProperties: {};
          missingProvider: {
            Counter: GetServiceDependencies<typeof Counter>;
            Permissions: GetServiceDependencies<typeof Permissions>;
          };
        },
      ]
    >();
  });

  it('should place flattened lazy child metadata after the parent entry in mixed route tuples', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );
    const { Permissions } = craftService(
      { name: 'Permissions', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('allow', true);
      },
    );

    type ChildRouteDeps = GetDeps<{
      deps: {};
      provided: {};
      publicProperties: {};
      missingProvider: {
        Counter: GetServiceDependencies<typeof Counter>;
        Permissions: GetServiceDependencies<typeof Permissions>;
      };
    }>;

    const { childRoutes } = craftRoutes('child', [
      {
        path: 'users/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ChildRouteDeps>),
      },
    ]);

    const { demoRoutes } = craftRoutes('demo', [
      {
        path: 'query/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
      {
        path: 'craft/lazy-layout/:teamId',
        loadComponent: async () => null as unknown as Type<unknown>,
        loadChildren: async () => childRoutes,
      },
    ]);

    type LazyLayoutMetaAtIndexOne = (typeof demoRoutes.META_DATA)[1];
    type LazyLayoutChildMetaAtIndexTwo = (typeof demoRoutes.META_DATA)[2];

    expectTypeOf<LazyLayoutMetaAtIndexOne>().toEqualTypeOf<{
      path: 'craft/lazy-layout/:teamId';
    }>();

    expectTypeOf<LazyLayoutChildMetaAtIndexTwo>().toEqualTypeOf<{
      path: 'craft/lazy-layout/:teamId/users/:userId';
      deps: {};
      provided: {};
      publicProperties: {};
      missingProvider: {
        Counter: GetServiceDependencies<typeof Counter>;
        Permissions: GetServiceDependencies<typeof Permissions>;
      };
    }>();
  });

  it('should reproduce demo lazy child missing providers on the flattened child entry, not on index one', () => {
    type DemoLazyLayoutChildDeps = GetDeps<{
      deps: {};
      provided: {};
      publicProperties: {};
      missingProvider: {
        DemoCraftLazyLayoutTeamIdData: ReturnType<
          typeof _injectDemoCraftLazyLayoutTeamIdData
        >;
        DemoTeamIdParams: ReturnType<typeof _demoTeamIdParams>;
        DemoUserIdParams: ReturnType<typeof _demoUserIdParams>;
      };
    }>;

    const { lazyLayoutRoutes } = craftRoutes('lazyLayout', [
      {
        path: 'users/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<DemoLazyLayoutChildDeps>),
      },
    ]);

    const { demoRoutes } = craftRoutes('demo', [
      {
        path: 'query/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
      {
        path: 'craft/lazy-layout/:teamId',
        data: {
          someParentRouteData: 'foo' as const,
        },
        loadComponent: async () => null as unknown as Type<unknown>,
        loadChildren: async () => lazyLayoutRoutes,
      },
    ]);

    type LazyLayoutParentMetaAtIndexOne = (typeof demoRoutes.META_DATA)[1];
    type FlattenedLazyLayoutChildMeta = Extract<
      (typeof demoRoutes.META_DATA)[number],
      {
        path: 'craft/lazy-layout/:teamId/users/:userId';
      }
    >;

    // @ts-expect-error index 1 is the parent lazy-layout route entry, so it does not expose child missingProvider entries
    expectTypeOf<LazyLayoutParentMetaAtIndexOne>().toEqualTypeOf<{
      path: 'craft/lazy-layout/:teamId';
      missingProvider: {
        DemoCraftLazyLayoutTeamIdData: ReturnType<
          typeof _injectDemoCraftLazyLayoutTeamIdData
        >;
        DemoTeamIdParams: ReturnType<typeof _demoTeamIdParams>;
        DemoUserIdParams: ReturnType<typeof _demoUserIdParams>;
      };
    }>();

    expectTypeOf<FlattenedLazyLayoutChildMeta>().toEqualTypeOf<{
      path: 'craft/lazy-layout/:teamId/users/:userId';
      deps: {};
      provided: {};
      publicProperties: {};
      missingProvider: {
        DemoUserIdParams: ReturnType<typeof _demoUserIdParams>;
      };
    }>();
  });

  it('should expose httpDeps from component propertiesDeps', () => {
    type User = { id: string };

    const { UsersApi } = craftService(
      { name: 'UsersApi', providedIn: 'global' },
      function* () {
        const getUsers = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/users',
          success: response<User[]>(),
        }));

        yield* craftExpose('getUsers', getUsers);
      },
    );

    type HttpRouteDeps = GetDeps<{
      deps: {};
      propertiesDeps: {
        usersApi: {
          UsersApi: GetServiceDependencies<typeof UsersApi>;
        };
      };
      provided: {};
      publicProperties: {};
    }>;

    const { appRoutes } = craftRoutes('app', [
      {
        path: 'users',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<HttpRouteDeps>),
      },
    ]);

    expectTypeOf(appRoutes.META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'users';
          deps: {};
          provided: {};
          publicProperties: {};
          httpDeps: {
            'GET /api/users': CraftHttpRequest<
              'GET',
              '/api/users',
              User[],
              undefined,
              undefined
            >;
          };
        },
      ]
    >();
  });

  it('should merge parent and lazy child httpDeps in flattened metadata', () => {
    type ParentResponse = { teamId: string };
    type ChildResponse = { id: string };
    type ChildPayload = { id: string };

    const { LayoutApi } = craftService(
      { name: 'LayoutApi', providedIn: 'global' },
      function* () {
        const getLayout = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/layout',
          success: response<ParentResponse>(),
        }));

        yield* craftExpose('getLayout', getLayout);
      },
    );

    const { ChildApi } = craftService(
      { name: 'ChildApi', providedIn: 'global' },
      function* () {
        const createUser = yield* CraftHttpClient.post(({ response }) => ({
          url: '/api/layout/users',
          payload: { id: '' } as ChildPayload,
          success: response<ChildResponse>(),
        }));

        yield* craftExpose('createUser', createUser);
      },
    );

    type ParentRouteDeps = GetDeps<{
      deps: {};
      propertiesDeps: {
        layoutApi: {
          LayoutApi: GetServiceDependencies<typeof LayoutApi>;
        };
      };
      provided: {};
      publicProperties: {};
    }>;

    type ChildRouteDeps = GetDeps<{
      deps: {};
      propertiesDeps: {
        childApi: {
          ChildApi: GetServiceDependencies<typeof ChildApi>;
        };
      };
      provided: {};
      publicProperties: {};
    }>;

    const { childRoutes } = craftRoutes('child', [
      {
        path: 'details',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ChildRouteDeps>),
      },
    ]);

    const { parentRoutes } = craftRoutes('parent', [
      {
        path: 'layout',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ParentRouteDeps>),
        loadChildren: async () => childRoutes,
      },
    ]);

    expectTypeOf(parentRoutes.META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'layout';
          deps: {};
          provided: {};
          publicProperties: {};
          httpDeps: {
            'GET /api/layout': CraftHttpRequest<
              'GET',
              '/api/layout',
              ParentResponse,
              undefined,
              undefined
            >;
          };
        },
        {
          path: 'layout/details';
          deps: {};
          provided: {};
          publicProperties: {};
          httpDeps: {
            'GET /api/layout': CraftHttpRequest<
              'GET',
              '/api/layout',
              ParentResponse,
              undefined,
              undefined
            >;
            'POST /api/layout/users': CraftHttpRequest<
              'POST',
              '/api/layout/users',
              ChildResponse,
              undefined,
              ChildPayload
            >;
          };
        },
      ]
    >();
  });

  it('should remove route params and data keys from component publicProperties', () => {
    type ResolvedComponentDeps = ResolveCraftRouteComponentDeps<
      {
        path: 'mutation/:userId';
        data: {
          myCustomData: 'test';
        };
      } & ComponentDepsCarrier<{
        deps: {};
        provided: {};
        publicProperties: {
          userId: () => string | undefined;
          myCustomData: () => string;
          teamId: () => string;
        };
      }>
    >;

    expectTypeOf<ResolvedComponentDeps>().toEqualTypeOf<{
      deps: {};
      provided: {};
      publicProperties: {
        teamId: () => string;
      };
    }>();
  });

  it('should drop publicProperties entirely when every route input is provided', () => {
    type ResolvedComponentDeps = ResolveCraftRouteComponentDeps<
      {
        path: 'query/:userId';
      } & ComponentDepsCarrier<{
        deps: {};
        provided: {};
        publicProperties: {
          userId: () => string | undefined;
        };
      }>
    >;

    expectTypeOf<ResolvedComponentDeps>().toEqualTypeOf<{
      deps: {};
      provided: {};
    }>();
  });

  it('should map unmatched publicProperties to route input errors', () => {
    const routes = craftRoutes('test', [
      {
        path: 'query/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        data: {
          myCustomData: 'test',
        },
        ...({} as ComponentDepsCarrier<{
          publicProperties: {
            userId: () => string;
            myCustomData: () => string;
            teamId: () => string;
          };
        }>),
      },
    ]);

    // Unmatched inputs no longer collapse the whole result: they are surfaced
    // through the exported error map (and META_DATA.publicProperties), checked
    // at app-config level where the parent-mount context is known.
    type RouteErrors = CraftRoutesPublicPropertiesErrors<
      (typeof routes.testRoutes)['_routes']
    >;
    expectTypeOf<RouteErrors>().toEqualTypeOf<{
      'query/:userId': {
        teamId: 'The input teamId is not matching any route param or data property';
      };
    }>();
  });

  it('should auto provide route params and keep them reactive', () => {
    const { testRoutes: appRoutes, TestUserIdParams } = craftRoutes('test', [
      {
        path: 'query/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<{
          publicProperties: {
            userId: string;
          };
        }>),
      },
      {
        path: 'mutation/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<{
          publicProperties: {
            userId: string;
          };
        }>),
      },
    ]);

    const routeConfig = appRoutes.toRoutes()[0];
    const activatedRoute = createActivatedRouteStub({
      params: {
        userId: '12',
      },
    });

    const injector = createRouteInjector(
      routeConfig.providers,
      activatedRoute.route,
      undefined,
      routeConfig.path,
    );

    const userId = resolveRouteYield(TestUserIdParams(), injector);
    expect(userId()).toBe('12');

    activatedRoute.setParams({
      userId: '34',
    });

    expect(userId()).toBe('34');
  });

  it('should yield route data in providers and preserve explicit providers', () => {
    const marker = new CraftToken<string>('marker');
    const { RouteData, provideRouteData } = craftService(
      { name: 'RouteData', providedIn: 'abstract' },
      abstract<Signal<{ readonly myCustomData: 'test' }>>(),
    );
    const { testRoutes: appRoutes } = craftRoutes('test', [
      craftRoute('mutation/:userId', {
        loadComponent: async () => null as unknown as Type<unknown>,
        data: {
          myCustomData: 'test' as const,
        },
      }).withProviders(({ Data }) => [
        { provide: marker, useValue: 'kept' } as Provider,
        provideRouteData(function* () {
          return yield* Data();
        }),
      ]),
    ]);

    const routeConfig = appRoutes.toRoutes()[0];
    const activatedRoute = createActivatedRouteStub({
      params: {
        userId: '5',
      },
      data: {
        myCustomData: 'test',
      },
    });

    expect(routeConfig.providers).toHaveLength(5);

    const injector = createRouteInjector(
      routeConfig.providers,
      activatedRoute.route,
      undefined,
      routeConfig.path,
    );

    expect(runInCraftContext(injector, () => craftUse(HostName()))).toBe(
      'route:mutation/:userId',
    );
    expect(injector.get(HOST_TAG_LIST)).toEqual([
      expect.stringMatching(/^route:mutation\/:userId#\d+$/),
    ]);

    const routeData = runInCraftContext(injector, () => craftUse(RouteData()));

    expect(routeData().myCustomData).toBe('test');
    expect(injector.get(marker)).toBe('kept');

    activatedRoute.setData({
      myCustomData: 'updated',
    });

    expect(routeData().myCustomData).toBe('updated');
  });

  it('should include route host name in craftMethod from chain', () => {
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const { testRouteHostNameRoutes } = craftRoutes('testRouteHostName', [
      {
        path: 'user-list',
        loadComponent: async () => null as unknown as Type<unknown>,
      },
    ]);

    const routeConfig = testRouteHostNameRoutes.toRoutes()[0];
    const activatedRoute = createActivatedRouteStub();

    CraftTestBed.runInCraftContext(() => {
      const injector = createRouteInjector(
        routeConfig.providers,
        activatedRoute.route,
        inject(CraftInjector),
      );

      class PageComponent {
        readonly load = runInCraftContext(injector, () =>
          craftUse(
            craftMethod('load', this, function* () {
              yield* Console.log('loading');
            }),
          ),
        );
      }

      new PageComponent().load();
    });

    expect(consoleLogSpy).toHaveBeenCalledWith(
      'loading',
      expect.objectContaining({
        from: [expect.stringMatching(/^route:user-list#\d+$/), 'method:load'],
      }),
    );
  });

  it('should include route host name in craftMethod from chain even when a parent component provides a HostName', () => {
    const { testRouteHostNameWithParentRoutes } = craftRoutes(
      'testRouteHostNameWithParent',
      [
        {
          path: 'page',
          loadComponent: async () => null as unknown as Type<unknown>,
        },
      ],
    );

    const routeConfig = testRouteHostNameWithParentRoutes.toRoutes()[0];

    // Route environment injector: HOST_TAG_LIST = ['route:page']
    const routeTagInjector = CraftInjector.create({
      providers: flattenProviders(routeConfig.providers) as never[],
    });

    // App component node injector: HOST_TAG_LIST = ['component:App']
    // Its node injector chain shadows the route injector for HOST_TAG_LIST lookups
    const appComponentInjector = CraftInjector.create({
      providers: [
        ...flattenProviders(provideHostName('component:App')),
      ] as never[],
    });

    // Routed component injector:
    //   - node injector parent = appComponentInjector (HOST_TAG_LIST chain sees App first)
    //   - CraftInjector explicitly set to routeTagInjector so
    //     ɵcreateHostTaggedInjector can recover the route tags shadowed by App
    const routedComponentInjector = CraftInjector.create({
      parent: appComponentInjector,
      providers: [
        ...flattenProviders(provideHostName('component:Page')),
        { provide: CraftInjector, useValue: routeTagInjector },
      ] as never[],
    });

    // ɵcreateHostTaggedInjector is what craftMethod uses internally; calling it directly
    // lets us assert the merged HOST_TAG_LIST without needing CraftTestBed or browser services.
    const methodInjector = ɵcreateHostTaggedInjector(
      routedComponentInjector,
      'method:load',
    );

    expect(methodInjector.get(HOST_TAG_LIST)).toEqual([
      expect.stringMatching(/^component:App#\d+$/),
      expect.stringMatching(/^route:page#\d+$/),
      expect.stringMatching(/^component:Page#\d+$/),
      'method:load',
    ]);
  });

  it('should treat auto-provided params and data as valid component dependency coverage', () => {
    craftRoutes('test', [
      {
        path: 'mutation/:userId',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<{
          missingProvider: {
            UserId: unknown;
            MutationUserIdData: unknown;
          };
        }>),
        data: {
          myCustomData: 'test',
        },
      },
    ]);
  });

  it('should treat a listed queryParams definition as valid component dependency coverage', () => {
    craftRoutes('test', [
      {
        path: 'list',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<{
          missingProvider: {
            PaginationQueryParams: unknown;
          };
        }>),
        queryParams: [
          queryParams('pagination', {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: number) => String(value),
                },
              },
            },
          }),
        ],
      },
    ]);
  });

  it('should accept branded route providers as componentDeps coverage', () => {
    const { provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    craftRoutes('test', [
      craftRoute('counter', {
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<{
          missingProvider: {
            Counter: unknown;
          };
        }>),
      }).withProviders(() => [provideCounter()]),
    ]);
  });

  it('should stash craft guards on CRAFT_ROUTE_META', () => {
    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: 'guard',
        loadComponent: async () => null as unknown as Type<unknown>,
        canActivate: () => true,
        canMatch: () => true,
      },
    ]);

    const routeConfig = appRoutes.toRoutes()[0];
    const meta = routeConfig.data?.[CRAFT_ROUTE_META] as
      | { guard?: unknown; match?: unknown }
      | undefined;

    expect(typeof meta?.guard).toBe('function');
    expect(typeof meta?.match).toBe('function');
    expect(routeConfig.canActivate).toBeUndefined();
    expect(routeConfig.canMatch).toBeUndefined();
  });

  it('should wait for a defined signal result in canActivate and then accept — outlet-driven guards', async () => {
    const guardResult = signal<CraftGuardResult | undefined>(undefined);
    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: 'guard',
        loadComponent: async () => null as unknown as Type<unknown>,
        canActivate: () => guardResult,
      },
    ]);

    const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/guard');
    await flushChain();
    expect(outlet.state()).not.toBe('loaded');

    guardResult.set(true);
    CraftTestBed.flushEffects();
    await flushChain();

    expect(outlet.state()).toBe('loaded');
  });

  it('should wait for a defined signal result in canActivate and then reject — outlet-driven guards', async () => {
    const guardResult = signal<CraftGuardResult | undefined>(undefined);
    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: 'guard',
        loadComponent: async () => null as unknown as Type<unknown>,
        canActivate: () => guardResult,
      },
    ]);

    const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/guard');
    await flushChain();
    expect(outlet.state()).not.toBe('loaded');

    guardResult.set(false);
    CraftTestBed.flushEffects();
    await flushChain();

    expect(outlet.state()).not.toBe('loaded');
  });

  it('should allow canActivate generators to yield multiple services and return an observable — outlet-driven guards', async () => {
    const authAccess$ = new BehaviorSubject(true);
    const entityOperational$ = new BehaviorSubject(true);
    const { Auth, provideAuth } = craftService(
      { name: 'Auth', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('canAccess$', authAccess$.asObservable());
      },
    );
    const { Entity, provideEntity } = craftService(
      { name: 'Entity', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('isOperational$', entityOperational$.asObservable());
      },
    );
    const { testRoutes: appRoutes } = craftRoutes('test', [
      craftRoute('guard', {
        loadComponent: async () => null as unknown as Type<unknown>,
        canActivate: function* () {
          const auth = yield* Auth();
          const entity = yield* Entity();

          return combineLatest([auth.canAccess$, entity.isOperational$]).pipe(
            map(([canAccess, isOperational]) => canAccess && isOperational),
          );
        },
      }).withProviders(() => [provideAuth(), provideEntity()]),
    ]);

    const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/guard');
    await flushChain();

    expect(outlet.state()).toBe('loaded');
  });

  it('should allow canMatch generators to yield services and return a synchronous result — outlet-driven guards', async () => {
    const { Permissions, providePermissions } = craftService(
      { name: 'Permissions', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('allow', true);
      },
    );
    const { testRoutes: appRoutes } = craftRoutes('test', [
      craftRoute('guard', {
        loadComponent: async () => null as unknown as Type<unknown>,
        canMatch: function* () {
          const permissions = yield* Permissions();

          return permissions.allow;
        },
      }).withProviders(() => [providePermissions()]),
    ]);

    const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/guard');
    await flushChain();

    expect(outlet.state()).toBe('loaded');
  });

  it('should wait for craftUntilSettled in canMatch before activating a lazy dashboard route — outlet-driven guards', async () => {
    class AdminDashboardComponent {}

    const { testRoutes: appRoutes } = craftRoutes('test', [
      craftRoute('dashboard', {
        loadComponent: ({ withRetry }) =>
          withRetry(Promise.resolve({ AdminDashboardComponent })).then(
            (m) => m.AdminDashboardComponent,
          ),
        canMatch: function* () {
          const settledAccess = yield* craftUntilSettled(
            fakeHttpCall(Promise.resolve({ kind: 'admin' as const })),
          );

          return settledAccess.kind === 'admin';
        },
      }),
    ]);

    const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/dashboard');
    await flushChain();

    expect(outlet.state()).toBe('loaded');
    expect(outlet.targetComponent()).toBe(AdminDashboardComponent);
  });

  // The legacy blocking-guard describes ('craftCanActivate' / 'craftCanMatch')
  // were removed: guards are no longer registered as Craft route guards —
  // CraftRouterOutlet drives them after the URL commits and resolves their
  // exceptions through the route-level `handleExceptions` (3rd argument of
  // `craftRoute`). Runtime coverage lives in craft-guard-runtime.spec.ts,
  // type-level exhaustiveness coverage in craft-routes-ux.spec.ts.

  it('should resolve an observable canMatch result once it emits a defined value — outlet-driven guards', async () => {
    const guardResult = new BehaviorSubject<CraftGuardResult | undefined>(
      undefined,
    );
    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: 'guard',
        loadComponent: async () => null as unknown as Type<unknown>,
        canMatch: (() => guardResult.asObservable()) as unknown as never,
      },
    ]);

    const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/guard');
    await flushChain();
    expect(outlet.state()).not.toBe('loaded');

    guardResult.next(true);
    await flushChain();

    expect(outlet.state()).toBe('loaded');
  });

  it('should throw when canActivate synchronously returns undefined — outlet-driven guards', () => {
    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: 'guard',
        loadComponent: async () => null as unknown as Type<unknown>,
        canActivate: (() => undefined) as unknown as never,
      },
    ]);

    const routeConfig = appRoutes.toRoutes()[0];
    const meta = getCraftRouteMeta(routeConfig.data);
    const injector = CraftInjector.create({ providers: [] });

    expect(() =>
      runInCraftContext(injector, () =>
        runCraftGenerator({
          iterator: meta!.guard!({} as never, {} as never),
          injector,
          hostScope: 'function',
          invalidYieldErrorMessage: 'invalid guard yield',
          multipleAppStartErrorMessage: 'multiple guard app start',
        }),
      ),
    ).toThrow(
      'Route "guard" canActivate guard must not synchronously return undefined.',
    );
  });

  describe('craftRoute().withProviders()', () => {
    type User = { id: number; name: string };

    it('should build a route-level provider from typed route-scoped  helpers — outlet-driven guards', async () => {
      const { User, provideUser } = craftService(
        { name: 'User', providedIn: 'abstract' },
        abstract<User>(),
      );

      const { wpRoutes } = craftRoutes('wp', [
        craftRoute('dashboard/:userId', {
          loadComponent: async () => null as unknown as Type<unknown>,
          canActivate: (): User | false => ({ id: 9, name: 'Carol' }),
        }).withProviders(({ GuardedData }) => [
          provideUser(function* () {
            const guarded = yield* GuardedData();
            return guarded();
          }),
        ]),
      ]);

      const outlet = activateCraftRoutes(wpRoutes.toRoutes(), '/dashboard/9');
      await flushChain();

      expect(outlet.state()).toBe('loaded');
      const user = runInCraftContext(
        outlet.displayedInjector() ?? CraftTestBed.inject(CraftInjector),
        () => craftUse(User()),
      );
      expect(user).toEqual({ id: 9, name: 'Carol' });
    });

    it('should type the route-scoped helpers (guarded data + path param)', () => {
      const builder = craftRoute('dashboard/:userId', {
        loadComponent: async () => null as unknown as Type<unknown>,
        canActivate: (): User | false => ({ id: 1, name: 'Alice' }),
      });

      builder.withProviders((helpers) => {
        type GuardedReturn =
          ReturnType<typeof helpers.GuardedData> extends Generator<
            any,
            infer R,
            any
          >
            ? R
            : never;
        expectTypeOf<GuardedReturn>().toEqualTypeOf<Signal<User>>();

        type ParamReturn =
          ReturnType<typeof helpers.UserIdParams> extends Generator<
            any,
            infer R,
            any
          >
            ? R
            : never;
        expectTypeOf<ParamReturn>().toEqualTypeOf<Signal<string>>();
        return [];
      });
    });
  });

  describe('guardedData', () => {
    type User = { id: number; name: string };

    it('should expose a typed yield helper when guard returns User | false', () => {
      const routes = craftRoutes('app', [
        {
          path: 'dashboard',
          loadComponent: async () => null as unknown as Type<unknown>,
          canActivate: (): User | false => ({ id: 1, name: 'Alice' }),
        },
      ]);
      const { appRoutes: _appRoutes, AppDashboardGuardedData } = routes;

      expectTypeOf(AppDashboardGuardedData).toEqualTypeOf<
        CraftRouteYieldHelper<'AppDashboardGuardedData', Signal<User>>
      >();
      expect('injectAppDashboardGuardedData' in routes).toBe(false);
    });

    it('should not expose yield helper when guard returns only boolean', () => {
      const routes = craftRoutes('app', [
        {
          path: 'dashboard',
          loadComponent: async () => null as unknown as Type<unknown>,
          canActivate: (): boolean => true,
        },
      ]);

      // @ts-expect-error no guarded data yield helper when guard returns only boolean
      routes.AppDashboardGuardedData;
    });

    it('should set guard data signal when sync guard returns an object — outlet-driven guards', async () => {
      const { appRoutes, AppDashboardGuardedData } = craftRoutes('app', [
        {
          path: 'dashboard',
          loadComponent: async () => null as unknown as Type<unknown>,
          canActivate: (): User | false => ({ id: 42, name: 'Alice' }),
        },
      ]);

      const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/dashboard');
      await flushChain();

      expect(outlet.state()).toBe('loaded');
      const guardData = resolveRouteYield<Signal<User>>(
        AppDashboardGuardedData(),
        outlet.displayedInjector() ?? CraftTestBed.inject(CraftInjector),
      );

      expectTypeOf(guardData).toEqualTypeOf<Signal<User>>();
      expect(guardData()).toEqual({ id: 42, name: 'Alice' });
    });

    it('should set guard data signal when generator guard yields services and returns an object — outlet-driven guards', async () => {
      const { Auth, provideAuth } = craftService(
        { name: 'Auth', providedIn: 'toProvide' },
        function* () {
          yield* craftExpose('currentUser', { id: 7, name: 'Bob' } as User);
        },
      );

      const { appRoutes, AppDashboardGuardedData } = craftRoutes('app', [
        craftRoute('dashboard', {
          loadComponent: async () => null as unknown as Type<unknown>,
          canActivate: function* () {
            const auth = yield* Auth();
            return auth.currentUser;
          },
        }).withProviders(() => [provideAuth()]),
      ]);

      const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/dashboard');
      await flushChain();

      const guardData = resolveRouteYield<Signal<User>>(
        AppDashboardGuardedData(),
        outlet.displayedInjector() ?? CraftTestBed.inject(CraftInjector),
      );

      expect(guardData()).toEqual({ id: 7, name: 'Bob' });
    });

    it('should set guard data signal when Observable guard emits an object — outlet-driven guards', async () => {
      const subject = new BehaviorSubject<User | false | undefined>(undefined);

      const { appRoutes, AppDashboardGuardedData } = craftRoutes('app', [
        {
          path: 'dashboard',
          loadComponent: async () => null as unknown as Type<unknown>,
          canActivate: () => subject.asObservable(),
        },
      ]);

      const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/dashboard');
      await flushChain();
      expect(outlet.state()).not.toBe('loaded');

      subject.next({ id: 99, name: 'Carol' });
      await flushChain();

      expect(outlet.state()).toBe('loaded');
      const guardData = resolveRouteYield<Signal<User>>(
        AppDashboardGuardedData(),
        outlet.displayedInjector() ?? CraftTestBed.inject(CraftInjector),
      );

      expect(guardData()).toEqual({ id: 99, name: 'Carol' });
    });

    it('should block navigation when guard returns false and not crash — outlet-driven guards', async () => {
      const { appRoutes, AppDashboardGuardedData: _guardedData } = craftRoutes(
        'app',
        [
          {
            path: 'dashboard',
            loadComponent: async () => null as unknown as Type<unknown>,
            canActivate: (): User | false => false,
          },
        ],
      );

      const outlet = activateCraftRoutes(appRoutes.toRoutes(), '/dashboard');
      await flushChain();

      expect(outlet.state()).not.toBe('loaded');
      expect(outlet.targetComponent()).toBeNull();
    });
  });
});

describe('AppRoutes.META_DATA', () => {
  it('should throw is an input is not directly provided', () => {
    class UserComponent {
      userId = craftSignal<string>(undefined as never);
    }

    type TestDeps_UserComponent = GetDeps<{
      deps: {};
      provided: {};
      publicProperties: {
        userId: () => string;
      };
    }>;

    const routes = craftRoutes('test', [
      {
        path: '',
        component: UserComponent,
        ...({} as ComponentDepsCarrier<TestDeps_UserComponent>),
      },
      {
        path: 'query/:userId',
        component: UserComponent,
        ...({} as ComponentDepsCarrier<TestDeps_UserComponent>),
      },
    ]);

    type RouteErrors = CraftRoutesPublicPropertiesErrors<
      (typeof routes.testRoutes)['_routes']
    >;
    expectTypeOf<RouteErrors>().toEqualTypeOf<{
      '': {
        userId: 'The input userId is not matching any route param or data property';
      };
    }>();
  });

  it('should not remove matching inputs from publicProperties deps if type does not match', () => {
    class UserComponent {
      userId = craftSignal<number>(undefined as never);
    }

    type TestDeps_UserComponent = GetDeps<{
      deps: {};
      provided: {};
      publicProperties: {
        userId: () => number;
      };
    }>;

    const routes = craftRoutes('test', [
      {
        path: '',
        component: UserComponent,
        ...({} as ComponentDepsCarrier<TestDeps_UserComponent>),
      },
      {
        path: 'query/:userId',
        component: UserComponent,
        ...({} as ComponentDepsCarrier<TestDeps_UserComponent>),
      },
    ]);

    type RouteErrors = CraftRoutesPublicPropertiesErrors<
      (typeof routes.testRoutes)['_routes']
    >;
    expectTypeOf<RouteErrors>().toEqualTypeOf<{
      '': {
        userId: 'The input userId is not matching any route param or data property';
      };
      'query/:userId': {
        userId: 'The input userId is not matching any route param or data property';
      };
    }>();
  });

  it('should remove matching params / inputs from publicProperties deps', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );
    class UserComponent {
      userId = craftSignal<string>(undefined as never);

      counter = craftUse(Counter());
    }

    type TestDeps_UserComponent = GetDeps<{
      deps: {
        Counter: GetServiceDependencies<typeof Counter>;
      };
      provided: {};
      publicProperties: {
        userId: () => string;
      };
    }>;

    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: 'query/:userId',
        component: UserComponent,
        ...({} as ComponentDepsCarrier<TestDeps_UserComponent>),
        providersFn: () => [provideCounter()],
      },
    ]);
    const META_DATA = (
      appRoutes as unknown as {
        META_DATA: readonly { path: string }[];
      }
    ).META_DATA;
    expect(META_DATA[0].path).toBe('query/:userId');
  });

  it('should not throw an error if a provider is missing,', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );
    class UserComponent {
      userId = craftSignal<string>(undefined as never);

      counter = craftUse(Counter());
    }

    type TestDeps_UserComponent = GetDeps<{
      deps: {
        Counter: GetServiceDependencies<typeof Counter>;
      };
      provided: {};
      publicProperties: {
        userId: () => string;
      };
    }>;

    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: 'query/:userId',
        component: UserComponent,
        ...({} as ComponentDepsCarrier<TestDeps_UserComponent>),
      },
    ]);
    const META_DATA = appRoutes.META_DATA;

    expectTypeOf(META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'query/:userId';
          provided: {};
          deps: {
            Counter: {
              providedIn: 'toProvide';
              browserBoundary: false;
              appStart: false;
              dependencies: {};
            };
          };
          missingProvider: {
            Counter: {
              providedIn: 'toProvide';
              browserBoundary: false;
              appStart: false;
              dependencies: {};
            };
          };
          publicProperties: {};
        },
      ]
    >();
  });

  it('should include the deps of a queryParams definition in META_DATA', () => {
    const { PaginationRules } = craftService(
      { name: 'PaginationRules', providedIn: 'global' },
      function* () {
        yield* craftExpose('maxPage', () => 3);
      },
    );

    type QueryParamsRouteDeps = GetDeps<{
      provided: {};
      publicProperties: {};
    }>;

    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: 'list',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<QueryParamsRouteDeps>),
        queryParams: [
          queryParams(
            'queryParams',
            {
              state: {
                page: {
                  fallbackValue: 1,
                  codec: {
                    decode: (value: string) => parseInt(value, 10),
                    encode: (value: number) => String(value),
                  },
                },
              },
            },
            function* ({ patch, state }) {
              const rules = yield* PaginationRules(
                undefined,
                ({ maxPage }) => ({
                  maxPage,
                }),
              );

              yield* craftMethod('nextPage', () => {
                if (craftUse(state()).page >= rules.maxPage()) {
                  return;
                }

                patch(({ page }) => ({
                  page: page + 1,
                }));
              });
            },
          ),
        ],
      },
    ]);

    expectTypeOf(appRoutes.META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'list';
          queryParams: { page: string | number };
          deps: {
            PaginationRules: {
              providedIn: 'global';
              dependencies: {};
              browserBoundary: false;
              appStart: false;
              derivedPropertiesUsed: {
                maxPage: () => 3;
              };
              derivedPropertiesExposed: {
                maxPage: () => 3;
              };
            };
          };
          provided: {};
          publicProperties: {};
        },
      ]
    >();
  });

  it('should remove queryParams deps when satisfied by route providers', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    type QueryParamsRouteDeps = GetDeps<{
      provided: {};
      publicProperties: {};
    }>;

    const { testRoutes: appRoutes } = craftRoutes('test', [
      craftRoute('counter', {
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<QueryParamsRouteDeps>),
        queryParams: [
          queryParams(
            'queryParams',
            {
              state: {
                page: {
                  fallbackValue: 1,
                  codec: {
                    decode: (value: string) => parseInt(value, 10),
                    encode: (value: number) => String(value),
                  },
                },
              },
            },
            function* () {
              yield* Counter();
            },
          ),
        ],
      }).withProviders(() => [provideCounter()]),
    ]);

    expectTypeOf(appRoutes.META_PATHS).toEqualTypeOf<
      readonly [{ path: 'counter'; queryParams: { page: string | number } }]
    >();
  });

  it('should keep parent route queryParams coverage inherited in lazy child metadata', () => {
    type ChildRouteDeps = GetDeps<{
      provided: {};
      publicProperties: {};
      missingProvider: {
        PaginationQueryParams: unknown;
      };
    }>;

    const childRoutes = craftRoutes('child', [
      {
        path: 'details',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ChildRouteDeps>),
      },
    ]);
    const { parentRoutes } = craftRoutes('parent', [
      {
        path: 'layout',
        queryParams: [
          queryParams('pagination', {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: number) => String(value),
                },
              },
            },
          }),
        ],
        loadChildren: () => childRoutes.childRoutes,
      },
    ]);

    expectTypeOf(parentRoutes.META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'layout';
          queryParams: { page: string | number };
          deps: {};
        },
        {
          path: 'layout/details';
          provided: {};
          publicProperties: {};
        },
      ]
    >();
  });

  it('should include generator guard deps in META_DATA', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    type GuardRouteDeps = GetDeps<{
      provided: {};
      publicProperties: {};
    }>;

    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: 'counter',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<GuardRouteDeps>),
        canActivate: function* () {
          yield* Counter();
          return true;
        },
      },
    ]);

    expectTypeOf(appRoutes.META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'counter';
          deps: {
            Counter: GetServiceDependencies<typeof Counter>;
          };
          provided: {};
          publicProperties: {};
        },
      ]
    >();
  });

  it('should remove generator guard deps when satisfied by route providers', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    type GuardRouteDeps = GetDeps<{
      provided: {};
      publicProperties: {};
    }>;

    const { testRoutes: appRoutes } = craftRoutes('test', [
      craftRoute('counter', {
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<GuardRouteDeps>),
        canActivate: function* () {
          yield* Counter();
          return true;
        },
      }).withProviders(() => [provideCounter()]),
    ]);

    expectTypeOf(appRoutes.META_PATHS).toEqualTypeOf<
      readonly [{ path: 'counter' }]
    >();
  });

  it('should not add deps to META_DATA for non-generator canActivate guards', () => {
    type GuardRouteDeps = GetDeps<{
      provided: {};
      publicProperties: {};
    }>;

    const { testRoutes: appRoutes } = craftRoutes('test', [
      {
        path: 'counter',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<GuardRouteDeps>),
        canActivate: () => true,
      },
    ]);

    expectTypeOf(appRoutes.META_PATHS).toEqualTypeOf<
      readonly [{ path: 'counter' }]
    >();
  });

  it('should include canActivate generator handler deps in META_DATA', () => {
    const { RedirectConfig } = craftService(
      { name: 'RedirectConfig', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('loginUrl', '/login');
      },
    );
    const authGuard = craftGen(function* () {
      return craftException({ _tag: 'NOT_AUTHENTICATED' });
    });

    type GuardRouteDeps = GetDeps<{
      provided: {};
      publicProperties: {};
    }>;

    const { testRoutes: appRoutes } = craftRoutes('test', [
      craftRoute(
        'admin',
        {
          loadComponent: async () => null as unknown as Type<unknown>,
          ...({} as ComponentDepsCarrier<GuardRouteDeps>),
          canActivate: function* () {
            yield* authGuard();
            return true;
          },
        },
        {
          // Generator handler — its yielded service is tracked as a route dep.
          NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectUrl }) {
            const config = yield* RedirectConfig();
            return redirectUrl(config.loginUrl);
          }),
        },
      ),
    ]);

    expectTypeOf(appRoutes.META_DATA).toEqualTypeOf<
      readonly [
        {
          path: 'admin';
          deps: {
            RedirectConfig: GetServiceDependencies<typeof RedirectConfig>;
          };
          provided: {};
          publicProperties: {};
        },
      ]
    >();
  });

  it('should strip canActivate handler deps satisfied by route providers', () => {
    const { RedirectConfig, provideRedirectConfig } = craftService(
      { name: 'RedirectConfig', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('loginUrl', '/login');
      },
    );
    const authGuard = craftGen(function* () {
      return craftException({ _tag: 'NOT_AUTHENTICATED' });
    });

    type GuardRouteDeps = GetDeps<{
      provided: {};
      publicProperties: {};
    }>;

    const { testRoutes: appRoutes } = craftRoutes('test', [
      craftRoute(
        'admin',
        {
          loadComponent: async () => null as unknown as Type<unknown>,
          ...({} as ComponentDepsCarrier<GuardRouteDeps>),
          canActivate: function* () {
            yield* authGuard();
            return true;
          },
        },
        {
          NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectUrl }) {
            const config = yield* RedirectConfig();
            return redirectUrl(config.loginUrl);
          }),
        },
      ).withProviders(() => [provideRedirectConfig()]),
    ]);

    expectTypeOf(appRoutes.META_PATHS).toEqualTypeOf<
      readonly [{ path: 'admin' }]
    >();
  });

  it('should flatten lazy route metadata and inherit providers, params and data', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        // Nothing to expose.
      },
    );

    type ChildRouteDeps = GetDeps<{
      deps: {
        Counter: GetServiceDependencies<typeof Counter>;
      };
      provided: {};
      publicProperties: {
        sectionTitle: () => string;
        userId: () => string;
      };
    }>;

    const { childRoutes: loadableChildRoutes } = craftRoutes('child', [
      {
        path: 'details',
        loadComponent: async () => null as unknown as Type<unknown>,
        ...({} as ComponentDepsCarrier<ChildRouteDeps>),
      },
    ]);
    const { parentRoutes: appRoutes } = craftRoutes('parent', [
      craftRoute('users/:userId', {
        data: {
          sectionTitle: 'Users',
        },
        loadChildren: () => loadableChildRoutes,
      }).withProviders(() => [provideCounter()]),
    ]);

    expectTypeOf(appRoutes.META_PATHS).toEqualTypeOf<
      readonly [{ path: 'users/:userId' }, { path: 'users/:userId/details' }]
    >();
  });
});

describe('route param definitions', () => {
  const pageCodec = {
    decode: (raw: string) => parseInt(raw, 10),
    encode: (page: number) => String(page),
  };
  const textCodec = {
    decode: (raw: string) => raw,
    encode: (text: string) => text,
  };
  const contactsQueryParams = queryParams(
    'contacts',
    { state: { page: { fallbackValue: 1, codec: pageCodec } } },
    function* ({ patch }) {
      yield* craftExpose('patch', patch);
    },
  );
  const filtersQueryParams = queryParams('filters', {
    state: { search: { fallbackValue: '', codec: textCodec } },
  });
  const userIdPathParam = pathParams('userId');
  const load = async () => null as unknown as Type<unknown>;
  const needs = {} as ComponentDepsCarrier<{
    deps: Record<never, never>;
    provided: Record<never, never>;
    publicProperties: Record<never, never>;
    missingProvider: {
      ContactsQueryParams: unknown;
      FiltersQueryParams: unknown;
      UserIdPathParams: unknown;
    };
  }>;

  it('provides to the component the services of the definitions the route lists', () => {
    const { listedRoutes } = craftRoutes('listed', [
      craftRoute('contacts/:userId', {
        loadComponent: load,
        ...needs,
        queryParams: [contactsQueryParams, filtersQueryParams],
        pathParams: { userId: userIdPathParam },
      }),
    ]);

    expectTypeOf<
      ValidateCascadeRoutesFile<never, never, typeof listedRoutes>
    >().toEqualTypeOf<true>();
  });

  it('refuses a route that does not list the definition its page reads', () => {
    const { unlistedRoutes } = craftRoutes('unlisted', [
      craftRoute('contacts', { loadComponent: load, ...needs }),
    ]);

    expectTypeOf<
      ValidateCascadeRoutesFile<never, never, typeof unlistedRoutes>
    >().toEqualTypeOf<
      [
        'Missing provider for the ContactsQueryParams service in path: "contacts"',
        'Missing provider for the FiltersQueryParams service in path: "contacts"',
        'Missing provider for the UserIdPathParams service in path: "contacts"',
      ]
    >();
  });

  it('types the navigation of a route with the keys of all its definitions', () => {
    const { keyedRoutes: _keyedRoutes } = craftRoutes('keyed', [
      craftRoute('contacts', {
        loadComponent: load,
        queryParams: [contactsQueryParams, filtersQueryParams],
      }),
    ]);

    expectTypeOf<
      keyof (typeof _keyedRoutes.META_DATA)[0]['queryParams']
    >().toEqualTypeOf<'page' | 'search'>();
  });

  it('refuses two definitions of one route that own the same key, naming the key and both', () => {
    const clash = queryParams('clash', {
      state: { page: { fallbackValue: 2, codec: pageCodec } },
    });

    if (false) {
      craftRoute('contacts', {
        loadComponent: load,
        // @ts-expect-error the key "page" is declared by both ContactsQueryParams and ClashQueryParams
        queryParams: [contactsQueryParams, clash],
      });
      craftRoute('contacts', {
        loadComponent: load,
        queryParams: [filtersQueryParams, clash],
      });
    }
  });

  it('refuses duplicate queryParams helper names inside one collection', () => {
    expect(() =>
      craftRoutes('duplicates', [
        craftRoute('first', {
          loadComponent: load,
          queryParams: [contactsQueryParams],
        }),
        craftRoute('second', {
          loadComponent: load,
          queryParams: [contactsQueryParams],
        }),
      ]),
    ).toThrow(/duplicate queryParams helper "ContactsQueryParams"/);
  });

  it('refuses queryParamsHandling "" when the definition is listed on a route', () => {
    expect(() =>
      craftRoutes('replace', [
        craftRoute('list', {
          loadComponent: load,
          queryParams: [
            queryParams('replace', {
              state: { page: { fallbackValue: 1, codec: pageCodec } },
              queryParamsHandling: '' as 'merge',
            }),
          ],
        }),
      ]),
    ).toThrow(/replaces the whole query string/);
  });

  it('reads each definition from the injector of the route and keeps the other keys when one writes', async () => {
    vi.useFakeTimers();

    try {
      const { readableRoutes } = craftRoutes('readable', [
        craftRoute('list', {
          loadComponent: load,
          queryParams: [contactsQueryParams, filtersQueryParams],
        }),
      ]);
      const compiledRoutes = readableRoutes.toRoutes();

      await CraftTestBed.configureTestingModule({
        providers: [provideCraftRouter(compiledRoutes)],
      }).compileComponents();
      const router = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftRouterRuntime()! as CraftRouterNavigationApi,
      );
      await router.navigateByUrl('/list?page=2&search=ab');
      await vi.runAllTimersAsync();

      const injector = createRouteInjector(
        compiledRoutes[0].providers,
        createActivatedRouteStub().route,
        CraftTestBed.inject(CraftInjector),
        compiledRoutes[0].path,
      );
      const contacts = resolveRouteYield(contactsQueryParams(), injector);
      const filters = resolveRouteYield(filtersQueryParams(), injector);

      expect(craftUse(contacts.page())).toBe(2);
      expect(craftUse(filters.search())).toBe('ab');

      contacts.patch({ page: 3 });
      await vi.runAllTimersAsync();

      expect(craftUse(contacts.page())).toBe(3);
      expect(craftUse(filters.search())).toBe('ab');
      expect(router.url).toContain('page=3');
      expect(router.url).toContain('search=ab');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads a pathParams definition from the injector of the route that declares it', async () => {
    const { pathsRoutes } = craftRoutes('paths', [
      craftRoute('users/:userId', {
        loadComponent: load,
        pathParams: { userId: userIdPathParam },
      }),
    ]);
    const route = pathsRoutes.toRoutes()[0];
    const activatedRoute = createActivatedRouteStub({
      params: { userId: '42' },
    });
    await CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([])],
    }).compileComponents();
    const injector = createRouteInjector(
      route.providers,
      activatedRoute.route,
      CraftTestBed.inject(CraftInjector),
      route.path,
      '/users/42',
    );

    const userId = resolveRouteYield(userIdPathParam(), injector);

    expect(craftUse(userId.value())).toBe('42');
  });
});
