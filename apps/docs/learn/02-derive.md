# 2. Derive instead of duplicate

**Goal:** give the list the operations that change it, next to the state rather
than scattered through the template.

## The insertion argument

The last argument of a primitive is an **insertion**: a generator that receives
the primitive's internals and **yields** what you want to expose on it.
`craftMethod` declares a named method; `update` computes the next value from the
current one.

`insertStatePipe` composes several insertions. Here it adds
`insertDeepYieldable()`, which makes each field of an item readable on its own
(`task.title`, `task.done`), followed by your methods.

## Style the finished tasks

Styles live in a sheet beside the component.

`src/app/tasks/tasks.style.ts`:

<<< @/tests/snippets/learn/02-derive/src/app/tasks/tasks.style.ts

A **state axis** (`done`) lists the values a piece of markup can be in. The
template keeps one constant class and says which state it is in with the
`data-done` attribute, so every visual state is listed in the sheet. See
[Styling a component](/guide/components/styles).

## The whole component

`src/app/tasks/tasks.ts`:

<<< @/tests/snippets/learn/02-derive/src/app/tasks/tasks.ts

Type a title and press Enter, tick a box, remove a task.

Two things in the template:

- `forNode` takes an `empty` branch for the empty list.
- A field of an item, such as `task.title`, is passed as is to a binding. To read
  it in a generator, `yield* task.id()`.

## Control flow

Templates are TypeScript, so control flow is made of functions: `forNode`,
`ifNode`, `matchNode.exhaustive` and `deferNode`. A plain ternary also runs, but
the type of the component then no longer knows a branch existed; see
[Type-level tests](/guide/testing/type-level).

## Check it

```shell
npm run typecheck
npm run lint
```

Both pass. `lint` prints three warnings that come from the generated app
(`services-page.ts` and `app.routes.ts`), not from your code.

<div style="display: flex; justify-content: space-between; margin-top: 2rem">

[← 1. Your first state](/learn/01-first-state)

[3. Move logic out of the component →](/learn/03-service)

</div>
