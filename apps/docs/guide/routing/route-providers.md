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

<<< @/tests/snippets/guide/routing/route-providers/provided-user.spec.ts#provided-user

::: danger Always read with `yield*`
`Session.user()` alone is a generator, and a generator is always truthy: a guard that tests it
without `yield*` lets a visitor who is not signed in through. See
[Route guards](/guide/routing/guards).
:::

The routed component can now yield `CurrentUser()` and receive the value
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

`queryParams(name, config)` can be yielded directly for local URL state or listed inline in a route's `queryParams` array. A listed definition is created lazily by the route and read with the typed
helper returned by `craftRoutes`, such as `ContactsQueryParams()`. `pathParams(name)` remains a
definition in `pathParams: { userId: definition }`, read with `yield* definition()`.

<<< @/tests/snippets/guide/routing/route-providers/route-params.spec.ts#route-params

- **The route creates the state for its own URL** and provides it to the page it renders. There is
  no abstract service to declare and no `.withProviders(...)` bridge to copy.
- **The start call knows it.** A page that reads a definition its route does not list is refused:
  `Missing provider for the ContactsQueryParams service in path: "contacts/:userId"`.
- **The keys type the navigation.** `navigate({ to: 'contacts', queryParams: { page } })` is checked
  against the keys of every definition of the route. Two definitions of one route cannot own the
  same key: the compile error names the key and both definitions.
- **A route's keys never replace the other keys of the URL**: `queryParamsHandling: ''` is refused when a definition is listed on a route.
- **The service names** are derived from the name: `queryParams('contacts', …)` provides
  `ContactsQueryParams`, `pathParams('userId')` provides `UserIdPathParams`.

Use direct `yield* queryParams(...)` for state owned by a service. List route-owned URL keys in the
route and read them through the generated helper.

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
`hasException()` / `exception()`. Links to the route take the decoded value too: pass the number,
not its text. The longer reference, with a `set` method on the segment, is in
[URL state](/guide/state/url-state).

## Pairing with an abstract service

`craftRoute(...).withProviders(...)` shines with `providedIn: 'abstract'` services. The abstract service
declares a contract; each route provides a concrete implementation derived from that route's data.

Abstract services now expose a `provideX(factory)` helper that takes a **generator factory**, tracks
everything it yields, and binds the result to the requirement token. See
[Abstract services](/guide/app/abstract-services).

```ts
const { User, provideUser } = craftService(
  { name: 'User', providedIn: 'abstract' },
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

## How long a route service lives {#lifetime}

The services a route provides live as long as its page is on screen:

- They are kept while the next route runs its guards or waits for its data, as long as the page
  being left is still displayed, and until a View Transition has swapped the page.
- They are released right after the page has been removed: their `onDestroy` callbacks run, their
  effects stop, and their pending requests are aborted, including a `mutation` that has not
  answered yet. Going back to the route builds new ones.
- A change of the URL that keeps the page, such as another query parameter, keeps them too.
- With nested routes, leaving a child releases the services of the child alone. Leaving the parent
  releases the child first, then the parent.
- A route whose guard refuses or redirects, or that another navigation replaces, releases the
  services its steps had built once the next route takes over. A component shown by the refusal
  keeps them as long as it is on screen.

State that must outlive the page, or a save that must finish after the user has left, belongs to a
service provided higher: by a parent route that stays on screen, or by the app.

## Dependency tracking & route DI

Everything yielded inside a `withProviders` factory is tracked at the type level and folded into the
route's dependency graph, which the [start call](/guide/routing/setup) checks:

- The route's **auto-provisioned** tokens (guarded data, params, query params, data) are recognized
  as provided by the route itself — yielding them is always valid.
- Any **other** service yielded inside the factory that is not provided by the route or the app
  surfaces as a missing-provider error, e.g.:

  ```
  Missing provider for the SomeService service in path: "query/:userId". Fix: withProviders(() => [provideSomeService()])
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

## Child routes of a component that provides

A child page renders inside the outlet of its parent component, so it reads what
that component provides, and the start check counts it. This holds for the pages
and the pending, error and exception screens of the child routes. A child guard,
loader, `holdUntil` or route provider runs outside of the component: provide what
it needs on the parent route instead.

## See Also

- [Setup](/guide/routing/setup) — how routes are checked
- [craftService](/guide/app/craft-service) — `providedIn: 'abstract'`, `provideX`, requirements
