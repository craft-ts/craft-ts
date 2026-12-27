# Persistence and cache

Two insertions, one engine:

| Primitive                           | Insertion          | What it does                                                             |
| ----------------------------------- | ------------------ | ------------------------------------------------------------------------ |
| `query`                             | `insertQueryCache` | A cache: freshness, memory lifetime and, with an identity, storage.      |
| `state`, `mutation`, `asyncProcess` | `insertPersisted`  | Saves the value to the storage backend and restores it on the next visit |

Persisted values are restored with expiry and a validation hook, so stale or
corrupt entries don't leak into your app.

**Use it when** a value should be served again instead of fetched again (a
query), or should survive a reload: a draft, a preference, a list you'd rather
show instantly than fetch again.
**Not when** the value is sensitive, or when it must be correct rather than fast
— a restored value is by definition a value from the past.

Each insertion refuses the primitives of the other one, with a type error that
names the right one.

```typescript
import { craftUnique, insertPersisted, insertQueryCache } from '@craft-ts/core';
```

## The forms

```typescript
// A query, in memory only: no identity, no storage.
insertQueryCache({ staleTime: 60_000, gcTime: 300_000 });

// A query, in memory and persisted: the identity comes first, wrapped in craftUnique.
insertQueryCache(craftUnique({ storeName: 'app', key: 'users' }), {
  staleTime: 60_000,
  gcTime: 300_000,
  keepStoredFor: 600_000,
  validate,
});

// A state, a mutation or an asyncProcess: always persisted.
insertPersisted(craftUnique({ storeName: 'app', key: 'draft' }), {
  keepStoredFor: 600_000,
  validate,
});
```

The identity (`storeName` + `key`) is required to persist, and the static graph
requires it to be wrapped in `craftUnique`. An `insertQueryCache` call without
identity persists nothing and needs no storage backend.

## Migrating from `insertQueryCache` on a state, a mutation or an asyncProcess

Run the codemod, then check what it reports:

```bash
craft-migrate-persisted --project tsconfig.app.json --root src --write
```

It renames the call and the import. A `query` keeps `insertQueryCache`. Stored
data needs no migration: the keys and the format are the same.

## Migrating from `insertStoragePersister`

`insertStoragePersister` no longer exists. On a `query`, use
`insertQueryCache`; on the other primitives, `insertPersisted`. Rename
`cacheTime` to `keepStoredFor`.

**Before**

```typescript
insertStoragePersister(craftUnique({ storeName: 'myApp', key: 'user' }), {
  cacheTime: 10 * 60_000, // delete from the storage after 10 min
  staleTime: 60_000, // restored value older than 1 min: show, then reload
});
```

**After**

```typescript
insertQueryCache(craftUnique({ storeName: 'myApp', key: 'user' }), {
  keepStoredFor: 10 * 60_000, // delete from the storage after 10 min
  staleTime: 60_000, // data older than 1 min: show, then reload
});
```

| Before                                             | After                                                        |
| -------------------------------------------------- | ------------------------------------------------------------ |
| `insertStoragePersister(identity, opts)`           | `insertQueryCache` (query) or `insertPersisted`              |
| `cacheTime` (drop the stored value)                | `keepStoredFor`                                              |
| `staleTime` (restored value only)                  | `staleTime` — same meaning, now also for the in-memory entry |
| `insertQueryCache({ staleTime, gcTime })` (memory) | unchanged                                                    |
| `insertQueryCache<Params>(options)`                | `insertQueryCache(options)` — the generic is gone            |

A call that composed the old memory `insertQueryCache` **and** the old persister
on the same query now becomes **one** call:

```typescript
import { craftUnique, insertQueryCache, insertQueryPipe } from '@craft-ts/core';

// Before: two insertions, two staleTime of different meanings
insertQueryPipe(
  insertQueryCache({ staleTime: 30_000, gcTime: 300_000 }),
  insertStoragePersister(craftUnique({ storeName: 'app', key: 'users' }), {
    staleTime: 60_000,
    cacheTime: 600_000,
  }),
);

// After: one insertion, one staleTime
insertQueryCache(craftUnique({ storeName: 'app', key: 'users' }), {
  staleTime: 60_000,
  gcTime: 300_000,
  keepStoredFor: 600_000,
});
```

Configure the storage backend once in `appConfig`, as before. The default
application selection remains `localStorage`; a child route, feature or test can
select `sessionStorage` instead. (Only needed when you persist.)

```typescript
import {
  LocalStoragePersister,
  SessionStoragePersister,
  craftAppConfig,
  provideLocalStoragePersister,
  provideSessionStoragePersister,
  provideStoragePersister,
  withProviders,
} from '@craft-ts/core';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    provideLocalStoragePersister(),
    provideSessionStoragePersister(),
    provideStoragePersister(function* () {
      return yield* LocalStoragePersister();
    }),
  ]),
);
```

The `StoragePersister` provider is required by `craftAppConfig` and follows
the normal Craft DI hierarchy. A child route, feature or test can override
the active backend:

```typescript
Page.pipe(
  withProviders(() => [
    provideStoragePersister(function* () {
      return yield* SessionStoragePersister();
    }),
  ]),
);
```

