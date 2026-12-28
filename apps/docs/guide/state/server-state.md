---
description: "Read server data with query, which tracks loading and failures and reloads when its params change."
---

# query

`query` fetches data and owns its whole lifecycle — loading, resolved,
exception — re-running itself when its inputs change.

**Use it when** you display data that lives on a server.
**Not when** you write to the server ([`mutation`](/guide/state/mutations)) or
run a one-off async action that isn't a fetch
([`asyncProcess`](/guide/state/async-process)).

::: warning One source of truth
Don't copy a query's result into a `state`. The query _is_ the state.
Don't reload it from a `craftEffect` either — put the inputs in `params` so
the loader re-runs when they change.
:::

## The common case

```typescript
import { CraftHttpClient, query } from '@craft-ts/core';

const userQuery =
  yield* query('userQuery', {
    params: function* () {
      return { userId: yield* currentUserId() };
    },
    loader: function* ({ params }) {
      return yield* CraftHttpClient.get(({ response }) => ({
        url: `/api/users/${params.userId}`,
        success: response<User>(),
      }));
    },
  });
```

`params` is reactive: when the content it returns changes, the loader runs again. The
result carries the full async state:

```typescript
// In a tracked generator: a read is consumed with yield*.
yield* userQuery.value(); // User | undefined — never throws
yield* userQuery.isLoading(); // boolean
yield* userQuery.status(); // 'idle' | 'loading' | 'reloading' | 'resolved' | 'local' | 'exception'
yield* userQuery.exception(); // craftException | undefined

userQuery.hasValue(); // boolean, a plain synchronous check
```

`status()` is `'loading'` while a run starts with no value to show (first load,
or `preservePreviousValue: () => false`) and `'reloading'` when a new run
(`params` changed, `method` called again, or `reload()`) starts while the
previous value stays on screen. `isLoading()` is `true` in both cases.
`'local'` means the value was written directly, by `set` or `update`.

::: tip
`value()` is safe to read in templates and computed signals: it returns
`undefined` when the query has no resolved value.
:::

## Reacting to an attempt

`query`, `mutation` and `asyncProcess` expose a read-only `events$` on the ref
and on the insertion context. Use `on$` to react to what a load **did**, and
reactive readers such as `status()` to render what the resource **is** now:

```typescript
import { on$ } from '@craft-ts/core';

// Inside a service or insertion:
yield* on$(request.events$, (event) => {
  if (event.type === 'failed') reportFailure(event.attemptId, event.error);
});
```

The stream is live (no replay). Every attempt has an `attemptId` and a complete
life cycle: `started`, then **exactly one** of `resolved`, `failed` or
`cancelled`. Consecutive identical errors have different attempt IDs. For an
indexed resource, `identifier` also identifies the entry.

Every event also carries the `params` of its attempt: what the loader received
(after `method`), typed with the business type of the primitive. A `resolved`
says **what** it answered, a `failed` what it could not do, a `cancelled` what
it left unsent. The subject of an attempt is part of the log, like its cause.

| Event       | Always carries                        | Also carries | Meaning                                                   |
| ----------- | ------------------------------------- | ------------ | --------------------------------------------------------- |
| `started`   | `attemptId`, `params`, `identifier`\* | `cause`\*\*  | The loader is about to be called.                         |
| `resolved`  | `attemptId`, `params`, `identifier`\* | `value`      | The loader result was accepted and published.             |
| `failed`    | `attemptId`, `params`, `identifier`\* | `error`      | The loader failed and the error was published.            |
| `cancelled` | `attemptId`, `params`, `identifier`\* | `reason`     | The attempt will never settle. `reason` says why (below). |

\* `identifier` only on an indexed resource. `params` is read-only and is never
`unknown`: `mutation('send', { method: (order: Order) => order, … })` emits
`params: Order`.

