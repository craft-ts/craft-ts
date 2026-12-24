# Dependency-injection diagnostics

This page covers **dependency-injection errors only**: the four codes the Craft
injector puts on the errors it throws. It is not a catalogue of every `CRAFT_*`
code. Deployment, security, server functions, state transfer and recording
codes are documented elsewhere or not yet; the
[deployment codes](/guide/deployment/diagnostics) have their own page.

Each error carries its code on a `code` property. Match on `code`, not on the
message, which can change:

```ts
try {
  injector.get(token);
} catch (error) {
  if ((error as { code?: string }).code === 'CRAFT_DI_MISSING_PROVIDER') {
    // …
  }
}
```

Look a code up from the terminal, or list the four of them:

```bash
npx craft-ts di-diagnostics CRAFT_DI_MISSING_PROVIDER
npx craft-ts di-diagnostics
```

The codes are exported by `@craft-ts/core` as `CRAFT_DI_DIAGNOSTIC_CODES`, with
their descriptions in `CRAFT_DI_DIAGNOSTICS`. That list is the source of truth
and also the type of the `code`, so a code outside it does not compile. This
page and the command are verified against it: a new dependency-injection code
cannot ship without an entry here.

## A service that consumes other services is typed `never`

A `craftService` whose methods consume several services can end up typed `never`,
with a TS2769 error that does not name the faulty dependency. Resolve each
dependency with `yield*` at the top of the generator, then expose named methods
that use the resolved values:

```ts
const { Checkout } = craftService(
  { name: 'checkout', providedIn: 'global' },
  function* () {
    const cart = yield* Cart();
    const orders = yield* Orders();
    yield* craftMethod('submit', function* () {
      yield* orders.create(yield* cart.items());
    });
  },
);
```

## Codes

### `CRAFT_DI_CIRCULAR_DEPENDENCY`

A provider depends on itself.

- **Cause** — A provider factory requested its own token while it was resolving, directly or through another factory.
- **Fix** — Read `error.dependencyPath` to find the loop, then move the shared state into a separate provider that neither consumer depends on.
- **Example** — `[{ token: sharedToken, useValue: sharedState }]`

### `CRAFT_DI_MISSING_PROVIDER`

A dependency has no provider.

- **Cause** — A token was requested from an injector that has no matching provider in its ancestry.
- **Fix** — Register a provider for the token at the application, route or service scope that owns the consumer. Use an optional lookup only when absence is expected.
- **Example** — `createCraftInjector([{ token, useValue: value }])`

### `CRAFT_DI_NO_INJECTION_CONTEXT`

The current injector was requested outside an injection context.

- **Cause** — `getCurrentCraftInjector()` ran, or `craftUse(...)` reached a global service, while no injector was active: there was no application to answer from.
- **Fix** — Run the synchronous call inside the owning injector, with `injector.run()` or `runInCraftContext(injector, ...)`. For a service, prefer resolving it once with `yield*` in the owning generator.
- **Example** — `injector.run(() => getCurrentCraftInjector())`

### `CRAFT_DI_PARENT_INJECTOR_DESTROYED`

A child injector was requested from a destroyed parent.

- **Cause** — A child scope was created after its parent injector had been destroyed.
- **Fix** — Cancel late callbacks on cleanup, and create children only while their parent is alive.
- **Example** — `if (!parent.destroyed) parent.createChild([]);`