## The common case

```typescript
import {
  craftUnique,
  insertPersisted,
  insertQueryCache,
  query,
  state,
} from '@craft-ts/core';

const myState = yield* state(
  'myState',
  0,
  insertPersisted(craftUnique({
    storeName: 'myApp',
    key: 'myState',
  })),
);

const myQuery = yield* query(
  'myQuery',
  {
    params: () => 'test',
    loader: function* () {
      return { data: 'testData' };
    },
  },
  insertQueryCache(craftUnique({
    storeName: 'myApp',
    key: 'myQuery',
  })),
);

// Memory only: nothing is stored, no identity
const user = yield* query(
  'user',
  {
    params: function* () {
      return yield* userId();
    },
    identifier: (id) => id,
    loader: function* ({ params }) {
      return yield* UserApi.get(params);
    },
  },
  insertQueryCache({ staleTime: 60_000, gcTime: 5 * 60_000 }),
);
```

## What a reopening restores

| Primitive                                         | At opening                            | Runs again on its own | `staleTime` | Default `keepStoredFor` |
| ------------------------------------------------- | ------------------------------------- | --------------------- | ----------- | ----------------------- |
| `query`, `asyncProcess` `params`                  | the value, once `params` are the same | yes, when stale       | yes         | 5 minutes               |
| `mutation`, `asyncProcess` `method` (or `source`) | the last successful result            | never                 | refused     | 5 minutes               |
| `state`                                           | the value                             | no                    | refused     | none                    |

A `mutation` or an `asyncProcess` with a `method` is an action: it runs when you
call it. Reopening restores its last successful result (`status()` is
`'local'`) and replays nothing: a run that was interrupted or failed is not
started again, and the next call runs as usual. Without `identifier` only one
result is stored, the last one recorded. With an `identifier`, each entry keeps
its own.

A `state` holds what the user typed, so it is kept until you remove it. Give it
a `keepStoredFor` to make it expire.

## Give each client entry one write owner

When several actions change the same stored collection, have them apply changes
through one persisted state or storage service. Don't let each action read its
own snapshot and write a replacement later. The
[client storage ownership warning](/guide/testing/architecture/client-storage-write-ownership)
can find independent read–modify–write paths, including outside Web Storage.

## Options

The identity is the first argument and the options are the second. Only
`insertQueryCache` also takes the options alone, without identity.

| Option                                     | Type                          | Default                    | Description                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------ | ----------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staleTime`                                | `number`                      | `Infinity`                 | Time in ms during which the data is **fresh**. Past it, the data is still shown and a background `reload()` is triggered (SWR). It applies to an in-memory entry that is selected again **and** to a value restored from the storage. Only for `query` and `asyncProcess` with `params`: the types refuse it elsewhere. |
| `gcTime`                                   | `number`                      | `Infinity`                 | Time in ms an entry may stay **unselected** before it is dropped from memory. `insertQueryCache` only. Needs a query with an `identifier`; without one it throws a `TypeError` at mount.                                                                                                                                |
| `keepStoredFor`                            | `number`                      | `300000`, none for `state` | _Persisted only._ Time in ms a stored value is kept. A stored value older than this is deleted from the backend and never restored. Set to `0` to disable expiration. Formerly `cacheTime`.                                                                                                                             |
| `enabled`                                  | `boolean`                     | `true`                     | _Persisted only._ When `false`, nothing is restored or saved. The freshness policy still applies.                                                                                                                                                                                                                       |
| `validate`                                 | `(value: unknown) => boolean` | `undefined`                | _Persisted only._ Called on the deserialized value before restoring it. Return `false` to discard the entry and load fresh. Useful when the data model has changed.                                                                                                                                                     |
| `waitForParamsSrcToBeEqualToPreviousValue` | `boolean`                     | `true`                     | _Persisted only._ If `true`, waits for the params signal to stabilize before trying to restore the cache. Useful when params start as `undefined`. Only for `query` and `asyncProcess` with `params`.                                                                                                                   |

## keepStoredFor vs staleTime vs gcTime

|                              | Data deleted?                                     | Reload triggered?              | Where                         |
| ---------------------------- | ------------------------------------------------- | ------------------------------ | ----------------------------- |
| **`staleTime`** exceeded     | No — data is still shown / restored               | Yes — `reload()` in background | memory and restored value     |
| **`gcTime`** exceeded        | Yes — the unselected entry is dropped from memory | No                             | memory, query with identifier |
| **`keepStoredFor`** exceeded | Yes — entry removed from the configured backend   | No                             | storage                       |

`keepStoredFor` always takes priority: if it is exceeded, the stored entry is
discarded entirely, regardless of `staleTime`.

Without `identifier`, a query holds a single entry: freshness follows one
`loadedAt`, set each time the query reaches `resolved`, so `gcTime` has nothing
to drop and is refused:

```typescript
yield* query('settings', { params: () => true, loader }, insertQueryCache({ gcTime: 60_000 }));
// TypeError: insertQueryCache: `gcTime` needs a query with an `identifier`: …
```

## Reading freshness: `isFresh`

The insertion publishes `isFresh`, so that other insertions (a reload on focus,
on reconnect, …) can **do nothing while the data is fresh**.

- `isFresh()` — the data of the primitive. For a query with an `identifier`, the
  entry currently selected by the params.
- `isFresh(id)` — one entry of a query with an `identifier`.

It is `false` while nothing was loaded (or restored) yet, and `true` for the
`staleTime` that follows the last time the data reached `resolved` — or, for a
restored value, the time it was **stored**. It is published only with a
`staleTime`, so `state`, `mutation` and `asyncProcess` with a `method` have
none.

It is a plain read of the clock, not a reactive value: call it at the moment
you decide whether to reload, not inside a `craftComputed`.

An `asyncProcess` with `params` gets it from
`insertPersisted(identity, { staleTime })`.

Another insertion added **after** `insertQueryCache` reads it through
`insertions`:

```typescript
import {
  craftMethod,
  craftPipe,
  craftUse,
  insertQueryCache,
  query,
} from '@craft-ts/core';

