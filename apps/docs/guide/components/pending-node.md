# settledValue & pendingNode

Reading an async value in a template without ever handling `undefined`, and
keeping the data out of the document while it loads.

`pendingNode` is a **suspension boundary**: « here, we wait for what is read
below ». It has no slot and renders nothing. Every state of a source — `idle`,
`loading`, `reloading`, `exception` — is answered by
[`asyncStateNode`](/guide/components/async-state-node), the only node that
answers a state.

**Use it when** a template renders data that comes from a `query` and the
subtree must not be shown until the data exists.
**Not when** you want to drive the loading state yourself: `query.value()`
(`T | undefined`) and `query.status()` stay exactly as they were.

## Import

```typescript
import { settled } from '@craft-ts/core';
import { asyncStateNode, pendingNode } from '@craft-ts/component';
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
throws a `CraftNotSettled`. A business exception throws through the existing
channel instead, and lands in the nearest `catchNode`.

Because the dependency is visible in the types, a template that renders a
suspending value that no `asyncStateNode` answers does not compile.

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
async source `users`_ so the template checker can enforce the answers.

## The boundary

Piped onto a node, `pendingNode()` detaches the subtree from the document while
a source read below it is loading, and puts it back when the data arrives:

```typescript
// `page.status` is an `asyncSlot.reserved({ block: unit.rem(1.5) })`.
div([
  div({ class: page.status }, [
    asyncStateNode(users, { loading: () => p('Chargement…') }),
  ]),
  div([span(teams), span(total)]).pipe(pendingNode()),
]);
```

A `loading`, `reloading` or `busy` feedback appears and disappears, so it must
sit under an ancestor that declares what it takes from the layout
(`asyncSlot.*`); without one `craftComponent` reports
`ERROR_async_feedback_without_a_slot`. The other fragments of this page leave the
slot out to stay short: see [A feedback needs a slot](./async-state-node.md#a-feedback-needs-a-slot-asyncslot).
Whether that indicator replaces the data (held back for its minimum time) or
lies over it is read from the slot: `overlay` lies over, the others replace.

The subtree stays **mounted** (its nodes live in a DocumentFragment, not
hidden by CSS), so its state survives the wait. The indicator is the
`asyncStateNode` next to it, wherever the template wants it.

The only option is the SSR behaviour (`ssr: 'block' | 'fallback' | 'client'`),
see [SSR and hydration](/guide/advanced/ssr-hydration).

Before, a boundary carried its own skeletons: `pendingNode({ fallback })`,
`.shared`, `.exhaustive`, `.only`, and the `reloading` and `idle` slots. They
are gone, so a state has **one** way to be answered and the strictest checks
apply to it:

```typescript
// before
pendingNode({ fallback: () => Spinner(), reloading: () => Spinner(), idle: () => Hint() });
// after
asyncStateNode(users, { loading: () => Spinner(), reloading: () => Spinner(), idle: () => Hint() });
```

A `pendingNode` does not discharge anything: a source read under it, with no
`asyncStateNode` for its loading state, fails with
`ERROR_async_source_loading_without_a_handler`. A `pendingNode` with no read
below it simply has nothing to detach.

### Several sources, several sections

One boundary detaches its subtree while **any** source below it loads. To show
the first section as soon as it arrives, use one boundary per section:

```typescript
div([
  asyncStateNode([users, orders], { loading: () => Spinner() }),
  span(userName).pipe(pendingNode()),
  span(orderCount).pipe(pendingNode()),
]);
```

### A boundary hides what it holds

A boundary detaches everything below it while it loads. An `asyncStateNode`
placed there would disappear with it, so the compiler refuses it with
`ERROR_async_state_answered_inside_a_pendingNode`. Put the node beside the
boundary:

```typescript
// refused: USERS-ERR is hidden while orders loads
div([
  header([asyncStateNode(users, { exception: { A: () => p('USERS-ERR') } })]),
  forNode(orders.settledValue, …),
]).pipe(pendingNode());

// accepted
div([
  asyncStateNode(users, { exception: { A: () => p('USERS-ERR') } }),
  div([forNode(orders.settledValue, …)]).pipe(pendingNode()),
]);
```

## What the compiler enforces

```typescript
craftComponent(
  'teamList',
  // ERROR_async_source_loading_without_a_handler: "users"
  function* () {
    const users = yield* query('users', { ... });
    const teams = yield* craftComputed('teams', function* () {
      const list = yield* settled(users);
      return list.length;
    });
    return div([span(teams)]).pipe(pendingNode());
  },
);
```

The sources bubble up through the node tree exactly like unhandled exception
codes do, and the check fires on the `craftComponent` template argument, naming
the sources that have no `asyncStateNode`. The obligation travels through
`forNode`, `ifNode`, `deferNode`, projected content and nested elements. In
`forNode`, the collection itself can suspend or raise an exception **before any
row exists**: cover the collection, not just its rows.

```typescript
const rows = forNode(users.settledValue, { track: user => user.id, empty: () => p('No users') }, renderRow);

