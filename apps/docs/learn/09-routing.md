# 9. Wire up routing

**Goal:** a second route with a parameter, and links that only accept routes that
exist.

## The parameter

`src/app/tasks/task-id.ts`:

<<< @/tests/snippets/learn/09-routing/src/app/tasks/task-id.ts

The server gets a way to read one task:

`src/app/tasks/task-api.ts`:

<<< @/tests/snippets/learn/09-routing/src/app/tasks/task-api.ts

## The page

`src/app/tasks/task-details.service.ts`:

<<< @/tests/snippets/learn/09-routing/src/app/tasks/task-details.service.ts

The query's `params` is the URL parameter: a new `taskId` loads a new task.

`src/app/tasks/task-details.ts`:

<<< @/tests/snippets/learn/09-routing/src/app/tasks/task-details.ts

In the list, the title becomes a link:

`src/app/tasks/tasks.ts`:

<<< @/tests/snippets/learn/09-routing/src/app/tasks/tasks.ts

`CraftRouterLink` takes `{ to, params, queryParams }`. All of it is checked
against the declared paths: a mistyped path or a missing `taskId` does not
compile. To navigate from code, `yield* CraftRouter.navigate({ to: 'tasks' })`
takes the same input.

A page can also name its links and leave the addresses to its route:
[Named navigations](/guide/routing/named-navigations).

## The check that pays for all of this

`src/app/app.routes.ts`:

<<< @/tests/snippets/learn/09-routing/src/app/app.routes.ts

Three things changed:

1. The `tasks/:taskId` route and its `pathParams`. You write no check: the
   [start call](/guide/routing/setup) refuses a missing provider or input.
2. The loading query can fail with `TASK_NOT_FOUND`, so the route must say what to
   do with it. `noop()` mounts the page, which prints the message itself. Other
   choices, such as a redirect, are on
   [Route exception handling](/guide/routing/exception-handling).
3. The **path registry** at the end writes the paths out instead of using
   `typeof appRoutes.META_PATHS`: inferring the list from the routes becomes
   circular as soon as a page uses `CraftRouterLink` (`TS7022`). Add each new
   route to `AppRoutePath`, with its query or path parameters in the second
   argument of `CraftRouteRegistry`. `AssertCraftRouteRegistry` fails to compile,
   and names the path, when the list and the routes disagree.

Click a title, then **Back to the list**. Open `/tasks/99` to see the message for
an unknown task.

## Let the CLI write a route

The CLI can write the loader and the registry entry for a component
that already exists:

```shell
npx craft route add reports --component src/app/reports/reports#ReportsPage
```

`--component` takes `file#Export`. Use `--dry-run` first to see the changes. You
do not need it for this tutorial.

## Later

- `assertExhaustiveRouteExceptions(appRoutes)`, already in the file, checks that
  every reachable exception code has a handler.
- Deleting that assert still compiles. The
  [architecture tests](/guide/testing/architecture#assertroutediproofs) fail
  instead.
- A slow route can show a pending screen:
  [Non-blocking navigation](/guide/routing/pending-ui).

## Check it

```shell
npm run typecheck
npm run lint
```

Both pass. `lint` prints three warnings that come from the generated app
(`services-page.ts` and `app.routes.ts`), not from your code.

<div style="display: flex; justify-content: space-between; margin-top: 2rem">

[← 8. Build a form](/learn/08-forms)

[10. Test what you wrote →](/learn/10-testing)

</div>
