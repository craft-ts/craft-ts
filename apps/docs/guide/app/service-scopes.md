# Service scopes

`providedIn` decides who owns a `craftService` instance and how its factory receives
configuration.

::: tip Short version
Use `toProvide` for state or context owned by a component, feature, or route,
even when only one component currently consumes it. Use `function` for reusable
logic called by other services when each call should get its own inputs and
service context. Use `global` only for an app-wide singleton.
:::

## Supported Scopes

### `global`

- singleton provided at root
- factory runs when the service is first resolved, unless `appStart: true` makes
  it eager
- ideal for app-wide services and shared state
- no explicit `provideX()` helper
- has no factory inputs, including `$provided`

### `toProvide`

- one instance per provider scope, created when its token is first resolved
- use for mutable state or context owned by a component, feature, or route
- configure it with `provideX()` where that owner is mounted
- works well with tests that need explicit providers
- accepts only `$provided` factory configuration; use `withProviders(callback)`
  when those values come from component inputs

### `manuallyProvidedAtRoot`

- explicit provider helper, but designed to be mounted at root
- exposes the generated `provideX()` helper for explicit root composition
- allows this scope to be yielded by global services, which is not possible
  with `toProvide` (it still requires explicit setup when testing with
  `setupCraftServiceTestingByRegister`)
- accepts only `$provided` factory configuration, supplied to `provideX()`

### `function`

- creates a fresh service context on each `X(...)` helper call; no injector
  provider or shared cached instance
- useful for reusable operations called by other services, such as a query
  helper that gets different parameters on each call
- accepts call-site inputs only; pass every value directly to `X(...)`

### `abstract`

- declares a contract without implementation
- exposes a requirement token to force a concrete implementation later

## Reading the router from a `global` service

`CraftRouter` is `toProvide`, so the factory of a `global` service cannot yield
it: the type error reads
`ERROR_global_service_depends_on_a_toProvide_service`. Read it where the work
happens instead, in a `craftMethod` or in a query loader:

```ts
craftService({ name: 'Breadcrumb', providedIn: 'global' }, function* () {
  yield* craftMethod('currentUrl', function* () {
    const router = yield* CraftRouter();
    return router.url;
  });
});
```

When the factory itself needs the router, declare the service
`manuallyProvidedAtRoot` and mount its provider after the router.

## Recommendations For Choosing a Scope

A component or route injector owns its child scopes. Destroying a scope also
destroys its live descendants and releases its cached providers and lifecycle
callbacks. A child destroyed earlier is detached from its parent, so repeated
mounts and navigations do not accumulate destroyed scopes in the app injector.
Destruction is idempotent; creating a child of a destroyed injector is an error.

If a child scope fails during cleanup, the injector still destroys its other
children and runs its own lifecycle callbacks before rethrowing the failure.
See the shared [destruction contract](/guide/reactivity/lifecycle) for ordering,
idempotence and aggregation of multiple failures.

`provideX()` registers a provider; it does not eagerly run the service factory.
The instance is created and cached in that injector the first time `X()` is
resolved. `appStart: true` makes the service eager during app initialization.

- Use `toProvide` for state that belongs to a component or route, even if the
  owning component is its only consumer. Put `provideX()` in that component's
  `withProviders(...)` or that route's `.withProviders(...)`. If configuration comes from component inputs, pass it
  once with `withProviders(callback)`; consumers then call `X()` without
  repeating those values.
- Use `function` for reusable per-call work composed by other services. Each
  `X(inputs)` call creates its own service context, so it is not a shared store
  for a component's state.
- Be careful with `toProvide`: a missing provider is a runtime failure unless the route DI check is armed. The [route DI check](/guide/routing/setup) and [architecture tests](/guide/testing/architecture#assertroutediproofs) keep that proof in place.
- Use `global` when the instance is intentionally shared application-wide.
- Use `manuallyProvidedAtRoot` only when an explicit root provider is needed,
  including when a global service must depend on a configured provider.
- Use `abstract` when the implementation should be chosen by the mounting site.
- For startup-only logic that should run when the app boots but is not injected
  elsewhere, prefer `function` together with `provideAppStart(...)`. If
  the same instance also needs to be injected by other services, use `global`
  instead.

## Where to declare providers

| Owner                       | Where                                                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Component                   | `.pipe(withProviders(inputs => [...]))`; `.pipe(withDynamicProviders(...))` when a condition picks the providers |
| Route                       | `craftRoute(...).withProviders(helpers => [...])`                                                                |
| Service                     | `.pipe(withProviders(() => [...]))` on the definition `craftService` returns                                     |
| Primitive and `craftMethod` | `.pipe(withProviders(() => [...]))` on `state`, `query`, `mutation`, `asyncProcess`, `craftMethod`               |
| Insertion                   | no attachment point of its own: it inherits the scope of its primitive                                           |
| App                         | `craftAppConfig().pipe(withProviders(() => [...]))`                                                              |

Import `withProviders` from `@craft-ts/core`. The same operator serves the
component, the primitive and the app. A callback with no parameters can be
reused across these hosts; only a component supplies input readers. Routes
keep their builder's separate `.withProviders(...)` method and route helpers.
Use fixed lists for providers that satisfy a dependency. On a primitive, a
conditional or widened list does not prove that a service will be present.

**Services.** `craftService` returns a definition you can pipe: see
[Scoping providers to the service](/guide/app/craft-service#scoping-providers-to-the-service).
`abstract` services have no factory, so they cannot be piped. Configuration is a
separate thing: `$provided` values are passed through `provideX({ ... })`.

A component's `withProviders` callback receives its typed `Input<T>` readers;
a route's `.withProviders` callback instead receives the route's helpers.
Both callbacks return a provider list. On a
component the scope is built once per rendered instance, whatever the position
of the operator in `.pipe(...)`: the list and its order are fixed, and the
services stay alive when an input, the template or a host prop changes. To vary
a value, pass a reader in the service's `$provided`; to vary the providers,
use `withDynamicProviders`.

## The injector

Every scope above lives in a `CraftInjector`. Inside a service, a component or
a route, Craft already runs in the right one. Code outside them — a test, a
bootstrap script — runs a function in an injector's context with
`runInCraftContext(injector, fn)`; `CraftInjector` is also the token that
resolves to the injector asking for it:

```typescript
import { CraftInjector, runInCraftContext } from '@craft-ts/core';

const injector = CraftInjector.create({ providers: [] });
const same = runInCraftContext(injector, () => injector.get(CraftInjector));
```

A `provide…` helper that returns several providers at once returns
`CraftProviders`; spread it into any `withProviders(() => [...])` list.

## See Also

- [craftService](/guide/app/craft-service)
- [Route providers](/guide/routing/route-providers) — providing a service from a route
- [Testing services](/guide/testing/services)
