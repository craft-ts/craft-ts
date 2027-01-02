# Route guards

A guard is a bare `function*` on `canActivate` / `canMatch`. It yields what it
needs, and returns either a value or a `craftException` describing why the route
must not render.

**Use one when** access to a route depends on state: authentication, a role, a
feature flag, an onboarding step.
**Not when** the answer is a redirect with no condition — that is a static
route.

Guards here are **reusable and parameterised**, they **compose** inside a single
`canActivate` / `canMatch`, and their failure cases are resolved
**exhaustively** — an unhandled case is a **type error**.

> **A guard is just a generator function.** `canActivate` / `canMatch` take a bare
> `function* () { … }` directly — there is no `craftCanActivate` / `craftCanMatch` wrapper and no
> inline `resolvers` argument. Every reachable `craftException` is resolved by a single, exhaustive
> **[`handleExceptions`](/guide/concepts/exceptions)** map on the route, applied **after the URL commits**
> by the non-blocking [`CraftRouterOutlet`](/guide/routing/pending-ui).

## The problem

A `craftRoutes` `canActivate` accepts a single function (or generator function). To apply several
authorization rules — role, account state, feature flag… — you have to inline everything into one
generator and hand-roll each rejection by returning a `createUrlTree(...)`:

The examples of this page share a `Session` service, which holds who is signed in:

<<< @/tests/snippets/guide/routing/guards/session.ts#session

and these imports, with `page(...)` standing in for your own pages:

<<< @/tests/snippets/guide/routing/guards/guards.spec.ts#setup

A guard reads the value with `yield*`:

<<< @/tests/snippets/guide/routing/guards/guards.spec.ts#inline

::: danger Always read with `yield*`
`Session.user()` on its own is a generator, and a generator is always truthy:
`const { user } = yield* Session(); if (!user()) …` never refuses anybody, and a
visitor who is not signed in gets the page.
:::

The rules are not reusable, the redirect logic is tangled with the checks, and nothing forces you to
handle every rejection.

## What lets a visitor in {#what-lets-in}

Craft lists the answers that let a visitor in. Any other answer keeps the page
closed.

| Step          | Lets in                     |
| ------------- | --------------------------- |
| `canMatch`    | `true`                      |
| `canActivate` | `true`, or an object (data) |
| `holdUntil`   | its queries have a value    |

The other answers of a guard:

| Answer                                                         | Effect                                                          |
| -------------------------------------------------------------- | --------------------------------------------------------------- |
| a `craftException`                                             | its handler in `handleExceptions` decides                       |
| `false`                                                        | goes back to the address left, or shows nothing without one     |
| the result of `createUrlTree(...)`                             | redirects there                                                 |
| `undefined`, `null`, a string, a number, a function, a promise | shows the global error component, with an error naming the step |

A guard that forgets a `return` on one branch therefore closes the page instead
of opening it.

## The solution: `craftGen` + a composing generator guard

Split the two concerns:

