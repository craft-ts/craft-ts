# 6. Write server data

**Goal:** add and toggle tasks on the server, and update the list before the
request comes back.

## Two writes on the pretend server

`createTask` refuses a title that already exists. It returns a
`craftException`, a failure you declared and expect to handle.

`src/app/tasks/task-api.ts`:

<<< @/tests/snippets/learn/06-mutate-data/src/app/tasks/task-api.ts

## Mutations

`mutation` is `query`'s counterpart for writes, triggered with `mutate(...)`.

`src/app/tasks/task-list.service.ts`:

<<< @/tests/snippets/learn/06-mutate-data/src/app/tasks/task-list.service.ts

- **`method`** takes what the caller passes and returns what the loader receives.
  It can refuse input by returning a `craftException`: the loader then never runs.
- **`insertReactOnMutation`** wires the query to each mutation. Once `addTask`
  succeeds, the list reloads.
- **`optimisticUpdate`** applies `toggleTask` to the cached list at once. If the
  request fails, `reload.onMutationException` fetches the truth back.

## The page

`src/app/tasks/tasks.ts`:

<<< @/tests/snippets/learn/06-mutate-data/src/app/tasks/tasks.ts

The page answers each state a mutation can be in: `busy` while it runs, and one
message per declared exception code. Forget a code and it does not compile.

Add a task and watch **Saving…**. Submit an empty title, then `Add a task`, to see
both exceptions. Ticking a box updates immediately.

Exceptions are split by origin: `exceptions().params` for what `method` refused,
`exceptions().loader` for what the request returned. See
[Exceptions](/guide/concepts/exceptions).

## Optional: let a schema validate the input

A schema is an alternative to the hand-written guard. It is not used in the rest
of the tutorial; to try it, install Zod first (`npm i zod`). The difference is in
`addTask`:

`src/app/tasks/task-list.service.zod.ts`, an alternative version of `task-list.service.ts`:

<<< @/tests/snippets/learn/06-mutate-data/src/app/tasks/task-list.service.zod.ts

`methodSchema` validates what `mutate(...)` receives, and `method` receives the
schema's output, `.trim()` included. Any library implementing Standard Schema
works; see [Schema validation](/guide/state/schema-validation). Use a schema when
the shape is the rule, and a `craftException` when the rule is business logic,
such as "this title already exists".

The page's `asyncStateNode` has no handler for a schema failure in this version of
the library, so this variant is not plugged into the page.

## Check it

```shell
npm run typecheck
npm run lint
```

Both pass. `lint` prints three warnings that come from the generated app
(`services-page.ts` and `app.routes.ts`), not from your code.

<div style="display: flex; justify-content: space-between; margin-top: 2rem">

[← 5. Load server data](/learn/05-load-data)

[7. Put state in the URL →](/learn/07-url-state)

</div>
