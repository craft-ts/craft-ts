# GlobalPersisterHandler

Clears everything `@craft-ts` has persisted through the active
`StoragePersister`, in one call.

**Use it when** cached data must not outlive a session boundary: logout,
switching accounts, a "reset the app" action.
**Not when** you want to invalidate one resource — reload that query, or give it
a shorter `keepStoredFor` in [Persistence](/guide/state/persistence).

::: danger It clears everything
There is no per-key variant. Every persisted query, mutation and async process
goes.
:::

```typescript
import {
  GlobalPersisterHandlerService,
  craftAppConfig,
  provideGlobalPersisterHandlerService,
  withProviders,
} from '@craft-ts/core';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [provideGlobalPersisterHandlerService()]),
);
```

## How it works

The handler delegates to the active `StoragePersister`. The built-in
localStorage and sessionStorage implementations remove every key that starts
with the `craft-ts-` prefix from their respective backend. This ensures
complete cleanup of all data cached by `@craft-ts`, including:

- Persisted queries
- Persisted mutations
- Persisted async processes
- Any other data cached by the `@craft-ts` persistence layer

## The common case — clearing on logout

<<< @/tests/snippets/guide/state/persistence-handler/example-2.spec.ts#example-2

## Force refresh all data

```typescript
import {
  GlobalPersisterHandlerService,
  craftExpose,
  craftService,
} from '@craft-ts/core';

const { CacheActions } = craftService(
  { name: 'CacheActions', providedIn: 'toProvide' },
  function* () {
    const persister = yield* GlobalPersisterHandlerService();
    yield* craftExpose('clearCache', () => persister.clearAllCache());
  },
);
```

## Clear cache when switching accounts

<<< @/tests/snippets/guide/state/persistence-handler/example-3.spec.ts#example-3

::: details Other situations where this comes up

The logout service above covers most of them. Wrap the same call whenever the
cache must go:

- **Privacy compliance**: clear the storage backend when a private session ends.
- **Development and testing**: drop cached data between two manual runs.
- **Data corruption recovery**: clear the cache, then reload the data.

```typescript
import {
  Console,
  GlobalPersisterHandlerService,
  craftMethod,
  craftService,
} from '@craft-ts/core';

const { CacheRecovery } = craftService(
  { name: 'CacheRecovery', providedIn: 'toProvide' },
  function* () {
    const persister = yield* GlobalPersisterHandlerService();

    yield* craftMethod('recover', function* () {
      persister.clearAllCache();
      yield* Console.log('Cache cleared');
    });
  },
);
```

:::

## See Also

- [Local Storage Persister](/guide/state/persistence)
- [Query](/guide/state/server-state)
- [Mutation](/guide/state/mutations)
