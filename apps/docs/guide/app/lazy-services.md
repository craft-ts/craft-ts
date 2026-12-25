# Lazy services

`craftLazy(load)` code-splits a **service**, the way `loadComponent` code-splits a
component — and reuses the same retry and cache-busting engine.

**Use it when** an expensive dependency is only needed on some paths: a PDF
renderer, a chart library, an admin-only API client.
**Not for** a service every route needs — the extra round-trip buys nothing.

`craftLazy(load)` lazily imports a module **on demand** from inside an async craft driver — an
[`asyncProcess`](/guide/state/async-process) loader, or a route guard — reusing the
exact same retry + cache-busting engine as route lazy loading
([`loadComponent` / `loadChildren`](/guide/routing/route-load-errors)).

Use it when you want to code-split a **service function** (an exported `craftGen`, an API helper, a
heavy computation) and only fetch its chunk when it is actually needed, while keeping Craft's
`status` / `exception` / `reload` semantics.

## Why not a manual dynamic import?

The reflex is to reach for a manual `import()` and inject/call the result imperatively
(an `injectAsync`-style helper):

```ts
// ❌ manual: no status, no typed exceptions, no retry, not reactive
async function runSearch(q: string) {
  const { search } = await import('./search'); // may throw on a stale chunk
  return search(q); // exceptions are untyped, failures are unhandled
}
```

`craftLazy` replaces that with a first-class craft program:

| Concern                              | Manual `import()`      | `craftLazy`                                              |
| ------------------------------------ | ---------------------- | -------------------------------------------------------- |
| Loading / resolved / exception state | you wire it by hand    | inherited from the enclosing `asyncProcess` (`status()`) |
| Stale-chunk retry after a redeploy   | none                   | shared `withRetry` cache-busting engine                  |
| Import failure                       | an unhandled rejection | a typed `CRAFT_LAZY_LOAD_ERROR` exception                |
| The module's own business exceptions | erased to `any`        | preserved and propagated through the type system         |
| Recovery                             | manual `try/catch`     | `.pipe(catchTag(...))` or route `handleExceptions`       |

## Signature

```ts
craftLazy<T>(load: (helpers: CraftLazyLoadHelpers) => Promise<T>): CraftGenInvocation<never, T | CraftLazyLoadError>;

interface CraftLazyLoadHelpers {
  // Wrap the dynamic import so a chunk whose hashed URL went stale after a
  // redeploy is re-fetched with a cache-busting query param.
  withRetry<T>(moduleImport: Promise<T>): Promise<T>;
}
```

- `craftLazy(...)` is a [`craftGen`](/guide/concepts/generators) program: `yield*`-composable and
  [`.pipe(...)`](/guide/advanced/program-operators)-able.
- Its resolved value is the module `T`, **untouched** — the module's exported `craftGen`s keep their
  own exception unions.
- On a final import failure it returns a `CraftLazyLoadError` (`_tag: 'CRAFT_LAZY_LOAD_ERROR'`),
  which `craftGen` surfaces as a short-circuit → the enclosing resource's `status()` becomes
  `'exception'`.

::: warning It must run in an async driver
`craftLazy` awaits its import through the async program pump, so it can only be `yield*`-ed from an
**`asyncProcess` loader** or a **route guard**. It cannot be used inside a synchronous
[`craftMethod`](/guide/reactivity/craft-method) (that driver throws on an await request). A `craftMethod`
may only _trigger_ the enclosing `asyncProcess`.
:::

## With `asyncProcess`

The module to split — an exported `craftGen`:

<<< @/tests/snippets/guide/app/lazy-services/search.ts#module

One `asyncProcess` owns the module, a second one awaits it with
[`craftUntilSettled`](/guide/routing/guards) and calls the loaded function. Wrapping both in a
[`craftService`](/guide/app/craft-service) exposes a clean API:

<<< @/tests/snippets/guide/app/lazy-services/lazy-services.spec.ts#service

Nothing is downloaded until `searchModule.method(true)` is called. `searchModule.status()` then walks
`idle → loading → resolved` (or `exception`), like any other `asyncProcess`.

