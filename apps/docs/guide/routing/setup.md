---
description: "Set up routes so that a missing provider, a misspelled input or a route that points at nothing fails the type check."
---

# Routing setup

Four steps turn route definitions into routes the compiler checks: a
missing provider, a misspelled input or a route pointing at nothing becomes a
build error instead of a blank screen. Architecture tests then keep those
proofs from quietly disappearing.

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

## 1. Add a DI check to every routed component

DI is checked next to the route it covers. Every routed component must pair its
`RouteCheckedDI` check with `CanRun`; checks do not cross a `loadChildren`
boundary. One `ValidateCascadeRoutesFile` alias can prove every route of a file
at once, with the providers, path params and data each route declares: see
[One proof per route file](/guide/routing/scaling#one-proof-per-route-file).

<<< @/tests/snippets/guide/routing/setup/approutes.spec.ts#approutes

`RouteCheckedDI` compares the dependency contract derived from the Craft component with:

- the dependencies declared by the routed component
- the providers available from the app, parent mount, route and component

If a route depends on a service that is not provided, or if a routed component expects an input that
the route does not supply, `_CanRunApp` turns that mismatch into a TypeScript error in the routes file.

The message names the correction when `withProviders` is one. It gives none for a service whose
provider takes an argument (a `$provided` input, an `abstract` service, a value the route creates),
for a `manuallyProvidedAtRoot` or `appStart` service, or for a name that is not an identifier. The
helper named is the one `craftService` returns: if you renamed it while destructuring, use your name.

Typical errors look like:

- `Missing provider for the Counter service in path: "some-path". Fix: withProviders(() => [provideCounter()])`
- `Input "userId" is not provided in path: "some-path"`

## 2. Define routes with `craftRoute` and collect them with `craftRoutes`

Collect routes with `craftRoutes(...)`. For Craft components, spread
`loadCraftComponent(...)` into the route: the helper carries the component's dependency contract
into the route type, so the route declares no dependency of its own.

::: warning Breaking rename
The former `route(...)` helper has been renamed to `craftRoute(...)`. There is no compatibility alias:
update both the import and every call site.
:::

<<< @/tests/snippets/learn/09-routing/app-routes.ts#app-routes

`loadCraftComponent(...)` wires the lazy component and its dependency contract together. The
per-route `RouteCheckedDI` / `CanRun` proof remains in the route file; see the tested example in
[Learn step 9](/learn/09-routing#the-check-that-pays-for-all-of-this).

### Prefer the route CLI for day-to-day authoring

The CLI is the primary writing façade while the generated result remains ordinary editable TypeScript:

```bash
npx craft route add
npx craft route add /users/:userId --component src/app/users/user-detail.ts#UserDetailComponent
```

By default it detects the project and `craftRoutes` collections, creates one lazy routes file
per feature, adds the lazy loader, `.withParent`, the parent mount assertion and the same-file DI
check, then runs Oxlint and TypeScript diagnostics. Use `--dry-run` to inspect the plan,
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

Then wire the crafted routes into your application config:

```ts
import {
  craftAppConfig,
  provideCraftRouter,
  withProviders,
} from '@craft-ts/core';
import { appRoutes } from './app.routes';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [provideCraftRouter(appRoutes.toRoutes())]),
);
```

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

`RouteCheckedDI` checks one component at a time, so its cost does not grow with
the number of sibling routes. Split routes with `loadChildren` when code
splitting or ownership boundaries make that useful — each child still needs
its own per-route checks. See **[Scaling routes](/guide/routing/scaling)**.

## 3. Install the Oxlint rules

Several checks in this guide enforce the same-file DI proof, the exhaustiveness
assert and the architecture itself.

Installing the plugin and the rule list is its own page:
**[Oxlint rules](/guide/routing/oxlint-rules)**.

## 4. Make the DI contract enforceable

The proofs in this guide are unused type aliases unless they stay in the file:
comment out a `CanRun` and the project still compiles. That is the one fragile
step in an otherwise compile-time guarantee.

Architecture tests close it. `assertRouteDiProofs` walks the static graph and
fails unless every routed component — including lazy `loadChildren`
collections — every pending or error screen, and every `craftAppConfig` error
surface is hooked to an armed mapper. TypeScript still judges whether a
dependency is provided; the architecture suite judges whether that judgement
was invoked.

Copy the demo layout (`apps/demo/architecture/`) and add:

```typescript
it('requires a DI proof on every routed component and app-config error screen', () => {
  assertRouteDiProofs(graph.graph);
});
```

Full setup — analysis tsconfig, catalog, Nx target — is on
[Architecture rules](/guide/testing/architecture).

## See Also

- [CLI automation](/guide/routing/automation) — let the CLI write routes for you
- [Architecture rules](/guide/testing/architecture) — `assertRouteDiProofs` keeps the proofs armed
- [Route guards](/guide/routing/guards) — the next thing you'll add
- [Head per route](/guide/routing/head) — title, description, canonical and JSON-LD
- [Scaling routes](/guide/routing/scaling) — when one routes file gets too big
