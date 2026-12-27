# Insertions

An insertion is a generator function that receives a primitive's internals and
**yields** what to expose on it — exactly like a `craftService` factory. It is
how behaviour gets attached to state — and how it gets reused.

**Use one** whenever a primitive needs methods, computed values, or a ready-made
behaviour like storage persistence.
Every primitive accepts one insertion directly. For several insertions, hand
the context of that insertion to `craftPipe`; see
[Composing insertions](/guide/concepts/insertion-pipes).

## One syntax

An insertion is always `function* (context) { … }`. It never returns: its API
is the named primitives it yields.

```typescript
import { craftComputed, craftMethod, on$, state } from '@craft-ts/core';

const counter = yield* state('counter', 0, function* ({ state, update, set }) {
  yield* craftMethod('increment', () => update((count) => count + 1));
  yield* craftMethod('reset', () => set(0));
  yield* craftComputed('isOdd', function* () {
    return (yield* state()) % 2 === 1;
  });
  yield* on$(resetAll$, () => set(0));
});

counter.increment();
yield* counter.isOdd();
// counter has no member for the on$ listener
```

What the insertion yields decides what the primitive exposes:

| Yielded                                      | Exposed as                                    |
| -------------------------------------------- | --------------------------------------------- |
| `craftMethod('name', fn)`                    | `primitive.name(...)`, consumed with `yield*` |
| `craftComputed('name', …)`                   | `primitive.name`, a reactive reader           |
| `source$<T, 'name$'>('name$')`               | `primitive.name$(value)`, an emit method      |
| `craftExpose('name', value)`                 | `primitive.name`, any other value             |
| `state('name', …)`, `craftEffect('name', …)` | `primitive.name`                              |
| `on$(source, callback)`                      | nothing: a listener is never exposed          |
| `craftPrivate(…)`                            | nothing: created, kept internal               |

A name can be exposed only once per insertion. A value yielded later in the
same insertion can use an earlier one directly, without going through
`insertions`:

```typescript
yield* state('counter', 0, function* ({ update }) {
  const increment = yield* craftMethod('increment', () =>
    update((count) => count + 1),
  );
  yield* craftMethod('incrementTwice', function* () {
    increment();
    return increment();
  });
});
```

The insertion can also `yield*` services; their dependencies fold into the
enclosing graph, like any generator host. A `craftComputed` or generator method
must yield every reader it does not own — including this primitive's
`state()` / `update()`.

::: tip Name your sources
`source$<T>('name$')` cannot infer its name once `T` is given explicitly, so its
exposure would be untyped. Write `source$<T, 'name$'>('name$')`.
:::

## Library insertions

The library's insertions and the ones you write are the same shape, so they
compose in the same pipe:

```typescript
import {
  craftUnique,
  insertQueryCache,
  insertPaginationPlaceholderData,
  insertReactOnMutation,
  craftPipe,
  query,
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
      }),
      insertPaginationPlaceholderData({ initialValue: Array<User>() }),
    );
  },
);
```

The primitive types `context` first, so every member sees the query it extends,
`identifier` included.

### The cache of a query, and persistence

`insertQueryCache` is the cache of a `query`. Without an identity it is a pure
in-memory policy; with `craftUnique({ storeName, key })` first it also persists.
A `state`, a `mutation` or an `asyncProcess` persists with
`insertPersisted(craftUnique({ storeName, key }))`.

With a `staleTime`, `insertQueryCache` publishes `isFresh`, which the members
placed after it read from `context.insertions`:

```typescript
yield* query(
  'users',
  config,
  function* (context) {
    yield* craftPipe(
      context,
      insertQueryCache({ staleTime: 60_000 }), // exposes isFresh
      function* ({ insertions, reload }) {
        yield* craftMethod('refreshIfStale', () => {
          if (insertions.isFresh()) return; // do nothing while the data is fresh
          craftUse(reload());
        });
      },
    );
  },
);
```

