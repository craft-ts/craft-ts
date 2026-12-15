# asyncStateNode

Answering the states of an async source — `idle`, `loading`, `reloading`,
`exception` — **once per component**, wherever the indicator belongs, and being
told at **compile time** when a state has nobody to answer it.

It is the **only** node that answers a state. [`pendingNode`](/guide/components/pending-node)
is a suspension boundary without slots (it hides the subtree while it loads),
and `catchNode` stays the exception boundary that replaces a block.

**Use it for** every indicator: a spinner in the header, an error banner above
the list, a « Saving… » next to a button, a skeleton before the data.

## Import

```typescript
import { asyncStateNode } from '@craft-ts/component';
```

## A state, a handler

```typescript
const Users = craftComponent('users', function* () {
  const users = yield* query('users', {
    params: () => search(),
    loader: async ({ params }) => loadUsers(params),
  });

  return div([
    header([
      asyncStateNode(users, {
        loading: () => p('Loading…'),
        reloading: () => p('Refreshing…'),
        exception: { USERS_DOWN: () => p('The service is down') },
      }),
    ]),
    ul([forNode(users.settledValue, { track: (u) => u.id, empty: () => li('No results') }, (u) => li(function*(){return (yield* u()).name;}))]),
  ]);
});
```

The list reads `users.settledValue`. Without the node, that read would be
refused. With the node, the component answers `loading`, `reloading` and the exception **where it chooses**.
The node renders nothing while the source is settled.

Any state may be left out of the handlers — another node answers it — with one
exception: `exception` is checked **exhaustively** against the codes the
sources may raise. A forgotten code, or a code the sources never raise (in
`exception` **or** `reloadException`), does not compile.

| Handler           | Shown when                                                                       |
| ----------------- | -------------------------------------------------------------------------------- |
| `idle`            | the source has not started: no params yet, never triggered                       |
| `loading`         | the source has no value yet                                                      |
| `reloading`       | the source refetches while its previous value stays visible                      |
| `exception`       | the source carries an exception, by code                                         |
| `reloadException` | an exception raised while the previous value is displayed (default: `exception`) |

A group shares one activity indicator (`loading` before `reloading`, then `idle`).
Each failed source still gets its own alert. Even an intentionally silent idle
handler cannot hide a sibling's failure.

## Forms

```typescript
// One source
asyncStateNode(users, { loading: () => Spinner() });

// Several sources share one handler set and one indicator.
// `exception` must cover the union of their codes.
asyncStateNode([users, teams], {
  loading: () => Spinner(),
  exception: { USERS_DOWN: () => Down(), TEAMS_DOWN: () => Down() },
});

// Independent indicators: use actual references, not a lookup by name.
header([
  asyncStateNode(users, { loading: () => Spinner() }),
  asyncStateNode(teams, { reloading: () => Refresh() }),
]);

// Shows a state without answering anything
asyncStateNode.observe(save, { loading: () => p('Saving…') });
```

`asyncStateNode.observe` raises and lifts **no** obligation, and the source need
not be rendered in the component: it is purely informative. Any subset of
exception codes may be shown.

## Combining with `pendingNode` and `catchNode`

Each (source × state) is answered **once**, by one node. Use `pendingNode` to
hide the data while it loads, and put the indicator beside it:

```typescript
div([
  header([asyncStateNode(users, { loading: () => Skeleton(), reloading: () => Refreshing() })]),
  div([span(users.settledValue)]).pipe(pendingNode()),
]);
```

The node must sit **outside** the boundary: a node inside a `pendingNode` is
hidden by it while a source loads, and does not compile
(`ERROR_async_state_answered_inside_a_pendingNode`).

## Idle is an obligation

A query whose `params` may be `undefined`, a mutation nobody has triggered yet
and an `asyncProcess` that has not started are **idle**: nothing to show, and
nothing loading either. Reading their `settledValue` raises an `idle`
obligation, lifted by:

- an `asyncStateNode` with an `idle` handler.

```typescript
const search = yield* query('search', {
  params: () => term() || undefined, // idle while the box is empty
  loader: async ({ params }) => find(params),
});

div([
  asyncStateNode(search, { loading: () => Spinner(), idle: () => Hint() }),
  span(search.settledValue).pipe(pendingNode()),
]);
```

`idle: () => []` is legitimate: it says « nothing to show until the user acts »
and is **not** the same as `reloading: () => []`, which hides a refresh while
the old value stays on screen.

Idle is distinct from loading at runtime: `CraftNotSettled` carries
`reason: 'idle' | 'loading'`. A `pendingNode` holds nothing back for an idle
source: only `asyncStateNode` answers it.

## Mutations

A component displaying a query that reacts to a mutation must also answer the
**write**, even if it never reads the mutation result. `insertReactOnMutation`
records updates, patches, optimistic variants and enabled reloads. A disabled
reload alone creates no obligation. A query spinner is not a save indicator:
there may be no query request at all, or the request may start after the write.

