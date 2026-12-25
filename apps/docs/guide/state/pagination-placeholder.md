# Pagination placeholders

`insertPaginationPlaceholderData` keeps the previous page on screen while the
next one loads, so paging through a list never flashes an empty state.

**Use it when** a query is paginated with an `identifier` per page.
**Not when** you just want to avoid a flicker on a non-paginated query — a query
already keeps its previous value while loading, with no configuration
([query](/guide/state/server-state)).

```typescript
import { insertPaginationPlaceholderData } from '@craft-ts/core';
```

## The common case

It is a **higher-order insertion**: call it with a config and pass the result to
`query`. `config.initialValue` is both the default value and the page type —
which is why `currentPageData` is a `Signal<T>` that is **never `undefined`**.

```typescript
import { CraftHttpClient, query, state } from '@craft-ts/core';

const pagination = yield* state('pagination', 1);

const userQuery = yield* query(
  'userQuery',
  {
    params: pagination,
    identifier: (params) => '' + params,
    loader: function* ({ params }) {
      return yield* CraftHttpClient.get(({ response }) => ({
        url: `/api/users?page=${params}`,
        success: response<User[]>(),
      }));
    },
  },
  insertPaginationPlaceholderData({ initialValue: [] as User[] }),
);

// Access the current page data (or placeholder data during loading)
const data = yield* userQuery.currentPageData();

// Check the loading status of the current page
const status = yield* userQuery.currentPageStatus();

// Determine if placeholder data is being shown
const isPlaceholder = yield* userQuery.isPlaceHolderData();

// Get the current page identifier
const identifier = yield* userQuery.currentIdentifier();
```

## Returned Properties

| Property            | Type                          | Description                                                                                                                                 |
| ------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `currentPageData`   | `Signal<T>`                   | The data for the current page, or placeholder data from the previous page during loading. Falls back to `initialValue` (never `undefined`). |
| `currentPageStatus` | `Signal<CraftResourceStatus>` | The status of the current page (`'idle'`, `'loading'`, `'reloading'`, `'resolved'`, `'local'`, `'exception'`). Never suspends               |
| `isPlaceHolderData` | `Signal<boolean>`             | `true` when showing previous page data as a placeholder                                                                                     |
| `currentIdentifier` | `Signal<string>`              | The identifier of the current page                                                                                                          |

## Prefetch the next page without selecting it

Compose the placeholder insertion with `insertQueryPrefetch` on the same
indexed `query`. The placeholder decides **what to show** while the selected
page loads. The prefetch policy decides **which request to warm** based on that
page's resolved value. Neither insertion owns the user's page selection.

```typescript
yield* query(
  'projects',
  { params, identifier, loader },
  function* (context) {
    yield* craftPipe(
      context,
      insertPaginationPlaceholderData({ initialValue: emptyProjectPage }),
      insertQueryPrefetch<{ page: number }, ProjectPage>({
        next: ({ params, value }) =>
          value.hasMore ? { page: params.page + 1 } : undefined,
      }),
    );
  },
);
```

`next` is a pure function. Return `undefined` to stop. The insertion reuses the
query's loader and caches by its identifier. It skips any existing entry for
the target key, including an in-flight or failed entry. A prefetched page
does not drive the policy until selected: no speculative chain of requests.
A prefetch does not write `params`, navigate, or apply a freshness policy.
Use [route query params](/guide/testing/architecture/query-params-route-ownership)
for a page number that should survive a reload or browser Back.

## Drop the page you leave

A `query` with an `identifier` keeps one resource per key and never abandons
one. Select page 2, then page 3 at once, and **both** requests run to the end
and land in the cache. `insertCancelOnLeave()` is the policy for a list where
only the page on screen matters, a `switchMap` per key:

<<< @/tests/snippets/guide/state/cancel-on-leave/projects.spec.ts#cancel-on-leave

- A page **left while it loads for the first time** is aborted and goes back to
  `idle`, with no value. It asks again when it becomes the current page.
- A page **left while it reloads** goes back to the value it held before the
  reload, and stays there: a page that holds a value is never asked again by
  this insertion, as without it.
- A page that already answered, or failed, is left alone.
- A quick round trip (page 1, page 2, page 1 before page 2 answered) leaves one
  request alive: the aborted answers are never published.

`select(key).cancelLoading()` keeps its contract: it is an explicit gesture on one
key and never loads anything by itself. `insertCancelOnLeave()` is the policy that
decides, for the key you leave, to cancel it and to bring it back.

Two things to know:

