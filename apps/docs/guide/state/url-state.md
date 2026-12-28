---
description: "Keep filters or pagination in the query string with queryParams, and read path segments with pathParams."
---

# URL state: `queryParams` and `pathParams`

`queryParams` is a state whose home is the URL's query string. Reading and
writing look like any other state; the address bar follows, and so does the back
button.

**Use it when** the value should survive a refresh and be shareable by copying
the link: filters, pagination, a selected tab.
**Not when** the value is ephemeral or private — that's
[`state`](/guide/state/local-state).

::: tip No synchronisation code
There is no effect to write and no `ActivatedRoute` subscription. If you find
yourself syncing a `state` with the URL, you want this primitive instead.
:::

## The common case

```typescript
import { queryParams, queryParamCodec, craftExpose } from '@craft-ts/core';

const pagination =
  yield* queryParams(
    'pagination',
    {
      state: {
        page: { fallbackValue: 1, codec: queryParamCodec.integer() },
        showArchived: { fallbackValue: false, codec: queryParamCodec.boolean() },
      },
    },
    function* ({ set, update, patch, reset }) {
      yield* craftExpose('set', set);
      yield* craftExpose('update', update);
      yield* craftExpose('patch', patch);
      yield* craftExpose('reset', reset);
    },
  );

// In a tracked generator: a read is consumed with yield*.
yield* pagination(); // { page: 1, showArchived: false }
yield* pagination.page(); // 1

pagination.patch({ showArchived: true }); // navigates to ?showArchived=true
pagination.set({ page: 4, showArchived: false });
pagination.update((current) => ({ ...current, page: current.page + 1 }));
pagination.reset();
```

`?page=3&showArchived=true` becomes `{ page: 3, showArchived: true }` on load.

## What a write touches in the URL

A `queryParams` governs **only its own keys**. Writing it keeps the other
parameters of the URL, whoever declared them, so two `queryParams` on the same
route do not erase each other. A key that goes back to its `fallbackValue`
leaves the URL.

```typescript
// URL: /?q=craft. `view` and `search` expose `set`, as `pagination` does above.
view.set({ tab: 'visual' }); // /?q=craft&tab=visual
search.set({ q: '' }); //       /?tab=visual
```

`queryParamsHandling` changes this, on the declaration or on one call:

| Value               | Effect                                             |
| ------------------- | -------------------------------------------------- |
| `'merge'` (default) | Writes the own keys, keeps the others.             |
| `'preserve'`        | Leaves the query string untouched.                 |
| `''`                | Replaces the whole query string with the own keys. |

## History and write frequency

A write **replaces** the current history entry by default, so typing in a
filter does not fill the back button. The local state always changes at once;
only the URL write follows these options, on the declaration or on one call:

| Option                    | Effect                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------- |
| `history: 'replace'`      | Default. Rewrites the current entry.                                                    |
| `history: 'push'`         | Adds an entry per write (`replaceUrl: false` is an alias).                              |
| `limitUrlUpdates`         | `queryParamsDebounce(ms)` or `queryParamsThrottle(ms)`: rate-limits the URL write only. |
| `skipLocationChange`      | Updates the router without touching the address bar.                                    |
| `preserveFragment: false` | Drops the `#fragment` on write.                                                         |

```typescript
import { craftExpose, queryParams, queryParamCodec, queryParamsDebounce } from '@craft-ts/core';

const search =
  yield* queryParams(
    'search',
    {
      state: { q: { fallbackValue: '', codec: queryParamCodec.string() } },
      limitUrlUpdates: queryParamsDebounce(300), // the URL follows 300 ms after the last keystroke
    },
    function* ({ set }) {
      yield* craftExpose('set', set);
    },
  );

search.set({ q: 'craft' }, { history: 'push' }); // this one gets its own entry
```

The last state wins. A pending debounced or throttled write is dropped when the
owner of the `queryParams` is destroyed, so it never lands on the next route.

### App-wide defaults

`withQueryParamsDefaults` sets these options for every `queryParams` of the app.
A declaration overrides it, and a call overrides the declaration.

```typescript
import { provideCraftRouter, queryParamsThrottle, withQueryParamsDefaults } from '@craft-ts/core';

provideCraftRouter(
  routes,
  withQueryParamsDefaults({
    history: 'replace',
    limitUrlUpdates: queryParamsThrottle(100),
    // Last hook before the URL is written: sorted keys give canonical URLs.
    processUrlSearchParams: (params) =>
      Object.fromEntries(Object.entries(params).sort(([a], [b]) => a.localeCompare(b))),
  }),
);
```

It accepts `history`, `limitUrlUpdates`, `queryParamsHandling`,
`preserveFragment` and `processUrlSearchParams`.

