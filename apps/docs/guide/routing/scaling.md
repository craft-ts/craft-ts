# Scaling routes

The [start call](/guide/routing/setup) checks every route, screen and root
component, including the lazy child collections. You write no check per route,
and a route file needs nothing to grow.

::: tip Keep route ownership clear
Use `loadChildren` when a feature deserves its own lazy boundary or team
ownership.
:::

The error names the broken route:

```
Missing provider for the craftServiceUserDetailView service in path: "craft-service/user-detail". Fix: withProviders(() => [provideCraftServiceUserDetailView()])
Input "userId" is not provided in path: "users"
```

TypeScript can give up on a branch of a check without reporting it: an
instantiation past five million steps, or a union too large to compare, is
skipped silently. `npm run type-limits` checks the demo with a trace and fails
when the check hits one of these limits (it takes a few minutes).

## What discharges a requirement

A route or a component cannot mount when a service it asks for is not provided
by an ancestor. The check discharges a requirement in exactly two ways:

| Requirement                                                 | Discharged by                                                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| A Craft service (`craftService`, `abstract<T>()`)           | Its **name**: a `provide{Name}()` in the app config, an ancestor route or the component itself. Nothing else. |
| An Effect requirement (a layer's service, keyed by its tag) | A provided **value** that carries **every member** of that service.                                           |

What does **not** discharge a requirement:

- a provided value with an open output: `{}`, `object`, `Record<string, …>`, a
  weak type whose keys all are optional, or the metadata of a service. A
  provider with no output (`function* () {}`) is fine: it discharges its own
  name, and nothing else;
- a provided value that only looks like the requirement (a supertype of it, or
  another service of the same shape);
- a service that carries no member at all on the Effect side: it is
  indistinguishable from a Craft service, so only its name can discharge it.
  The check fails closed.

So one provider with an open output in an application's `withProviders` cannot
turn the check off: a service nobody provides is still refused with
`Missing provider for the B service in path: "page". Fix: withProviders(() => [provideB()])`. The type budget keeps this
(`empty-provider-refuses` in `npm run type-budget`).

## When a check cannot be computed

The check never passes when it has nothing to check. Each case below
fails with a message naming the problem:

| Situation                                                                                                  | Message                                                                                        |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| The contract degraded to `any` (TypeScript gave up with TS2589), or a missing provider entry is `any`      | `The component dependency contract could not be computed; …`                                   |
| The value checked is not a component (`ComponentDepsOf<typeof import('./page')>` instead of its `default`) | `The dependency contract of a component rendered in … is unknown: …`                           |
| A component in the tree was typed by hand (`CraftComponent<Props>`)                                        | `The dependency contract of a component rendered in … is unknown: …`                           |
| The value checked is a bare object (`{}`)                                                                  | `The value checked is not a component dependency contract …`                                   |
| The provided values widened to `any` or `unknown`                                                          | `Provided values widened to any or unknown; …`                                                 |
| The provider or input names widened to `string`                                                            | `Available provider names widened to string; …` / `Available input names widened to string; …` |

A deep page does not need any of this. Each component computes its contract
once, so the cost of the check stays the same per nesting level. Seal the
components that cross a boundary (export, slot, `forNode` row) with
[`sealComponent`](/guide/components/composition-boundaries) to keep that true
where a parent compares children.

## Do not annotate the compiled route list

An annotation such as `const list: readonly CraftCompiledRoute[] =
routes.toRoutes()` used to keep the router config cheap to type. It is now
refused: the annotated type says nothing about the routes, so nothing could be
checked.

```text
The routes given to provideCraftRouter(...) are not visible to the type check. Fix: pass routes.toRoutes() directly, without annotating the list as CraftCompiledRoute[]
```

Pass the list directly:

```ts
import { App } from './app';
import { demoRoutes } from './app.routes';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    provideCraftRootComponent(App),
    provideCraftRouter(demoRoutes.toRoutes()),
  ]),
);
```

Reading the routes there costs little: on the demo application, less than 1% more
type instantiations than the hand-written proofs it replaces, measured on one
thread. A compiler that runs several threads can check the config in more than
one of them, which uses more memory: up to 30% more on the demo. If the check
becomes heavy, split the routes into files joined by `loadChildren`, as below.

## Scaling to hundreds of routes

Organise routes as a tree of feature files joined by `loadChildren` when that
improves lazy loading or ownership:

```
app.routes.ts
├── billing.routes.ts
├── admin.routes.ts
└── reporting.routes.ts
```

The parent registers a child collection with a lazy entry:

```ts
craftRoute('billing', {
  loadChildren: ({ withRetry }) =>
    withRetry(import('./billing.routes')).then((m) => m.billingRoutes),
}),
```

The child file only declares its routes. The start call follows `loadChildren`
and checks them with what the app and the parent routes provide.

A service provided by the **component** of a parent route is not seen by the
child routes: declare it on the parent route. The error screen of a child route
that the parent displays is not verified.

### Do not await a navigation in `loadChildren`

The page of a child route waits for these routes. A `loadChildren`, or a service
it reads, that awaits a navigation to one of them waits for itself: the outlet
stays empty, with no error and no message, until the visitor goes elsewhere.

```ts
// Freezes
loadChildren: async () => {
  await router.navigateByUrl('/billing/invoices');
  return billingRoutes.toRoutes();
},

// Call it, and do not wait for its answer
loadChildren: async () => {
  void router.navigateByUrl('/billing/invoices');
  return billingRoutes.toRoutes();
},
```

The [`craft-ts/no-awaited-navigation-in-load-children`](/guide/routing/oxlint-rules#route-checks)
rule, an error in the `recommended` preset, reports a `navigate()` or
`navigateByUrl()` of the router that `loadChildren` waits for: with `await` or
`craftAwait`, by returning the promise, or through a variable or a promise chain.
It reports any destination, because it does not resolve which routes the
navigation reaches. It has no autofix.

It reads one file at a time: a navigation awaited by a service that
`loadChildren` calls, in another file, is not seen. The router is recognised
when it comes from `CraftRouter`, or when its name ends in `router`.

### How many routes the start call can check

The cost of the check is the sum of the costs of the routes: twice as many
routes cost twice as much. TypeScript allows about five million instantiations
for one expression, and the start call is one expression. It checks every
collection it reaches, so the nested ones count too:

| Application                                                                   | Cost of the start call | Share of the limit |
| ----------------------------------------------------------------------------- | ---------------------- | ------------------ |
| 1,000 routes that need nothing                                                | 0.9 million            | 18 %               |
| 500 routes with services, parameters, guards, pending and error screens       | 1.6 million            | 32 %               |
| 1,436 such routes: 500 in the main collection, the others nested three levels | 4.2 million            | 84 %               |

These figures come from generated applications of forty services. Yours depends
on what its pages, guards and screens read. `npm run type-budget` keeps the
first two (`start-minimal-routes` and `start-realistic-routes`).

### `TS2589` on `bootstrapCraft`

```text
error TS2589: Type instantiation is excessively deep and possibly infinite.
```

On `bootstrapCraft`, `hydrateCraft`, `renderCraft` or `startCraft`, this error
means that TypeScript stopped before the end of the check. It is not about one
of your routes, and no message can name one: the compiler writes this error
itself. The start call is refused, never accepted by mistake.

Splitting the routes into files joined by `loadChildren` does not lower this
cost, because the start call follows them. What helps:

1. Update `@craft-ts/core`: up to 0.23.0 the cost grew with the square of the
   length of a collection, and the error came at about 400 short routes, or
   between 100 and 200 real ones.
2. Look for a tree of routes nested about a hundred levels deep, which stops
   TypeScript whatever the number of routes.
3. Beyond that, split the application into two, each one with its own start
   call.

## Pinning a lazy child to its mount path (`.withParent` + `assertChildRouteMounts`)

Splitting into `loadChildren` keeps route ownership clear, but nothing yet
guarantees a child is wired under the right parent route. A child whose
components rely on a specific mount — its `:photoId` param, a declared
view-transition payload, or an ancestor's providers — is only correct under
that path.

Pin a collection to its mount path with `.withParent<ParentRoutes<'path'>>()`,
then enforce it once in the parent with
`assertChildRouteMounts(parentRoutes)`:

```ts
// view-transitions.routes.ts — the child declares where it belongs
import { loadCraftComponent } from '@craft-ts/component';
import { craftRoutes, craftRoute, type ParentRoutes } from '@craft-ts/core';

export const { viewTransitionsRoutes } = craftRoutes('viewTransitions', [
  craftRoute(':photoId', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./photo-detail')).then((m) => m.PhotoDetailComponent),
    ),
  }),
]).withParent<ParentRoutes<'view-transitions'>>();
```

```ts
// app.routes.ts — the parent enforces placement
import { assertChildRouteMounts, craftRoutes } from '@craft-ts/core';

export const { demoRoutes } = craftRoutes('demo', [
  {
    path: 'view-transitions',
    loadChildren: ({ withRetry }) =>
      withRetry(import('./view-transitions.routes')).then(
        (m) => m.viewTransitionsRoutes,
      ),
  },
]);

assertChildRouteMounts(demoRoutes);
```

Mounting the pinned collection under another path fails in the parent file:

```
craftRoutes(...).withParent<ParentRoutes<'view-transitions'>>() must be
loadChildren-mounted under the route with path 'view-transitions', not 'admin'
```

Notes:

- A collection without `.withParent` is unpinned and can be mounted anywhere.
- `assertChildRouteMounts` reads only the parent's own routes; it does not
  re-validate the child.
- `.withParent<…>()` is type-only and creates no runtime coupling.
- `craft-ts/require-child-route-mount-check` adds the missing
  `assertChildRouteMounts(...)` call and import on `--fix`.

## A route level is a collection: no inline `children`

The unit CraftTS checks is the **collection**, not the route:
`require-child-route-mount-check` pins a child collection to its parent. A `craftRoute(...)` written inline in `children` is not a
collection: compiling it would open a level of routes that escapes both
invariants by construction. Worse, an inline child was never compiled at all,
so its `canActivate`, `holdUntil`, `pathParams`, `pendingComponent`,
`errorComponent`, `handleExceptions`, search middleware and `resolveAfterParent`
were dropped without a word.

So an inline child is refused, by the types and by the route compilation.

Before — compiles in an older version, and the child's `holdUntil` and guard
never run:

```ts
craftRoute('parent', {
  children: [craftRoute('child', { holdUntil, canActivate: isAdmin })],
});
```

After — a neighbouring `craftRoutes` owns the level:

```ts
const { childRoutes } = craftRoutes('child', [
  craftRoute('child', { holdUntil, canActivate: isAdmin }),
]);

craftRoute('parent', { children: childRoutes.toRoutes() });
```

The type error names the fix (`ERROR_inline_route_children_are_not_compiled`),
and building the routes throws
`Route "parent" declares the child route "child" inline…` for a route written
outside the typing.

What allowing it inline would cost: a level with no parent/child mount pin, and a second way to declare a nested route next to
`children: childRoutes.toRoutes()` and `loadChildren`.

## See Also

- [Setup](/guide/routing/setup)
- [Architecture rules](/guide/testing/architecture) — assertions on the static graph
- [Route providers](/guide/routing/route-providers)
- [Composition boundaries: `sealComponent`](/guide/components/composition-boundaries)