\*\* `cause` is `'mutation'` on the `started` of a reload that
`insertReactOnMutation` asked for (`reload: { onMutationResolved: true }`, …),
and absent on every other attempt: a first load, new parameters, a call, a
reload policy. It lets an insertion tell a reaction from an ordinary reload (the
[entity cache](#sharing-entities-between-queries) evicts on the first only).

| `reason`         | The attempt was cancelled because…                                         |
| ---------------- | -------------------------------------------------------------------------- |
| `params`         | a newer attempt replaced it: changed parameters, a new call, a `reload()`. |
| `set`            | a value was written directly (`set`, `update`, cache restoration).         |
| `cancelLoading`  | `cancelLoading()` was called.                                              |
| `requestAborted` | the server request that owns the resource was aborted.                     |
| `destroy`        | the primitive, its indexed entry or its injector was destroyed.            |

`cancelled` only _describes_ and offers no handle. The one reaction to it is
built in: [`insertReactOnMutation` takes the optimistic change
back](/guide/state/react-on-mutation#when-the-mutation-is-cancelled). A
mutation called twice (`mutate('a')`, `mutate('b')`) emits `started a`,
`cancelled a` (`params`), `started b`, `resolved b`. A stream loader's first
published item settles its attempt; later stream items continue to update the
value reader. A superseded or cancelled attempt never publishes a stale outcome.

### Which request came back

An application that files responses in an indexed cache must know **which**
request resolved. Re-reading the current demand when the event arrives is wrong
as soon as the demand moved while the request was in flight: the response is
filed under the wrong key. Read the answer on the event:

```typescript
// Before: guesses the request from the state of now.
yield* on$(details.events$, function* (event) {
  if (event.type !== 'resolved') return;
  const which = needsDetail(); // already changed? wrong key
  yield* update(storeDetail(which, event.value));
});

// After: the event says what it answered.
yield* on$(details.events$, function* (event) {
  if (event.type !== 'resolved') return;
  yield* update(storeDetail(event.params, event.value));
});
```

The same goes for what is in flight: an optimistic update reads
`event.params` of the `started` of its own mutation, with no extra `state` and
no `source$` shared between the mutation and that state to remember what was
sent.

::: warning Params describe, they never trigger
`event.params` is the past. Feeding it to `mutate`, `call`, `method` or an
`emit`, or letting it decide a `reload()`, replays the attempt by hand. The
`craft-ts/no-attempt-params-replay` rule reports it (see
[Oxlint rules](/guide/routing/oxlint-rules#no-attempt-params-replay)). Types
cannot forbid it: the params must stay usable as a key or a label. To run again,
declare what the resource depends on, or retry with a new gesture.
:::

`events$` is live: a subscriber that arrives late sees only what happens next. It
cannot tell whether an attempt is in flight, because the `started` it missed is
not replayed. To know whether a load is running now, read `isLoading()` or
`status()`; use `events$` to react to what happened.

Use a derived reader or `toStream(phase)` instead for a UI phase derived from
several values. Neither case needs a writable `source$` that mirrors status.

For dependent indexed queries, pass the parent query to `fromResourceById` and
read its current value in `params`. This also works when the child is created
_after_ the parent's value was restored from storage. Use `hasValue()` when a
restored or previously available value is suitable for the child. Do not treat
`hasValue()` as proof of a new network result. A fresh persisted
entry can feed the child without producing a parent `events$` notification. If
inputs can change under the same ID, compare the effective child parameters
with `equalParams` so only the changed branch reloads.

Without `identifier`, a query driven by `params` compares them by content: an
object rebuilt with the same fields does not reload. Arrays, plain objects and
dates are compared in depth; class instances, `Map`, `Set` and functions by
reference. `equalParams` replaces this comparison with your own function, whose
arguments are typed from `params`:

```typescript
yield* query('user', {
  params: function* () {
    return { id: yield* userId(), openedFrom: yield* page() };
  },
  equalParams: (a, b) => a.id === b.id,
  loader: function* ({ params }) {
    return yield* UserApi.get(params.id);
  },
});
```

Three cases need a word:

- to load again with the same params, call `reload()` or use
  `insertReloadInterval`. Reading a counter in `params` without returning it
  does nothing; return it, or pass `equalParams: Object.is` to load at each
  recomputation;
- an object changed in place is the same object: write a new one;
- equal params do not retry a failed load: call `reload()`.

A `method` query reloads on each call and refuses it, and the text modes
(`'default'`, `'useIdentifier'`) need an `identifier`.

## One client per API

An API that wants a token, a locale or a tenant on each request gets its own
client. Declare it once, with its base URL and its headers, and name it in the
calls:

```typescript
import { craftHttpClient } from '@craft-ts/core';

export const { ShopHttp } = craftHttpClient(
  { name: 'ShopHttp', baseUrl: 'https://api.example.com/v1' },
  function* () {
    const token = yield* AuthSession.session.token();
    return {
      'X-Locale': currentLocale(),
      Authorization: token ? `Bearer ${token}` : undefined,
    };
  },
);

yield* ShopHttp.get(({ response }) => ({
  url: '/products',
  success: response<Product[]>(),
}));
```

`ShopHttp` has the methods, the options and the typed exceptions of
`CraftHttpClient`. The services its headers read are dependencies of whoever
calls it: here the caller depends on `ShopHttp` and on `AuthSession`, and
dependency checking reports a session that nobody provides.

Without the generator, a client only carries the base URL. Use such a client for
the calls that must not send the token, such as signing in. A session cannot use
the client that reads it:

```typescript
export const { ShopPublicHttp } = craftHttpClient({
  name: 'ShopPublicHttp',
  baseUrl: 'https://api.example.com/v1',
});
```

**When the headers are read.** Before each request is sent, so a token renewed
elsewhere is on the next request. They are not tracked: a new token does not run
a query again. The generator is synchronous: `craftAwait` is refused. A value
left `undefined` or `null` is not sent. A header written on the request wins,
whatever its case.

**Which URLs.** A path that starts with one `/`, added to `baseUrl`. A complete
URL is accepted on the origin of `baseUrl` only, for a next page announced by the
API. Anything else, `//other.example` included, is not sent and answers an
`HttpError` of status 0. `baseUrl` is fixed when the client is declared; a path
such as `/api` stands for the origin of the page.

**Redirects.** A request that carries headers of its client refuses every
redirect, even to the same origin, and answers an `HttpError`: following it could
hand the headers to another origin. Call the final URL instead. A service worker
or a proxy still sees the request it handles.

**When the headers throw**, the request is not sent. It answers an `HttpError`
whose response has status 0 and a `CraftHttpHeadersError`.

**What is recorded.** The HTTP traces, the debug sessions and the
[SSR snapshot](/guide/advanced/ssr-hydration) never hold these headers. The state
the token is read from follows its own rules.

**In a test**, replace the client by its name, as any service. Its headers are
then not read, and the session does not have to be provided. A route mock names
the complete URL: `'GET https://api.example.com/v1/products'`.

On the server, the headers are read with the services of the current request.
Renewing a token after a 401 is not covered: do it in the service that owns the
session. A direct `fetch` and the server functions client do not receive these
headers.

## Uploading a raw binary body

`CraftHttpClient` is the JSON transport: it serializes `payload` as JSON. For
an upload whose body is already a `Blob`, `ArrayBuffer`, `FormData`, or another
`BodyInit`, use `CraftBinaryHttpClient.put(...)`, `.post(...)` or `.patch(...)`
instead:

```typescript
import {
  CraftBinaryHttpClient,
  mutation,
} from '@craft-ts/core';

type UploadResult = { id: string };

const uploadFile =
  yield* mutation('uploadFile', {
    method: (file: Blob) => file,
    loader: function* ({ params: file }) {
      return yield* CraftBinaryHttpClient.put(({ response }) => ({
        url: '/api/files',
        payload: file,
        success: response<UploadResult>(),
      }));
    },
  });
```

The request remains owned by the mutation: loading state, cancellation,
response decoding, typed exceptions, tracing, and dependency tracking work the
same way as with `CraftHttpClient`. A [client of your own](#one-client-per-api)
sends a raw body with `putBinary(...)`, `postBinary(...)` or `patchBinary(...)`.

`post`, `put`, `patch` and `request` send `payload` as JSON. A `FormData`,
`Blob`, `ArrayBuffer`, `URLSearchParams` or stream would arrive empty, so
passing one as the payload does not type-check, even inside an object or a list
(`{ file: File }`). The check goes four levels deep.

## Downloading a file

Declare a binary response in the request, with `responseBlob()` or
`responseArrayBuffer()`:

```typescript
import { CraftHttpClient, responseBlob } from '@craft-ts/core';

const invoice = yield* query('invoice', {
  params: () => invoiceId(),
  loader: function* ({ params: id }) {
    return yield* CraftHttpClient.get(() => ({
      url: `/api/invoices/${id}`,
      success: responseBlob(),
    }));
  },
});
```

An error response is still read as text or JSON, so `exceptions` work as usual.
`response<Blob>()` only sets the TypeScript type: the body is read as JSON or
text. Debug recordings keep the size and type of a binary response, not its
content, and a replay returns a file of the same size filled with zeros.

A `Blob` or an `ArrayBuffer` cannot be written to the server-rendering transfer
snapshot. Do not load one while the page renders on the server.

Do not replace this with `fetch(...)` in the loader. Direct transport loses the
Craft request lifecycle and is rejected by `prefer-craft-http-transport`.

## Reading only settled data

Use `settledValue` when a template or derived computation requires a real
value. It suspends while the first value is unavailable (an `asyncStateNode`
answers its state, a `pendingNode` can hide what reads it), propagates query exceptions to a `catchNode`, and keeps the
previous value during a reload.

```typescript
import { craftComputed, craftUse, settled } from '@craft-ts/core';

const userName = craftUse(craftComputed('userName', function* () {
  return (yield* settled(userQuery)).name;
}));

const user = craftUse(userQuery.settledValue());
```

Insertion contexts keep the existing fallback behaviour of `state()`. Use
`settledState()` when `yield*` (or `craftUse`) should return a non-nullable
value and suspend until the current resource is available.

## Triggering it yourself

When the trigger is a user action rather than a reactive input, use `method`
instead of `params`:

```typescript
const searchQuery =
  yield* query('searchQuery', {
    method: (term: string) => term,
    loader: function* ({ params: term }) {
      return yield* CraftHttpClient.get(({ response }) => ({
        url: `/api/search?q=${term}`,
        success: response<Array<{ id: string; title: string }>>(),
      }));
    },
  });

// In a tracked generator, consume the trigger with yield*.
yield* searchQuery.call('craft');
```

From an ordinary UI callback, the imperative form remains valid:
`click: () => searchQuery.call(term)`. Do not put either form in a
`craftEffect` dependency graph; use reactive `params` for data loading.

## Adding derived values

Same insertion mechanism as any primitive:

```typescript
import { CraftHttpClient, craftComputed, query } from '@craft-ts/core';

type Todo = { id: string; title: string };

const todosQuery =
  yield* query(
    'todosQuery',
    {
      params: function* () {
        return { completed: yield* showCompleted() };
      },
      loader: function* ({ params }) {
        return yield* CraftHttpClient.get(({ response }) => ({
          url: `/api/todos?completed=${params.completed}`,
          success: response<Todo[]>(),
        }));
      },
    },
    function* ({ state, resource }) {
      yield* craftComputed('count', function* () {
        return (yield* state())?.length ?? 0;
      });
      yield* craftComputed('isEmpty', function* () {
        return !(yield* resource.isLoading()) && (yield* state())?.length === 0;
      });
    },
  );

yield* todosQuery.count();
```

The insertion is a `function*`: it yields what the query exposes, and can also
`yield*` the services it needs.

## Enriching every item in a list

When a query returns an array, `insertQuerySelect` attaches an insertion to each
selected item. The selector keeps the item type, so derived values can use its
properties without casting:

```typescript
import {
  CraftHttpClient,
  craftComputed,
  insertQuerySelect,
  query,
} from '@craft-ts/core';

type User = {
  id: string;
  firstName: string;
  lastName: string;
  role: 'admin' | 'member';
};

const usersQuery =
  yield* query(
    'usersQuery',
    {
      params: function* () {
        return { teamId: yield* currentTeamId() };
      },
      // Annotate `params`: the selector's name is inferred from the loaded type.
      loader: function* ({ params }: { params: { teamId: string } }) {
        return yield* CraftHttpClient.get(({ response }) => ({
          url: `/api/teams/${params.teamId}/users`,
          success: response<User[]>(),
        }));
      },
    },
    insertQuerySelect('user', function* ({ state }) {
      yield* craftComputed('displayName', function* () {
        const user = yield* state();
        return `${user.firstName} ${user.lastName}`;
      });
      yield* craftComputed('roleLabel', function* () {
        return (yield* state()).role === 'admin' ? 'Administrator' : 'Member';
      });
    }),
  );

// `selectUser` targets one item in the returned array.
const firstUser = usersQuery.selectUser(0);
if (firstUser) {
  yield* firstUser.displayName(); // 'Ada Lovelace'
  yield* firstUser.roleLabel(); // 'Administrator'
}
```

The same pattern supports selecting a nested object property with
`insertQuerySelect`, while preserving the selected property's type.

## Avoiding the flicker when inputs change

**This is already the default.** When `params` change, the previous value stays
visible until the new one resolves, so a paginated list never blanks out
mid-navigation.

A failed reload keeps the value too, as long as `params` did not change:
`status()` is `'error'` and `value()` still returns the last result. When the
load for new `params` fails, `value()` is `undefined`, because the old result
does not belong to them.

You only touch the option to turn it **off**:

```typescript
yield* query('postsQuery', {
  params: function* () {
    return { page: yield* currentPage() };
  },
  preservePreviousValue: () => false, // clear the value while loading
  loader: function* ({ params }) {
    return yield* CraftHttpClient.get(({ response }) => ({
      url: `/api/posts?page=${params.page}`,
      success: response<Post[]>(),
    }));
  },
});
```

::: tip Not consulted for parallel queries
With an `identifier`, each key keeps its own resource, so there is no "previous
value" to preserve — the option is ignored on that path.
:::

## Reacting to a mutation

Rather than reloading by hand after a write, declare the link:

```typescript
import {
  CraftHttpClient,
  craftUnique,
  craftPipe,
  insertReactOnMutation,
  insertQueryCache,
  query,
} from '@craft-ts/core';

const userQuery = yield* query(
  'userQuery',
  {
    params: function* () {
      return { userId: yield* currentUserId() };
    },
    loader: function* ({ params }) {
      return yield* CraftHttpClient.get(({ response }) => ({
        url: `/api/users/${params.userId}`,
        success: response<User>(),
      }));
    },
  },
  function* (context) {
    yield* craftPipe(
      context,
      insertReactOnMutation(updateUserMutation, {
        // apply the change immediately, before the server answers
        optimisticPatch: {
          name: ({ mutationParams }) => mutationParams.name,
          email: ({ mutationParams }) => mutationParams.email,
        },
        // and go get the truth back if the mutation failed
        reload: { onMutationException: true },
      }),
      insertQueryCache(craftUnique({
        storeName: 'demo-app',
        key: 'user-query',
      })),
    );
  },
);
```

Full options on [Reacting to mutations](/guide/state/react-on-mutation). A
reaction acts in the tab that wrote; to have the other tabs read again, see
[Telling the other tabs](/guide/state/react-on-mutation#telling-the-other-tabs).

## Sharing entities between queries

A list already holds the users a detail page is about to display. **Opening the
page should show the listed user at once**, then replace it with what the page
loads.

**Use it when** several queries load the same entities under different keys (a
list and a detail, two pages of one list).
**Not when** one query already holds everything: it is its own cache
(`insertQueryCache` judges its freshness).

```typescript
import {
  craftEntityCache,
  insertEntityCache,
  insertQueryPipe,
  insertReactOnMutation,
} from '@craft-ts/core';
```

The cache is a service of its own:

<<< @/tests/snippets/guide/state/entity-cache/users-cache.ts#users-cache

The list feeds it:

<<< @/tests/snippets/guide/state/entity-cache/users-list.ts#users-list

The detail reads it, and reacts to a rename:

<<< @/tests/snippets/guide/state/entity-cache/user-detail.ts#rename-user

<<< @/tests/snippets/guide/state/entity-cache/user-detail.ts#user-detail

`craftEntityCache` declares the cache in a service, so the cache **lives in the
instance of that service**: one injector, one cache. Two mounts, or two server
requests, share nothing. Each query then says what it feeds and what it reads:

| In a query                                  | It writes the cache with…                                  | It exposes                                                                                   |
| ------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `insertEntityCache(Cache, { entities: … })` | each entity its value holds, every time the query receives | `entities`: those entities, each as the cache now holds it                                   |
| `insertEntityCache(Cache, { entity: … })`   | the entity its value is, every time the query receives     | `entity`: the cached version while the query has no value of its own, then follows the cache |

Four rules, none of them negotiable:

- **Only queries write the cache.** A mutation has no `insertEntityCache`: it
  makes a query react (`insertReactOnMutation`), and the new value of that query
  enters the cache. That is how a rename made on the detail reaches the list.
- **The last version received wins.** `merge({ cached, incoming })` decides what
  the cache keeps; without it the incoming version replaces the cached one.
- **A seed is read, never written.** The cached version `entity` shows while the
  loader runs is not a value the query received: the cache does not change, the
  loader still runs once and its answer replaces the seed.
- **Nothing cached, nothing seeded.** An entity the cache does not hold (an empty
  list, another entity) loads exactly as without the cache.

### Several shapes of one entity

A list rarely carries what a detail does. Declare the shapes the cache sees:

```typescript
yield* craftEntityCache<User, User | UserSummary>('users', {
  id: (user) => user.id,
  merge: ({ cached, incoming }) => ({ ...cached, ...incoming }),
});
```

- `merge` is **required** as soon as the cache declares a union: replacing a
  complete user with its summary would lose fields without a word.
- Every query is checked against the union: a query whose value is not one of
  its shapes is a compile error.
- The union is read **only by the seed** (`entity` is a `User | UserSummary`).
  What a query holds itself keeps its own type: `userRequest.value()` is still a
  `User`.

### What leaves the cache

An entity that a list **loses after a reaction** leaves the cache: an `update`,
a `patch` or an `optimistic*` write, or a `reload` a mutation asked for
(`cause: 'mutation'` above). One it loses by an ordinary reload or by a change
of page stays: the server stopped listing it on this page, not forgot it.

With an `identifier`, every entry of the query writes the cache, not only the
selected one.

### Keeping the cache between visits

`craftEntityCache` takes a third argument that keeps the cache in the storage
the application chose, so the next visit starts from the entities of this one:

<<< @/tests/snippets/guide/state/entity-cache/stored-users-cache.ts#stored-users-cache

There is no `storage` option. The insertion reads the abstract
`StoragePersister`, which the application provides **once**
(`LocalStoragePersister` or `SessionStoragePersister`):

<<< @/tests/snippets/guide/state/entity-cache/stored-users-cache.ts#provide-persistence

Without that provider the service that declares the cache has an unprovided
dependency, and a route or a component that uses it does not compile
(`Missing provider for the StoragePersister service in path: "…"`).

- **What is kept:** the whole cache, as JSON (entities must be serializable),
  each time a query changes it, and nothing before a query wrote. It expires as
  one: `keepStoredFor` (5 minutes by default) counts from the last change.
- **What a restored entity is:** a seed, like any cached one. A detail shows it
  while its query loads, and the loader still runs. It never gives a query a
  value or a status (a list still loads its own rows), and it never replaces an
  entity that a query received since.
- **On the server:** nothing is kept and nothing is read, and the persister is
  not asked for. On a server platform the storage is a memory one, thrown away
  with the request; without a platform and without a `window`, the browser
  boundary refuses (`Browser boundary "window" is not available outside a
browser environment.`). The insertion does nothing in both.
- Do not add `insertQueryCache(craftUnique(...))` to the queries of the same
  entities: the cache is their shared copy.

### `asyncStateNode`

The seed answers `loading` where the data is displayed, as the rows of
[`insertPaginationPlaceholderData`](/guide/state/pagination-placeholder) do:
`entity` declares its source as _replaced_, so
[`asyncStateNode`](/guide/components/async-state-node) demands no `loading`
handler for it.

The seed answers `loading`, never an exception. `entity` carries the exception
codes of its query, as `currentPageStatus` does: a template that reads it must
answer them (`asyncStateNode(user, { exception: … })` or a `catchNode`), seed or
not.

One limit, measured: **composed with other insertions, it declares no source.**
On a query without an `identifier`, neither `craftPipe` nor `insertQueryPipe`
gives `insertEntityCache` the name of the query, so there is no name for `asyncStateNode` to relax. The codes still reach `entity`
there.

## Reloading when the user comes back

Four insertions reload a query for a reason of their own. They share one rule:
**`staleTime` says whether the data is fresh, whatever the reason to reload.**
While it is fresh they do nothing.

| Insertion                 | Reloads when…                                |
| ------------------------- | -------------------------------------------- |
| `insertReloadOnFocus`     | the window receives focus                    |
| `insertReloadOnVisible`   | the tab becomes visible (not just focused)   |
| `insertReloadOnReconnect` | the connection comes back (`online`)         |
| `insertReloadOn(source$)` | `source$` emits: a business trigger of yours |

Declare the cache first, then the policies, in the pipe: the policies read the
`isFresh` that `insertQueryCache` publishes.

```typescript
import {
  insertQueryCache,
  craftPipe,
  insertReloadOnFocus,
  insertReloadOnReconnect,
  insertReloadOnVisible,
} from '@craft-ts/core';

const todos = yield* query(
  'todos',
  { params: () => true, loader: loadTodos },
  function* (context) {
    yield* craftPipe(
      context,
      insertQueryCache({ staleTime: 30_000 }),
      insertReloadOnFocus,
      insertReloadOnVisible,
      insertReloadOnReconnect,
    );
  },
);
```

Visibility and network are different needs: a hidden tab still has its network,
and a lost connection says nothing about the tab. Compose only what you want.

**The event triggers, the state decides.** `insertReloadOnReconnect` checks that
`BrowserNavigator.onLine()` is `true` and `insertReloadOnVisible` that
`BrowserDocument.visibilityState()` is `'visible'`; neither waits for a
transition. An application opened _already_ offline, or in a tab _already_
hidden, never sees one — the first `online` or `visibilitychange` event is
enough. The listeners are registered through `CraftPlatform` (a no-op during
server-side rendering) and removed with the query.

`insertReloadOn` is the declarative escape hatch for any other trigger:

```typescript
import { craftPipe, insertQueryCache, insertReloadOn, query, source$ } from '@craft-ts/core';

const orderPlaced$ = source$('orderPlaced');

const stock = yield* query(
  'stock',
  { params: () => true, loader: loadStock },
  function* (context) {
    yield* craftPipe(
      context,
      insertQueryCache({ staleTime: 5_000 }),
      insertReloadOn(orderPlaced$),
    );
  },
);
```

Without `insertQueryCache` — or before anything was loaded — nothing is known to
be fresh and the policies reload, like `insertReloadInterval`. With a plain
`insertQueryCache()` (no `staleTime`, which defaults to `Infinity`) the data
never becomes stale: give it a `staleTime`.

A query with an `identifier` is supported: the policy looks at the freshness of
the entry the params currently select and reloads that entry.

### Migration: `insertReloadOnFocus` respects `staleTime`

`insertReloadOnFocus` used to reload on every focus, whatever the age of the
data. It now does nothing while the data is fresh.

```typescript
// Before — reloaded on every focus, even a second after the load
insertReloadOnFocus;

// After — reloads on focus only once the data is older than 30 s
yield* query(
  'todos',
  config,
  function* (context) {
    yield* craftPipe(
      context,
      insertQueryCache({ staleTime: 30_000 }),
      insertReloadOnFocus,
    );
  },
);
```

Nothing changes for a query without `insertQueryCache`: it still reloads on
every focus. To keep reloading on every focus next to a cache, use
`staleTime: 0`.

## Not losing an intention while offline

A mutation called without a network would fail and the intention would be
lost. `insertDeferWhenOffline()` keeps it, shows that it waits, and sends it
when the connection is back:

```typescript
import { insertDeferWhenOffline, mutation } from '@craft-ts/core';

const sendMessage = yield* mutation(
  'sendMessage',
  {
    method: (text: string) => ({ text }),
    identifier: ({ text }) => text,
    loader: function* ({ params }) {
      return yield* MessageApi.send(params);
    },
  },
  insertDeferWhenOffline(),
);

yield* sendMessage.isDeferring(); // a message waits for the network
yield* sendMessage.deferredCount(); // how many
yield* sendMessage.deferred(); // [{ identifier, params }, …], oldest first
```

The insertion only **reads**. There is no `flush`, `clear`, `retry` or `remove`:
the connection coming back is what sends, never a call. The policy is named
_defer_ because it states what happens to an intention, not how it is stored.

- **The state decides, the event wakes it up.** Whether to defer is read from
  `BrowserNavigator.onLine()` each time an attempt would start, so an app opened
  already offline defers too. The `online` event only makes the policy look at
  that state again; if it still says offline, nothing is sent.
- **A deferred intention is not an attempt.** `events$` emits nothing for it (no
  `started` that never settles), and the mutation stays `idle`, so
  `insertFormSubmit({ concurrency: 'exhaust' })` does not take a wait for the
  network for a submission in progress. When it is sent, `events$` reports
  `started`, then its `resolved`, `failed` or `cancelled`. Optimistic updates
  (`optimisticUpdate`) react to `started`: they apply when the intention is
  sent, not while it waits.
- **One intention per identity.** Without `identifier` a mutation keeps a single
  attempt, so only the latest deferred intention is kept. With an `identifier`,
  the latest intention of each identifier is kept and sent in the order the
  intentions were made.
- **Memory only.** Deferred intentions survive a lost connection, not a page
  reload. On the server nothing is deferred.

## Exceptions

`exceptions()` is split by **origin** and typed from the codes you declared —
`params` for what your `method` rejected before any request, `loader` for what
the request produced:

```typescript
import { craftException, query } from '@craft-ts/core';

const userQuery =
  yield* query('userQuery', {
    method: (value: string) =>
      value.length < 3
        ? craftException(
            { _tag: 'SEARCH_TERM_TOO_SHORT' },
            { min: 3, received: value.length },
          )
        : value,
    loader: function* ({ params }) {
      return params === 'forbidden'
        ? craftException({ _tag: 'USER_ACCESS_FORBIDDEN' }, { id: params })
        : { id: params, name: 'John Doe' };
    },
  });

yield* userQuery.call('ab');
yield* userQuery.hasException(); // true
(yield* userQuery.exceptions()).params?.SEARCH_TERM_TOO_SHORT;

yield* userQuery.call('forbidden');
(yield* userQuery.exceptions()).loader?.USER_ACCESS_FORBIDDEN;
```

Returning a `craftException` from `method` means the loader never runs — you
don't send a request you already know will fail.

`params` and `loader` are `undefined` when nothing failed there. With an
`identifier`, `loader` is a record of exceptions by identifier, empty when
nothing failed.

## Pitfalls

**Return `undefined` from `params` to disable the query.** This cancels the
current load, stops observing an active streaming result, and moves the query
to `idle`. Late results from the cancelled run cannot publish a new value or
change its status. Supplying defined params again starts a new run. Destroying
the owning scope also stops the query and its stream observation. A custom
stream producer must still use its `abortSignal` to close its own external
connections or timers. A loader that acquires something has
[the same duty](#releasing-what-a-loader-acquired).

**No value is available yet.** Check `hasValue()` or handle the `undefined`
result while the query is loading or in exception.

**Two queries do not share a request.** Each `query` declaration owns its own
resource, so two queries with the same params both run their loader, even while
one of them is in flight. To load once, declare the query in one
[service](/guide/app/craft-service) and read it from both places.

**`params` must be cheap and pure.** It runs inside a reactive computation; side
effects belong in the loader.

::: details Advanced — parallel queries by identifier
`identifier` keeps one resource per key, so several runs coexist instead of
replacing each other:

```typescript
import { CraftHttpClient, query } from '@craft-ts/core';

const userQuery =
  yield* query('userQuery', {
    method: (id: number) => id,
    identifier: (id) => id,
    loader: function* ({ params }) {
      return yield* CraftHttpClient.get(({ response }) => ({
        url: `/api/users/${params}`,
        success: response<User>(),
      }));
    },
  });

yield* userQuery.call(1);
yield* userQuery.call(2);

const first = userQuery.select(1);
first && (yield* first.value()); // user 1
const second = userQuery.select(2);
second && (yield* second.value()); // user 2
```

A query with an `identifier` keeps one in-memory entry per key. Add
`insertQueryCache({ staleTime, gcTime })` so a re-selected entry older than
`staleTime` is shown then reloaded, and an entry unselected for `gcTime` is
dropped. Give it a `craftUnique({ storeName, key })` identity first and the same
insertion also persists the entry ([Persistence](/guide/state/persistence)): one
`staleTime`, one meaning, in memory and in the storage. It publishes
`isFresh()` / `isFresh(id)` for the insertions that follow it.
`insertReloadInterval(ms)` reloads a query periodically.

To warm an entry without selecting it, compose the query with
[`insertQueryPrefetch`](/guide/state/pagination-placeholder#prefetch-the-next-page-without-selecting-it).
To drop the request of the entry you leave, and ask again when you come back,
compose it with
[`insertCancelOnLeave`](/guide/state/pagination-placeholder#drop-the-page-you-leave):
`cancelLoading()` stays the explicit gesture on one key and never loads by itself.
For a list that grows page after page, use
[`insertCumulativePages`](/guide/state/pagination-placeholder#load-more-cumulative-pages)
(not composable with a finite `gcTime`).
If the view shows several entries from this cache, keep only the ordered IDs
as view state and derive the rows from the query; do not mirror the payloads.

:::

::: details Advanced — typed HTTP exceptions
Loader exceptions are matched declaratively: each matcher yields predicates on
the response and returns a `craftException` when it recognises the failure.

```typescript
loader: function* ({ params }) {
  return yield* CraftHttpClient.get(({ response }) => ({
    url: `/api/users/${params}`,
    success: response<User>(),
    exceptions: [
      function* ({ status, code, content }) {
        if (!(yield* status(400))) return;
        if (!(yield* code('PASSWORD_REQUIRED'))) return;
        if (!(yield* content('Password is required'))) return;

        return craftException({
          _tag: 'PASSWORD_REQUIRED',
          scope: 'UsersFeatureForDependencies',
        });
      },
      function* ({ body, header }) {
        const payload = yield* body<{
          errors?: Array<{ field: 'password' }>;
        }>();

        if (!payload.errors?.some((error) => error.field === 'password')) return;
        if (!(yield* header('x-error-kind', 'validation'))) return;

        return craftException({
          _tag: 'VALIDATION_HEADER_ERROR',
          scope: 'UsersFeatureForDependencies',
        });
      },
    ],
  }));
}
```

Working source:
[exceptions demo](https://github.com/craft-ts/craft-ts/blob/main/apps/demo/src/app/examples/primitives/exceptions/exceptions.ts).
:::

::: details Advanced — yielding dependencies from `params`
`params` can be a generator, and so can an insertion. Services only this query
needs are attached with `.pipe(withProviders(...))`:

```typescript
import { craftExpose, query, withProviders } from '@craft-ts/core';

const userQuery =
  yield* query(
    'userQuery',
    {
      params: function* () {
        return yield* UserService.userId();
      },
      loader: function* ({ params: userId }) {
        return yield* UserApiService.get(userId);
      },
    },
    function* () {
      const queryTools = yield* QueryTools();
      yield* craftExpose('queryKey', `${queryTools.prefix()}:details`);
    },
  ).pipe(withProviders(() => [provideUserService(), provideUserApiService()]));
```

:::

::: tip Advanced — injectable writes
Insertion methods provide `injectQueryMethodRuntimeContext()`, and the query
value itself is published to `providePrimitiveResourceRuntimeObserver`. Both
expose `get`, `set`, `update`, and `patch`, so wrappers, WebMCP tools, and
other advanced patterns can seed or replace a result without going through the
insertion callback. See
[Anatomy of a primitive](/guide/concepts/primitive-anatomy#injectable-runtime-context).
:::

## See Also

- [Mutations](/guide/state/mutations) — the write side
- [Reacting to mutations](/guide/state/react-on-mutation)
- [Anatomy of a primitive](/guide/concepts/primitive-anatomy)

## Cancelling a load

A `query` aborts its load when `params` change or become `undefined`, on
`reload`, `cancelLoading()`, `set` or `update`, and when its owner is destroyed.
The aborted load publishes nothing: no value, no exception, no error state.

What that interrupts depends on what the loader calls:

- A [server function](/guide/app/server-functions#cancellation): **automatic**,
  its request is aborted and there is nothing to write.
- `CraftHttpClient` and a client made by `craftHttpClient`: **automatic for
  `GET` and `HEAD`**, nothing to write. Any other method is aborted only when
  the request has `signal: abortSignal`.
- A third-party SDK: give it the loader's signal through
  [`craftAwait`](#promise-based-sdks).

```ts
loader: function* ({ params }) {
  return yield* CraftHttpClient.get(({ response }) => ({
    url: `/users/${params}`,
    success: response<User>(),
  }));
},
```

A `POST`, `PUT`, `PATCH` or `DELETE` is left to finish: the browser could drop a
write the server has already processed. Its answer still reaches its exception
rules and the HTTP traces, but the abandoned load publishes nothing of it. When
such a request only reads, a search sent as a `POST` for instance, say so:

```ts
loader: function* ({ params, abortSignal }) {
  return yield* CraftHttpClient.post(({ response }) => ({
    url: '/users/search',
    payload: params,
    signal: abortSignal,
    success: response<User[]>(),
  }));
},
```

Aborting closes the connection, it does not undo what the server already did.

A `signal` written in the request config still applies: the request is aborted
by whichever of the two comes first. Your own signal, or a `timeout`, fails a
load that is still wanted with an `HttpError`, as anywhere else. A request cut
with its abandoned load answers nothing: it rejects, and no exception rule runs.

A request is only tied to its load while the loader runs. One kept after the
load succeeded can be sent later.

A `mutation` and an `asyncProcess` do not interrupt their HTTP requests unless
you pass them a signal: a superseded run, or a destroyed owner, leaves the
request to finish. Their server functions are not interrupted either: the server
could stop in the middle of a write. Do not pass `abortSignal` to a request that
writes. A server function called from a `query`
is aborted with it, so one that writes belongs in a `mutation` or an
`asyncProcess`.

## Promise-based SDKs

Use `craftAwait` inside a generator loader to await a third-party SDK or browser
API. Pass the loader's `abortSignal` to the SDK; rejected promises become typed
`CRAFT_PROMISE_REJECTED` exceptions.

An HTTP request does not need it: a loader already waits for the request it
returns, so write `return yield* CraftHttpClient.get(…)`. The
[`no-redundant-craft-await`](/guide/routing/oxlint-rules#return-an-http-request-without-craftawait)
Oxlint rule reports the wrapper.

```ts
loader: function* ({ params, abortSignal }) {
  return yield* craftAwait(() => sdk.search(params, { signal: abortSignal }));
},
```

## Releasing what a loader acquired

A camera, a socket or a lock obtained by a loader has to be given back when the
attempt is aborted: the owner is destroyed, `params` change, the query reloads,
`cancelLoading()` is called or an insertion writes the value. The signal is
aborted in all these cases, **including after the load succeeded**.

A `query` generator loader is **never resumed once aborted**. Neither the line
after `yield*` nor a `finally` around it runs, so a release written in either
place is skipped:

```ts
// ❌ `aborted` is always false here: an aborted loader never reaches this line.
loader: function* ({ abortSignal }) {
  const stream = yield* craftAwait(openCamera());
  if (abortSignal.aborted && !isCraftException(stream)) stopCamera(stream);
  return stream;
},

// ❌ Runs on success and on a rejected promise, not on abort.
loader: function* () {
  const lock = acquireLock();
  try {
    return yield* craftAwait(loadReport());
  } finally {
    lock.release();
  }
},
```

Hook the release on something that does not depend on the loader being resumed.

When the loaded value **holds** the resource, release it on the abort, and
register before the first `await`:

```ts
// ✅ Covers an acquisition still in flight and a resource already loaded.
loader: function* ({ abortSignal }) {
  const request = openCamera();
  abortSignal.addEventListener(
    'abort',
    () => void request.then(stopCamera, () => undefined),
    { once: true },
  );
  return yield* craftAwait(request);
},
```

The promise cannot be cancelled, so a resource still on its way is released when
it arrives. To give the resource back without leaving the screen, make `params`
return `undefined`.

When the load only **uses** the resource, release it when the work settles:

```ts
// ✅ Released once the request settles, aborted or not.
loader: function* () {
  const lock = acquireLock();
  const request = loadReport();
  void request.then(
    () => lock.release(),
    () => lock.release(),
  );
  return yield* craftAwait(request);
},
```

- With an `identifier`, each entry keeps its own attempt: selecting another one
  aborts nothing, and the resources are released with the owner.
- The loader of a retriggered `mutation` or `asyncProcess` run **is** resumed,
  because the work it started stays valid: there, reading `abortSignal.aborted`
  after `yield*` does work. One exception for `asyncProcess`: a retriggered run
  stops at its `craftSleep`, the one in progress and any it would reach later,
  so a debounce runs once. Destroying the owner still drops it while it is
  suspended on `craftSleep` or on `craftAwait(…, { cancel })`.

The [`no-dead-abort-check-in-query-loader`](/guide/routing/oxlint-rules#do-not-clean-up-after-the-fact-in-a-query-loader)
Oxlint rule reports both ❌ forms.