yield* query(
  'users',
  { params: () => true, loader },
  function* (context) {
    yield* craftPipe(
      context,
      insertQueryCache({ staleTime: 60_000 }), // publishes isFresh
      function* ({ insertions, reload }) {
        // consumes insertions.isFresh()
        yield* craftMethod('reloadIfStale', () => {
          if (insertions.isFresh()) return; // fresh: nothing to do
          craftUse(reload());
        });
      },
    );
  },
);
```

The consumer must come **after** the cache in the pipe, like any insertion that
reads a previous one's output. For a query with an `identifier`, `reload` is the
one of the selected entry: read `insertions.isFresh()` for the selection, or
`insertions.isFresh(id)` for a specific entry.

## SWR Pattern (staleTime)

Use `staleTime` to display cached data immediately while silently refreshing in the background — the same pattern used by SWR and TanStack Query.

```typescript
const userQuery = yield* query(
  'userQuery',
  {
    params: function* () {
      return yield* currentUserId();
    },
    loader: function* ({ params }) {
      return yield* UserApi.get(params);
    },
  },
  insertQueryCache(craftUnique({
    storeName: 'myApp',
    key: 'user',
  }), {
    keepStoredFor: 10 * 60_000,
    // delete from the configured backend after 10 min
    staleTime: 60_000,
    // show cached + reload in background after 1 min,
  }),
);

// On page load:
// - If cache is < 1 min old  → status: 'local', no reload
// - If cache is 1–10 min old → status: 'reloading', value still visible (SWR)
// - If cache is > 10 min old → entry deleted, loads fresh
```

## Validation

Use `validate` to guard against corrupt or outdated data in the configured storage backend (e.g. after a model change or manual user edit). Works with Zod or any type guard.

```typescript
import { craftUnique, insertQueryCache, query } from '@craft-ts/core';
import { z } from 'zod';

const UserSchema = z.object({ id: z.string(), name: z.string() });
type User = z.infer<typeof UserSchema>;

const userQuery = yield* query(
  'userQuery',
  {
    params: function* () {
      return yield* currentUserId();
    },
    loader: function* ({ params }) {
      return yield* UserApi.get(params);
    },
  },
  insertQueryCache(craftUnique({
    storeName: 'myApp',
    key: 'user',
  }), {
    validate: (v): v is User => UserSchema.safeParse(v).success,
  }),
);

// If the stored value fails validation → entry is discarded, resource loads fresh
// If it passes → restored normally
```

## Parallel resources

With `query(name, { identifier })`, each instance is cached individually under
its identifier — no extra configuration:

```typescript
const postsQuery = yield* query(
  'postsQuery',
  {
    params: function* () {
      return yield* currentPostId();
    },
    identifier: (id) => id,
    loader: function* ({ params }) {
      return yield* PostApi.get(params);
    },
  },
  insertQueryCache(craftUnique({
    storeName: 'myApp',
    key: 'posts',
  }), {
    keepStoredFor: 15 * 60_000,
    staleTime: 2 * 60_000,
  }),
);
```

## Pitfalls

**`staleTime` must be smaller than `keepStoredFor`.** Otherwise the entry is deleted
before it ever gets a chance to be revalidated.

**A shipped model change invalidates nothing by itself.** Users carry the old
shape in their configured storage backend. Use `validate` — that is what it is for.

**Restoring a value is not the same as having loaded it.** Check
`isPlaceHolderData` / the status — or `isFresh()` — before treating a restored
value as fresh.

::: details Managing stored data globally
Clearing, inspecting or migrating persisted entries across the whole app goes
through [GlobalPersisterHandler](/guide/state/persistence-handler). It delegates
to the active `StoragePersister`, so the built-in localStorage and
sessionStorage backends clear their own persisted entries.
:::

## See Also

- [GlobalPersisterHandler](/guide/state/persistence-handler)
- [query](/guide/state/server-state)
- [Insertions](/guide/concepts/insertions) — composing with other insertions
- [Architecture rules](/guide/testing/architecture) — `assertCraftUnique` on storage identities, `assertPersistedPrimitiveHasUnique` when a persister has no identity
