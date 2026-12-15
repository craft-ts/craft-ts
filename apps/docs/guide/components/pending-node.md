# settledValue & pendingNode

Reading an async value in a template without ever handling `undefined` — and
being told at **compile time** when the loading state has nowhere to go.

**Use it when** a template renders data that comes from a `query`.
**Not when** you want to drive the loading state yourself: `query.value()`
(`T | undefined`) and `query.status()` stay exactly as they were.

## Import

```typescript
import { settled } from '@craft-ts/core';
import { pendingNode } from '@craft-ts/component';
```

## Overview

A resource-like `query`, `mutation` or `asyncProcess` exposes a second read next
to `value`:

```typescript
users.value(); // User[] | undefined  — you handle the wait
users.settledValue(); // User[]        — the wait is handled for you
```

`settledValue` never returns `undefined` and never returns a value while the
source carries an exception. When there is nothing to show it **suspends**: it
throws a `CraftNotSettled` that the nearest `pendingNode` turns into a
fallback. A business exception throws through the existing channel instead, and
lands in the nearest `catchNode`.

Because the dependency is visible in the types, a template that renders a
suspending value with no `pendingNode` around it does not compile.

## Reading a settled value in a computed

Inside a `craftComputed` generator, `yield* settled(ref)` hands back the
resource's settled **value**:

```typescript
const teams = craftUse(craftComputed('teams', function* () {
  const list = yield* settled(users);
  // `list` is `User[]` here — never undefined, never in exception
  return [...new Set(list.map((user) => user.team))].sort();
}));
```

The read is synchronous: it returns the value, suspends, or propagates the
resource exception. Its dependency markers tag `teams` as _depending on the
async source `users`_ so the template checker can enforce pending and exception
handling.

## The boundary

The boundary is piped onto any node above the reads:

```typescript
div([span(teams), span(total)]).pipe(
  pendingNode({ fallback: () => p('Chargement…') }),
);
```

One boundary covers every async source in its subtree — the same shape as
`Suspense`. To choose the skeleton by the source that suspended, name the sources instead;
the list is checked exhaustively, so a source with no fallback (and a fallback
for a source that never suspends here) is a compile error:

```typescript
div([...]).pipe(
  pendingNode.exhaustive({
    users: () => SkeletonList(),
    orders: () => SkeletonRows(),
  }),
);
```

The handler keys are the **query names**, even when the template only ever sees
a computed derived from them. This is still **one boundary** with **one slot**:
skeletons are never shown side by side. While any listed source loads, the
whole block is replaced by the handler of the first one still loading. When it
settles, the slot switches to the next one. The block appears once nothing
below it is loading:

| Moment                            | DOM                                                     |
| --------------------------------- | ------------------------------------------------------- |
| `users` and `orders` loading      | `UsersSkeleton`                                         |
| `users` arrived, `orders` loading | `OrdersSkeleton`                                        |
| both arrived                      | the block                                               |
| `users` refetching, then `orders` | `UsersRefresh`, then `OrdersRefresh`, next to the block |

To show one skeleton per section **at the same time**, put one boundary on
each section instead.

### Handling only some sources here

`pendingNode.exhaustive` must list every source read below it. To handle a few
sources locally and leave the others to an ancestor, use `pendingNode.only`:

```typescript
div([span(userName), span(orderCount)])
  .pipe(
    pendingNode.only({
      users: { pending: () => UsersSkeleton(), reloading: () => UsersRefresh() },
    }),
  )
  .pipe(pendingNode.shared(() => Spinner())); // orders, first load and refresh
```

Unlisted sources keep their obligations: without the outer boundary, the
component fails with `ERROR_async_source_rendered_outside_a_pendingNode:
"orders"`. A key that is never read below is still a compile error. A listed
source without `reloading` sends its refresh to the nearest ancestor slot.

### Two queries, one indicator or independent sections

Use `pendingNode.shared` to supply a single callback for both phases. It
covers both loading obligations for all sources below it, not exceptions.
The indicator replaces the block on first load but appears **alongside** the
existing content during a refresh with retained data.

```typescript
div([span(userName), span(orderCount)]).pipe(
  pendingNode.shared(() => Spinner(), { position: 'after' }),
);
```

To show the first result as soon as it arrives, use one boundary per section:

```typescript
div([
  span(userName).pipe(pendingNode.shared(() => Spinner())),
  span(orderCount).pipe(pendingNode.shared(() => Spinner())),
]);
```

A status binding or `ifNode` condition does not discharge a settled read's
loading requirements. Use `catchNode` separately for typed exceptions.

## What the compiler enforces

```typescript
craftComponent(
  'teamList',
  // ERROR_async_source_rendered_outside_a_pendingNode: "users"
  function* () {
    const users = yield* query('users', { ... });
    const teams = yield* craftComputed('teams', function* () {
      const list = yield* settled(users);
      return list.length;
    });
    return div([span(teams)]);
  },
);
```