return div([
  asyncStateNode(users, { loading: () => SkeletonList() }),
  rows.pipe(pendingNode()).pipe(
    catchNode.exhaustive({ USERS_UNAVAILABLE: () => RetryPanel() }),
  ),
]);
```

The reload and idle obligations, the duplicated answers and the codes that are
never raised are all checked on `asyncStateNode`: see
[What the compiler enforces](/guide/components/async-state-node#what-the-compiler-enforces).

## Stale-while-revalidate

A reload that keeps its previous value does **not** suspend: the stale value is
served while the new one is in flight, so a refetch never blanks a screen that
already has data. Only a source with nothing to show suspends, and so only then
does the boundary detach. To make a reload suspend again, clear the value with
`preservePreviousValue: () => false`.

A refetch is reported by the `reloading` handler of an `asyncStateNode`, shown
**next to the still-visible subtree**. To show it in a separate DOM target (a
toolbar), return a [portal](./portals.md) from the handler:

```typescript
asyncStateNode(users, {
  loading: () => Skeleton(),
  reloading: () => portalNode(() => toolbarStatus(), RefreshIndicator()),
});
```

::: warning Do not silence the check with an empty handler
`reloading: () => []` compiles, because the compiler checks that a handler
exists, not what it displays. The user then gets no feedback while stale data is
shown. If the refresh really needs no indicator, say so with
`reloading: noFeedback('Why the previous value stays valid.')` (see
[asyncStateNode](./async-state-node.md)) — or remove the reload trigger.
:::

A source needs a `reloading` handler when its insertions declare a trigger
(`insertReactOnMutation` with a reload, `insertReloadOnFocus`, an exposed
`reload()` method), when it is method-based, or when its params read reactive
values. `CraftSettledReloadSourcesOf<typeof reader>` exposes the inferred names
for type tests.

## Runtime behaviour

While a source is loading, the boundary detaches the suspended subtree's DOM —
**detaches, not destroys**. Keeping it alive is what makes resumption work: the
suspended bindings stay subscribed to their source's status, so they re-run and
release the boundary the moment the data arrives. An idle source holds nothing
back: its state is answered by the `idle` handler of an `asyncStateNode`.

Two escapes are reported rather than silently swallowed:

- a settled read that suspends with no `asyncStateNode` answering it throws
  `CraftUnhandledPendingError`;
- a settled read whose source carries an exception with no `catchNode` above it
  throws `CraftUnhandledExceptionError`.

The first is the runtime backstop for what the types cannot see — typically a
settled read hidden inside a lambda (`() => users.settledValue().name`), where
the brand that carries the obligation is lost. Bind the value **by reference**
(`span(users.settledValue)`, `span(teams)`) to keep the compile-time guarantee.

The debug-session recorder reports each suspension with
`fallbackRendered: false`, since the boundary renders no fallback.

## Obligations

| Exit                            | Thrown                 | Answered by                     | Checked at            |
| ------------------------------- | ---------------------- | ------------------------------- | --------------------- |
| nothing to show yet             | `CraftNotSettled`      | `asyncStateNode`                | `craftComponent(...)` |
| the source has not started      | `CraftNotSettled`      | `asyncStateNode`                | `craftComponent(...)` |
| the source carries an exception | `CraftGenShortCircuit` | `catchNode` or `asyncStateNode` | `craftComponent(...)` |
| declared background refresh     | no throw               | `asyncStateNode`                | `craftComponent(...)` |

All of them bubble up the node tree until an answer clears them, and fail the
`craftComponent` template argument when unanswered. A `pendingNode` is neither
an answer nor an exception boundary — settled exceptions pass straight through
it.

These two throws are intentional CraftTS control flow. The shared
`isCraftControlFlow(error)` predicate identifies them so observability and
error-conversion wrappers can rethrow them without logging or taking an app
snapshot.

## Current limits

- A side effect that is not a reactive `params` read (a `method` called again,
  or a `params` that is a plain function) can trigger another load without a
  declared reload marker. Its indicator works at runtime but is not required
  statically. Keep literal source names: widened `string` cannot identify a
  particular source.
- The compiler checks that a handler exists, not that it returns visible
  content. Raw `value`, `status` and `isLoading` reads do participate (see
  [Raw reads carry the same obligations](./async-state-node.md#raw-reads-carry-the-same-obligations)),
  but `hasValue()` and a function-form `craftComputed` (which cannot read a
  yieldable ref) do not. The [Oxlint rule](../routing/oxlint-rules.md#keep-async-results-visible-to-the-template-checker)
  catches common unguarded bindings, not arbitrary data flow.
- A component cannot yet delegate its answers to its caller: the checks are
  enforced on each `craftComponent` template. Delegation to the caller is
  tracked in [#84](https://github.com/craft-ts/craft-ts/issues/84).
- Hiding a settled read inside a plain lambda can erase its brand. Suspension
  and exceptions still have runtime backstops; a missing refresh handler does
  not.
- A source with replacement data (`insertPaginationPlaceholderData`) claims no
  `loading` handler: see
  [Replacement data answers `loading`](./async-state-node.md#replacement-data-answers-loading).
