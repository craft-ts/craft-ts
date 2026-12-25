# Query params belong to their route

<<< @/tests/snippets/guide/testing/architecture/query-params-route-ownership.spec.ts#example

`assertQueryParamsRouteOwnership` keeps URL-backed state within the route that
owns the URL. It accepts two forms: declare a `queryParams` in the route's `queryParams`
array, or declare `queryParams` in a `providedIn: 'toProvide'` service that the route
provides. The
service is mounted with the route's `.withProviders(...)`.

## Before — global or component-local URL state

This service can outlive the route whose URL it reads:

```typescript
const { SearchFilters } = craftService(
  { name: 'SearchFilters', providedIn: 'global' },
  function* () {
    return yield* queryParams('filters', {
      state: { page: { fallbackValue: 1, codec: numberCodec } },
    });
  },
);
```

A `queryParams` primitive created in a component setup has the same ownership
problem: its lifetime follows the component rather than the route.

## After — declare it on the route

```typescript
const searchFilters = queryParams('filters', {
  state: { page: { fallbackValue: 1, codec: numberCodec } },
});

craftRoute('search', {
  // ...
  queryParams: [searchFilters],
});
```

The page reads it with `yield* searchFilters()`; the route creates the state for
its own URL and `RouteCheckedDI` knows it provides it.

## After — use a route-provided service

```typescript
const { SearchFilters, provideSearchFilters } = craftService(
  { name: 'SearchFilters', providedIn: 'toProvide' },
  function* () {
    return yield* queryParams('filters', {
      state: { page: { fallbackValue: 1, codec: numberCodec } },
    });
  },
);

craftRoute('search', {
  // ...
}).withProviders(() => [provideSearchFilters()]);
```

That keeps both the URL state and its configured service at the route boundary.
The first form is the one to prefer: it types `navigate({ to, queryParams })`
with the route's keys and needs no service of its own.

## Intentional exceptions

Pass a narrow allow list entry to the assertion for exceptional URL state that
is intentionally shared outside one route:

```typescript
assertQueryParamsRouteOwnership(graph.graph, {
  allow: [{ name: 'locale', file: 'src/app/locale.ts' }],
});
```

Entries match the primitive's declared name and may include a relative source
file to limit the exception further.

## Why this is a graph rule

The declaration may be in one file and its provider in a route file. The graph
checks the `provides` relationship, including `.withProviders(...)`, so the
assertion proves the actual route ownership rather than just the service's
local syntax.
