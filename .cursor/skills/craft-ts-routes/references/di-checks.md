# Route checks

The call that starts the app (`bootstrapCraft`, `hydrateCraft`, `renderCraft`, `startCraft`) checks
every route, pending screen, error screen and the root component, including lazy child collections.
Write no proof by hand.

```ts
const appConfig = craftAppConfig().pipe(
  withProviders(() => [provideCraftRootComponent(App), provideCraftRouter(appRoutes.toRoutes())]),
);

bootstrapCraft({ config: appConfig });
```

A gap is a type error on that call, and the message carries the fix:

```text
Missing provider for the cart service in path: "cart". Fix: withProviders(() => [provideCart()])
Input "id" is not provided in path: "detail"
Missing provider for the cart service in the pending component of path: "pending". Fix: withProviders(() => [provideCart()])
```

## Keep the check effective

- Pass `routes.toRoutes()` directly. A list annotated as `CraftCompiledRoute[]` is refused.
- For a conditional provider, choose the implementation (`flag ? provideFake() : provideReal()`),
  never `flag ? provideFake() : []`.
- Never silence it with `any`. `uncheckedAppConfig` (from `@craft-ts/component/testing`) is for tests
  only; `craft-ts/no-unchecked-app-config-outside-tests` refuses it elsewhere.

## What it does not see

- A service provided by the component of a parent route is not seen by the child routes: declare it
  on the parent route.
- The error screen of a child route displayed by its parent.
- A provider list built in a variable and spread into the config can lose a need: write it inside
  `withProviders`, or add `as const`.
- `renderToString`, which is not a start call.

## What discharges a requirement

- A Craft service is matched by its **name** only (`provide{Name}()` in the app config, an ancestor
  route or the component). A provided value never discharges it, whatever its type.
- An Effect requirement is discharged by a provided **value** that carries every member of the
  service. An open value (`{}`, `object`, `Record<string, …>`, a weak type, a service's metadata)
  discharges nothing.

## Existing projects

Hand-written `CanRun` proofs of routes keep compiling and can be deleted. Keep the `CanRun` checks of
child components (`ChildMountCheckedDI`).
