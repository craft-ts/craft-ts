# Typed insertion pipes

Each primitive accepts one insertion directly. When a primitive needs several
insertions, use the pipe named after that primitive:

| Primitive           | Typed pipe               |
| ------------------- | ------------------------ |
| `state`             | `insertStatePipe`        |
| `query`             | `insertQueryPipe`        |
| `mutation`          | `insertMutationPipe`     |
| `queryParams`       | `insertQueryParamsPipe`  |
| `asyncProcess`      | `insertAsyncProcessPipe` |
| `craftStateMachine` | `insertStateMachinePipe` |

The typed pipe keeps the primitive call readable and gives every member the
correct contextual type. Members run from left to right, and each member can
read what the members before it exposed through `insertions`. Like any
insertion, each member is a `function* (context) { … }` that yields what it
exposes (see [Insertions](/guide/concepts/insertions)).

## State

```typescript
import { craftComputed, craftMethod, insertStatePipe, state } from '@craft-ts/core';

const counter = yield* state(
  'counter',
  0,
  insertStatePipe(
    function* ({ update }) {
      yield* craftMethod('increment', () => update((value) => value + 1));
    },
    function* ({ state, insertions }) {
      yield* craftComputed('isOdd', function* () {
        return (yield* state()) % 2 === 1;
      });
      yield* craftMethod('incrementAndReport', function* () {
        yield* insertions.increment();
        return yield* state();
      });
    },
  ),
);
```

## Query

```typescript
import {
  craftMethod,
  craftUnique,
  insertQueryCache,
  insertQueryPipe,
  query,
} from '@craft-ts/core';

const users = yield* query(
  'users',
  {
    params: () => ({ page: 1 }),
    loader: ({ params }) => api.getUsers(params),
  },
  insertQueryPipe(
    insertQueryCache(craftUnique({
      storeName: 'app',
      key: 'users',
    })),
    function* ({ resource }) {
      yield* craftMethod('reloadUsers', function* () {
        return yield* resource.reload();
      });
    },
  ),
);
```

## Mutation

```typescript
import { craftMethod, insertMutationPipe, mutation } from '@craft-ts/core';

const saveUser = yield* mutation(
  'saveUser',
  {
    method: (user: User) => user,
    loader: ({ params }) => api.saveUser(params),
  },
  insertMutationPipe(
    function* ({ resource }) {
      yield* craftMethod('reload', function* () {
        return yield* resource.reload();
      });
    },
    function* ({ insertions }) {
      yield* craftMethod('reloadTwice', function* () {
        yield* insertions.reload();
        yield* insertions.reload();
      });
    },
  ),
);
```

## URL state

```typescript
import {
  craftComputed,
  craftMethod,
  insertQueryParamsPipe,
  queryParamCodec,
  queryParams,
} from '@craft-ts/core';

const filters = yield* queryParams(
  'filters',
  {
    state: {
      page: { fallbackValue: 1, codec: queryParamCodec.integer() },
      search: { fallbackValue: '', codec: queryParamCodec.string() },
    },
  },
  insertQueryParamsPipe(
    function* ({ state }) {
      yield* craftComputed('hasSearch', function* () {
        return (yield* state()).search.length > 0;
      });
    },
    function* ({ state, patch }) {
      yield* craftMethod('nextPage', function* () {
        const current = yield* state();
        return yield* patch({ page: current.page + 1 });
      });
    },
  ),
);
```

## Async process

```typescript
import {
  asyncProcess,
  craftExpose,
  craftMethod,
  insertAsyncProcessPipe,
} from '@craft-ts/core';

const search = yield* asyncProcess(
  'search',
  {
    method: (term: string) => term,
    loader: ({ params }) => api.search(params),
  },
  insertAsyncProcessPipe(
    function* () {
      yield* craftExpose('origin', 'search-box' as const);
    },
    function* ({ insertions }) {
      yield* craftMethod(
        'prefixTerm',
        (term: string) => `${insertions.origin}:${term}`,
      );
    },
  ),
);
```

## When to use `craftPipe`

Use a single insertion directly when there is no composition:

```typescript
yield* state('counter', 0, function* ({ update }) {
  yield* craftMethod('increment', () => update((value) => value + 1));
});
```

Keep [`craftPipe`](/guide/concepts/insertions) for universal compositions that
need an explicit context, especially nested insertions such as `insertSelect`:

```typescript
yield* state('board', initialBoard, function* (context) {
  yield* craftPipe(
    context,
    insertSelect('grid', function* (gridContext) {
      yield* craftPipe(
        gridContext,
        function* ({ update }) {
          yield* craftMethod('reset', () => update(() => []));
        },
        function* ({ state }) {
          yield* craftComputed('cellCount', function* () {
            return (yield* state()).length;
          });
        },
      );
    }),
    function* ({ state }) {
      yield* craftComputed('rowCount', function* () {
        return (yield* state()).grid.length;
      });
    },
  );
});
```

The typed pipes delegate to `craftPipe`, so their runtime semantics remain the
same: members run left to right, their exposures are merged (on a name conflict
the rightmost wins at runtime, and the type is the union of the members'
values), and each member keeps its own observability wrapper.
