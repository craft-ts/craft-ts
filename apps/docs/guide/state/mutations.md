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

const { createUser } =
  yield* mutation('createUser', {
    method: (payload: { name: string; email: string }) => payload,
    loader: function* ({ params: user }) {
      return yield* CraftHttpClient.post(({ response }) => ({
        url: '/api/users',
        body: user,
        success: response<User>(),
      }));
    },
  });

// In a tracked generator, consume the trigger with yield*.
yield* createUser.mutate({ name: 'John', email: 'john@example.com' });

createUser.isLoading();
createUser.value(); // never throws
createUser.exception();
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
insertReactOnMutation(createUser, { reload: { onMutationSuccess: true } });
```

That, plus optimistic updates, is on
[Reacting to mutations](/guide/state/react-on-mutation).

## Triggering from an event

Use a [`source$`](/guide/reactivity/source) as the trigger instead of calling
`.mutate(...)`:

```typescript
const deleteUserSource = source$<{ name: string; email: string; id: string }, 'deleteUserSource'>('deleteUserSource');

const { deleteUser } =
  yield* mutation('deleteUser', {
    method: on$(deleteUserSource, (payload) => payload),
    loader: function* ({ params: user }) {
      return yield* CraftHttpClient.delete(({ response }) => ({
        url: '/api/users',
        body: user,
        success: response<User>(),
      }));
    },
  });

deleteUserSource.emit({ name: 'John', email: 'john@example.com', id: '5' });
```

## Rejecting bad input, and reading exceptions

`exceptions()` is split by **origin** — `params` for what `method` rejected
before any request, `loader` for what the request produced — and typed from the
codes you declared:

```typescript
const { deleteUser } =
  yield* mutation('deleteUser', {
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
        body: params,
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
deleteUser.hasException(); // true
deleteUser.exceptions().params?.INVALID_ID;

yield* deleteUser.mutate({ userId: '12345-12344_27365453-2625434357282827' });
deleteUser.exceptions().loader?.USER_ACCESS_FORBIDDEN;
```

Returning a `craftException` from `method` means the loader never runs.

A generator loader rejects a request the same way: it returns a
`craftException`, or yields a [`craftGen`](/guide/concepts/generators) guard
that short-circuits with one. Both codes land in `exceptions().loader`:

```typescript
const ensureWritable = craftGen(function* (storageFull: boolean) {
  return storageFull ? craftException({ _tag: 'STORAGE_FULL' }) : true;
});

const { send } =
  yield* mutation('send', {
    method: (message: { text: string; storageFull: boolean }) => message,
    loader: function* ({ params }) {
      yield* ensureWritable(params.storageFull);
      if (params.text === '') return craftException({ _tag: 'EMPTY' });
      return yield* MessagesApi.send(params.text);
    },
  });

send.exception()?._tag; // 'STORAGE_FULL' | 'EMPTY' | undefined
```

These are exceptions **of the mutation**, not of the service or component
that creates it: a mutation called by `method` runs nothing at creation, so its
codes never reach `catchNode`, `catchTag` or the route's exception handlers.
Read them where the mutation is used — `exceptions()`, `hasException()`, an
insertion, or a reaction (`onMutationException` of
[`insertStateReactOnMutation`](/guide/state/react-on-mutation#reacting-in-a-state)).

An insertion reads the same exceptions on `resource`, beside `isLoading`:

```typescript
yield* mutation('send', sendConfig, function* ({ resource }) {
  yield* craftComputed('failureLabel', function* () {
    return (yield* resource.hasException())
      ? `Not sent: ${(yield* resource.exception())?._tag}`
      : '';
  });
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
const { deleteUser } =
  yield* mutation('deleteUser', {
    method: (payload: { name: string; email: string; id: string }) => payload,
    identifier: ({ id }) => id,
    loader: function* ({ params: user }) {
      return yield* CraftHttpClient.delete(({ response }) => ({
        url: '/api/users',
        body: user,
        success: response<User>(),
      }));
    },
  });

yield* deleteUser.mutate({ name: 'John', email: 'john@example.com', id: '5' });

deleteUser.select('5')?.isLoading();
deleteUser.select('5')?.exception();
deleteUser.select('5')?.value();
```

:::

::: details Advanced — yielding dependencies
`method`, `loader` and the insertion can all be generators, and `providers`
scopes dependencies to this mutation alone. Prefer generator loaders and
`yield*` for asynchronous Craft operations. For a Promise-based SDK, use
[`craftAwait`](/guide/state/server-state#promise-based-sdks) to keep rejections in the typed
exception channel:

```typescript
const { saveUser } =
  yield* mutation('saveUser', {
    providers: [provideMutationLogger(), provideUserApiService()],
    method: function* (user: { id: string; name: string }) {
      yield* MutationLogger.log(`mutate:${user.id}`);
      return user;
    },
    loader: function* ({ params }) {
      return yield* UserApiService.save(params);
    },
  });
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
