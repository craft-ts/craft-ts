# Global error component

One component, declared once, for every failure a route decided not to handle
locally.

**Use it when** several exception codes deserve the same screen, or as the
backstop for unexpected errors.
**Not when** a specific failure needs its own UI — `renderComponent(...)` in the
route's handler is more precise. See
[Route exception handling](/guide/routing/exception-handling).

When a route exception handler delegates to `globalError()`, the outlet renders one
application-wide error component and feeds it the exception. That component can read **all** of its
possible exceptions — typed and exhaustive — because the codes routed to it are mirrored in a global
registry maintained automatically by ESLint.

## Register the component

Pass `withErrorComponent(...)` directly to `provideCraftRouter(...)` (mixed with
your router features):

```ts
provideCraftRouter(
  appRoutes.toRoutes(),
  withComponentInputBinding(),
  withErrorComponent({
    component: MyGlobalErrorScreen,
  }),
),
```

The Craft component carries its own dependency contract. It also works standalone via
`provideCraftLoading(withErrorComponent({ component: MyGlobalErrorScreen }))`.

## Consume the exception

```ts
export const MyGlobalErrorScreen = craftComponent(
  'MyGlobalErrorScreen',
  function* () {
    // Signal<USER_DISABLED | HttpError | …>
    const error = yield* CraftGlobalError();

    const message = computed(() => {
      switch (error()?.code) {
        case 'USER_DISABLED':
          return 'This account is disabled.';
        default:
          return 'Something went wrong.';
      }
    });

    return div(h1(() => message()));
  },
);
```

`CraftGlobalError()` is typed as the **union of every exception** any route delegates to the
global component, so `switch (error().code)` is exhaustively typed. The outlet writes the active
exception into `CRAFT_GLOBAL_ERROR` just before rendering the component.

## The registry (auto-maintained)

The union comes from `CraftGlobalExceptionRegistry`, keyed by route path and code:

```ts
declare module '@craft-ts/core' {
  interface CraftGlobalExceptionRegistry {
    'user/:userId': {
      USER_DISABLED: CraftRouteExceptionType<
        typeof demoRoutes,
        'user/:userId',
        'USER_DISABLED'
      >;
      HttpError: CraftRouteExceptionType<
        typeof demoRoutes,
        'user/:userId',
        'HttpError'
      >;
    };
  }
}
```

**Do not edit this block by hand.** The `craft-ts/global-exception-registry-match` ESLint rule
detects every `handleExceptions` handler that calls `globalError()` and keeps the registry in sync:

```bash
npx nx lint demo --fix
```

A missing entry is reported as an error; `--fix` inserts the `[path][code]` entry. `CraftRouteExceptionType`
resolves the typed exception object for a code on a route from the collection's route definitions
(no type checker required — the rule builds the reference from the collection variable and the
path/code literals).

The same fix imports `CraftRouteExceptionType`. `@craft-ts/core` re-exports it from another file,
and a re-exported name is not in scope inside `declare module '@craft-ts/core'`: without the
import, the registry fails with `TS2304: Cannot find name 'CraftRouteExceptionType'`. A registry
that is up to date but lacks the import is reported too.

```ts
// ❌ Before: the route delegates USER_DISABLED to globalError(), no registry, no import
import { craftRoute, craftRoutes } from '@craft-ts/core';

// ✅ After `eslint --fix`: the type joins the existing import as an inline `type`…
import {
  craftRoute,
  craftRoutes,
  type CraftRouteExceptionType,
} from '@craft-ts/core';

// …and the entry is written for the delegated code
declare module '@craft-ts/core' {
  interface CraftGlobalExceptionRegistry {
    'user/:userId': {
      USER_DISABLED: CraftRouteExceptionType<
        typeof demoRoutes,
        'user/:userId',
        'USER_DISABLED'
      >;
    };
  }
}
```

The fix needs no choice from you. It joins the first value import of `@craft-ts/core`; failing
that, a type-only import of it; failing that (a namespace import only, or none), it adds
`import type { CraftRouteExceptionType } from '@craft-ts/core';`.

The screen itself still needs an armed `RouteExceptionComponentCheckedDI` in
`app.config.ts`. [Architecture tests](/guide/testing/architecture#assertroutediproofs)
fail if that proof is missing.

## Default behaviour

If no `withErrorComponent` is configured, `globalError()` and unhandled thrown errors leave the
outlet in its `error` state without a component. Provide a global error component to render a
fallback UI.

## See Also

- [Route exception handling](/guide/routing/exception-handling) — where `globalError()` is returned
- [Route load errors](/guide/routing/route-load-errors)
- [Non-blocking navigation](/guide/routing/pending-ui)
- [Architecture rules](/guide/testing/architecture) — `assertRouteDiProofs` keeps the error-screen proof armed
