# 1. Your first state

**Goal:** get a reactive list on screen, and meet the two building blocks you
will use in every step: `craftComponent` and a primitive.

## Create the app

The whole tutorial edits the app that [`craft create`](/guide/create-project)
writes. You need Node.js 24.11+ and Git.

```shell
npx --yes --package @craft-ts/dev-tools craft create my-app --yes --i18n=none
cd my-app
npm install
npm run dev
```

`--yes` accepts the defaults without asking: a frontend app with the `basic`
design system. `--i18n=none` leaves out translation, so the text in your code is
the text on screen. `npm run dev` prints the address to open.

Keep these two commands at hand; every step ends with them:

```shell
npm run typecheck
npm run lint
```

## A first feature

Create the folder `src/app/tasks/`. A task is a plain type, with two tasks to
start with.

`src/app/tasks/task.ts`:

<<< @/tests/snippets/learn/01-first-state/src/app/tasks/task.ts

The page is a component:

`src/app/tasks/tasks.ts`:

<<< @/tests/snippets/learn/01-first-state/src/app/tasks/tasks.ts

A Craft component is a **function**, not a class. `craftComponent` takes two
arguments:

| Argument      | What it is                                                 |
| ------------- | ---------------------------------------------------------- |
| `'TasksPage'` | the component's name, used by the tooling and by host tags |
| `function*`   | the component itself: it declares, then returns nodes      |

There is no class, no decorator, no separate HTML file and no host element
wrapped around your markup. The nodes are built with helpers such as `div`, `ul`
and `li`.

## Inputs and outputs

The tutorial's page takes no input, but most components do. They are the
**members of its single parameter**, typed with `Input<T>` and
`Output<Handler>`. This example stands apart from the app you are building:

<<< @/tests/snippets/learn/01-first-state/user-card.spec.ts#user-card

An `Input<T>` is a yieldable reader: `yield* user()` reads the current value, and
`deepYieldable` keeps `user.name` a reader. An `Output<H>` is a callback: call it
with `yield* emitOutput(onRemove, value)`.
At the call site you pass the reader itself, as in
`UserCard({ user: task, onRemove })`.

## The primitive

`state('tasks', initialTasks)` declares a piece of reactive state.

- **A primitive is named.** The first argument is always the name. It identifies
  this state in logs, snapshots and the dependency graph.
- **`yield*` resolves it** to a reference, `tasks`. You read the value with
  `yield* tasks()` inside a generator, and pass `tasks` itself to a binding such
  as `forNode`.

`insertDeepYieldable()` makes each field of an item a reader of its own, so
`li(task.title)` binds the title directly, with no generator. `track` is the stable identity that lets
the renderer reuse and move nodes.

## Give the page a URL

A page is reachable once a route names it. Add the `tasks` route, at the end of
the list, and the matching check at the end of the file:

`src/app/app.routes.ts`:

<<< @/tests/snippets/learn/01-first-state/src/app/app.routes.ts

`loadCraftComponent` loads the page on demand. `_CheckTasksPageDI` makes the
compiler verify that everything the page needs is available on that route; step 9
comes back to it.

Then add the link in the navigation:

`src/app/app.ts`:

<<< @/tests/snippets/learn/01-first-state/src/app/app.ts

Open **Tasks** in the header: the two tasks are listed.

## Check it

```shell
npm run typecheck
npm run lint
```

Both pass. `lint` prints three warnings that come from the generated app
(`services-page.ts` and `app.routes.ts`), not from your code.

<div style="display: flex; justify-content: space-between; margin-top: 2rem">

[← Overview](/learn/)

[2. Derive instead of duplicate →](/learn/02-derive)

</div>
