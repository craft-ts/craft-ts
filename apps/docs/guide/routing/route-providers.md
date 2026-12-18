# Route providers

A route can provide services built from **its own URL** — raw `:userId` path
segments, its `data`, or the value its guard resolved — and, read straight from
the definitions it lists, its decoded `pathParams` and its `queryParams` — with
full type-safe dependency tracking.

**Use it when** a subtree's services depend on which route rendered them: a
"current project" service, a tenant-scoped API client.
**Not when** the dependency is global — provide it at the app level instead.

Build route-level providers from a route's **own auto-provisioned tokens** — raw
path params, `data`, and `canActivate` guarded data — with full, type-safe
dependency tracking.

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

| Helper          | Present when…               | Yields                                 |
| --------------- | --------------------------- | -------------------------------------- |
| `GuardedData`   | the route has `canActivate` | `Signal<GuardData>`                    |
| `<Param>Params` | per path param              | `Signal<string>` (e.g. `UserIdParams`) |
| `Data`          | the route has `data`        | `Signal<RouteData>`                    |

The route's `queryParams` and `pathParams` have no helper here: they are definitions you read
directly (see [Query and path params](#route-params)).

Names are **scoped to the single route**, so the collection prefix and route path are dropped:
`GuardedData`, not `DemoQueryUserIdGuardedData`. The path-param name is kept to keep
multiple params distinct (`UserIdParams`, `TeamIdParams`, …).

Each helper is a generator you consume with `yield*`, exactly like a service's `X()`:

```ts
.withProviders(({ UserIdParams, Data }) => [
  provideSomething(function* () {
    const userId = yield* UserIdParams();   // Signal<string>
    const data = yield* Data();             // Signal<RouteData>
    return { userId, data };
  }),
])
```

At collection level, a path parameter uses the same service-shaped name. For example, a
`craftRoutes('demo', [{ path: 'users/:userId', ... }])` collection exposes `DemoUserIdParams`:

```ts
import { DemoUserIdParams } from './demo.routes';

const userId = yield* DemoUserIdParams(); // Signal<string>
```

Raw path parameters are exposed only through the service-shaped `DemoUserIdParams()` helper, so URL
parameters participate in Craft's normal yieldable DI graph.

## Query and path params: read the definition {#route-params}

`routeQueryParams(name, config)` is `queryParams` made for a route, and `pathParams(name)` is the
primitive of one path segment. Each returns a **definition**. List it on the route that owns it
(`queryParams: [definition]`, an array: a route may declare several sets of keys;
`pathParams: { userId: definition }`), then read it where the page needs it with
`yield* definition()`, importing it from its own file.

<<< @/tests/snippets/guide/routing/route-providers/route-params.spec.ts#route-params

- **The route creates the state for its own URL** and provides it to the page it renders. There is
  no abstract service to declare and no `.withProviders(...)` bridge to copy.
- **`RouteCheckedDI` and `ValidateCascadeRoutesFile` know it.** A page that reads a definition its
  route does not list is refused: `The ContactsQueryParams service is not provided in path:
"contacts/:userId"`. For a hand-written per-route proof, `RouteProvidedNamesOf<typeof route>`
  is the union of the names a route provides.
- **The keys type the navigation.** `navigate({ to: 'contacts', queryParams: { page } })` is checked
  against the keys of every definition of the route. Two definitions of one route cannot own the
  same key: the compile error names the key and both definitions.
- **A route's keys never replace the other keys of the URL**: `queryParamsHandling: ''` is refused
  on a `routeQueryParams`.
- **The service names** are derived from the name: `routeQueryParams('contacts', …)` provides
  `ContactsQueryParams`, `pathParams('userId')` provides `UserIdPathParams`.

A `queryParams(...)` outside a route stays for a URL state that belongs to no route;
`craft-ts/no-query-params-outside-route` asks to declare it on its route.

## Decode a path parameter with a codec {#path-param-codec}

`pathParams('userId')` reads the segment as a `string`. Give it a `codec` and the route
decodes it before any page runs: `decode` returns the typed value, or a `craftException` for a
segment that is not valid (a `decode` that throws becomes a `PathParamDecodeError`). The failure
reaches the route's `handleExceptions`, so the answer to an invalid id is a redirect, and the page
never casts anything. `redirectTo({ to })` does the same for a route your app registers, with `to`
checked against it; the snippet uses `redirectUrl` so that it stands alone.

<<< @/tests/snippets/guide/routing/route-providers/path-param-codec.spec.ts#codec

The service the route provides then yields a `number`, not a `string`: reading it needs no
`Number(...)`, and `craft-ts/prefer-route-param-codec` reports one that is written anyway. A
`fallbackValue` in the config keeps the page open with a default instead, and leaves the failure on
`hasException()` / `exception()`. The longer reference, with a `set` method on the segment, is in
[URL state](/guide/state/url-state).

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

## One way to attach providers

`.withProviders(callback)` is the only way to attach providers to a route, and
`loadCraftComponent(loader)` takes the loader only. Providers that need no route helper are written
the same way, ignoring the argument:

```ts
craftRoute('admin', {
  ...loadCraftComponent(({ withRetry }) =>
    withRetry(import('./admin')).then((m) => m.Admin),
  ),
}).withProviders(() => [provideSomething()]);
```

Run `craft-migrate-providers --write` to rewrite older route declarations into this form.

A component, a primitive and the app use the same operator, `.pipe(withProviders(() => [...]))`: see
[where to declare providers](/guide/app/service-scopes#where-to-declare-providers).

## See Also

- [Setup](/guide/routing/setup) — per-route DI checks
- [craftService](/guide/app/craft-service) — `abstract` scope, `provideX`, requirements
