import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  type ComponentDepsCarrier,
  type GetDeps,
  type MissingProvidersFromDepsMap,
} from './branded-component/branded-component';
import { craftException } from './craft-exception';
import { CraftHttpClient, craftHttpClient } from './craft-http-client';
import { craftExpose } from './craft-primitive-gen';
import { craftRoutes } from './craft-routes';
import {
  craftService,
  type ExtractServiceHelperDependencies,
  type GetServiceDependencies,
} from './craft-service';
import type { Type } from './host/craft-compat';
import {
  matchMockHttpRequestForRoute,
  mockHttpRequestForRoute,
  type RouteHttpDepsByPath,
} from './mock-http-request-for-route';
import { mock, setupCraftServiceTest } from './setup-craft-service-test';
import { state } from './state';

type Product = { id: string };

type ChildrenOf<Deps> = Deps extends { dependencies: infer Children }
  ? Children
  : never;

const API = 'https://api.example.com';

const { TypedSession, provideTypedSession } = craftService(
  { name: 'TypedSession', providedIn: 'manuallyProvidedAtRoot' },
  function* () {
    yield* state('token', 'abc');
  },
);

const { TypedShopHttp } = craftHttpClient(
  { name: 'TypedShopHttp', baseUrl: API },
  function* () {
    const token = yield* TypedSession.token();
    return { Authorization: `Bearer ${token}` };
  },
);

const { TypedPublicHttp } = craftHttpClient({
  name: 'TypedPublicHttp',
  baseUrl: API,
});

const outOfStock = () =>
  craftException({ _tag: 'OUT_OF_STOCK', scope: 'TypedShop' });

const { TypedShop } = craftService(
  { name: 'TypedShop', providedIn: 'global' },
  function* () {
    const products = yield* TypedShopHttp.get(({ response }) => ({
      url: '/products',
      success: response<Product[]>(),
    }));
    yield* craftExpose('products', products);
  },
);

const { TypedCatalog } = craftService(
  { name: 'TypedCatalog', providedIn: 'global' },
  function* () {
    const products = yield* TypedPublicHttp.get(({ response }) => ({
      url: '/products',
      success: response<Product[]>(),
    }));
    yield* craftExpose('products', products);
  },
);

type ShopRouteDeps = GetDeps<{
  deps: {};
  propertiesDeps: {
    shop: { TypedShop: GetServiceDependencies<typeof TypedShop> };
  };
  provided: {};
  publicProperties: {};
}>;

const { typedShopRoutes } = craftRoutes('typedShop', [
  {
    path: 'shop',
    loadComponent: async () => null as unknown as Type<unknown>,
    ...({} as ComponentDepsCarrier<ShopRouteDeps>),
  },
]);

type ShopHttpDeps = RouteHttpDepsByPath<typeof typedShopRoutes.META_DATA>;

declare module './mock-http-request-for-route' {
  interface CraftRouteHttpDepsRegistry {
    TypedShopApp: ShopHttpDeps;
  }
}

describe('craftHttpClient types', () => {
  it('shows the client, and what its headers read, on the caller', () => {
    type ShopDeps = ChildrenOf<
      ExtractServiceHelperDependencies<typeof TypedShop>
    >;
    expectTypeOf<keyof ShopDeps>().toEqualTypeOf<'TypedShopHttp'>();
    expectTypeOf<
      keyof ChildrenOf<ShopDeps['TypedShopHttp']>
    >().toEqualTypeOf<'TypedSession'>();
  });

  it('shows no session on the caller of a client without headers', () => {
    type CatalogDeps = ChildrenOf<
      ExtractServiceHelperDependencies<typeof TypedCatalog>
    >;
    expectTypeOf<keyof CatalogDeps>().toEqualTypeOf<'TypedPublicHttp'>();
    expectTypeOf<
      keyof ChildrenOf<CatalogDeps['TypedPublicHttp']>
    >().toEqualTypeOf<never>();
  });

  it('reports the session the headers read when nobody provides it', () => {
    type Missing = MissingProvidersFromDepsMap<{
      TypedShop: GetServiceDependencies<typeof TypedShop>;
    }>;
    type MissingPublic = MissingProvidersFromDepsMap<{
      TypedCatalog: GetServiceDependencies<typeof TypedCatalog>;
    }>;
    expectTypeOf<keyof Missing>().toEqualTypeOf<'TypedSession'>();
    expectTypeOf<keyof MissingPublic>().toEqualTypeOf<never>();
  });

  it('refuses headers that read a service only a route provides', () => {
    const { RouteSession } = craftService(
      { name: 'RouteSession', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('token', () => 'abc');
      },
    );
    craftHttpClient(
      { name: 'WrongHttp', baseUrl: API },
      // @ts-expect-error the client is global, RouteSession is not
      function* () {
        const session = yield* RouteSession();
        return { Authorization: session.token() };
      },
    );
  });

  it('has the request and the exceptions of CraftHttpClient, at the full URL', () => {
    const named = TypedShopHttp.post(({ response }) => ({
      url: '/orders',
      payload: { id: 'a' },
      success: response<Product>(),
      exceptions: [
        function* ({ status }) {
          return (yield* status(409)) ? outOfStock() : undefined;
        },
      ],
    }));
    const plain = CraftHttpClient.post(({ response }) => ({
      url: 'https://api.example.com/orders',
      payload: { id: 'a' },
      success: response<Product>(),
      exceptions: [
        function* ({ status }) {
          return (yield* status(409)) ? outOfStock() : undefined;
        },
      ],
    }));
    type RequestOf<Call> =
      Call extends Generator<any, infer Request, any> ? Request : never;
    expectTypeOf<RequestOf<typeof named>>().toEqualTypeOf<
      RequestOf<typeof plain>
    >();
    expectTypeOf<
      RequestOf<typeof named>['url']
    >().toEqualTypeOf<'https://api.example.com/orders'>();
  });

  it('gives its endpoints to the routes, which can replace them', () => {
    expectTypeOf<
      keyof ShopHttpDeps['shop']
    >().toEqualTypeOf<'GET https://api.example.com/products'>();

    const shopMock = mockHttpRequestForRoute('TypedShopApp', 'shop', {
      'GET https://api.example.com/products': {
        kind: 'mock',
        response: [{ id: 'a' }],
      },
    });
    expect(
      matchMockHttpRequestForRoute(shopMock, {
        method: 'GET',
        url: `${API}/products?page=1`,
      }),
    ).toEqual({
      kind: 'mock',
      response: { kind: 'success', body: [{ id: 'a' }] },
    });
  });

  it('is replaced by its name in a test, without its session', async () => {
    const products = vi.fn(async () => [{ id: 'a' }]);
    const { sut } = setupCraftServiceTest(TypedShop, {
      TypedShopHttp: mock({ $self: products }),
    });
    expect(await sut.products()).toEqual([{ id: 'a' }]);
    expect(products).toHaveBeenCalledOnce();

    if (false) {
      // @ts-expect-error neither the client nor the session it reads is covered
      setupCraftServiceTest(TypedShop, {});
    }
  });

  it('sends the headers of a session given by the test', async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init: RequestInit) => new Response('[]'),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { sut } = setupCraftServiceTest(TypedShop, {
        TypedSession: provideTypedSession(),
      });
      await sut.products();
      expect(
        (fetchMock.mock.calls[0]![1].headers as Headers).get('authorization'),
      ).toBe('Bearer abc');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
