import {
  CraftHttpClient,
  craftExpose,
  craftRoutes,
  craftService,
  withProviders,
  type ComponentDepsOf,
} from '@craft-ts/core';
import {
  mockHttpRequestForRoute,
  type RouteHttpDepsByPath,
} from '@craft-ts/core/testing';
import { describe, expectTypeOf, it } from 'vitest';
import { craftComponent } from './component';
import { forNode } from './for-node';
import { article, div, p } from './hyperscript';
import { ifNode } from './if-node';
import { sealComponent } from './sealed-component';

/**
 * The HTTP requests of a page are the ones of its whole tree: a page that
 * delegates to a child component still owns what the child sends.
 */

type User = { readonly id: string };
type Order = { readonly total: number };

const { RouteUsersApi } = craftService(
  { name: 'RouteUsersApi', providedIn: 'global' },
  function* () {
    const getUsers = yield* CraftHttpClient.get(({ response }) => ({
      url: '/api/users',
      success: response<User[]>(),
    }));
    yield* craftExpose('getUsers', getUsers);
    yield* craftExpose('title', 'Users');
  },
);

const { RouteOrdersApi } = craftService(
  { name: 'RouteOrdersApi', providedIn: 'global' },
  function* () {
    const getOrders = yield* CraftHttpClient.get(({ response }) => ({
      url: '/api/orders',
      success: response<Order[]>(),
    }));
    yield* craftExpose('getOrders', getOrders);
  },
);

const users = craftComponent('users', function* () {
  yield* RouteUsersApi();
  return p('users');
});

const orders = craftComponent('orders', function* () {
  yield* RouteOrdersApi();
  return p('orders');
});

const silent = craftComponent('silent', () => p('nothing to load'));

const delegating = craftComponent('delegating', () => users({}));
const nested = craftComponent('nested', () => div([article([delegating({})])]));
const conditional = craftComponent('conditional', () =>
  div([
    ifNode(
      'visible',
      function* () {
        return true;
      },
      () => users({}),
      () => p('none'),
    ),
  ]),
);
const listed = craftComponent('listed', () =>
  div([
    forNode(
      () => ['a', 'b'],
      { track: (item) => item },
      () => users({}),
    ),
  ]),
);
const both = craftComponent('both', () => div([users({}), orders({})]));
const own = craftComponent('own', function* () {
  yield* RouteOrdersApi();
  return div([users({})]);
});
const { RouteLocalView, provideRouteLocalView } = craftService(
  { name: 'routeLocalView', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('title', 'local');
  },
);
const piped = craftComponent('piped', function* () {
  yield* RouteLocalView();
  return div([users({})]);
}).pipe(withProviders(() => [provideRouteLocalView()]));
const sealed = sealComponent(nested);
const aroundPiped = craftComponent('aroundPiped', () =>
  div([piped({}), sealed({})]),
);
const empty = craftComponent('empty', () => div([silent({}), 'text']));
const bound = craftComponent('bound', () => p(RouteUsersApi.title));

const { httpRoutes } = craftRoutes('http', [
  { path: 'direct', component: users },
  { path: 'delegating', component: delegating },
  { path: 'nested', component: nested },
  { path: 'conditional', component: conditional },
  { path: 'listed', component: listed },
  { path: 'both', component: both },
  { path: 'own', component: own },
  { path: 'piped', component: piped },
  { path: 'aroundPiped', component: aroundPiped },
  { path: 'empty', component: empty },
  { path: 'bound', component: bound },
]);

type HttpDeps = RouteHttpDepsByPath<typeof httpRoutes.META_DATA>;

declare module '../../../core/src/lib/mock-http-request-for-route' {
  interface CraftRouteHttpDepsRegistry {
    ChildRequests: HttpDeps;
  }
}

const usersMock: { kind: 'mock'; response: User[] } = {
  kind: 'mock',
  response: [{ id: '1' }],
};

describe('the HTTP requests of a route', () => {
  it('come from the component the page delegates to, at any depth', () => {
    expectTypeOf<keyof HttpDeps['direct']>().toEqualTypeOf<'GET /api/users'>();
    expectTypeOf<HttpDeps['delegating']>().toEqualTypeOf<HttpDeps['direct']>();
    expectTypeOf<HttpDeps['nested']>().toEqualTypeOf<HttpDeps['direct']>();
  });

  it('come from a child rendered by ifNode or forNode', () => {
    expectTypeOf<HttpDeps['conditional']>().toEqualTypeOf<HttpDeps['direct']>();
    expectTypeOf<HttpDeps['listed']>().toEqualTypeOf<HttpDeps['direct']>();
  });

  it('add up over children and the page itself', () => {
    type Both = 'GET /api/users' | 'GET /api/orders';
    expectTypeOf<keyof HttpDeps['both']>().toEqualTypeOf<Both>();
    expectTypeOf<keyof HttpDeps['own']>().toEqualTypeOf<Both>();
    expectTypeOf<HttpDeps['both']['GET /api/users']>().toEqualTypeOf<
      HttpDeps['direct']['GET /api/users']
    >();
  });

  it('survive operators and sealed components', () => {
    expectTypeOf<HttpDeps['piped']>().toEqualTypeOf<HttpDeps['direct']>();
    expectTypeOf<HttpDeps['aroundPiped']>().toEqualTypeOf<HttpDeps['direct']>();
  });

  it('come from a service read in the template', () => {
    expectTypeOf<HttpDeps['bound']>().toEqualTypeOf<HttpDeps['direct']>();
  });

  it('stay empty, and leave the contract alone, when no child sends one', () => {
    expectTypeOf<keyof HttpDeps['empty']>().toEqualTypeOf<never>();
    expectTypeOf<keyof ComponentDepsOf<typeof empty>>().toEqualTypeOf<
      | 'deps'
      | 'propertiesDeps'
      | 'provided'
      | 'publicProperties'
      | 'missingProvider'
    >();
  });

  it('are the only ones a mock of the route accepts', () => {
    mockHttpRequestForRoute('ChildRequests', 'nested', {
      'GET /api/users': usersMock,
    });
    mockHttpRequestForRoute('ChildRequests', 'empty', {});

    // @ts-expect-error the request of the grandchild must be answered.
    mockHttpRequestForRoute('ChildRequests', 'nested', {});
    // @ts-expect-error this route sends no request.
    mockHttpRequestForRoute('ChildRequests', 'empty', {
      'GET /api/users': usersMock,
    });
    // @ts-expect-error this route never asks for the orders.
    mockHttpRequestForRoute('ChildRequests', 'nested', {
      'GET /api/users': usersMock,
      'GET /api/orders': 'ignore',
    });
  });
});
