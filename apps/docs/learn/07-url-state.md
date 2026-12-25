# 7. Put state in the URL

**Goal:** make the All / Open / Done filter survive a refresh and a copied link.

## `queryParams` is a state that lives in the URL

`src/app/tasks/task-filters.ts`:

<<< @/tests/snippets/learn/07-url-state/src/app/tasks/task-filters.ts

Each parameter declares a `fallbackValue`, used when it is absent from the URL,
and a **codec**, which converts between the URL string and your type.
`queryParamCodec` ships the common ones: `integer()`, `boolean()`,
`literal([...])`, dates and more. A value the codec refuses, such as `?show=nope`,
falls back to `all`.

A write **replaces** the current history entry: changing the filter does not add
an entry, so the browser's back button leaves the page rather than undoing the
filter. See [URL state](/guide/state/url-state).

## The route owns the parameters

`src/app/app.routes.ts`:

<<< @/tests/snippets/learn/07-url-state/src/app/app.routes.ts

Two changes: `queryParams: [taskFilters]` on the route, and the check for
`tasks`, which now says that this route provides them
(`RouteProvidedNamesOf<TasksRoute>`).

## Filter the list

The service exposes the filters and derives the visible tasks from both:

`src/app/tasks/task-stats.service.ts`:

<<< @/tests/snippets/learn/07-url-state/src/app/tasks/task-stats.service.ts

`src/app/tasks/tasks.ts`:

<<< @/tests/snippets/learn/07-url-state/src/app/tasks/tasks.ts

Click **Done**: the address becomes `?show=done`. Reload, or open the address in
another tab, and the filter is still there.

## Check it

```shell
npm run typecheck
npm run lint
```

Both pass. `lint` prints three warnings that come from the generated app
(`services-page.ts` and `app.routes.ts`), not from your code.

<div style="display: flex; justify-content: space-between; margin-top: 2rem">

[← 6. Write server data](/learn/06-mutate-data)

[8. Build a form →](/learn/08-forms)

</div>
