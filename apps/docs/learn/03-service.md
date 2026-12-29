# 3. Move logic out of the component

**Goal:** move the task state into a named service that the page, and later
others, can use.

## From the component to `craftService`

The declaration moves out almost unchanged. It was already a generator.

`src/app/tasks/task-list.service.ts`:

<<< @/tests/snippets/learn/03-service/src/app/tasks/task-list.service.ts

A service is the same shape as a component without the nodes. It has a **name**,
a **scope** and no `return`: every named primitive it yields is exposed under its
name, so `TaskList` exposes `tasks`. `remaining` is a `craftComputed`: a value
derived from the state, which yields `state()` so the read is recorded on it.
`remainingLabel` is a second one. It reads `remaining` and builds the text to
show, so the page does not build it.

## Using it

`src/app/tasks/tasks.ts`:

<<< @/tests/snippets/learn/03-service/src/app/tasks/tasks.ts

`craftService` returns two helpers. `TaskList` reads the service, and
`provideTaskList()` mounts one instance of it, here for this page
(`.pipe(withProviders(...))`).

The component is now a plain function: it binds `TaskList.tasks` and its methods
directly. `p(TaskList.tasks.remainingLabel)` shows the text as it is. The fields of
an item are passed the same way: `p(task.title)`.

## Picking a scope

| Scope       | Instance                | Use it when                                           |
| ----------- | ----------------------- | ----------------------------------------------------- |
| `toProvide` | one per provider scope  | a component, feature or route owns state              |
| `function`  | fresh on every `X(...)` | reusable per-call logic is composed by other services |
| `global`    | one for the whole app   | genuinely app-wide state                              |
| `abstract`  | none, a contract        | the implementation is decided elsewhere               |

A `toProvide` service needs its provider: the route check you added in step 1
fails to compile when it is missing. The other scopes and service inputs are on
[Service scopes](/guide/app/service-scopes) and
[craftService](/guide/app/craft-service).

## Check it

```shell
npm run typecheck
npm run lint
```

Both pass. `lint` prints three warnings that come from the generated app
(`services-page.ts` and `app.routes.ts`), not from your code.

<div style="display: flex; justify-content: space-between; margin-top: 2rem">

[← 2. Derive instead of duplicate](/learn/02-derive)

[4. Compose services →](/learn/04-compose)

</div>
