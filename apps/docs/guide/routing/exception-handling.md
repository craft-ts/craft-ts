# Route exception handling

When a guard, a matcher or a held query (`holdUntil`) raises a declared exception, this page is
where you say what happens next: redirect, render a dedicated component, stay
put, or carry on. One map per route resolves the **union** of every code those
three steps can produce — and the compiler checks that the map is exactly
complete, no more and no less.

**Use it when** a route's guards, matchers or held queries can fail in ways the user
should see.
**Not when** the failure is local to one primitive — read it off
`exceptions()` instead, see
[Exceptions as values](/guide/concepts/exceptions).

::: warning Breaking change
Every handler must use `craftExceptionHandler(function* (...) {})`. Internal
redirects use `yield* redirectTo({ to, params, queryParams, viewTransition })`;
opaque URLs or prebuilt `UrlTree` values use `redirectUrl(...)`.
`renderComponent`, route-level `errorComponent` and `withErrorComponent` accept
`{ component | loadComponent }` descriptors. Craft components carry their own dependency
contracts. Bare handler functions,
`redirect(...)` and bare error components are rejected.
:::

## The common case

```ts
USER_DISABLED: craftExceptionHandler(function* ({ renderComponent }) {
  return renderComponent({
    loadComponent: () =>
      import('./user-disabled-error-page').then(
        (m) => m.UserDisabledErrorPage,
      ),
  });
}),

NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectTo }) {
  return yield* redirectTo({
    to: 'auth/login',
    queryParams: { reason: 'session-expired' },
  });
}),
```

