# App start

`onAppStart` declares work that must run — and finish — before the application
renders, owned by the service that needs it rather than by a global bootstrap
file.

**Use it when** something must be true before the first paint: a loaded config,
a restored session, a feature-flag fetch.
**Not when** the work can happen after render — that is just an effect, and
blocking on it costs your users a blank screen.

## Import

```typescript
import { onAppStart } from '@craft-ts/core';
```

## Overview

`onAppStart(...)` is used inside a `craftService(..., function* () {})` generator to declare logic that should run when the application starts.

Important constraints:

- the owning service must be declared with `appStart: true`
- a service can declare `yield* onAppStart(...)` only once
- the callback can be a plain function or a generator function
- nested `onAppStart(...)` calls inside the callback are not supported

`craftAppConfig(...)` runs registered app-start services during application initialization.

## Signature

```typescript
function onAppStart(
  run: () => Subscribable<unknown> | Promise<unknown> | void,
): Generator<unknown, void, unknown>;

function onAppStart<Yielded>(
  run: () => Generator<
    Yielded,
    Subscribable<unknown> | Promise<unknown> | void,
    unknown
  >,
): Generator<unknown, void, unknown>;
```

## Plain Callback

Use a plain callback when startup logic does not need to `yield*` crafted dependencies.

<<< @/tests/snippets/guide/app/app-start/startupflag.spec.ts#startupflag

## Generator Callback

Use a generator callback when startup logic needs to `yield*` crafted dependencies.

```typescript
import { Console, craftService, onAppStart } from '@craft-ts/core';

export const { AppStartLog } = craftService(
  {
    name: 'AppStartLog',
    providedIn: 'toProvide',
    appStart: true,
  },
  function* () {
    yield* onAppStart(function* () {
      yield* Console.log('This is a log from the appStart callback');
      return new Promise((resolve) => setTimeout(resolve, 1000));
    });
  },
);
```

The callback generator supports the same dependency-yield semantics as a normal crafted generator for:

- `yield* X(...)`
- `yield*` exposure tokens returned by derivation callbacks
- browser boundaries such as `yield* Console.log(...)`

Dependencies used only inside this callback are merged into the parent service dependency graph.

## Registering it with `craftAppConfig`

Declaring `onAppStart` is only half of it — nothing runs until the service is
**registered**. Two steps, and both are mechanical.

Augment the app-start registry so the service is known by name:

```typescript
declare module '@craft-ts/core' {
  interface CraftAppStartRegistry {
    AppStartLog: typeof AppStartLog;
  }
}
```

Then list it in `craftAppConfig`:

```typescript
export const appConfig = craftAppConfig({
  appStart: {
    AppStartLog,
  },
}).pipe(
  withProviders(() => [
    /* … */
  ]),
);
```

Application providers belong in `withProviders` inside `.pipe(...)`; do not pass a
`providers` property to `craftAppConfig`. This keeps provider registration explicit
and preserves the typed provider registry.

`craftAppConfig` runs every registered app-start service during the application's
application initialization, and the app renders once they have settled.

Here it is end to end:

<<< @/tests/snippets/guide/app/app-start/appconfig.spec.ts#appconfig

::: tip The registry augmentation is generated
The `declare module` block is written for you by the craft-ts Oxlint plugin —
you rarely type it by hand.
:::

::: warning A declared hook that is never registered simply never runs
It is not an error: `appStart: true` and `yield* onAppStart(...)` describe the
service, the `appStart` map in `craftAppConfig` is what activates it. If startup
logic silently doesn't happen, check the map first.
:::

## Without a service: `provideAppStart`

Start work that no service owns — installing a bridge, warming a cache — is a
plain function given to `provideAppStart(...)`. It joins the same start phase as
the app-start services: the application renders once every start function and
every `onAppStart` callback has settled.

```typescript
import { craftAppConfig, provideAppStart, withProviders } from '@craft-ts/core';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    provideAppStart(() => {
      // runs before the first render; a returned promise or stream is awaited
    }),
  ]),
);
```

Prefer `onAppStart` when the work belongs to a service: its dependencies are
then tracked and visible in the service graph.

The returned value only serves to wait for startup: a returned function is never
called, so clean up through `inject(DestroyRef).onDestroy(...)`.

## Waiting for the first render

When a start function or an `onAppStart` callback returns a promise or a stream,
`bootstrapCraft` returns at once and mounts the root component only after all of
them are done. When none does, the mount is synchronous. `app.ready` tells when
the component is there:

```typescript
const app = bootstrapCraft({ config: appConfig });
await app.ready;
```

- The screen stays empty during the wait. On a server-rendered page, the server
  HTML stays visible but inert.
- A stream must complete: its values alone do not end the wait.
- A rejection mounts nothing: what had started is cleaned up and `app.ready`
  rejects with the same error. Without a handler it surfaces as an unhandled
  rejection.
- `app.destroy()` during the wait cleans up at once: nothing is mounted, a late
  result is ignored and `app.ready` resolves.
- There is no timeout. In development, a warning is logged after 10 s.

Do not return background work from a start function: start it and return nothing.

```typescript
provideAppStart(() => {
  void warmCache(); // does not delay the first render
});
```

## Dependency Tracking

Generator callbacks are type-visible.

If the callback only uses `Console`, the owning service dependency graph includes `ConsoleService` as a normal dependency node, with `browserBoundary: true`.

This means startup-only dependencies are still visible to:

- `GetServiceDependencies<typeof X>`
- the [start check](/guide/routing/setup), which reads service metadata
- test helpers that inspect crafted dependency graphs

## Runtime Behavior

`onAppStart(...)` does not run when the service instance is created.

It registers a startup hook that is executed when the application initializer runs that service, typically through `craftAppConfig(...)`.

If the callback returns:

- `void`: startup continues immediately
- `Promise`: startup waits for the promise to resolve
- a stream (`Subscribable`): startup waits until it completes

Generator callbacks preserve the same waiting behavior. The generator itself resolves first, then its returned promise, stream or `void` is used as the startup result.

## Common Errors

### Missing `appStart: true`

```typescript
yield* onAppStart(() => undefined);
```

This throws at runtime if the owning service was not declared with `appStart: true`.

### Nested `onAppStart(...)`

```typescript
yield* onAppStart(function* () {
    yield* onAppStart(() => undefined); // unsupported
    return undefined;
  });
```

Nested declarations are rejected at runtime.

## See Also

- [`craftService`](/guide/app/craft-service)
- [Service scopes](/guide/app/service-scopes)
- [`Browser Boundaries`](/guide/testing/browser-boundaries)
