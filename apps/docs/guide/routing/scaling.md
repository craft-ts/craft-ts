# Scaling routes

`RouteCheckedDI` validates one routed component at a time. Its cost does not
grow with the number of sibling routes, so a large route file keeps the same
DI safety as a small one.

::: tip Keep route ownership clear
Use `loadChildren` when a feature deserves its own lazy boundary or team
ownership. Every route file remains independently checked.
:::

## One proof per route file

`ValidateCascadeRoutesFile` checks every route of a collection in one alias.
Each route is compared with what its mount point provides (the names and values
you pass) and with what the route itself provides: its `.withProviders(...)`,
its path params and its data. Nothing has to be listed by hand:

```ts
import { type CanRun, type ValidateCascadeRoutesFile } from '@craft-ts/core';

export const { appRoutes } = craftRoutes('app', [ … ]);

type _CanRunAppRoutes = CanRun<
  ValidateCascadeRoutesFile<
    AppProvidedNames | 'CraftRouter' | 'CraftActivatedRoute',
    AppProvidedValues,
    typeof appRoutes
  >
>;
```

The error names the broken route:

```
Missing provider for the craftServiceUserDetailView service in path: "craft-service/user-detail". Fix: withProviders(() => [provideCraftServiceUserDetailView()])
Input "userId" is not provided in path: "users"
```

The demo proves its 41 routes with one such alias. The type budget
(`npm run type-budget`) checks a file of 200 sibling routes. Beyond about 300
routes in one collection, the proof exceeds TypeScript's instantiation limit:
split the collection with `loadChildren`, or prove each route separately.

TypeScript can also give up on a branch of a proof without reporting it: an
instantiation past five million steps, or a union too large to compare, is
skipped silently. `npm run type-limits` checks the demo with a trace and fails
when the check hits one of these limits (it takes a few minutes).

## Large route files

The per-route check does not recursively instantiate the complete route tuple.
Add one `RouteCheckedDI` / `CanRun` pair for each routed component:

```ts
import { type CanRun, type RouteCheckedDI } from '@craft-ts/core';

type _CheckItem0 = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./item-0'))['default']>,
  AppProvidedNames,
  AppProvidedValues,
  'Item0Component'
>;
type _CanRunItem0 = CanRun<_CheckItem0>;

type _CheckItem1 = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./item-1'))['default']>,
  AppProvidedNames,
  AppProvidedValues,
  'Item1Component'
>;
type _CanRunItem1 = CanRun<_CheckItem1>;
```

If a component starts depending on a service that is not provided, or expects
an input that the route does not supply, its `CanRun` alias becomes a
TypeScript error in the route file.

## What discharges a requirement

A route or a component cannot mount when a service it asks for is not provided
by an ancestor. The proof discharges a requirement in exactly two ways:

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
  The proof fails closed.

So one provider with an open output in an application's `withProviders` cannot
turn the proof off: a service nobody provides is still refused with
`Missing provider for the B service in path: "page". Fix: withProviders(() => [provideB()])`. The type budget keeps this
(`empty-provider-refuses` in `npm run type-budget`).

## When a proof cannot be computed

A DI proof never answers `true` when it has nothing to prove. Each case below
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
once, so the cost of the proof stays the same per nesting level. Seal the
components that cross a boundary (export, slot, `forNode` row) with
[`sealComponent`](/guide/components/composition-boundaries) to keep that true
where a parent compares children.

## Mount the compiled routes with an explicit type

The type of a `craftRoutes(...)` collection is the costliest type of an
application: it carries every routed component and its dependencies. The
TypeScript 7 compiler checks files on several threads, and each thread that
reads `typeof demoRoutes` infers the whole collection again.

The application config only needs the compiled list. Export it from the route
file with an explicit type, and mount that:

```ts
// app.routes.ts
export const { demoRoutes } = craftRoutes('demo', [ … ]);

export const demoRouteList: readonly CraftCompiledRoute[] =
  demoRoutes.toRoutes();
```

```ts
// app.config.ts
import { demoRouteList } from './app.routes';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [provideCraftRouter(demoRouteList)]),
);
```

The config file reads the annotation and stops there. In the demo, this removes
one complete inference of the route collection, about 5 million type
instantiations.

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

The child file declares its own routes and its own per-route checks. A parent
proof never covers a component inside a `loadChildren` collection.

::: tip Threading the parent DI context
The second and third `RouteCheckedDI` parameters are the names and values
provided at the route's mount point — app providers plus ancestor route
providers. When an ancestor adds providers, re-export that cumulative context
and pass it to the child route checks.
:::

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

The unit CraftTS checks is the **collection**, not the route.
`require-cascade-route-di-check` asks for one cascade DI check per
`craftRoutes`, and `require-child-route-mount-check` pins a child collection to
its parent. A `craftRoute(...)` written inline in `children` is not a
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

What allowing it inline would cost: a level with no cascade DI check, no
parent/child mount pin, and a second way to declare a nested route next to
`children: childRoutes.toRoutes()` and `loadChildren`.

## See Also

- [Setup](/guide/routing/setup)
- [Architecture rules](/guide/testing/architecture) — `assertRouteDiProofs` catches a routed component with no check
- [Route providers](/guide/routing/route-providers)
- [Composition boundaries: `sealComponent`](/guide/components/composition-boundaries)