## Path parameters

Use `pathParams` for a dynamic segment such as `:userId` or `:page`. Unlike
`queryParams`, each path parameter is declared on its route, because its name
and codec are part of that route's URL contract.

```typescript
import {
  craftException,
  craftMethod,
  craftRoute,
  craftRoutes,
  pathParams,
  type PathParamsCodec,
} from '@craft-ts/core';
import { loadCraftComponent } from '@craft-ts/component';

const positiveIntegerCodec: PathParamsCodec<number> = {
  decode(raw) {
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 1) {
      return craftException({ _tag: 'INVALID_PAGE', scope: 'parse' }, { raw });
    }
    return value;
  },
  encode(value) {
    return String(value);
  },
};

export const pagePathParam = pathParams(
  'page',
  { codec: positiveIntegerCodec, fallbackValue: 1 },
  function* ({ value, set }) {
    yield* craftMethod('nextPage', function* () {
      return yield* set(value() + 1);
    });
  },
);

export const { usersRoutes } = craftRoutes('users', [
  craftRoute('users/:userId/page/:page', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./users.page')).then((m) => m.UsersPage),
    ),
    pathParams: { userId: pathParams('userId'), page: pagePathParam },
  }),
]);
```

Without a codec, the primitive reads and writes the URL segment as a `string`,
and `fallbackValue` is refused: there is nothing to decode.
With a codec, `value()` and `set(...)` use the decoded type. The route record's
keys must match dynamic segment names. Optional segments (`:page?`) continue to
use the existing raw parameter helpers; `pathParams` does not bind optional
segments yet.

`set` and `update` replace only the selected segment and preserve the other path
segments, query string, and fragment. Unlike `queryParams`, they add a history
entry by default; `{ replaceUrl: true }` replaces the current entry. `skipLocationChange` is also
available in the same options object.

When `fallbackValue` is present, a decode failure uses that value and remains
available through `hasException()` and `exception()`. Without a fallback, the
route's exception handlers receive a codec-returned `craftException`, or a
`PathParamDecodeError` when `decode` throws. This happens before the route
component consumes the decoded value. An encode failure is normalized to
`PathParamEncodeError` before the URL changes.

`pathParams(...)` returns a definition. The route that lists it creates the
primitive for its own URL, and a service of the page reads it where it needs it,
importing the definition from its own file: `const page = yield* pagePathParam()`.
A page that reads a definition its route does not list is refused at compile
time. App-level services cannot read it; they pass destination parameters
explicitly:

```typescript
import { CraftRouter } from '@craft-ts/core';

yield* CraftRouter.navigate({
  to: 'users/:userId/page/:page',
  params: { userId, page: 3 }, // `page` is decoded here; the codec writes "3"
});
```

`CraftRouterLink`, `navigate`, `createUrlTree` and `redirectTo` all take the
decoded value, for the route that declares the parameter and for its children.
Pass `3`, not `'3'`: the codec writes the URL.

Links learn the type from the registered paths. `typeof appRoutes.META_PATHS`
carries it. A registry written by hand must state the definition, otherwise the
parameter stays a `string`; `AssertCraftRouteRegistry` reports a missing one:

```typescript
type AppRouteRegistry = CraftRouteRegistry<
  AppRoutePath,
  { 'users/:userId': { pathParams: { userId: typeof userIdPathParam } } }
>;
```

Routes that do not declare `pathParams` keep their existing raw parameter
helpers and `params` remain strings.

## Path segments are encoded for you {#path-encoding}

The router encodes a path parameter when it writes the address and decodes it
once when it reads it, in the browser and on the server. `navigate({ to:
'files/:name', params: { name: 'a/b' } })` writes `/files/a%2Fb`, one segment,
and the page reads `'a/b'`. A codec receives and returns plain text: it has no
`encodeURIComponent` or `decodeURIComponent` to call. A malformed escape such as
`/files/100%` is read as written.

Two values cannot be a path segment: `.` and `..`. Browsers resolve them as
folders, even encoded, so `/files/..` opens `/`. Refuse them in the codec when
the value comes from a person, or carry it in a query parameter.

A static segment may hold any character: `{ path: 'café' }` matches the address
`/caf%C3%A9` the browser shows. `navigateByUrl` and `redirectUrl` take an
address, so write it encoded, as in a link.

## Query string codecs are mandatory

A URL only holds strings, so every query parameter declares how it converts both ways.
The decoded type is your application type; the encoded one is what appears in the
address bar.

`fallbackValue` is what you get when the parameter is absent — which is why the
state type is never `undefined`. A value equal to its fallback leaves the URL.

### Built-in codecs