- **`craftGen`** authors a reusable, parameterised guard. It either returns a success value or a
  typed [`craftException`](#exceptions).
- The route's **`canActivate` generator** composes guards with `yield*`; the route's exhaustive
  [`handleExceptions`](/guide/concepts/exceptions) map must cover **exactly** the reachable exception codes.

For a focused overview of `craftGen` itself and why it is useful, see
[`craftGen`](/guide/concepts/generators).

<<< @/tests/snippets/guide/routing/guards/guards.spec.ts#reusable

The route composes them, and names the query it waits for:

<<< @/tests/snippets/guide/routing/guards/guards.spec.ts#compose

`craftGen` takes the `function*` itself, with the parameters of the guard:
`craftGen(function* (...roles) { … })`. Do not wrap it in a second function.

After the collection is defined, `assertExhaustiveRouteExceptions(adminRoutes)`
asserts that every route handles exactly its codes.

## Hold a route until a query is settled: `holdUntil`

A route that needs data before it shows does not write a generator that **waits** for it. It
**names the query** it waits for, and the outlet mounts the target only once that query has a value.

Before — three layers for one intention: await, judge, then a second way to read the value:

```ts
const loadReport = craftGen(function* () {
  const ref = (yield* SlowReport()).slowReport;
  const report = yield* craftUntilSettled(ref); // 1. wait
  return report.totalUsers === 0 // 2. judge
    ? craftException({ _tag: 'REPORT_EMPTY' })
    : report;
});

craftRoute('', {
  ...loadCraftComponent(/* SlowPage */),
  resolve: craftResolve(loadReport),
});

// in the component — 3. a second, parallel path to the same data
const report = yield* injectSlowPageRootResolvedData();
```

After — one declaration, and the component reads the live query itself:

```ts
craftRoute(
  '',
  {
    ...loadCraftComponent(/* SlowPage */),
    holdUntil: function* () {
      return (yield* SlowReport()).slowReport;
    },
  },
  {
    // REPORT_EMPTY is a property of the report: the compiler asks what the navigation does.
    REPORT_EMPTY: craftExceptionHandler(function* ({ renderComponent }) {
      return renderComponent({ loadComponent: () => import('./empty-report') });
    }),
  },
);

// in the component — the query itself, already settled when it mounts
const report = yield* slowReport.settledValue();
```

What this changes:

- **`holdUntil` accepts a query, or a list of queries — nothing else.** Returning a program, a
  `craftGen` or a value is a type error: one kind of object per field. Several queries are awaited
  in order, and the exceptions of all of them join the route's union.
- **The business decision moves into the query's loader.** "An empty report is an error" is a
  property of the report, so every consumer sees it — not a fallback value injected in the
  navigation. There is no fallback: the exception reaches `handleExceptions`, where the compiler
  forces you to say what the navigation does with it.
- **No data helper is generated.** The route used to publish its result in a generated
  `injectXxxResolvedData()`; now the component reads the query it already has.
- **`holdUntil` runs once**, when the route is entered. It is not re-run while the route stays
  active, exactly like the old `resolve`, unless [the address changes](#when-the-address-changes).

### Migration note — no backward compatibility

`resolve`, `craftResolve` and the generated `injectXxxResolvedData()` helpers are **removed**: a
route that still writes `resolve` no longer compiles. Migrate each one:

| Before                                                                           | After                                                                   |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `resolve: craftResolve(function* () { … yield* craftUntilSettled(ref) … })`      | `holdUntil: function* () { return (yield* Service()).ref; }`            |
| a check on the value inside the resolver (`if (empty) return craftException(…)`) | the same check in the **loader** of the query                           |
| `catchTag('X', …)` giving a fallback value to the resolver                       | remove it, and handle `X` in `handleExceptions`                         |
| `yield* injectXxxResolvedData()` in the component                                | `yield* ref.settledValue()` on the query                                |
| a resolver that computes something that is not a query                           | move it into a query (or a `craftComputed`) of a service the page reads |

### `noop()` and a held query

A `noop()` handler mounts the target **although the query is in exception**. The guarantee « the
query is already settled when the page mounts » is then gone, and the page's
`yield* query.settledValue()` throws `CraftGenShortCircuit`. The types cannot refuse a `noop()`
there. For a held query, prefer `redirectTo`, `renderComponent`, `stay()` or `globalError()`; use
`noop()` only if the page reads the query without `settledValue()`.

## Guards on several routes {#guards-on-several-routes}

Every step declared on a route of the address runs, from the root to the leaf,
before the page appears. It does not matter which of these routes has a
`component`, `children`, `loadChildren` or only `data`:

```ts
craftRoute(
  'admin',
  {
    canActivate: function* () {
      yield* roleGuard('admin'); // 1. protects every page below
      return true;
    },
    loadChildren: () => import('./admin-routes').then((m) => m.adminRoutes),
  },
  {
    /* handlers of the group */
  },
);

// admin-routes.ts
craftRoute(
  'users/:userId',
  {
    component: UserPage,
    canActivate: function* () {
      yield* permissionGuard('users'); // 2. runs once the group let in
      return true;
    },
  },
  {
    /* handlers of the page */
  },
);
```

- `canMatch` then `canActivate` of a route run before those of the route below. The first refusal
  stops the rest.
- `holdUntil` starts once the guards of its route have let in. The steps of the routes below do not
  wait for its query, but the page does.
- Each route answers its own exceptions, with its own handlers and its own providers.
- A route without `component` has no place of its own: `renderComponent` and `globalError` draw in
  the outlet that would have shown the page, instead of the page.
- A route with `redirectTo` cannot have `canMatch`, `canActivate` or `holdUntil`: Craft throws when
  the routes are created. Guard the route it leads to.
- A route written without `craftRoute(...)` cannot have them either: the router throws when it
  receives it.
- A [preload](#preloading) runs these steps ahead. When a group gives guarded data and the page
  below has steps of its own, they wait for the navigation.

## A preload never lets a visitor in {#preloading}

`router.preload(url)`, and a link with `preload: 'intent'` or `'render'`, prepare a route: they
load the code of the page, create the injector and the services of the route, and run its steps so
that the queries they read are loaded.

Their answers are thrown away. At the navigation, `canMatch`, `canActivate` and `holdUntil` run
again, so a visitor who signed out after hovering a link does not see the page, and one who signed
in meanwhile does.

- A guard runs at the preload **and** at the navigation: keep it free of side effects. The same is
  true of an exception handler, which also runs at the preload when its step refuses.
- A query already loaded answers at once, so `holdUntil` costs nothing more. A `holdUntil` that
  calls the network itself, without a query, calls it twice.
- A preload does not reload what it loaded. A query that says who is signed in must reload when
  that changes (put it in its `params`), or the guard reads the old answer, with or without a
  preload.

The same rule holds during a navigation. A page with `holdUntil` starts the steps of the route
below before it appears. Their answers are for an outlet the page mounts as it first renders. An
outlet it mounts later, behind a button or inside content loaded afterwards, runs every step again.

## When the address changes {#when-the-address-changes}

An answer is about one address. When the address changes, the steps of a route run again if:

- a **path param** of this route, or of a route above it, has changed;
- or a step has **read** something that has changed: `route.params`, `route.queryParams`, or
  `state.url`.

```ts
canActivate: function* (route: {
  params: Record<string, string>;
  queryParams: Record<string, unknown>;
}) {
  yield* shopAccess(route.params['shopId'], route.queryParams['preview']);
  return true;
},
```

Here `?preview=1` checks the access again, and `?page=2` does not.

- While the check runs, the page left stays in place with its own params and guarded data. The new
  page is then created with its own. Its [live guards](#reactive-guards) still watch it.
- An answer about an address that has been left is ignored. A nested page refused while the page
  around it is being left is taken off the screen, and nothing redirects.
- A page being left shows nothing new in its nested outlets: not a page whose guard accepts late,
  not a pending component, not an error screen. The error is still reported. If the visitor comes
  back to that page, its nested routes are checked again.
- A navigation given up for an address that leads nowhere (a `redirectTo` function with no
  destination (an address outside the application is not that case: see below), a failed `loadChildren` without an error component) leaves the page on screen. That
  page then shows what its nested outlets answered in the meantime. If a live guard has taken it
  off the screen, before or after the navigation was given up, the router goes back to it,
  replacing the address, as for a refused departure: its guards judge it again and their
  `handleExceptions` answers. With `false`, `stay()` or an error and no other page to go back to,
  the outlet stays empty. An error component for the failed load stays, with no return. A nested
  page refused this way follows its redirection or its error component, as a first-level one does.
  The guard judges it again on the way back: its exception handler runs a second time, and a guard
  that throws is reported twice.
- A page left before it appeared never appears under the next address, also while that address is
  still loading its children (`loadChildren`) or computing its `redirectTo`, or when that loading
  fails. The screen keeps the page it showed; once the pending component or a blank screen has
  replaced it, the screen stays blank until the next route is known.
- A change of fragment (`#part`) never checks again. A route that only decodes its params with
  `pathParams` keeps its page.
- A guard that redirects to the address it refuses stops there, and shows nothing.
- A guard that throws a plain `Error` refuses its page: the outlet shows the
  error component if there is one, and stays empty otherwise. The error goes to
  `CraftErrorHandler`.
- A guard that throws once another navigation has replaced its own changes
  neither the screen nor the address. The error still goes to
  `CraftErrorHandler`. A `craftException` and a cancelled wait are not reported
  this way.
- A `redirectTo`, string or function, may name an absolute address of the
  application: its path, query and fragment are followed. A server needs
  `provideCraftPublicOrigin()` to tell it is one. With `withHashLocation()`,
  `https://app.example/#/path` names the route after `#`.
- A `redirectTo`, string or function, that names another host, or any address
  the application is not served from (`mailto:`, `https://…`, `//…`), is never followed: the
  outlet stays empty and `CraftErrorHandler` gets an error that names both
  addresses. A server render rejects. `preload()` reads a string the same way
  and reports nothing. Without `//`, a target such as `data:5` stays the path of
  a route declared under that name, never one of a parameter or `**`.
- Redirections that lead to one another, through guards or through a `redirectTo`
  function, stop after 20 in a row without reaching a page, whichever outlets
  redirect. The error goes to `CraftErrorHandler` with the last addresses, so a
  loop between two routes does not freeze the application. The count starts
  again once the router comes to rest, when a page other than those redirected
  from is shown, or when something else navigates. Once one address has
  redirected twice, a page shown on the way, such as a layout, no longer starts
  it again.
- A refusal with `false` or `stay()` goes back to a refused address once. If
  that ends in the same refusal again, the outlet goes to the last other page
  admitted, or stays empty when there is none. This holds for refusals that
  follow one another: once the router comes to rest, or the browser navigates, a
  refusal goes back to the page before again.

::: warning Read the query params from the arguments of the guard
Craft follows what a step reads from `route` and `state`. It does not follow a query param read
through `CraftRouter` or another service in `canMatch`, in `holdUntil`, in a guard that waits, or
with `reactiveGuards: false`.
:::

## Reactive guards

While a route is active, its `canActivate` invariant stays **under observation** (live guards, on by
default). If a signal the guard reads changes — e.g. the user logs out and `Auth` becomes `null` —
the guard re-evaluates synchronously and applies [`handleExceptions`](/guide/concepts/exceptions) with
`phase: 'active'`, so the target is never left rendered in an incoherent state. The reactive phase
never re-runs `holdUntil` (no new pending). Opt out per route with `reactiveGuards: false`.

A refused page leaves the screen at once: it does not wait for what answers its refusal, and the
outlet is empty until the page its redirection leads to, its pending component or the error screen is
shown.

Until something is shown in its place (the pending component or the blank screen once `stayMs` is
over counts), the guards may allow the page again, whatever answered the refusal: `false`, `stay()`,
a redirection or an error screen. The router then asks for it once more, when neither a navigation
nor the error screen loaded on demand is on the way: where the visitor is going comes first. Refused
again, or dropped on the way by another navigation, it is not due any more, and the outlet can stay
empty. A navigation that
[`block()`](/guide/routing/navigation-behaviour) holds stays held: the page comes back under the open
confirmation. One exception: a redirection that reaches no address while the page is still refused is
its last answer.

A page allowed again and refused once more while a navigation is still on the way is treated as a
page left: if that navigation leads nowhere, the router goes to the previous page.

A page being left stays watched until the next one replaces it. If its guard now refuses, the page is
taken off the screen at once. The outlet that is leaving it does not run `handleExceptions`: nothing
redirects, no component is rendered, and the navigation going on keeps its address and its wait. A
guard of a nested outlet inside that page does run its handler, and what it answers is dropped. A
leave where nothing the guard reads changes runs no guard again.

[The same answers](#what-lets-in) let the visitor stay. `false`, the result of `createUrlTree(...)`
and an error close the page too.

A live guard that meets [`settledValue()`](#settled-value) without a value keeps the page, waits,
then goes on from that line, whether or not it read that source on entry. It then follows what it
read and judges again at the next change. A change to something read before the wait gives the run up
and starts a new one, even when it comes together with the answer, so a late answer does not decide.

A query the guard creates lives as long as its run. When it changes, for example with its params, the
guard runs again, creates the query anew and sends the request once more. The previous one is
released. Prefer a query of a service: it is shared by every run and loads once per change.

A live guard goes on past `craftUntilSettled` or `craftUntilDefined` only when what it waits for is
**shared**, such as a query of a service, and is the same one it waited for on entry. It follows the
query and everything read after it. While the query loads again, the page stays; it closes only if
the new answer says so.

With these two, what the guard creates itself, a query or an HTTP call, is new at each run. The
guard stops there and keeps the page: that part is checked on entry only. So read a query of a
service when access can be lost. A shared wait placed before it lets the guard reach it again on
each change, which sends its request again.

## How composition works

`craftGen(factory)` returns a factory you invoke and delegate to with `yield*`:

- The guard's **dependency yields** (`Session`, `CraftRouter`, …) flow up to the
  route exactly as in a plain generator guard, so [route DI tracking](/guide/routing/setup)
  still sees them.
- As soon as a composed guard produces a `craftException`, the enclosing generator
  **short-circuits**: `yield* roleGuard(...)` interrupts the whole `function*`, and the exception is
  propagated to the route's guard boundary — no `if`/`return` plumbing in the composing guard.
- The set of exceptions each guard can produce is tracked **at the type level**, so the route's
  `handleExceptions` map knows precisely which codes it must handle.

Order matters: guards run top-to-bottom and the first exception wins (fail-fast).

## The handler context

Each route exception handler receives the typed exception and payload, the navigation phase, the
typed `Router` helpers, and the six outcome constructors. See
[Centralised Exception Handling](/guide/routing/exception-handling#handler-context) for the exhaustive list
and examples.

Use `redirectTo(...)` for typed internal routes:

```ts
{
  RATE_LIMITED: craftExceptionHandler(function* ({ payload, redirectTo }) {
    return yield* redirectTo({
      to: 'cooldown',
      queryParams: { retryAfter: String(payload.retryAfter) },
    });
  }),
}
```

A handler returns a `CraftExceptionOutcome` via `redirectTo`, `redirectUrl`, `renderComponent`,
`globalError`, `stay`, or `noop`. The `payload` is taken from `craftException({ _tag }, payload)`'s second argument
and typed per code.

## Handlers can yield services

A handler may be a **generator** that `yield*`s craft services before building the redirect — for
example to read the login URL from a config service. Those yields are tracked exactly like the
guards' own dependencies, so a service used only at redirect-time still flows into the route's
[route DI](/guide/routing/setup) (yield an unprovided service and it surfaces as a
missing-provider error on the route):

```ts
craftRoute(
  'admin',
  {
    canActivate: function* () {
      yield* roleGuard('admin');
      return true;
    },
  },
  {
    // Generator handler — `RedirectConfig` becomes a tracked route dependency.
    FORBIDDEN_ROLE: craftExceptionHandler(function* ({ redirectUrl }) {
      const { unauthorizedUrl } = yield* RedirectConfig();
      return redirectUrl(unauthorizedUrl);
    }),
  },
);
```

Every handler uses the generator wrapper, including handlers that do not yield a service.

## Exhaustiveness

The handler map is typed over the reachable codes, so **every** reachable code must be handled — a
missing one is a type error:

```ts
craftRoute(
  'admin',
  { canActivate: guard },
  {
    FORBIDDEN_ROLE: craftExceptionHandler(function* ({ redirectTo }) {
      return yield* redirectTo({ to: 'unauthorized' });
    }),
    // Type error: Property 'HAS_PIZZERIA' is missing.
  },
);
```

Add a guard that can raise a new code, and every route using it stops compiling until its handler is
added. A typo'd code is caught the same way because the correctly-spelled key is then missing.

## Guarded data still flows through

When a `canActivate` guard returns an **object**, it becomes the route's
[guarded data](/guide/routing/route-providers). A `craftException` or the result of
`createUrlTree(...)` is never treated as data, and a string or a number is
[not an answer](#what-lets-in): put it in an object.

<<< @/tests/snippets/guide/routing/guards/guards.spec.ts#guarded-data

## `canMatch`

`canMatch` is the sibling of `canActivate` — same composition and exhaustive resolution through
`handleExceptions`. Unlike `canActivate`, a `canMatch` guard produces no guarded data.

<<< @/tests/snippets/guide/routing/guards/flags.ts#flags

<<< @/tests/snippets/guide/routing/guards/guards.spec.ts#can-match

## Leaving a page: there is no `canDeactivate` {#no-can-deactivate}

A route guard decides who comes in. Nothing on a route decides who may leave:
`canDeactivate` does not exist, and `craftRoute` refuses it at compile time.

To hold a page back, block the navigation from inside it with
[`router.block({ when })`](/guide/routing/navigation-behaviour#block-a-navigation-router-block).
It reads the state of the page, and also covers closing the tab.

## Async guards {#async-guards}

The guards above are **synchronous** — every `craftGen` resolves in one pass. To decide based on data
that has to be _fetched first_, read it with `yield* query.settledValue()`, or suspend the composing guard
with `craftUntilSettled` (or `craftUntilDefined`). The guard stays a normal generator: `yield* a(); const x = yield* craftUntilSettled(...); yield* b()`
composes across the await, and the awaited operation's `craftException`s flow into the same
exhaustive `handleExceptions` map — the compiler still forces you to handle every reachable code.

### `settledValue()` — read a value that may not be there yet {#settled-value}

In `canMatch`, `canActivate` and `holdUntil`, `yield* source.settledValue()` waits until the source
has a value, then the guard goes on from that line: the answer does not run it again from the start.
The same holds for a `craftComputed` that reads one or several sources.

<<< @/tests/snippets/guide/routing/guards/async-guards.spec.ts#settled

- A failure of the source is raised at that line, as with `craftUntilSettled`: a `try` or a
  `catchTag` around it takes it. An exception nothing takes goes to `handleExceptions`.
- Only a read made with `yield*` waits. A service that reads `settledValue()` while it is being created
  is not created again, and exception handlers cannot wait. A `redirectTo` generator
  [waits the same way](./exception-handling.md#pitfalls).
- A server render starts the queries the guard waits for, one after the other when a
  `craftComputed` reads several.

Use `craftUntilSettled` instead:

- for an HTTP call that needs no query;
- when the guard must judge the **next** answer. While a query loads again and keeps its previous value,
  `settledValue()` gives that value at once; `craftUntilSettled` waits for the new one.

### A query nothing is loading {#idle-wait}

An `idle` query does not load: its `params` or its `identifier` returned `undefined`, or its method
was never called. A guard, a `holdUntil`, a `redirectTo` or a `loadChildren` that waits for it keeps
waiting, since what it needs may come later, such as a session restored at startup. The page starts
as soon as the query loads.

- After 5 seconds, in development, one `console.warn` names the query and the route. It says nothing
  of a query that is loading, however long, nor of a wait no route asked for, such as a loader
  waiting for a mutation.
- A server render fails at its timeout, and the message names the query.

If the query may never load, do not wait: read `value()` and answer for the missing value, for
instance with a redirection.

### `craftUntilSettled` — await a resource or an HTTP call

`craftUntilSettled` takes either a craft **resource** (`query` / `mutation` / `asyncProcess`) or a
`CraftHttpClient.*` **call** and suspends until it settles, then returns its success value.

<<< @/tests/snippets/guide/routing/guards/async-guards.spec.ts#imports

<<< @/tests/snippets/guide/routing/guards/async-guards.spec.ts#http

The **resource** form is identical: pass the query itself, the one `yield* query(...)` gives (it is
reactive; prefer the HTTP form for one-shots):

<<< @/tests/snippets/guide/routing/guards/async-guards.spec.ts#resource

**Settle semantics & exception routing:**

- A resource settles when its `status` reaches `'resolved'`, `'local'` (a value set by hand or
  restored from storage), `'exception'` or `'error'`. A loader `craftException`
  **short-circuits** to `handleExceptions`; a thrown loader error is **rethrown**; otherwise the
  resolved value is returned.
- An HTTP call's declared business `exceptions` short-circuit to `handleExceptions`. The generic
  transport-level `HttpError` (`scope: 'HttpClient'`) is **rethrown** — a network failure is not a
  resolvable business case. (An opt-in `HttpError` handler may come later.)
- The awaited HTTP endpoint is tracked as a route dependency automatically, exactly like one used in
  a component or loader.

### `craftUntilDefined` — await a readiness signal

`craftUntilDefined(value)` suspends until the value is no longer `undefined`, then returns it,
non-nullable. It takes a signal, such as a `craftSignal`, or the reader of a `state` or a
`craftComputed`. There is no exception channel — use it to wait on a plain readiness value.

<<< @/tests/snippets/guide/routing/guards/async-guards.spec.ts#defined

### Notes

- A guard that never has to wait still resolves **synchronously**
  (no forced microtask) — existing synchronous guards are unchanged.
- This works for both `canActivate` and `canMatch`; the outlet drives the guard to settlement after
  the URL commits.

## Exceptions {#exceptions}

Guards fail with `craftException({ _tag }, payload?)` — the same typed-exception primitive used by
`query` / `mutation`:

```ts
craftException({ _tag: 'FORBIDDEN_ROLE' });
craftException({ _tag: 'RATE_LIMITED' }, { retryAfter: 30 }); // payload reaches the handler
```

The `_tag` drives both the exhaustiveness check and the handler lookup; the optional payload is
typed and forwarded to the handler.

## When to reach for it

`craftGen` + a `canActivate` / `canMatch` generator fit **sequential, fail-fast gates resolved at a
single boundary**: authorization, account-state checks, feature flags, action preconditions.

It is **not** the right tool when you want to **collect and surface multiple failures**
reactively — that is what `query` / `mutation` `hasException` and the form-submit exception model are
for. Guards stop at the first failure and hand off to a handler.

## See Also

- [Route Providers](/guide/routing/route-providers) — consume guarded data in route providers
- [Setup](/guide/routing/setup) — how routes are checked
- [craftService](/guide/app/craft-service) — services yielded inside guards
