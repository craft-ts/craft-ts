# Global error component

One component, declared once, for every failure a route decided not to handle
locally.

**Use it when** several exception codes deserve the same screen, or as the
backstop for unexpected errors.
**Not when** a specific failure needs its own UI — `renderComponent(...)` in the
route's handler is more precise. See
[Route exception handling](/guide/routing/exception-handling).

When a route exception handler delegates to `globalError()`, the outlet renders one
application-wide error component, which reads the exception. The codes routed to it are mirrored in a
global registry maintained automatically by Oxlint, so `injectCraftGlobalError()` can type **all** of
its possible exceptions.

## Register the component

Pass `withErrorComponent(...)` directly to `provideCraftRouter(...)` (mixed with
your router features):

```ts
provideCraftRouter(
  appRoutes.toRoutes(),
  withErrorComponent({
    component: MyGlobalErrorScreen,
  }),
);
```

The Craft component carries its own dependency contract. It also works standalone via
`provideCraftLoading(withErrorComponent({ component: MyGlobalErrorScreen }))`.

## Consume the exception

<<< @/tests/snippets/guide/routing/error-screens/global-error-screen.ts#global-screen

The component receives no input: it reads the exception. `CraftGlobalError()` yields a signal of the
active exception, typed `AnyCraftException | null`; discriminate on `_tag`. When you want the
**union of every exception** any route delegates to the global component, read it with
`injectCraftGlobalError()`, typed from the registry below.

An exception that leaves a `redirectTo` is published there too: no handler answers for a
redirection. The navigation does not move and no error component is drawn, so only a reader of
`CraftGlobalError()` shows it. It stays there after the next navigation, as for a guard, and the
typed union of `injectCraftGlobalError()` does not contain it: keep a default branch.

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

**Do not edit this block by hand.** The `craft-ts/global-exception-registry-match` Oxlint rule
detects every `handleExceptions` handler that calls `globalError()` and keeps the registry in sync:

```bash
npx nx lint demo --fix
```

A missing entry is reported as an error; `--fix` inserts the `[path][code]` entry. `CraftRouteExceptionType`
resolves the typed exception object for a code on a route from the collection's route definitions
(no type checker required — the rule builds the reference from the collection variable and the
path/code literals).

The screen itself is checked by the [start call](/guide/routing/setup), with the
services of the app. You write no proof for it.

## A page that fails to render

When a component of a page throws while it mounts, the page does not stay half built: everything it
inserted is removed, and its effects, listeners and injectors are released. The outlet then shows
the route's `errorComponent`, or else the global one.

The failure is still reported: `navigateByUrl` rejects with the thrown error. It is not a typed
exception, so `CraftGlobalError()` yields `null`.

- If the error component throws too, the outlet stays empty. It does not try again, and
  `CraftErrorHandler` receives what the component threw.
- A layout that mounts its nested page along with itself fails with it: the outer outlet shows the
  error screen. A page that fails inside a layout already on screen replaces only that page.
- The first page an application mounts has no navigation to reject: the mount itself fails, with no
  error screen.
- A server request still fails, and draws no error screen. Its status never becomes a `200` with
  one. While the client takes over server HTML, that HTML is left in place.

The same clean-up applies outside the router: a failed `bootstrapCraft` or `mountCraftComponent`
leaves the host as it found it.

## An error component that throws

The outlet stays empty, whether the screen is a route's `errorComponent`, the one given to
`withErrorComponent()` (also when a handler answers `globalError()`) or the one a handler renders
with `renderComponent()`. `CraftErrorHandler` receives what the screen threw, once:

- in a server render, `renderCraft` also rejects with the failure the screen was to show;
- in the browser, navigating goes on as usual, and what a handler throws is reported with
  [`reportError`](https://developer.mozilla.org/docs/Web/API/Window/reportError).

## A lazy error component that fails to load

`CraftErrorHandler` receives the loading error, once, in the browser and in a server render, even
when another navigation has replaced the one that failed. Nothing is drawn in place of the screen:
the browser keeps what the outlet displayed — nothing when a
[live guard](/guide/routing/guards#reactive-guards) refused the page, which has left already and comes
back if its guards allow it again — and `renderCraft` rejects with the failure the screen
was to show, not with the loading error. A render whose failed navigation was replaced by another
does not reject for it.

## Default behaviour

If no error component is configured, `globalError()` and unhandled thrown errors leave the
outlet in its `error` state without a component. Provide a global error component to render a
fallback UI.

A [server render](/guide/advanced/ssr-hydration#when-the-render-fails) has no `error` state to
answer with: without an error component, `renderCraft` rejects.

## See Also

- [Route exception handling](/guide/routing/exception-handling) — where `globalError()` is returned
- [Route load errors](/guide/routing/route-load-errors)
- [Non-blocking navigation](/guide/routing/pending-ui)
- [Architecture rules](/guide/testing/architecture) — keep exception handling complete
