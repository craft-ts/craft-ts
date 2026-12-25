# Reacting to mutations

`insertReactOnMutation` declares the link between a write and the reads it
affects: patch the query optimistically, reload it, or both — without calling
`refetch()` from the mutation's call site.

**Use it when** a mutation makes some query stale.
**Not when** the two are unrelated — a reaction that fires on every write is just
a hidden coupling.

```typescript
import { insertReactOnMutation } from '@craft-ts/core';
```

A component displaying the affected query through a settled read must cover
[mutation activity and typed failures](/guide/components/async-state-node#mutations)
even without reading the mutation result. This includes optimistic updates,
which can finish rendering before the write succeeds. A later query refresh
is a separate state. For writes with no affected query, see the project-wide
[reaction check](/guide/testing/architecture/mutation-reactions) and its explicit
allowlist for fire-and-forget actions.

## The common case

```typescript
import { CraftHttpClient, mutation, query } from '@craft-ts/core';

const updateUser = yield* mutation('updateUser', {
  method: (user: User) => user,
  loader: function* ({ params: user }) {
    return yield* CraftHttpClient.patch(({ response }) => ({
      url: `/api/users/${user.id}`,
      payload: user,
      success: response<User>(),
    }));
  },
});

const queryRef = yield* query(
  'queryRef',
  {
    params: () => '5',
    loader: function* ({ params }) {
      return yield* CraftHttpClient.get(({ response }) => ({
        url: `/api/users/${params}`,
        success: response<User>(),
      }));
    },
  },
  insertReactOnMutation(updateUser, {
    patch: {
      name: ({ mutationValue: { name } }) => name,
    },
  }),
);
```

## What each callback receives

The reaction runs on a mutation attempt, not on changes to `status()` or to the
resource's last value. `mutationParams` are the loader's parameters for that
attempt, after the `method` mapping. The callback also keeps access to
`queryResource` and `mutationResource` as live readers.

| Callback                                                          | Additional payload                                                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `optimisticUpdate`, `optimisticPatch`, `reload.onMutationLoading` | No result: the loader has just started.                                                                 |
| `update`, `patch`, `reload.onMutationResolved`                    | `mutationValue`: the result this attempt published.                                                     |
| `reload.onMutationException`                                      | `mutationError`: the loader's `craftException` or technical error, typed as `unknown` at this boundary. |

Use `mutationValue` to consume the result, rather than
`mutationResource.value()`. In `update`, `patch` and `reload.onMutationResolved`
it is exactly the loader's success type: `update` runs only on success, so no
`?? fallback` is needed (it contains `undefined` only if `undefined` is a valid
result of the loader). `mutationResource.value()` stays `T | undefined`: it is a
live reader that can change after the attempt published its result.
`optimisticUpdate` and `reload.onMutationLoading` receive no `mutationValue`,
and `reload.onMutationException` receives no success value.

Two parts of the payload are still intentionally wide: `mutationError` is
`unknown` (a `craftException` or a technical error), and in `patch` the
`targetedState` is `T | undefined` because the patched path may not exist yet.

```typescript
// before
update: ({ mutationResource, queryResource }) =>
  mutationResource.value() ?? queryResource.value() ?? NO_PRODUCTS,
// after
update: ({ mutationValue }) => mutationValue,
```

A state reacting through `insertStateReactOnMutation` keeps its declared type:
what `update` returns is checked against the state, and a literal such as
`'done'` no longer narrows `state('phase', 'idle' as Phase, …)` to `'done'`. Two identical outcomes
are two attempts; an aborted or superseded load cannot report a stale result.
Local resource writes and previously completed attempts do not run the reaction.
For a streaming loader, the first published item settles the attempt.

Pair an optimistic change with `reload: { onMutationException: true }` to get
fresh data back if the write fails.

## Targeting the right parallel query

With `identifier`, several query instances coexist. Use `filter` so the reaction
only touches the one the mutation concerns:

```typescript
const queryRef = yield* query(
  'queryRef',
  {
    params: userId,
    identifier: (userId) => userId,
    loader: function* ({ params }) {
      return yield* CraftHttpClient.get(({ response }) => ({
        url: `/api/users/${params}`,
        success: response<User>(),
      }));
    },
  },
  insertReactOnMutation(updateUser, {
    filter: ({ queryIdentifier, mutationParams }) =>
      mutationParams.id === queryIdentifier,
    patch: {
      name: ({ mutationValue: { name } }) => name,
    },
  }),
);
```

## Several reactions on one query

A query accepts a single insertion, so compose them with
[`craftPipe`](/guide/concepts/insertion-pipes):

```typescript
import {
  craftUnique,
  craftPipe,
  insertReactOnMutation,
  insertQueryCache,
  insertPaginationPlaceholderData,
  removeMany,
  removeOne,
} from '@craft-ts/core';

const users = yield* query(
  'users',
  {
    params: pagination,
    identifier: (params) => `${params.page}-${params.pageSize}`,
    loader: function* ({ params }) {
      return yield* ApiService.getDataList(params);
    },
  },
  function* (context) {
    yield* craftPipe(
      context,
      insertQueryCache(craftUnique({
        storeName: 'app',
        key: 'users',
      })),
      insertReactOnMutation(deleteUser, {
        filter: ({ mutationIdentifier, queryResource }) =>
          !!queryResource.value()?.some((u) => u.id === mutationIdentifier),
        optimisticUpdate: ({ queryResource, mutationIdentifier }) =>
          removeOne({
            entities: queryResource.value() ?? [],
            id: mutationIdentifier,
          }),
        reload: { onMutationException: true },
      }),
      insertReactOnMutation(deleteUser, {
        // reload the current page when it becomes empty
        filter: ({ queryResource }) => queryResource.value()?.length === 0,
        reload: { onMutationResolved: true },
      }),
      insertReactOnMutation(bulkDelete, {
        filter: ({ queryResource }) =>
          (queryResource.value()?.length ?? 0) > 0,
        optimisticUpdate: ({ queryResource, mutationParams }) =>
          removeMany({
            entities: queryResource.value() ?? [],
            ids: mutationParams,
          }),
      }),
      // Keeps the previous page on screen. Keep it last in the pipe.
      insertPaginationPlaceholderData({ initialValue: Array<User>() }),
    );
  },
);
```

Here `deleteUser` and `bulkDelete` both declare an `identifier`.

## Pitfalls

**Optimistic without a fallback.** `optimisticPatch` / `optimisticUpdate` show a
change that has not happened yet. Pair them with
`reload: { onMutationException: true }` so a failed write is corrected rather
than silently left on screen.

**Forgetting `filter` on parallel queries.** Without it, a mutation on one entity
patches every cached instance.

**A key the state does not have.** Each key of `patch` and `optimisticPatch`
must be a property of the value: a key it does not have, such as a typo, does
not compile.

`queryResource.value()` returns `undefined` when the query is in exception;
handle that case inside a `filter`.

## See Also

- [query](/guide/state/server-state) — the read side
- [Mutations](/guide/state/mutations) — the write side
- [Insertions](/guide/concepts/insertions) — composing several reactions
- [Architecture rules](/guide/testing/architecture) — `assertMutationHasReactOn` flags a mutation that no query or state reacts to
