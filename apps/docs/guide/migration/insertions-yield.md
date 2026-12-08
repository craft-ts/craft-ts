# Migrating insertions to yields

Insertions used to return an object, in several syntaxes: an arrow function
returning an object literal, a generator returning one, or a `craftPipe` call.
They now have a single syntax, the one of a `craftService` factory: an insertion
is a generator function of the primitive's context, and **its API is what it
yields**. It never returns.

## Before / after

Before:

```js
const counter = yield* state('counter', 0, ({ state, update, set }) => ({
  increment: () => update((count) => count + 1),
  isOdd: craftUse(craftComputed('isOdd', function* () {
    return (yield* state()) % 2 === 1;
  })),
  bump$: source$<number, 'bump$'>('bump$'),
  label: 'counter',
  reset: on$(resetAll$, () => set(0)),
}));
```

After:

```typescript
const counter = yield* state('counter', 0, function* ({ state, update, set }) {
  yield* craftMethod('increment', () => update((count) => count + 1));
  yield* craftComputed('isOdd', function* () {
    return (yield* state()) % 2 === 1;
  });
  yield* source$<number, 'bump$'>('bump$');
  yield* craftExpose('label', 'counter');
  yield* on$(resetAll$, () => set(0));
});
```

| Before (object member)                         | After (yield)                                   |
| ---------------------------------------------- | ----------------------------------------------- |
| `name: (…) => …` / `name: function* (…) { … }` | `yield* craftMethod('name', …)`                 |
| `name: craftUse(craftComputed('name', …))`     | `yield* craftComputed('name', …)`               |
| `name: source$<T, 'name'>('name')`             | `yield* source$<T, 'name'>('name')`             |
| `name: on$(source, callback)`                  | `yield* on$(source, callback)` — not exposed    |
| `name: value` (anything else)                  | `yield* craftExpose('name', value)`             |
| `function* (ctx) { …; return { … }; }`         | `function* (ctx) { …; yield* …; }`              |
| `(ctx) => craftPipe(ctx, …)`                   | `function* (ctx) { yield* craftPipe(ctx, …); }` |

The exposure rules are unchanged: listeners (`on$`) and plain `source`s are
never exposed, a `source$` becomes an emit method, and `craftPrivate(...)`
keeps a yielded primitive internal. The name of a member is now the name of
the primitive (`craftMethod('increment', …)`), not an object key.

`craftMethod` accepts a synchronous function as well as a generator function,
so every method of an old insertion translates directly.

## Automated migration

`craft-migrate-insertions` (from `@craft-ts/dev-tools`) rewrites the inline
insertions of `state`, `query`, `mutation`, `asyncProcess`, `queryParams`,
`insertSelect`, the form and state-machine primitives, and the members of every
typed pipe and of `craftPipe`:

````sh
# preview
npx craft-migrate-insertions --project tsconfig.json
# rewrite the sources
npx craft-migrate-insertions --project tsconfig.json --write
# also the ```ts fences of every Markdown file under the root
npx craft-migrate-insertions --project tsconfig.json --write --markdown
# or only the Markdown files you name
npx craft-migrate-insertions --project tsconfig.json --write docs/guide/*.md
````

A fence that does not parse as TypeScript (elided `…` or `/* … */` code) is
left alone and reported for review.

What it reports as manual: insertions with several `return`s, spreads
(`...other`) in the returned object, and your own helpers that build insertions
(a function returning `(ctx) => ({ … })`) — rewrite those by hand, following the
table above.

## What fails, and how

- An insertion that is not a generator throws
  `an insertion must be a generator function` when the primitive is created.
- An insertion that returns a value throws `an insertion returned a value`.
- Both are type errors too, and the `craft-ts/no-insertion-return` ESLint rule
  reports them in the editor.
- Exposing the same name twice in one insertion throws
  `exposes "name" twice`.
