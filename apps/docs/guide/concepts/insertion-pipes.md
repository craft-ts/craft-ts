# Composing insertions

Each primitive accepts one insertion. To compose several, write one insertion
that hands its context to [`craftPipe`](/guide/concepts/insertions):

```typescript
function* (context) {
  yield* craftPipe(context, first, second);
}
```

The primitive types `context` before `craftPipe` is resolved, so every member
gets the right contextual type, `identifier` included. Members run from left to
right, and each member can read what the members before it exposed through
`insertions`. Like any insertion, each member is a `function* (context) { … }`
that yields what it exposes (see [Insertions](/guide/concepts/insertions)).

`craftPipe` composes at least two insertions. A single one is passed to the
primitive directly:

```typescript
yield* state('counter', 0, function* ({ update }) {
  yield* craftMethod('increment', () => update((value) => value + 1));
});
```

## State

<<< @/tests/snippets/guide/concepts/insertion-pipes/primitives.spec.ts#state

## Query

<<< @/tests/snippets/guide/concepts/insertion-pipes/primitives.spec.ts#query

## Query with an identifier

<<< @/tests/snippets/guide/concepts/insertion-pipes/identified-query.spec.ts#identified-query

With reactions to a mutation, a cache and a placeholder:

<<< @/tests/snippets/guide/concepts/insertion-pipes/identified-query.spec.ts#identified-reactions

Keep `insertPaginationPlaceholderData(...)` last on an identified query:
TypeScript can fail to type a library insertion placed after it.

## Mutation

<<< @/tests/snippets/guide/concepts/insertion-pipes/primitives.spec.ts#mutation

## URL state

<<< @/tests/snippets/guide/concepts/insertion-pipes/primitives.spec.ts#query-params

## Async process

<<< @/tests/snippets/guide/concepts/insertion-pipes/primitives.spec.ts#async-process

## Nested insertions

The same form works inside a nested insertion such as `insertSelect`: each level
passes its own context.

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

## Typed pipes

Each primitive also has a pipe named after it, which takes the members without
the context:

| Primitive           | Typed pipe               |
| ------------------- | ------------------------ |
| `state`             | `insertStatePipe`        |
| `query`             | `insertQueryPipe`        |
| `mutation`          | `insertMutationPipe`     |
| `queryParams`       | `insertQueryParamsPipe`  |
| `asyncProcess`      | `insertAsyncProcessPipe` |
| `craftStateMachine` | `insertStateMachinePipe` |

They delegate to `craftPipe`, so members run and merge the same way. Their types
are resolved before the primitive's, though: on a `query` with an `identifier`,
`insertQueryPipe` can reject code that is correct. Prefer `craftPipe`.

One case still needs `insertQueryPipe`: [`insertEntityCache`](/guide/state/server-state#sharing-entities-between-queries)
on a query **without** an `identifier`, which `craftPipe` does not type.

On a name conflict between members, the rightmost wins at runtime, and the type
is the union of the members' values.
