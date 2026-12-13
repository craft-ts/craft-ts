<!-- Generated file. Run node tools/generate-diagnostics-docs.mjs. -->

# CraftTS diagnostic catalogue

Use `craft-ts diagnostics <CODE>` with the thrown error's `code` property; omit CODE to list all.

## CRAFT-DI-001: Craft dependency has no provider

**Cause:** A Craft token was requested from an injector that has no matching provider in its ancestry.

**Solution:** Register a provider for the token at the application, route, or service scope that owns the consumer. Use optional injection only when absence is expected.

**Example:** `createCraftInjector([{ token, useValue: value }])`

## CRAFT-DI-002: Circular provider dependency

**Cause:** A provider requested itself directly or through another factory.

**Solution:** Inspect error.dependencyPath and move shared state into a separate provider that does not depend on either consumer.

**Example:** `[{ token: sharedToken, useValue: sharedState }]`

## CRAFT-DI-003: Missing injection context

**Cause:** The current injector was requested outside an active context.

**Solution:** Run the synchronous lookup inside the owning injector context.

**Example:** `injector.run(() => getCurrentCraftInjector())`

## CRAFT-DI-004: Destroyed parent injector

**Cause:** A new child scope was requested after its parent had been destroyed.

**Solution:** Cancel late callbacks on cleanup and create children only while their parent is alive.

**Example:** `if (!parent.destroyed) parent.createChild([]);`
