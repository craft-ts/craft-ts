---
description: "Set up routes so that a missing provider, a misspelled input or a route that points at nothing fails the type check."
---

# Routing setup

Define your routes, start the app, and the type check refuses a missing provider,
a misspelled input or a route that points at nothing. A build error replaces a
blank screen. You write no check by hand.

**Do this once per app**, then let [the CLI](/guide/routing/automation) write
new routes for you.

This guide assumes an app that consumes `@craft-ts/core`.

::: tip Prefer the guided version
[Learn step 9](/learn/09-routing) walks through the same setup on a single
route, with the reasoning attached.
:::

## Prerequisites

Install the runtime packages and the dev tooling in your app:

```bash
npm install @craft-ts/core @craft-ts/component
npm install -D @craft-ts/dev-tools
```

## 1. Start the app: the routes are checked there

Put the root component and the router in the config, then pass the config to the
start call:

<<< @/tests/snippets/guide/routing/setup/approutes.spec.ts#approutes

`bootstrapCraft`, `hydrateCraft`, `renderCraft` and `startCraft` check the config
they receive. Every route, pending screen, error screen and the root component
must find the services and inputs they need, including in lazy child routes.

When something is missing, the call does not compile. The message says what is
missing, where, and how to fix it:

```text
Missing provider for the cart service in path: "cart". Fix: withProviders(() => [provideCart()])
Input "id" is not provided in path: "detail"
Missing provider for the cart service in the pending component of path: "pending". Fix: withProviders(() => [provideCart()])
```

Add the provider to the app, to the route or to the component, or declare the
input on the route. The message gives no fix for a service whose provider takes an
argument, for a `manuallyProvidedAtRoot` or `appStart` service, or for a name
that is not an identifier. The helper named is the one `craftService` returns: if
you renamed it while destructuring, use your name.

The check reads types, so keep them:

- Pass `routes.toRoutes()` to `provideCraftRouter(...)` directly. A list
  annotated as `CraftCompiledRoute[]` is refused, because its type says nothing
  about its routes.
- When a provider depends on a condition, choose between two implementations.
  `flag ? provideFake() : provideReal()` is checked; `flag ? provideFake() : []`
  provides nothing in one case.

### What the check does not see

- A service provided by the **component of a parent route** is not seen by the
  child routes. Declare it on the parent route instead.
- The error screen of a child route that the **parent** displays is not verified.
- `renderToString` is not a start call: it verifies nothing.
- `as any` on the config, or on a value inside it, disables the check.

A test that starts an app which is incomplete on purpose wraps its config in
`uncheckedAppConfig`, from `@craft-ts/component/testing`. It is for tests only:
the `craft-ts/no-unchecked-app-config-outside-tests` rule refuses it elsewhere.

## 2. Define routes with `craftRoute` and collect them with `craftRoutes`

Collect routes with `craftRoutes(...)`. For Craft components, spread
`loadCraftComponent(...)` into the route: the helper carries the component's dependency contract
into the route type, so the route declares no dependency of its own.

::: warning Breaking rename
The former `route(...)` helper has been renamed to `craftRoute(...)`. There is no compatibility alias:
update both the import and every call site.
:::

<<< @/tests/snippets/learn/09-routing/app-routes.ts#app-routes

`loadCraftComponent(...)` wires the lazy component and its dependency contract together.
The start call reads that contract. See the tested example in
[Learn step 9](/learn/09-routing#the-check-that-pays-for-all-of-this).

### Prefer the route CLI for day-to-day authoring

The CLI is the primary writing façade while the generated result remains ordinary editable TypeScript:

```bash
npx craft route add
npx craft route add /users/:userId --component src/app/users/user-detail.ts#UserDetailComponent
```

By default it detects the project and `craftRoutes` collections, creates one lazy routes file
per feature, adds the lazy loader, `.withParent` and the parent mount assertion, then runs Oxlint and TypeScript diagnostics. Use `--dry-run` to inspect the plan,
`--yes` for non-interactive scripts and `--json` for machine-readable output. Route targets must
already be Craft components.

It adds only the new lines, in the quotes and indentation of the file. When the collection has a
catch-all route (`path: '**'`), the new route goes before it: a route written after the catch-all
is never reached.

Static redirects stay in the selected collection:

```bash
npx craft route add /old-users --redirect-to /users --parent src/app/app.routes.ts#appRoutes
```

Existing flat groups can be split explicitly:

```bash
npx craft route split \
  --parent src/app/app.routes.ts#appRoutes \
  --prefix users \
  --target src/app/users/users.routes.ts
```

The split command only moves statically analyzable routes. It reports local declarations or dynamic
paths without mutating files, so business logic is never guessed.

Then wire the crafted routes into your application config, as in
[step 1](#_1-start-the-app-the-routes-are-checked-there).

Notes:

- `appRoutes.toRoutes()` gives the router the real runtime routes.
- Route params are bound to component inputs by name; there is nothing to opt into.
- `provideCraftRouter(...)` also takes the craft loading features
  (`withErrorComponent`, `withRouteLoadError`, `withTransitionTimings`, …) in
  the same call, e.g.
  `provideCraftRouter(appRoutes.toRoutes(), withErrorComponent({ component: MyGlobalErrorScreen }))`.
- Render `CraftRouterOutlet()` from `@craft-ts/component` inside your Craft
  component tree: the URL commits immediately and the outlet drives the
  pending UI and centralised exception handling.
  (The features also work standalone via `provideCraftLoading(...)`.)
  `withRouteLoadError(...)` must stay in `provideCraftRouter(...)` because it also registers an
  a navigation error handler and an internal recovery route. See
  [Non-blocking navigation & pending UI](/guide/routing/pending-ui) and
  [Route Load Errors](/guide/routing/route-load-errors).
- For lazy routes, `loadChildren` should return the named route tree exported by the child collection, for example `childRoutes.childRoutes`. It can also be a generator, which reads services and waits for a query: see [Routes known only at run time](/resources/migration#routes-known-only-at-run-time).

### When a routes file gets big

Split routes with `loadChildren` when code splitting or ownership boundaries make
that useful, or when the type check gets heavy. The start call follows the child
collections. See **[Scaling routes](/guide/routing/scaling)**.

Do not `await` a navigation inside `loadChildren`: the outlet would stay empty.
[The code to write instead](/guide/routing/scaling#do-not-await-a-navigation-in-loadchildren).

## 3. Install the Oxlint rules

Several rules enforce the exhaustiveness assert, the parent mount assertion and
the architecture itself.

Installing the plugin and the rule list is its own page:
**[Oxlint rules](/guide/routing/oxlint-rules)**.

## 4. Keep exception handling complete

`assertExhaustiveRouteExceptions(appRoutes)` fails to compile when a reachable
exception code has no handler. It is a line you can delete by mistake, so the
architecture suite asserts that every route collection has it.

Copy the demo layout (`apps/demo/architecture/`) and add:

```typescript
it('requires exhaustive route exception handling', () => {
  assertRouteDiProofs(graph.graph);
});
```

Full setup — analysis tsconfig, catalog, Nx target — is on
[Architecture rules](/guide/testing/architecture).

## See Also

- [CLI automation](/guide/routing/automation) — let the CLI write routes for you
- [Architecture rules](/guide/testing/architecture) — `assertRouteDiProofs` keeps the exhaustiveness assert in place
- [Route guards](/guide/routing/guards) — the next thing you'll add
- [Head per route](/guide/routing/head) — title, description, canonical and JSON-LD
- [Scaling routes](/guide/routing/scaling) — when one routes file gets too big
