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
`Suspense`. When each zone deserves its own skeleton, name the sources instead;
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
a computed derived from them.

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
const rows = forNode(users.settledValue, { track: user => user.id }, renderRow);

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
coverage **outside** that boundary. The `reloading` slot itself is optional:
`exhaustive` checks source names, not whether a refetch can happen.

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

## Two boundaries, two obligations

A settled read has two exits and each one has its own boundary:

| Exit                            | Thrown                 | Boundary      | Checked at            |
| ------------------------------- | ---------------------- | ------------- | --------------------- |
| nothing to show yet             | `CraftNotSettled`      | `pendingNode` | `craftComponent(...)` |
| the source carries an exception | `CraftGenShortCircuit` | `catchNode`   | `craftComponent(...)` |

Both bubble up the node tree until a boundary clears them, and both fail the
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

## Current limits

- Selected query members (`select(...)` / `selectOrCreate(...)`) expose a
  settled read, but the boundary tracks reloads by source name, not by member
  ID. Two members of the same query do not get independent indicators in one
  boundary.
- A component cannot yet delegate its boundaries to its caller: both checks are
  enforced on each `craftComponent` template.
- A settled read hidden inside a lambda loses its brand, and with it both
  compile-time obligations — the runtime backstops still fire.

The pending fallback is announced to assistive tech (`aria-live`, `aria-busy`).
See [Accessibility](/guide/components/accessibility).