To **prefetch** (the reactive equivalent of an eager `injectAsync`), call that method from an earlier
event, such as the focus of the control that starts the search:

<<< @/tests/snippets/guide/app/lazy-services/lazy-services.spec.ts#template

The `ui` sheet reserves the room the loading feedback takes:

<<< @/tests/snippets/guide/app/lazy-services/lazy-services.style.ts#sheet

Mount `provideSearch()` on the component or route that owns this loading and
search state. `toProvide` gives that owner one lazy instance. If its
configuration comes from component inputs, pass it once with
`withProviders(({ ... }) => [...])`; the service itself is then resolved with `Search()`.

Exception propagation is fully typed, with **no** manual plumbing:

- `craftLazy` may add `CRAFT_LAZY_LOAD_ERROR`;
- `craftUntilSettled(searchModule)` relays it to `searchResult`;
- `search(q)` relays its own `E1 | E2`.

So the codes of `searchResult` are exactly `'CRAFT_LAZY_LOAD_ERROR' | 'E1' | 'E2'`: the template
above does not compile with one of them left unhandled.

## In routes

Guards are async drivers too, so you can `yield* craftLazy(...)` directly inside them.
A failed import surfaces as `CRAFT_LAZY_LOAD_ERROR` and flows into the route's
[exception handlers](/guide/concepts/exceptions), exactly like any other guard exception:

<<< @/tests/snippets/guide/app/lazy-services/lazy-services.spec.ts#route

This is the code-splitting counterpart of a lazy `loadComponent`: instead of splitting the
_component_, you split the _data-loading logic_ it depends on, with the same retry + error screen
guarantees as [Route Load Errors](/guide/routing/route-load-errors).

## Handling the load error

`CRAFT_LAZY_LOAD_ERROR` is an ordinary craft exception, so all the usual tools apply.

**Catch it at the source** (fall back to another module or a default), which removes it from the
exception union:

<<< @/tests/snippets/guide/app/lazy-services/lazy-services.spec.ts#fallback

**Catch a business exception of the loaded function** — `search(q)` is itself a pipeable `craftGen`:

<<< @/tests/snippets/guide/app/lazy-services/lazy-services.spec.ts#business

**Read it reactively** — anything left uncaught keeps `status()` at `'exception'`. Read it with
`yield* searchResult.exception()` or `yield* searchResult.hasException()`, or render one handler per
code with `asyncStateNode`, as above.

See [Program Operators](/guide/advanced/program-operators) for `catchTag` / `catchTag.exhaustive`.

## Retry & cache-busting

`withRetry(import(...))` is what makes a stale chunk recover after a redeploy: on failure the chunk
URL is re-fetched with a cache-busting query param. The attempt/back-off policy is injectable and
defaults to the shared craft loader retry (one retry, 250 ms):

<<< @/tests/snippets/guide/app/lazy-services/lazy-services.spec.ts#retry

The cache-busting `import(url)` goes through the `CraftDynamicImport` service. This is the very same engine as [route load retry](/guide/routing/route-load-errors), so a
`craftLazy` import and a lazy route load behave identically under a bad deployment.

## API

| Export                                                     | Purpose                                                          |
| ---------------------------------------------------------- | ---------------------------------------------------------------- |
| `craftLazy(load)`                                          | Lazily import a module from an async craft driver.               |
| `CraftLazyLoadHelpers`                                     | The `{ withRetry }` helpers passed to `load`.                    |
| `CraftLazyLoadError` / `CRAFT_LAZY_LOAD_ERROR_CODE`        | The exception (and its code) returned on a final import failure. |
| `provideCraftLazyLoadRetry(config)` / `CraftLazyLoadRetry` | Configure the `craftLazy` retry policy.                          |
| `CraftDynamicImport`                                       | The dynamic `import(url)` used for cache-busting.                |

## See Also

- [craftService](/guide/app/craft-service)
- [asyncProcess](/guide/state/async-process) — the usual driver for `craftLazy`
- [Route load errors](/guide/routing/route-load-errors) — the same retry engine
