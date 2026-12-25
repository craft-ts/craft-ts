# Selecting a sub-state

`insertSelect` targets a nested part of a state and attaches insertions **to that
part**, so the logic lives next to the data it operates on rather than at the top
of a deeply nested object.

**Use it when** a state is a tree and a method only concerns one branch: a cell
in a grid, a row in a table, one section of a settings object.
**Not when** the whole state is the subject — a plain insertion is simpler.

One API covers both shapes: the parent can be an **object** or an **array**, and
you don't switch helpers based on which.

::: info `state` only
This insertion works with the `state` primitive.
:::

```typescript
import {
  craftMethod,
  craftPipe,
  insertSelect,
  insertQueryCache,
  state,
} from '@craft-ts/core';
```

## The common case — selecting an object property

```typescript
const board = yield* state(
  'board',
  {
    cell: {
      color: 'white',
      paintCount: 0,
    },
  },
  insertSelect('cell', function* ({ update, state }) {
    yield* craftMethod('paint', () =>
      update((cell) => ({
        ...cell,
        color: 'black',
        paintCount: cell.paintCount + 1,
      })),
    );
    yield* craftMethod('paintCountStr', function* () {
      return `Painted ${(yield* state()).paintCount} times`;
    });
  }),
);

yield* board.selectCell().paint();
yield* board.selectCell().paintCountStr(); // "Painted 1 times"
```

## Selecting into an array

```typescript
const cells = yield* state(
  'cells',
  [{ color: 'white', paintCount: 0 }],
  insertSelect('cell', function* ({ update }) {
    yield* craftMethod('paint', () =>
      update((cell) => ({
        ...cell,
        color: 'black',
        paintCount: cell.paintCount + 1,
      })),
    );
  }),
);

const cell = cells.selectCell(0);
if (cell) yield* cell.paint();
console.log(cells.selectCell(0)?.paintCount); // 1
```

## Yielding dependencies

```typescript
insertSelect('cell', function* ({ patch }) {
  const color = yield* ColorService();
  yield* craftMethod('paint', () => patch(() => ({ color })));
});
```

The dependencies are tracked at the primitive level.

## Pitfalls

**Only object properties can be selected.** On an object state, targeting a
property that is not itself an object — a `string`, `number` or `boolean` — is
not supported yet, and currently breaks type inference rather than failing
cleanly. An improvement is planned.

**A select takes a single nested insertion**, like any primitive. Use
`craftPipe` for more than one nested insertion (below).

::: tip Nested typing needs no anchor
Use `craftPipe` when composing nested `insertSelect` levels because each level
has its own explicit context. The [form-tree helpers](/guide/forms/nested)
follow the same style with `selectFormTree` and `formAttributes`, so neither
needs the historical `insertNoopTypingAnchor` workaround.
:::

## Attaching several insertions

Like the primitives, `insertSelect` accepts a **single** nested insertion. To
attach several, re-pass the selected context through
[craftPipe](/guide/concepts/insertions):

```ts
state(
  'board',
  { grid: createInitialGrid() },
  insertSelect('grid', function* (gridContext) {
    yield* craftPipe(
      gridContext,
      function* ({ update }) {
        yield* craftMethod('addRow', () =>
          update((grid) => [...grid, createNextRow(grid)]),
        );
      },
      insertSelect('row', function* ({ update }) {
        // ...
      }),
    );
  }),
);
```

`insertSelect` also composes as a **member** of a pipe:

```ts
state('cells', initialCells, function* (context) {
  yield* craftPipe(
    context,
    insertQueryCache(craftUnique({
      storeName: 'app',
      key: 'cells',
    })),
    insertSelect('cell', function* ({ update }) {
      yield* craftMethod('paint', () =>
        update((cell) => ({ ...cell, painted: true })),
      );
    }),
  );
});
```

::: details Working examples — pixel art
Two demos built almost entirely on nested selects:

- [Pixel Art (1D grid)](https://github.com/craft-ts/craft-ts/blob/main/apps/demo/src/app/examples/primitives/pixel-art/pixel-art.ts)
- [Pixel Art Matrix (2D grid)](https://github.com/craft-ts/craft-ts/blob/main/apps/demo/src/app/examples/primitives/pixel-art-matrix/pixel-art-matrix.ts)

:::

## See Also

- [Insertions](/guide/concepts/insertions) — composing several on one primitive
- [Local state](/guide/state/local-state)
- [Collections](/guide/state/collections) — for entity lists specifically
- [Architecture rules](/guide/testing/architecture) — `assertInsertSelectUnique` when two selects share a key on one host