`insertions.isFresh()` answers for the primitive (the selected entry of a query
with an `identifier`); `insertions.isFresh(id)` answers for one entry. Details in
[Persistence and cache](/guide/state/persistence#reading-freshness-isfresh).

::: warning Use `craftPipe` on an identified query
On a query with an `identifier`, `insertQueryPipe` refuses a member you write
yourself when it reads its context. `craftPipe` types it.
:::

::: tip A single insertion needs no pipe
Pass it directly:

```typescript
const user = yield* query('user', config, insertQueryCache({ … }));
```

:::

## Deep-yieldable collection items

When a component reads several properties from the same `forNode` item, expose
an explicit deep-yieldable view of the collection. The original collection
keeps its existing contract, while the named view gives the item callback lazy
readers for the item's properties:

Before:

```typescript
forNode(catalog.products, { track: (product) => product.id }, (product) =>
  article([
    span(function* () {
      return (yield* product()).category;
    }),
    span(function* () {
      return (yield* product()).name;
    }),
  ]),
);
```

After:

```typescript
import { insertDeepYieldable, state } from '@craft-ts/core';

const catalog = yield* state(
  'catalog',
  { products },
  insertDeepYieldable('products'),
);

forNode(
  catalog.deepYieldableProducts,
  { track: (product) => product.id },
  (product) => article([span(product.category), span(product.name)]),
);
```

`insertDeepYieldable('products')` leaves `catalog.products` unchanged and adds
`catalog.deepYieldableProducts`. `forNode` applies the item projection only to
the named deep reader; ordinary lists keep their existing `yield* item()`
contract. The `craft-ts/prefer-deep-yieldable-for-item` Oxlint rule warns when
the before pattern is repeated in a component template.

### Derived collections with multiple owners

Don't store a filtered view just to get a named insertion. If an address book and a
filter each own state, leave their rows in a `craftComputed`. Expose a read-only
rendering view of that computed from the model with `deepYieldable(function* ()
{ return yield* DirectoryView.rows(); })`. Pass that view to `forNode` and bind
its item properties directly; avoid repeating `deepYieldable(row)` in the
template. The selector still owns the same data and the track key stays stable.

## Deep projections of query values

When a query returns an object, use `insertDeepYieldableValue()` when its
properties are consumed by the template. The insertion targets `value` only,
so the primitive keeps its normal API while the resolved object exposes lazy,
yieldable property readers:

```typescript
import {
  insertDeepYieldableValue,
  query,
} from '@craft-ts/core';

const productQuery = yield* query(
  'productDetails',
  {
    method: (id: string) => id,
    loader: ({ params }) => api.getProduct(params),
  },
  insertDeepYieldableValue(),
);

// In a template: productQuery.value.name
// In a generator: yield* productQuery.value.name()
```

For an identified query, the same insertion is applied to the selected
resource values:

```typescript
const product = productQuery.select(productId);
if (product) {
  yield* product.value.name();
}
```

This is deliberately different from `insertDeepYieldable()`, which adapts the
primitive's root value and is still useful for object-valued `state`.

## Writing your own

There is nothing special about a library insertion. Yours is a function of the
same shape:

```typescript
const counter = yield* state(
  'counter',
  0,
  function* (context) {
    yield* craftPipe(
      context,
      function* ({ update, set }) {
        yield* craftMethod('increment', () => update((c) => c + 1));
        yield* craftMethod('reset', () => set(0));
      },
      function* ({ state }) {
        yield* craftComputed('isOdd', function* () {
          return (yield* state()) % 2 === 1;
        });
      },
    );
  },
);
```

Extract it to a named function the moment two primitives want the same
behaviour — that is the whole extension mechanism.

## What piping guarantees

Piping is strictly equivalent to attaching members one by one:

- members run **left to right**;
- each member sees the previous members' exposures on `context.insertions`;
- the exposures are the **union** of all members' — on a name conflict between
  members, the rightmost wins at runtime and the type is the **union** of the
  members' values (a member may expose the name conditionally, so the type
  cannot assume the rightmost one ran);
- tracked dependencies are the **union** of all members', so `ExtractDeps` sees
  every one;
- each member is **wrapped individually**, so correlation-id tracking and app
  snapshots observe them separately.

## Nesting

Pipes nest freely, including inside `insertSelect` — each level re-passes its
own context:

```typescript
const board = yield* state(
  'board',
  { ui: { activeColor: 'black' }, grid: createInitialGrid() },
  function* (context) {
    yield* craftPipe(
      context,
      insertPersisted(craftUnique({
        storeName: 'app',
        key: 'board',
      })),
      function* () {
        yield* source$<void, 'resetAll$'>('resetAll$');
      },
      insertSelect('grid', function* (gridContext) {
        yield* craftPipe(
          gridContext,
          function* ({ state, update }) {
            yield* craftMethod('addRow', () =>
              update((grid) => [...grid, createNextRow(grid)]),
            );
            yield* craftComputed('rowIndexes', function* () {
              return (yield* state()).map((_row, index) => index);
            });
          },
          insertSelect('row', function* ({ update }) {
            /* … */
          }),
        );
      }),
    );
  },
);
```

## Pitfalls

**Returning an object.** An insertion cannot return: `return { … }` throws,
and so does an arrow function returning an object. Yield what you expose. The
`craft-ts/no-insertion-return` Oxlint rule reports both, and
`craft-migrate-insertions` rewrites the old syntax (see
[Migrating insertions to yields](/guide/migration/insertions-yield)).

**Choosing the wrong pipe.** Prefer `craftPipe`: a
[typed pipe](/guide/concepts/insertion-pipes#typed-pipes) such as
`insertQueryPipe` is typed before the primitive and can reject correct code on a
query with an `identifier`.

**Exposing the same name twice.** Inside one insertion it throws. Between two
members of a pipe, the rightmost wins silently at runtime, and the name is
typed as the union of both values (`'fallback' | 2`). Name your exposures so
they don't collide.

::: details Why the context is explicit
It is what makes one universal pipe possible for all six primitives. The outer
`function* (context) { … }` insertion is contextually typed _by the primitive_,
so TypeScript knows the exact context shape before it resolves the `craftPipe`
call. Inline generators keep full contextual typing, higher-order factories
like `insertReactOnMutation(...)` match as before, and the primitive's
`Exceptions` inference is never degraded.
:::

## See Also

- [Anatomy of a primitive](/guide/concepts/primitive-anatomy)
- [Injectable runtime context](/guide/concepts/primitive-anatomy#injectable-runtime-context) —
  recovering `set` / `update` / `patch` from DI, including for WebMCP
- [Selecting](/guide/state/select) — `insertSelect` and nested insertions
- [Reacting to mutations](/guide/state/react-on-mutation)
