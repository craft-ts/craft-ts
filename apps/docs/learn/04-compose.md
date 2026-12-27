# 4. Compose services

**Goal:** understand `yield*`, the one idea the whole library is built on.

## A service that uses a service

`src/app/tasks/task-stats.service.ts`:

<<< @/tests/snippets/learn/04-compose/src/app/tasks/task-stats.service.ts

`yield* TaskList()` asks for the service. The type of `TaskStats` now carries
`TaskList` as a dependency: the route check, the testing register and the
dependency graph all read that type.

## Why a generator?

A generator can hand control back to its caller at each `yield`. Craft uses that
as a collection channel: each `yield*` says "I need this" to the runtime, which
resolves it and records it. In practice the whole rule is:

> Every named entity yields what it does not own. A factory, a computed, a method:
> each one records **its** dependencies with `yield*`.

`progress` does not own `tasks`, so it yields it, inside the computed, so that the
read is recorded on `progress` and not on the factory. `progressLabel` yields
`progress` in the same way, and adds the text around the number.

::: warning A primitive is single-use
Each `state(...)` or `query(...)` call produces one generator, consumed exactly
once. Do not store one and `yield*` it twice.
:::

## Show it

Provide the new service on the page, next to the first one, and bind the label:

`src/app/tasks/tasks.ts`:

<<< @/tests/snippets/learn/04-compose/src/app/tasks/tasks.ts

The page shows `50% done`. Tick the other box and it becomes `100% done`.

## Check it

```shell
npm run typecheck
npm run lint
```

Both pass. `lint` prints three warnings that come from the generated app
(`services-page.ts` and `app.routes.ts`), not from your code.

<div style="display: flex; justify-content: space-between; margin-top: 2rem">

[← 3. Move logic out of the component](/learn/03-service)

[5. Load server data →](/learn/05-load-data)

</div>