```typescript
const save = yield* mutation('save', {
  method: (label: string) => label,
  loader: async ({params}) => ({label: params}),
});
const users = yield* query('users', {
  params: () => true,
  loader: async () => ({label: 'Ada'}),
}, insertReactOnMutation(save, {update: ({mutationValue}) => mutationValue}));
const label = yield* craftComputed('label', function*(){
  return (yield* settled(users)).label;
});
return div([
  button({click: function*(){yield* save.mutate('Grace');}}, 'Save'),
  asyncStateNode(save, {loading: () => p('Saving…')}),
  asyncStateNode(users, {loading: () => p('Fetching…')}),
  span(label).pipe(pendingNode()),
]);
```

If the write can return `REFUSED`, add `exception: { REFUSED: () => p('Not saved') }`
to the **save** node. Catching query errors does not handle a failed write.
When multiple displayed queries share this write, answer it once. There is no
mutation `idle` obligation unless the mutation result itself is rendered.

An isolated invocation with no displayed result or linked read is not a
settled read. For optional feedback only, use the observer:

```typescript
button({ click: function* () { yield* save.mutate(1); } }, ['Save']),
asyncStateNode.observe(save, { loading: () => p('Saving…') }),
```

A component that does render `save.settledValue` answers `idle` (never
triggered), `loading` and its exceptions with `asyncStateNode(save, …)`.

## What the compiler enforces

Each message is an `ERROR_…` key on the template argument of `craftComponent`:

| Error                                                            | Meaning                                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `ERROR_displayed_query_mutation_requires_loading_handler`        | a mutation affects displayed data but its activity is not covered         |
| `ERROR_displayed_query_mutation_requires_exception_handler`      | a linked mutation failure has no handler                                  |
| `ERROR_async_source_loading_without_a_handler`                   | a source can be loading and nothing answers it                            |
| `ERROR_async_source_reloaded_without_a_reloading_handler`        | a reloadable source has no `reloading` handler                            |
| `ERROR_async_source_idle_without_a_handler`                      | an idle-capable source has no `idle` handler                              |
| `ERROR_async_state_handled_twice`                                | the same (source × state) is answered by two nodes, e.g. `orders:loading` |
| `ERROR_async_state_handled_for_a_source_not_rendered_here`       | a handler for a source the component does not render                      |
| `ERROR_async_state_idle_handled_for_a_source_that_is_never_idle` | an `idle` handler for a source that can never be idle                     |
| `ERROR_settled_read_exception_not_caught_by_a_catchNode`         | an exception code nobody handles                                          |
| `ERROR_async_state_handles_exceptions_not_raised_here`           | an exception handler for a code the sources never raise                   |
| `ERROR_async_state_exception_handled_twice`                      | an exception code answered by a node **and** a `catchNode`                |
| `ERROR_async_state_answered_inside_a_pendingNode`                | an answer placed under a boundary that hides it, e.g. `users:loading`     |

## Runtime behaviour

When a component-level handler answers a state, the data slot stays **empty**
instead of throwing `CraftUnhandledPendingError`:

- `loading` and `idle`: the slot renders nothing, the node shows the indicator.
- `reloading`: the previous value stays, the node shows the indicator.
- an exception during a reload: the previous value stays, the node shows
  `reloadException` (or `exception`).
- an exception with no value yet: the slot renders nothing, the node shows the
  exception.

The order in the template does not matter: a node placed **after** the data it
answers is found, because it registers what it answers when it is created. The
indicators are announced to assistive technology — `aria-live` and `aria-busy`
for loading, `role="alert"` for exceptions. See
[Accessibility](/guide/components/accessibility).

A state the component does not answer keeps its hierarchical behaviour: it
bubbles to the enclosing `catchNode` (exceptions), or fails with
`CraftUnhandledPendingError` (loading and idle).

## Replacement data answers `loading`

`insertPaginationPlaceholderData` exists to remove the empty state: while the next
page loads it keeps showing the previous one, and `currentPageData` is never
`undefined` (it falls back to `initialValue`). The `loading` state therefore
already has an answer on screen, given by the insertion itself.

So a source that carries replacement data is declared _replaced_ in the brand of
its `currentPageStatus`, and the template checker demands **no `loading` handler**
for it. `currentPageStatus` never suspends: it reports `'loading'` as a value.

```ts
div([
  span(users.currentPageStatus), // no asyncStateNode, no pendingNode
  forNode(users.currentPageData, { track: (user) => user.id }, row),
]);
```

Two things stay as they are:

- **Exceptions are still demanded.** A page that fails has no default answer, so a
  `catchNode` (or an `exception` handler) must cover its codes.
- `isPlaceHolderData` tells that the rows shown are stale, if you want to say so.

## Current limits

- A handler inside a conditional branch or row covers that branch or row only.
  Put a common handler outside the condition if the read is unconditional.
  Arbitrary JavaScript control flow and erased types are not a proof.
- Static checks use source names and exception codes. Runtime matching uses
  the actual resource. Give independent sources different names.
- Two nodes answering the same (source × state) are detected in a tuple
  (`div([a, b])`), in sibling elements, and in a list of unknown length (a
  `.map`, which can repeat its answer).
- A state answered in both branches of an `ifNode` is not flagged as handled
  twice.
- `selectOrCreate` can return an idle resource. For grouped writes, expose
  the relevant selected instance: a group is not itself a settled reader.
- A `reloading` handler for a source that cannot reload is not rejected.
- Server rendering follows the route's suspension policy for loading, not idle.
  Unexpected technical errors propagate to the host, not a business-code handler.