- **Answer a page while it is the current one.** A page left before its first
  answer is `idle` and empty; `select(key)` is typed as never idle, so no `idle`
  handler of an [`asyncStateNode`](/guide/components/async-state-node) accepts
  it, and a node that stays mounted on that page throws
  `CraftUnhandledPendingError`. Mount the node of a page with an `ifNode` on the
  current key, or read `currentPageStatus`, which never suspends.
- **The identifier is the identity of the page.** The request a page asks again
  is the one it was first asked with: an identifier has to carry every param
  the loader reads.

## Load more: cumulative pages

For a list that grows page after page, do not gather the pages yourself.
A `query` with an `identifier` already keeps every page it loaded alive, and
`insertCumulativePages` only adds an **order** and a declared **extent**.

Before — the pages are accumulated by hand, a mirror of the query:

```typescript
import { craftEffect, craftMethod, query, state } from '@craft-ts/core';

const page = yield* state('page', { cursor: 0 }, function* ({ set }) {
  yield* craftMethod('goTo', (cursor: number) => set({ cursor }));
});
// mirrors the query value: forbidden
const rows = yield* state('rows', [] as Row[], function* ({ update }) {
  yield* craftMethod('append', (more: Row[]) => update((all) => [...all, ...more]));
});
const feed = yield* query('feed', { params: page, loader });
yield* craftEffect('collectRows', function* () {
  const value = yield* feed.value();
  if (value) yield* rows.append(value.rows);
});
loadMore.onVisible(function* () {
  const next = (yield* feed.value())?.nextCursor;
  if (next !== undefined) yield* page.goTo(next); // imperative trigger
});
```

After — the extent is declared, the items are derived:

```typescript
import { craftAwait, insertCumulativePages } from '@craft-ts/core';

const feed = yield* query(
  'feed',
  {
    method: (params: FeedParams) => params,
    identifier: ({ cursor }) => String(cursor),
    loader: function* ({ params }) {
      return yield* craftAwait(loadFeed(params.cursor));
    },
  },
  insertCumulativePages({
    next: ({ value }: { params: FeedParams; value: FeedPage }) =>
      value.nextCursor === undefined ? undefined : { cursor: value.nextCursor },
    items: (feedPage) => feedPage.rows,
  }),
);

yield* feed.call({ cursor: 0 }); // the first page

const rows = yield* feed.items(); // readonly Row[], every page in order
const more = yield* feed.hasFurtherPages();
const loading = yield* feed.isExtending();
// "Load more": yield* feed.extend()
```

| Output            | Type                   | Description                                                      |
| ----------------- | ---------------------- | ---------------------------------------------------------------- |
| `pages`           | `Signal<readonly P[]>` | The pages of the extent, in the order asked for, once loaded     |
| `items`           | `Signal<readonly I[]>` | The items of those pages, concatenated                           |
| `hasFurtherPages` | `Signal<boolean>`      | `false` when `next` returns `undefined` for the last page        |
| `isExtending`     | `Signal<boolean>`      | `true` while a page added by `extend` is loading (not the first) |
| `extend`          | `() => void`           | Adds the next page to the extent                                 |

`next` has the contract of `insertQueryPrefetch`. `items` is optional when a page
is itself a list. `extend` is a write of the extent state, like
`queryParams.patch`: it sets the query params to the next request and the query
loads it **because its params changed**. It never reloads anything and is not a
`fetchNextPage`. Changing the params any other way (calling the query with a new
filter) starts a new extent.

The requests can come from a `method`, as above, or from `params`: a craft
`state`, a function, a generator, or a writable signal. They then give the first
page. Read-only `params` are not modified: the query keeps the request made by
`extend` beside them, until they change. A query connected to a source cannot be
extended.

**Header-driven pagination (`Link`).** `next` stays a pure function of the decoded
page: the HTTP `decode` reads the header and puts the cursor in the page
(`response({ decode: (body, { headers }) => ({ rows: body, nextCursor: … }) })`,
see [schema validation](/guide/state/schema-validation)), and `next` reads
`value.nextCursor`. `next` never sees raw headers.

**`gcTime` is refused.** `insertQueryCache({ gcTime })` destroys the entries that
are not selected, and in cumulative pagination every page but the last is
unselected: it would destroy the pages on screen. Composing the two, in either
order, throws when the query is created. Keep `staleTime`, drop `gcTime`.

## Custom Outputs (`build` callback)

Pass an optional second argument to attach your own computed values or methods next to
the pagination outputs. Its helpers (`state`, `set`, `update`, `patch`) are scoped to the
**current page** (the displayed data), so mutations only affect the page the user is
looking at — other cached pages are left untouched.

