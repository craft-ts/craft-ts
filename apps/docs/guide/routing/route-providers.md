# Route providers

A route can provide services built from **its own URL** — raw `:userId` path
segments, decoded `pathParams`, its `data`, query params, or the value its guard
resolved — with full type-safe dependency tracking.

**Use it when** a subtree's services depend on which route rendered them: a
"current project" service, a tenant-scoped API client.
**Not when** the dependency is global — provide it at the app level instead.

Build route-level providers from a route's **own auto-provisioned tokens** — raw
path params, declared `pathParams`, `data`, `queryParams`, and `canActivate`
guarded data — with full, type-safe dependency tracking.

## The problem

A `craftRoutes` route auto-provisions route-scoped services. For a route `query/:userId` in the
`demo` collection, `craftRoutes` generates helpers such as `DemoUserIdParams` and the
yieldable `DemoQueryUserIdGuardedData`.

The params helper is useful **inside a component** and is consumed with `yield*`, exactly like a
Craft service. Guarded data is consumed from a generator with
`yield* DemoQueryUserIdGuardedData()`. Route `data` is intentionally not exported as a collection-level
`inject…Data` helper; inside `withProviders`, consume it through the local `Data` generator. This
also lets you take the value resolved by `canActivate` and feed it into a provider that the routed
component injects.

## The solution: `craftRoute(...).withProviders(...)`

`craftRoute(path, definition)` authors a single route and returns a builder with a `.withProviders(...)`
method. The callback receives **route-scoped service generators**, one per auto-provisioned token
that exists on the route, and returns a normal providers array.

```ts
import {
  abstract,
  craftRoutes,
  craftService,
  query,
  craftRoute,
} from '@craft-ts/core';
import { loadCraftComponent } from '@craft-ts/component';

type User = { name: string };

// 1. An abstract contract — implemented per route.
const { UserRequirement, provideUser } = craftService(
  { name: 'User', scope: 'abstract' },
  abstract<User>(),
);

// 2. A guard that resolves the user.
const { Auth } = craftService(
  { name: 'Auth', providedIn: 'global' },
  function* () {
    yield* query('auth', {
      params: () => true,
      loader: async () => ({}) as User,
    });
  },
);

export const { demoRoutes } = craftRoutes('demo', [
  craftRoute('query/:userId', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./query')).then((m) => m.GlobalQuery),
    ),
    canActivate: function* () {
      const auth = yield* Auth.auth();
      const userValue = auth.value();
      if (!userValue) {
        return false;
      }
      return safeUser; // becomes the route's guarded data
    },
  }).withProviders(({ GuardedData }) => [
    provideUser(function* () {
      const guarded = yield* GuardedData(); // Signal<User>
      return guarded();
    }),
  ]),
]);
```

The routed component can now yield `User()` and receive the value
that the guard resolved — without ever touching the fully-qualified route helper.

## The helpers object

The `.withProviders(...)` callback receives an object with **route-local short names** for every
auto-provisioned token present on the route:

| Helper              | Present when…                                             | Yields                                               |
| ------------------- | --------------------------------------------------------- | ---------------------------------------------------- |
| `GuardedData`       | the route has `canActivate`                               | `Signal<GuardData>`                                  |
| `<Param>Params`     | per path param                                            | `Signal<string>` (e.g. `UserIdParams`)               |
| `<Param>PathParams` | the route declares that path param with `pathParams(...)` | decoded path-param primitive (e.g. `PagePathParams`) |
| `QueryParams`       | the route has `queryParams`                               | the query-params state                               |
| `Data`              | the route has `data`                                      | `Signal<RouteData>`                                  |

Names are **scoped to the single route**, so the collection prefix and route path are dropped:
`GuardedData`, not `DemoQueryUserIdGuardedData`. The path-param name is kept to keep
multiple params distinct (`UserIdParams`, `TeamIdParams`, …).

Each helper is a generator you consume with `yield*`, exactly like a service's `X()`:

```ts
.withProviders(({ UserIdParams, PagePathParams, QueryParams }) => [
  provideSomething(function* () {
    const userId = yield* UserIdParams();   // Signal<string>
    const page = yield* PagePathParams();   // decoded page value + set/update
    const qp = yield* QueryParams();        // query-params state
    return { userId, page, qp };
  }),
])
```

At collection level, a path parameter uses the same service-shaped name. For example, a
`craftRoutes('demo', [{ path: 'users/:userId', ... }])` collection exposes `DemoUserIdParams`:

```ts
import { DemoUserIdParams } from './demo.routes';

const userId = yield* DemoUserIdParams(); // Signal<string>
```

Path parameters are exposed only through the service-shaped `DemoUserIdParams()` helper, so URL
parameters participate in Craft's normal yieldable DI graph.

## Pairing with an abstract service

`craftRoute(...).withProviders(...)` shines with `scope: 'abstract'` services. The abstract service
declares a contract; each route provides a concrete implementation derived from that route's data.

Abstract services now expose a `provideX(factory)` helper that takes a **generator factory**, tracks
everything it yields, and binds the result to the requirement token. See
[Abstract services](/guide/app/abstract-services).

```ts
const { User, provideUser } = craftService(
  { name: 'User', scope: 'abstract' },
  abstract<User>(),
);

// In a route:
.withProviders(({ GuardedData }) => [
  provideUser(function* () {
    return (yield* GuardedData())();
  }),
])

// In the routed component:
const user = yield* User(); // User
```

## Dependency tracking & route DI

Everything yielded inside a `withProviders` factory is tracked at the type level and folded into the
route's dependency graph used by [`RouteCheckedDI`](/guide/routing/setup):

- The route's **auto-provisioned** tokens (guarded data, params, query params, data) are recognized
  as provided by the route itself — yielding them is always valid.
- Any **other** service yielded inside the factory that is not provided by the route or the app
  surfaces as a missing-provider error, e.g.:

  ```
  The SomeService service is not provided in path: "query/:userId"
  ```

- The provider's own name (`User` above) is registered as **self-provided**, so a component on that
  route can depend on it without a separate provider declaration.

This means the pattern is safe by construction: you cannot wire a route provider against data the
route does not actually expose.

## Plain providers still work

`.withProviders(...)` is additive. A route can still declare a plain `providers` array, and
both are merged (auto-provisioned services first, then `providers`, then the `withProviders`
factory output):

```ts
craftRoute('admin', {
  ...loadCraftComponent(({ withRetry }) =>
    withRetry(import('./admin')).then((m) => m.Admin),
  ),
  providers: [SomeCraftProvider], // plain array, untyped helpers
}).withProviders(({ Data }) => [
  /* factory-built providers with tracking */
]);
```

Under the hood the builder stores the factory on a dedicated `providersFn` field, kept separate from
the route's `providers` array.

A component uses the same shape with `.pipe(withProviders(inputs => [...]))`: see
[where to declare providers](/guide/app/service-scopes#where-to-declare-providers).

## See Also

- [Setup](/guide/routing/setup) — per-route DI checks
- [craftService](/guide/app/craft-service) — `abstract` scope, `provideX`, requirements