`queryParamCodec` covers the usual cases. An invalid value never throws: it
returns a `QueryParamDecodeError`, so the state keeps its fallback and the
failure shows in `exceptions()`.

| Codec                             | State type        | In the URL                     |
| --------------------------------- | ----------------- | ------------------------------ |
| `string()`                        | `string`          | as is                          |
| `integer()`                       | `number`          | `?page=3`                      |
| `float()`                         | `number`          | `?ratio=0.5`                   |
| `boolean()`                       | `boolean`         | `true` / `false`               |
| `literal(['asc', 'desc'])`        | `'asc' \| 'desc'` | one of the listed strings      |
| `numberLiteral([10, 25, 50])`     | `10 \| 25 \| 50`  | one of the listed numbers      |
| `isoDate()`                       | `Date`            | `2026-12-22`                   |
| `isoDateTime()`                   | `Date`            | `2026-12-22T08:00:00.000Z`     |
| `timestamp()`                     | `Date`            | milliseconds since the epoch   |
| `index()`                         | `number`, from 0  | from 1: state `0` is `?page=1` |
| `arrayOf(codec, separator = ',')` | `T[]`             | `?tags=a,b`                    |
| `nativeArrayOf(codec)`            | `T[]`             | repeated key: `?tag=a&tag=b`   |
| `json(validate)`                  | `T`               | `JSON.stringify` of the value  |

```typescript
import { queryParamCodec as c } from '@craft-ts/core';

const filters =
  yield* queryParams('filters', {
    state: {
      page: { fallbackValue: 0, codec: c.index() }, // offset = page * pageSize
      sort: { fallbackValue: 'asc', codec: c.literal(['asc', 'desc']) },
      tags: { fallbackValue: [], codec: c.nativeArrayOf(c.string()) },
      since: { fallbackValue: new Date(0), codec: c.isoDate() },
    },
  });
```

`index()` lets the business code count pages from 0 (`items.slice(page * size)`)
while the address bar shows `?page=1` for the first one. Use `integer()` when
your API already expects the first page to be `1`.