`canActivate` / `canMatch` / `holdUntil` stay your **writing** API — the first two may raise
a typed [`craftException`](/guide/routing/guards#exceptions), and `holdUntil` names a query whose
exceptions are the route's. Instead of an
inline resolver map per guard, a single **`handleExceptions`** map on the route
resolves the union of every code reachable from those three steps. The
non-blocking [`CraftRouterOutlet`](/guide/routing/pending-ui) applies the chosen
outcome **after the URL has committed**, so a slow guard never freezes
navigation.

The route result also exposes a route-scoped signal helper per code, such as
`injectDemoUserIdUserDisabledException()`. It returns the exact exception and
payload for the locally rendered branch, and is cleared on the next navigation.

## A full route, end to end

<<< @/tests/snippets/guide/routing/exception-handling/full-route.spec.ts#setup

<<< @/tests/snippets/guide/routing/exception-handling/full-route.spec.ts#route

::: danger Always read with `yield*`
In a guard, `yield* Session.user()` gives the user. `Session.user()` alone gives a generator, which
is always truthy: a check written on it lets everybody through, or refuses everybody.
:::

`canActivate` / `canMatch` are bare generator functions — there is no guard wrapper and no inline
`resolvers` argument. Every reachable code flows to the third `craftRoute(...)` argument. A route
that holds on a query is detailed in
[Hold a route until a query is settled](/guide/routing/guards#hold-a-route-until-a-query-is-settled-holduntil).

## Handler context

Every handler receives a `CraftExceptionHandlerContext` typed for its exception code:

| Field             | Type / purpose                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `exception`       | The complete typed `craftException`, including `_tag`, `scope`, and `payload`.                                                                                           |
| `payload`         | The typed payload passed as the second argument of `craftException(...)`.                                                                                                |
| `phase`           | `'enter'` during initial activation, `'active'` during a live guard re-check.                                                                                            |
| `router`          | The active `Router` instance.                                                                                                                                            |
| `createUrlTree`   | Bound `Router.createUrlTree`, useful for building a redirect with query params or fragments.                                                                             |
| `navigate`        | Bound `Router.navigate`. Imperative; prefer returning `yield* redirectTo(...)`.                                                                                          |
| `navigateByUrl`   | Bound `Router.navigateByUrl`. Imperative; prefer a redirect outcome.                                                                                                     |
| `redirectTo`      | Typed internal redirect checked against `META_PATHS`; yields `CraftRouter`.                                                                                              |
| `redirectUrl`     | Explicit escape hatch for an opaque string URL or `UrlTree`.                                                                                                             |
| `renderComponent` | Builds an outcome that renders a dedicated component.                                                                                                                    |
| `globalError`     | Delegates rendering to the application-wide error component.                                                                                                             |
| `stay`            | Restores the previous URL and keeps the triggering page.                                                                                                                 |
| `noop`            | Skips the failed step; later steps still run. Rare: reserve it for a page that prints the error itself. On a `holdUntil` route the query stays in exception (see below). |

**Redirect first, `noop()` last.** A handler can send the user away, so the usual answer to a
failed route is a redirect (to a not-found page, a login) or a dedicated component, not "nothing
happens". `noop()` is for a page that renders the exception itself, such as a user page that prints
"No such user." from its own query; if the page cannot show the failure, redirect.

`noop()` skips the step that failed and nothing else. After a `noop()` on `canMatch`, `canActivate`
and `holdUntil` still run and can still refuse.

::: warning `noop()` on a held query
A `noop()` handler mounts the target **while the query behind `holdUntil` is in exception**. The
guarantee « already settled when the page mounts » is then gone, and the page's
`yield* query.settledValue()` throws `CraftGenShortCircuit`. The types cannot refuse it. Prefer
`redirectTo`, `renderComponent`, `stay()` or `globalError()` for a held query.
:::

A handler is always a synchronous generator wrapped with `craftExceptionHandler`. It may resolve
services but cannot suspend with `craftUntilSettled` / `craftUntilDefined`.

## Outcomes

Each handler receives a context and returns an outcome constructor:

| Outcome                       | Effect                                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `yield* redirectTo(input)`    | Navigate to a registered internal route with typed params/query params/view transition.                         |
| `redirectUrl(target)`         | Navigate to an opaque string URL or `UrlTree`.                                                                  |
| `renderComponent(descriptor)` | Render a DI-checked `{ component \| loadComponent }` descriptor; the component carries its dependency contract. |
| `globalError()`               | Render the application-wide error component (see [global error component](./global-error-component.md)).        |
| `stay()`                      | Cancel the navigation; restore the previous URL (stay on the triggering page).                                  |
| `noop()`                      | Skip the failed step and go on. On a `holdUntil` route the held query is still in exception.                    |

A redirect and `stay()` **replace** the history entry of the refused address, so Back does not
return to it. No [navigation blocker](./navigation-behaviour.md#block-a-navigation-router-block) holds
them. A navigation the handler calls itself (`navigate`, `navigateByUrl`) is an ordinary one.
A blocker can therefore hold it: with `noop()` after it, the page of a live guard that refuses would
stay on screen. Answer a refusal with a redirect, and keep unsaved work with `insertPersisted`.

A redirection that does not leave the refused address, such as `redirectUrl` to the page a live
guard now refuses, leaves the outlet empty and logs a warning. Redirect to another route, or answer
`renderComponent` or `globalError()`.

The context also carries the typed `exception`, its `payload`, the native `redirect`
helpers (`createUrlTree` / `navigate` / `navigateByUrl`), and the navigation `phase` (see below). A
handler can `yield*` craft services before its outcome.

## Examples

### Typed payload and `UrlTree`

Use `redirectTo(...)` for registered application routes and `redirectUrl(...)` for a prebuilt
`UrlTree`:

```ts
{
  NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectTo }) {
    return yield* redirectTo({ to: 'auth/login' });
  }),
  RATE_LIMITED: craftExceptionHandler(function* ({ payload, redirectTo }) {
    return yield* redirectTo({
      to: 'cooldown',
      queryParams: { retryAfter: String(payload.retryAfter) },
    });
  }),
}
```

Here `payload` is inferred from `craftException({ _tag: 'RATE_LIMITED' }, { retryAfter: 30 })`.

`to` is checked against the paths registered in `CraftRouterRoutesRegistry`.
Write that list out with `CraftRouteRegistry`, and compare it with the routes
through `CraftRouteRegistryMismatch` and `AssertCraftRouteRegistry`: inferring it
from the routes becomes circular as soon as a page uses `CraftRouterLink`.

<<< @/tests/snippets/learn/09-routing/app-routes.ts#app-routes

### Initial entry versus live guard

```ts
{
  NOT_AUTHENTICATED: craftExceptionHandler(function* ({ phase, redirectTo }) {
    return yield* redirectTo({
      to: 'login',
      queryParams: phase === 'active' ? { reason: 'session-expired' } : {},
    });
  }),
}
```

### Local, global, stay, and noop outcomes

```ts
{
  ACCOUNT_LOCKED: craftExceptionHandler(function* ({ renderComponent }) {
    return renderComponent({
      component: AccountLockedPage,
    });
  }),
  MAINTENANCE: craftExceptionHandler(function* ({ renderComponent }) {
    return renderComponent({
      loadComponent: () => import('./maintenance-page').then((m) => m.MaintenancePage),
    });
  }),
  HttpError: craftExceptionHandler(function* ({ globalError }) { return globalError(); }),
  UNSAVED_CHANGES: craftExceptionHandler(function* ({ stay }) { return stay(); }),
  OPTIONAL_PROFILE_UNAVAILABLE: craftExceptionHandler(function* ({ noop }) { return noop(); }),
}
```

The [start call](/guide/routing/setup) checks the component of the descriptor with
the services of the route. A missing one is named with its screen:
`Missing provider for the X service in the USER_DISABLED screen of path: "users/:userId"`.

### Handler using a craft service

```ts
{
  FORBIDDEN_ROLE: craftExceptionHandler(function* ({ redirectUrl }) {
    const config = yield* RedirectConfig();
    return redirectUrl(config.unauthorizedUrl);
  }),
}
```

Dependencies yielded by handlers participate in the route check, like dependencies yielded by
guards and held queries.

## Exhaustiveness

The union is only resolvable once the whole collection is inferred, so exhaustiveness is asserted
**after** `craftRoutes` rather than inline on each route:

```ts
export const { demoRoutes } = craftRoutes('demo', [
  /* … */
]);

// Compile error if any route's handleExceptions misses — or over-covers — a reachable code.
assertExhaustiveRouteExceptions(demoRoutes);
```

[Architecture tests](/guide/testing/architecture#assertroutediproofs) fail if a
`craftRoutes(...)` collection has no `assertExhaustiveRouteExceptions`.

A missing code (e.g. the query behind `holdUntil` can raise `USER_DISABLED` but no handler) **and** an extra code (a
handler for a code nothing can produce) are both type errors, naming the offending route + codes.

No handler runs for a `redirectTo`: an exception that leaves it cancels the navigation and only
reaches the [global error](./global-error-component.md). The same assertion refuses it
(`redirectToRaises`), so answer it inside the redirect:

```ts
redirectTo: function* () {
  return yield* craftGen(function* () {
    const user = yield* Profile.user.settledValue();
    return user.isAdmin ? '/admin' : '/home';
  })().pipe(
    catchTag('NOT_FOUND', function* () {
      return '/login';
    }),
  );
},
```

## Pitfalls

**`HttpError` appears or disappears depending on the `craftUntilSettled` form.**
This is the most common surprise:

- `craftUntilSettled(CraftHttpClient.get(...))` **excludes** `HttpError` from the
  routable union and rethrows it. The outlet sends that navigation error to the
  global error component.
- `craftUntilSettled(queryRef)` routes every exception the query exposes. When
  its loader returns a `CraftHttpClient` request, that **includes** `HttpError`,
  so the route must declare an explicit handler such as
  `HttpError: craftExceptionHandler(function* ({ globalError }) { return globalError(); })`.

Declared business exceptions remain routable in both forms.

**A handler cannot suspend.** It may `yield*` services, but not
`craftUntilSettled` / `craftUntilDefined`.

**A handler takes no type argument.** The exception is inferred from the code
the handler is declared under. With one (`craftExceptionHandler<E>(…)`),
TypeScript cannot infer what the handler returns, so the application refuses to
start and names the handler to correct.

**A `redirectTo` waits only where it says `yield*`.** It runs once per
navigation: nothing it reads makes it run again. In a generator,
`yield* source.settledValue()`, `craftUntilSettled` and `craftGen` wait on their
line:

```ts
redirectTo: function* () {
  yield* Api.consume.mutate(token);
  const answer = yield* Api.consume.settledValue();
  return answer.to;
},
```

An ordinary or `async` function cannot wait for a source: when it reads one with
no value yet, the page stays and the error handler of the router names the route
and the source.

"Once per navigation" does not mean once per visit. Another navigation made while
it waits, to the same address included, runs it again. A server render and then
the hydration of its page run it once each. Do not spend a single-use token in a
`redirectTo` unless the server can answer twice.

The address it answers is followed as it is: nothing is decoded nor encoded
again, only the `:name` segments of the params of the route are filled. A
function that answers the address it was asked for is reported as a loop to the
error handler of the router; answer `''` to stay. Functions whose answers send
to one another are stopped after 20 redirections and reported too. The count
starts again at a page, at `''` and after an error. Only answers are counted:
answer the address rather than call `navigateByUrl` in the function, or a loop
is not stopped.

It is followed after the navigation that reached it, so `router.url` still shows
the previous address right after `navigateByUrl` is called; await
[its answer](/guide/routing/navigation-behaviour#what-navigate-and-navigatebyurl-answer)
to read where it led. What it throws reaches the error handler of the router.
`router.preload` does not run it.

**Over-covering is an error too.** A handler for a code nothing can produce fails
the exhaustiveness assert, same as a missing one.

::: details The `phase` field
`phase` distinguishes the initial activation (`'enter'`) from a reactive
re-evaluation (`'active'`) of a live `canActivate` guard (see [live
guards](/guide/routing/guards#reactive-guards)). Use it to soften a reaction
mid-session — a different redirect reason on session expiry, say — or ignore the
reactive phase entirely with `noop()`.
:::

## See Also

- [Exceptions as values](/guide/concepts/exceptions) — the concept
- [Route guards](/guide/routing/guards) — where exceptions are raised
- [Global error component](/guide/routing/global-error-component)
- [Architecture rules](/guide/testing/architecture) — `assertRouteDiProofs` keeps the exhaustiveness assert in place
