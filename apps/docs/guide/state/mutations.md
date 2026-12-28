---
description: "Write server data with mutation, which tracks its own loading and failures and can update a query."
---

# Mutations

`mutation` is `query`'s counterpart for writes: same shape, triggered
explicitly, owning its own loading and failure state.

**Use it when** you send something to a server — POST, PUT, PATCH, DELETE.
**Not when** you read ([`query`](/guide/state/server-state)) or run an async
action that isn't a server write
([`asyncProcess`](/guide/state/async-process)).

## The common case

```typescript
import { CraftHttpClient, mutation } from '@craft-ts/core';

const createUser = yield* mutation('createUser', {
  method: (payload: { name: string; email: string }) => payload,
  loader: function* ({ params: user }) {
    return yield* CraftHttpClient.post(({ response }) => ({
      url: '/api/users',
      payload: user,
      success: response<User>(),
    }));
  },
});

// In a tracked generator, consume the trigger with yield*.
yield* createUser.mutate({ name: 'John', email: 'john@example.com' });

yield* createUser.isLoading();
yield* createUser.value(); // never throws
yield* createUser.exception();
```

`method` is the entry point: it takes what the caller passes and returns what
the loader receives as `params`. It is also where you reject bad input before any
request happens.

::: tip
`value()` is safe to read in templates and computed signals: it returns
`undefined` when the mutation has no resolved value.
:::

## Connecting it to the read side

A mutation on its own leaves your list stale. Declare the link on the query
rather than reloading by hand:

```typescript
import { insertReactOnMutation } from '@craft-ts/core';

insertReactOnMutation(createUser, { reload: { onMutationResolved: true } });
```

That, plus optimistic updates, is on
[Reacting to mutations](/guide/state/react-on-mutation).

## Triggering from an event

Use a [`source$`](/guide/reactivity/source) as the trigger instead of calling
`.mutate(...)`:

```typescript
import { source$ } from '@craft-ts/core';

const deleteUserSource = source$<{ name: string; email: string; id: string }, 'deleteUserSource'>('deleteUserSource');

const deleteUser = yield* mutation('deleteUser', {
  method: deleteUserSource,
  loader: function* ({ params: user }) {
    return yield* CraftHttpClient.delete(({ response }) => ({
      url: '/api/users',
      payload: user,
      success: response<User>(),
    }));
  },
});

deleteUserSource.emit({ name: 'John', email: 'john@example.com', id: '5' });
```

Pass the source itself as `method`: `on$(source, callback)` is typed as a
generator, which `method` does not accept (TS2769), and the source already
gives the loader its payload as `params`.

## Rejecting bad input, and reading exceptions

`exceptions()` is split by **origin** — `params` for what `method` rejected
before any request, `loader` for what the request produced — and typed from the
codes you declared:

```typescript
import { craftException } from '@craft-ts/core';

const deleteUser = yield* mutation('deleteUser', {
  method: (payload: { userId: string }) =>
    payload.userId.length < 18
      ? craftException(
          { _tag: 'INVALID_ID' },
          { min: 18, received: payload.userId.length },
        )
      : payload.userId,
  loader: function* ({ params }) {
    return yield* CraftHttpClient.delete(({ response }) => ({
      url: '/api/user',
      payload: params,
      success: response<User>(),
      exceptions: [
        function* ({ status }) {
          if (!(yield* status(403))) return;
          return craftException(
            { _tag: 'USER_ACCESS_FORBIDDEN' },
            { payload: params },
          );
        },
      ],
    }));
  },
});

yield* deleteUser.mutate({ userId: 'ab' });
yield* deleteUser.hasException(); // true
(yield* deleteUser.exceptions()).params?.INVALID_ID;

yield* deleteUser.mutate({ userId: '12345-12344_27365453-2625434357282827' });
const failure = (yield* deleteUser.exceptions()).loader;
// with CraftHttpClient the union also holds `HttpError`: narrow on `_tag`
if (failure?._tag === 'USER_ACCESS_FORBIDDEN') {
  failure.USER_ACCESS_FORBIDDEN; // the payload
}
```

Returning a `craftException` from `method` means the loader never runs.

A loader can return one too. A generator loader that **also returns a promise**
— `return api.save(params)`, or `return yield* CraftHttpClient…` next to a
`return craftException(…)` — is refused (TS2769 "No overload matches this
call"). Put the rule in a
[`craftGen`](/guide/concepts/generators) and return it with `yield*`; its
exception is then typed on `exceptions().loader`:

```typescript
import { craftGen } from '@craft-ts/core';

const loadUser = craftGen(function* (id: string) {
  if (!id) return craftException({ _tag: 'EMPTY_ID' });
  return yield* CraftHttpClient.get(({ response }) => ({
    url: `/api/users/${id}`,
    success: response<User>(),
  }));
});

yield* mutation('refreshUser', {
  method: (id: string) => id,
  loader: function* ({ params }) {
    return yield* loadUser(params);
  },
});
```

## Pitfalls

**One in-flight run replaces the previous one** unless you declare an
`identifier` (below). Deleting three rows at once without one gives you the
state of the last delete only.

**No value is available yet.** Check `hasValue()` or handle the `undefined`
result while the mutation is loading or in exception.

::: details Advanced — parallel mutations by identifier
`identifier` keeps one resource per key, so each row tracks its own state:

```typescript
const deleteUser = yield* mutation('deleteUser', {
  method: (payload: { name: string; email: string; id: string }) => payload,
  identifier: ({ id }) => id,
  loader: function* ({ params: user }) {
    return yield* CraftHttpClient.delete(({ response }) => ({
      url: '/api/users',
      payload: user,
      success: response<User>(),
    }));
  },
});

yield* deleteUser.mutate({ name: 'John', email: 'john@example.com', id: '5' });

const row = deleteUser.select('5');
if (row) {
  yield* row.isLoading();
  yield* row.exception();
  yield* row.value();
}
```

:::

::: details Advanced — yielding dependencies
`method`, `loader` and the insertion can all be generators, and
`.pipe(withProviders(...))` scopes dependencies to this mutation alone. Prefer generator loaders and
`yield*` for asynchronous Craft operations. For a Promise-based SDK, use
[`craftAwait`](/guide/state/server-state#promise-based-sdks) to keep rejections in the typed
exception channel:

```typescript
import { withProviders } from '@craft-ts/core';

const saveUser = yield* mutation('saveUser', {
  method: function* (user: { id: string; name: string }) {
    yield* MutationLogger.log(`mutate:${user.id}`);
    return user;
  },
  loader: function* ({ params }) {
    return yield* UserApiService.save(params);
  },
}).pipe(
  withProviders(() => [provideMutationLogger(), provideUserApiService()]),
);
```

:::

::: tip Advanced — injectable writes
Insertion methods provide `injectMutationMethodRuntimeContext()`, and the
mutation value itself is published to
`providePrimitiveResourceRuntimeObserver`. Both expose `get`, `set`, `update`,
and `patch` for wrappers, WebMCP tools, and other advanced patterns. See
[Anatomy of a primitive](/guide/concepts/primitive-anatomy#injectable-runtime-context).
:::

## See Also

- [query](/guide/state/server-state) — the read side
- [Reacting to mutations](/guide/state/react-on-mutation)
- [Submitting a form](/guide/forms/submit) — wiring a form to a mutation