`json(validate)` takes a function returning the value (or a `craftException`),
or any synchronous [Standard Schema](https://standardschema.dev) such as a Zod
or Valibot schema. An asynchronous schema is refused as a decode error.

### Custom codecs

A codec is a `{ decode, encode, eq? }` object. Codecs stay synchronous because
they run inside the reactive URL computation. `decode` receives a `string`, or a
`string[]` when the key is repeated in the URL; `encode` may return a
`string[]` to write a repeated key.

```typescript
const csv = {
  decode: (raw: string | string[]) =>
    (Array.isArray(raw) ? raw.join(',') : raw).split(',').filter(Boolean),
  encode: (value: string[]) => value.join(','),
  // Without eq, a fallback is compared with ===: an array or a Date equal to
  // its fallback would still be written to the URL.
  eq: (a: string[], b: string[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]),
};
```

The built-in codecs for dates and arrays already provide `eq`.

## Effect Schema adapter

When the application already uses Effect Schema, keep `queryParams` as the URL
owner and adapt the schema's synchronous entry points. This keeps URL parsing
typed without introducing a second URL primitive:

```typescript
import { Schema } from 'effect';

const Search = Schema.String;
const searchCodec = {
  decode: Schema.decodeUnknownSync(Search),
  encode: Schema.encodeSync(Search),
};

const filters =
  yield* queryParams('filters', {
    state: {
      search: { fallbackValue: '', codec: searchCodec },
    },
  });
```

Use the same adapter shape for numbers, booleans, dates, enums and arrays. A
transformation schema is useful when the URL representation differs from the
value used by the component; its `decode` and `encode` functions must still be
synchronous. Missing values use `fallbackValue`, malformed values keep that
fallback and expose `QueryParamDecodeError`, and `reset()` removes the keys
from the URL. This covers the common filter, sort and pagination cases while
preserving stable serialization in one place.

There is deliberately no `queryParamsEffect`: URL synchronisation belongs to
Craft, while an Effect query or loader reacts to the resulting typed state.

## Custom methods

```typescript
yield* queryParams(
    'pagination',
    {
      state: {
        page: { fallbackValue: 1, codec: queryParamCodec.integer() },
        pageSize: { fallbackValue: 10, codec: queryParamCodec.integer() },
      },
    },
    function* ({ state, patch }) {
      yield* craftMethod('nextPage', function* () {
        const current = yield* state();
        return yield* patch({ page: current.page + 1 });
      });
      yield* craftMethod('previousPage', function* () {
        const current = yield* state();
        return yield* patch({ page: current.page - 1 });
      });
      yield* craftMethod('setPageSize', function* (pageSize: number) {
        return yield* patch({ pageSize, page: 1 });
      });
    },
  );
```

## Feeding a query

The point of URL state is usually to drive a fetch. Read it from the query's
`params`:

```typescript
import { CraftHttpClient, query } from '@craft-ts/core';

yield* query('tasksQuery', {
  params: function* () {
    return { page: yield* pagination.page() };
  },
  loader: function* ({ params }) {
    return yield* CraftHttpClient.get(({ response }) => ({
      url: `/api/tasks?page=${params.page}`,
      success: response<Task[]>(),
    }));
  },
});
```

One direction of data flow: click → URL → loader → view.

## Decode failures

A `decode` that throws keeps the fallback value rather than corrupting your
state, and surfaces the failure:

```typescript
if (yield* mode.hasException()) {
  const exceptions = yield* mode.exceptions();
  exceptions.list;
  exceptions.parse.mode?._tag; // 'QueryParamDecodeError'
  exceptions.parse.mode?.payload;
}
```

An encode failure raises `QueryParamEncodeError` before router navigation starts.

## Pitfalls

**Every query parameter needs a `codec`** — there is no implicit string passthrough.

**Methods bound to a source with `on$` are not exposed** on the result, same as
every primitive.

::: details Advanced — declaring query params on the route
Route-owned query parameters can be declared inline in the route. `craftRoutes` returns a typed
helper named from the definition, which a page reads with `yield*`:

```typescript
export const { demoRoutes, PaginationQueryParams } = craftRoutes('demo', [
  craftRoute('query-params', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./qp-list-with-pagination')).then(
        ({ default: component }) => component,
      ),
    ),
    queryParams: [
      queryParams('pagination', {
        state: {
          page: { fallbackValue: 1, codec: queryParamCodec.integer() },
          pageSize: { fallbackValue: 4, codec: queryParamCodec.integer() },
        },
      }, function* ({ patch, state }) {
        yield* craftMethod('nextPage', function* () {
          const current = yield* state();
          return yield* patch({ page: current.page + 1 });
        });
        yield* craftMethod('previousPage', function* () {
          const current = yield* state();
          return yield* patch({ page: current.page - 1 });
        });
        yield* craftMethod('updatePageSize', function* (pageSize: number) {
          return yield* patch({ pageSize, page: 1 });
        });
      }),
    ],
  }),
]);
```

A service of the page reads the generated helper:

```typescript
const pagination = yield* PaginationQueryParams();
```

The route creates the state for its own URL and provides it to the page it
renders, so `RouteCheckedDI` and `ValidateCascadeRoutesFile` refuse a page that
reads a definition its route does not list. A route can list several
definitions, one set of keys each; two definitions of one route cannot own the
same key (a compile error naming the key and both definitions), and none can use
`queryParamsHandling: ''`, which would erase the keys of the others. The keys
type `navigate({ to, queryParams })` for that route, with their decoded values:
the definition's codec encodes them and a value equal to its fallback is left
out of the URL.

```typescript
yield* CraftRouter.navigate({ to: 'query-params', queryParams: { page: 2 } });
// → /query-params?page=2 ; { page: 1 } gives /query-params
```

A raw string is still accepted, as is, for a key whose fallback is not a string. Use direct `yield* queryParams(...)` for URL state owned by a service rather than by a route.
Read more in [route providers](/guide/routing/route-providers#route-params).

Working source:
[exception-query-params.ts](https://github.com/craft-ts/craft-ts/blob/main/apps/demo/src/app/examples/primitives/exceptions/exception-query-params.ts).
:::

::: details Advanced — yielding dependencies
The insertion can be a generator, so a rule can come from a service:

```typescript
yield* queryParams(
    'pagination',
    { state: { page: { fallbackValue: 1, codec: queryParamCodec.integer() } } },
    function* ({ patch, state }) {
      yield* craftMethod('nextPage', function* () {
        const current = yield* state();
        // A reactive member is read when it is yielded: this is the
        // current maximum, not the one from when the query params were built.
        if (current.page >= (yield* PaginationRules.maxPage())) return;
        return yield* patch(({ page }) => ({ page: page + 1 }));
      });
    },
  );
```

:::

::: tip Advanced — injectable writes
Insertion methods provide `injectQueryParamsMethodRuntimeContext()`, and the
URL state itself is published to `providePrimitiveResourceRuntimeObserver`.
Both expose `get`, `set`, `update`, and `patch` for wrappers, WebMCP tools,
and other advanced patterns. See
[Anatomy of a primitive](/guide/concepts/primitive-anatomy#injectable-runtime-context).
:::

## See Also

- [Local state](/guide/state/local-state) — for non-URL state
- [query](/guide/state/server-state) — consuming URL state from a loader
- [Anatomy of a primitive](/guide/concepts/primitive-anatomy)
