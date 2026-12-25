# 5. Load server data

**Goal:** load the tasks from a server, with a loading state, using `query`.

## A pretend server

There is no backend to install. This file keeps the data in memory and waits a
moment before answering, like a network call:

`src/app/tasks/task-api.ts`:

<<< @/tests/snippets/learn/05-load-data/src/app/tasks/task-api.ts

The function is a generator: `yield*` is how Craft follows asynchronous work, so
do not write it with `async`. In a real application its body would use
`CraftHttpClient`; as in these
[form examples](/guide/forms/examples). See also
[Server state](/guide/state/server-state).

## The query

`state` becomes `query`: the data now comes from a loader.

`src/app/tasks/task-list.service.ts`:

<<< @/tests/snippets/learn/05-load-data/src/app/tasks/task-list.service.ts

- **`params`** is reactive. When what it returns changes, the loader runs again.
  Here it never changes.
- **`loader`** is a generator that returns the value.
- The insertion reads the result with `settledState`, which is only available
  once there is a value.

The comment above `query` tells a lint rule why this list is not put in an entity
cache.

`TaskStats` follows: it reads the query with `settled(tasks)`, which waits for the
first value.

`src/app/tasks/task-stats.service.ts`:

<<< @/tests/snippets/learn/05-load-data/src/app/tasks/task-stats.service.ts

## Say what happens while it loads

A query has no value at first, and Craft refuses to compile a page that ignores
that. Two pieces answer it:

`src/app/tasks/tasks.ts`:

<<< @/tests/snippets/learn/05-load-data/src/app/tasks/tasks.ts

- `asyncStateNode(TaskList.tasks, { busy })` displays the loading message.
- `.pipe(pendingNode())` hides the part of the page that needs the data until it
  is there.
- `forNode` reads `TaskList.tasks.settledValue`, the value once loaded.

Reload the page: **Loading tasks…** appears, then the list. Remove either piece
and `npm run typecheck` fails, naming the source that has no handler. See
[asyncStateNode](/guide/components/async-state-node).

The add, toggle and remove controls come back in the next step: the data now
lives on the server, so changing it means sending a request.

## Check it

```shell
npm run typecheck
npm run lint
```

Both pass. `lint` prints three warnings that come from the generated app
(`services-page.ts` and `app.routes.ts`), not from your code.

<div style="display: flex; justify-content: space-between; margin-top: 2rem">

[← 4. Compose services](/learn/04-compose)

[6. Write server data →](/learn/06-mutate-data)

</div>