The sources bubble up through the node tree exactly like unhandled exception
codes do, and the check fires on the `craftComponent` template argument, naming
the sources that have nowhere to show their loading state. Several suspending
computeds in one template are all covered by the same rule: every one of them
needs a boundary above it.

The obligation travels through `forNode`, `ifNode`, `deferNode`, projected content and
nested elements — anywhere a node can carry children. In `forNode`, the
collection itself can suspend or raise an exception **before any row exists**.
A boundary inside a row cannot handle that read:

```typescript
// Uncovered if returned directly from the component.
const rows = forNode(users.settledValue, { track: user => user.id, empty: () => p('No users') }, renderRow);

// Cover the collection, not just its rows (assuming this one exception code).
return rows
  .pipe(pendingNode.exhaustive({ users: () => SkeletonList() }))
  .pipe(catchNode.exhaustive({ USERS_UNAVAILABLE: () => RetryPanel() }));
```

## Stale-while-revalidate

A reload that keeps its previous value does **not** suspend: the stale value is
served while the new one is in flight, so a refetch never blanks a screen that
already has data. Only a source with nothing to show suspends. To make a reload
suspend again, clear the value with `preservePreviousValue: () => false`.

A refetch throws nothing, so the boundary cannot learn about it from the
suspension channel — it watches the source's own status instead. Give a handler
its `reloading` slot to report it, rendered **next to the still-visible
subtree**:

```typescript
pendingNode.exhaustive({
  issue: {
    pending: () => p('Waiting for an invoice…'),
    reloading: () => p('Re-issuing…'),
  },
});

// or, for the catch-all form
pendingNode({ fallback: () => Skeleton(), reloading: () => Spinner() });
```

The nearest boundary with a `reloading` slot for that source owns the
indicator. A local skeleton can therefore defer refresh UI to an ancestor:

```typescript
div([span(teams)])
  .pipe(pendingNode({ fallback: () => Skeleton() }))
  .pipe(pendingNode({ reloading: () => Spinner() }));
```

The two slots can return different node types. Reads in either slot need
coverage **outside** that boundary. Conversely, a refresh-only boundary lets
an outer skeleton handle the first load. An empty `pendingNode()` satisfies
neither obligation.

### Showing the refresh indicator somewhere else

A boundary renders its slots before or after its own subtree. To show the
indicator in a neighbouring area, such as a toolbar or page header, keep the
`reloading` slot on a common ancestor and render a
[portal](./portals.md) from it:

```typescript
div([
  Toolbar({}),
  div([span(teams)]).pipe(pendingNode({ fallback: () => Skeleton() })),
]).pipe(
  pendingNode({
    reloading: () => portalNode(() => toolbarStatus(), RefreshIndicator()),
  }),
);
```

`toolbarStatus()` returns the target element, for example from a service that
owns the layout. The data stays visible in place, the indicator appears in the
toolbar while `teams` refetches, and the compiler still checks that the reload
has an owner. A status binding rendered by hand next to the data
(`span(users.status)`) does not discharge the requirement.

::: warning Do not silence the check with an empty slot
`reloading: () => []` compiles, because the compiler checks that a slot exists,
not what it displays. The user then gets no feedback while stale data is
shown. If the refresh really needs no indicator, remove the reload trigger, or
render the indicator elsewhere with a portal as above.
For a sibling in the same component, prefer [asyncStateNode](/guide/components/async-state-node) with the actual resource. Use a portal for a separate DOM target.
:::

### When is a refresh indicator required?

A settled read from a `query`, `mutation` or `asyncProcess` carries a separate
refresh requirement when its insertions declare a trigger:

- `insertReactOnMutation(save, { reload: { onMutationResolved: true } })`,
  including conditional callbacks and the loading and exception variants;
- `insertReloadOnFocus`;
- an exposed `craftMethod` returning or delegating the insertion's `reload()`
  write, such as `yield* craftMethod('refresh', () => reload())`.

Method-based queries and queries whose parameter generators yield reactive
reads also carry a refresh requirement. TypeScript cannot inspect arbitrary
plain callbacks: supply `reloading` for a changing signal captured by one.

An update-only reaction, `reload: false`, all flags disabled, or a method
merely _named_ `reload` does not add this requirement. The check is about a
possible refresh, not whether a callback will return true on this run.

```typescript
// If users reloads after save, returning this from a component fails:
// ERROR_async_source_reloaded_without_a_reloading_handler: 'users'
const rows = forNode(users.settledValue, { track: user => user.id, empty: () => p('No users') }, renderRow)
  .pipe(pendingNode({ fallback: () => UsersSkeleton() }));

// Keep the skeleton, and provide the missing indicator on an ancestor.
return div([asyncStateNode(save, {loading: () => p('Saving…')}), rows]).pipe(pendingNode({ reloading: () => p('Refreshing users…') }));
```

