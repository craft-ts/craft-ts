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
const updateUser = yield* mutation('updateUser', {
  method: (user: User) => user,
  loader: function* ({ params: user }) {
    return yield* CraftHttpClient.patch(({ response }) => ({
      url: `/api/users/${user.id}`,
      body: user,
      success: response<User>(),
    }));
  },
});

const queryRef = yield* query(
  'queryRef',
  {
    params: () => '5',
    loader: async ({ params }) => ({ id: params, name: 'John' }),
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
`mutationResource.value()`. Its type is the loader's success type (which can
itself include `undefined` if that is a valid result). Two identical outcomes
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
[`insertQueryPipe`](/guide/concepts/insertion-pipes) to keep this composition
readable:

```typescript
import {
  insertQueryPipe,
  insertReactOnMutation,
  insertStoragePersister,
} from '@craft-ts/core';

const { users } = query(
  'users',
  {
    params: pagination,
    identifier: (params) => `${params.page}-${params.pageSize}`,
    loader: function* ({ params }) {
      return yield* ApiService.getDataList(params);
    },
  },
  insertQueryPipe(
      insertStoragePersister(craftUnique({
        storeName: 'app',
        key: 'users',
      })),
      insertReactOnMutation(deleteUser, {
        filter: ({ mutationIdentifier, queryResource }) =>
          !!queryResource.value()?.some((u) => u.id === mutationIdentifier),
        optimisticUpdate: ({ queryResource, mutationIdentifier }) =>
          removeOne({
            entities: queryResource.value(),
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
          removeMany({ entities: queryResource.value(), ids: mutationParams }),
      }),
    ),
);
```

## Pitfalls

**Optimistic without a fallback.** `optimisticPatch` / `optimisticUpdate` show a
change that has not happened yet. Pair them with
`reload: { onMutationException: true }` so a failed write is corrected rather
than silently left on screen.

**Forgetting `filter` on parallel queries.** Without it, a mutation on one entity
patches every cached instance.

`queryResource.value()` returns `undefined` when the query is in exception;
handle that case inside a `filter`.

## See Also

- [query](/guide/state/server-state) — the read side
- [Mutations](/guide/state/mutations) — the write side
- [Insertions](/guide/concepts/insertions) — composing several reactions
- [Architecture rules](/guide/testing/architecture) — `assertMutationHasReactOn` flags a mutation no query reacts to