```typescript
import { craftComputed, craftMethod } from '@craft-ts/core';

const usersQuery = yield* query(
  'usersQuery',
  {
    params: pagination,
    identifier: (params) => `${params.page}-${params.pageSize}`,
    loader: function* ({ params }) {
      return yield* ApiService.getDataList(params);
    },
  },
  insertPaginationPlaceholderData(
    { initialValue: [] as Data[] },
    function* ({ state, settledState, set }) {
      // a computed derived from the current page
      yield* craftComputed('totalOfUnCompletedData', function* () {
        return (yield* state()).filter((d) => !d.completed).length;
      });
      yield* craftComputed('settledCount', function* () {
        return (yield* settledState()).length;
      });
      yield* craftMethod('markAsCompleted', function* (id: string) {
        const current = yield* state();
        return yield* set(
          current.map((d) => (d.id === id ? { ...d, completed: true } : d)),
        );
      });
    },
  ),
);

yield* usersQuery.totalOfUnCompletedData(); // number
yield* usersQuery.markAsCompleted('42');
```

The `build` context exposes:

| Helper         | Type                          | Description                                                                                 |
| -------------- | ----------------------------- | ------------------------------------------------------------------------------------------- |
| `state`        | yieldable reader for `T`      | The current page data (or `initialValue`)                                                   |
| `settledState` | generator reader for `T`      | The current page data only when loaded; suspends during the first load or a page transition |
| `set`          | yieldable write returning `T` | Replace the current page data (no-op if not loaded)                                         |
| `update`       | yieldable write returning `T` | Update the current page data from its previous value                                        |
| `patch`        | yieldable write returning `T` | Patch the current page data with a partial value                                            |

The pagination outputs (`currentPageData`, `currentPageStatus`, `isPlaceHolderData`,
`currentIdentifier`) are also available in the `build` context.

::: details A full paginated component

```typescript
import {
  button,
  craftComponent,
  div,
  forNode,
  ifNode,
  span,
} from '@craft-ts/component';
import {
  CraftHttpClient,
  craftComputed,
  craftMethod,
  craftService,
  insertPaginationPlaceholderData,
  query,
  state,
  withProviders,
} from '@craft-ts/core';

export const { UsersPage, provideUsersPage } = craftService(
  { name: 'UsersPage', providedIn: 'toProvide' },
  function* () {
    const page = yield* state('page', 1, function* ({ state, update, set }) {
      yield* craftMethod('next', () => update((value) => value + 1));
      yield* craftMethod('previous', function* () {
        const current = yield* state();
        return yield* set(Math.max(1, current - 1));
      });
      yield* craftComputed('isFirst', function* () {
        return (yield* state()) === 1;
      });
      yield* craftComputed('label', function* () {
        return `Page ${yield* state()}`;
      });
    });

    yield* query(
      'userQuery',
      {
        params: page,
        identifier: (page) => `page-${page}`,
        loader: function* ({ params }) {
          return yield* CraftHttpClient.get(({ response }) => ({
            url: `/api/users?page=${params}`,
            success: response<User[]>(),
          }));
        },
      },
      insertPaginationPlaceholderData({ initialValue: [] as User[] }),
    );
  },
);

export const UsersList = craftComponent('UsersList', () => [
  forNode(UsersPage.userQuery.currentPageData, { track: (user) => user.id }, (user) =>
    div(function* () {
      return (yield* user()).name;
    }),
  ),

  // `pagerSheet` is the page's sheet, from users-page.style.ts.
  div({ class: pagerSheet.bar }, [
    button('Previous', { click: UsersPage.page.previous, disabled: UsersPage.page.isFirst }, 'Previous'),
    span(UsersPage.page.label),
    button('Next', { click: UsersPage.page.next }, 'Next'),
  ]),

  ifNode(UsersPage.userQuery.isPlaceHolderData, () =>
    div({ class: pagerSheet.loading }, 'Loading new page…'),
  ),
]).pipe(withProviders(() => [provideUsersPage()]));
```

:::

## How it works

1. When the page parameters change, the insertion checks whether the new page's
   data is already cached.
2. If the new page is loading and has no data yet, it serves the previous page's
   data as a placeholder.
3. `isPlaceHolderData` tells you that is what is on screen — use it to dim the
   list or show a spinner.
4. Once the real data arrives, it switches over automatically.

## Pitfalls

**It needs an `identifier`.** Without one page identity, there is no "previous
page" to fall back to.

**`initialValue` defines the page type.** Passing `[]` untyped collapses
`currentPageData` to `never[]` — write `[] as User[]`.

**Mutating through the `build` helpers only affects the current page.** Other
cached pages are untouched, which is usually what you want, but means a global
change needs a reload.

## See Also

- [query](/guide/state/server-state) — the base primitive
- [Reacting to mutations](/guide/state/react-on-mutation)
- [Insertions](/guide/concepts/insertions)