In `pendingNode.exhaustive`, only the sources with a declared trigger need
`reloading`. A handler for `orders` cannot discharge a `users` refresh. The
same requirement survives a `craftComputed` derived with `yield* settled(ref)`
and a service shortcut. `CraftSettledReloadSourcesOf<typeof reader>` exposes
the inferred names for type tests.

## Runtime behaviour

While a source is pending, the boundary renders its fallback and detaches the
suspended subtree's DOM — **detaches, not destroys**. Keeping it alive is what
makes resumption work: the suspended bindings stay subscribed to their source's
status, so they re-run and release the boundary the moment the data arrives.

Two escapes are reported rather than silently swallowed:

- a settled read that suspends with no boundary above it throws
  `CraftUnhandledPendingError`;
- a settled read whose source carries an exception with no `catchNode` above it
  throws `CraftUnhandledExceptionError`.

The first is the runtime backstop for what the types cannot see — typically a
settled read hidden inside a lambda (`() => users.settledValue().name`), where
the brand that carries the obligation is lost. Bind the value **by reference**
(`span(users.settledValue)`, `span(teams)`) to keep the compile-time guarantee.

## Two boundaries, three obligations

The two exceptional exits and the non-throwing refresh are independent:

| Exit                            | Thrown                 | Boundary                       | Checked at            |
| ------------------------------- | ---------------------- | ------------------------------ | --------------------- |
| nothing to show yet             | `CraftNotSettled`      | `pendingNode` with `fallback`  | `craftComponent(...)` |
| the source carries an exception | `CraftGenShortCircuit` | `catchNode`                    | `craftComponent(...)` |
| declared background refresh     | no throw               | `pendingNode` with `reloading` | `craftComponent(...)` |

All three bubble up the node tree until a boundary clears them, and fail the
`craftComponent` template argument when uncovered. A `pendingNode` is not an
exception boundary — settled exceptions pass straight through it, and vice
versa.

These two throws are intentional CraftTS control flow. The shared
`isCraftControlFlow(error)` predicate identifies them so observability and
error-conversion wrappers can rethrow them without logging or taking an app
snapshot. If a pending read escapes its boundary, it becomes
`CraftUnhandledPendingError`; that is a real template error and remains
observable.

```typescript
div([span(summary)])
  .pipe(pendingNode.exhaustive({ issue: () => Skeleton() }))
  .pipe(catchNode.exhaustive({ INVOICE_REJECTED: () => Rejected() }));
```

A `catchNode` handler receives the exception as `AnyCraftException`: its `code`
is known, its payload is not. Reach for `matchNode` when the fallback needs the
payload itself.

## Answering states at the component level

`pendingNode` and `catchNode` wrap the content they replace. When the indicator
belongs elsewhere — a spinner in the header, an error banner above the list —
answer the states with [`asyncStateNode`](/guide/components/async-state-node)
instead.

A source that has not started (a query whose `params` may be `undefined`, a
mutation never triggered, an `asyncProcess` not started) is **idle**, a fourth
obligation next to the three above. Lift it with an `idle` slot on the
`pendingNode` — the catch-all (`pendingNode({ fallback, idle })`) or the handler
object of `exhaustive` and `only` — or with an `asyncStateNode` `idle` handler.
`idle: () => []` is legitimate: nothing to show until the user acts. Without an
`idle` slot, an idle source still shows the loading fallback at runtime.

## Current limits

- A parameter change or arbitrary side effect can trigger another load without
  a declared reload marker. Its indicator works at runtime but is not required
  statically. Keep literal source names: widened `string` cannot identify a
  particular source (notably inside some composed insertion callbacks).
- The compiler checks that a slot exists, not that it returns visible content.
  Raw `value` reads do not participate. The [ESLint rule](../routing/eslint-rules.md#keep-async-results-visible-to-the-template-checker)
  catches common unguarded bindings, not arbitrary data flow.
- The boundary observes each active resource instance separately, even when
  two services use the same name. The last binding leaving a branch releases
  its observation. Handler keys are still names: two `users` instances in
  one boundary share the same indicator. Use separate boundaries for separate UI.
- A component cannot yet delegate its boundaries to its caller: all three checks
  are enforced on each `craftComponent` template. A child that renders a
  settled read needs its own `fallback` and, for a reloadable source, its own
  `reloading` slot. Use a portal to show that indicator outside the child.
  Delegation to the caller is tracked in [#84](https://github.com/craft-ts/craft-ts/issues/84).
- Hiding a settled read inside a plain lambda can erase its brand. Suspension
  and exceptions still have runtime backstops; a missing refresh slot does not.

The pending fallback is announced to assistive tech (`aria-live`, `aria-busy`).
See [Accessibility](/guide/components/accessibility).
