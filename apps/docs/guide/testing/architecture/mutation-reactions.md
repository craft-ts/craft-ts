# Mutations must have a read-side reaction

`assertMutationHasReactOn` requires every mutation to be read by a reaction:
an `insertReactOnMutation` on a query, or an `insertStateReactOnMutation` on a
state, unless the mutation is explicitly allowed:

<<< @/tests/snippets/guide/testing/architecture/mutation-reactions.spec.ts#example

## What it prevents

The stale-list bug is easy to write:

```typescript
const createTask = yield* mutation('createTask', {
  method: (input: NewTask) => input,
  loader: saveTask,
});

// The list query exists, but nothing says it reacts to createTask.
```

The write succeeds and the database contains the new task, while the list on
screen remains unchanged until a full reload. The graph sees that the mutation
has no `triggers` edge and fails CI.

## The declared relationship

Put the insertion on the query:

```typescript
const tasks = yield* query(
  'tasks',
  { params: filters, loader: loadTasks },
  insertReactOnMutation(createTask, {
    reload: { onMutationResolved: true },
  }),
);
```

The same rule covers nested `insertQueryPipe` composition. It does not require
every mutation to reload every query — only that the write has an explicit
read-side policy somewhere.

## Local data versus remote data

A reaction on a **state** is a legitimate reader of a mutation, with one
boundary:

- **Owning purely local data is legitimate.** A chat history, a draft list or a
  undo stack has no server source; the mutation is its only writer, and
  `insertStateReactOnMutation` is the declarative way to say so.
- **Duplicating remote data in a local state is not.** A basket that keeps its
  own decremented copy of a stock, or a state that mirrors a query value, makes
  two sources of truth for one remote value. Read the remote value where it is
  needed, and let the mutation reload the query that owns it with
  `insertReactOnMutation`.

The architecture check only proves that the write is read somewhere; it cannot
tell which kind of data a state holds. The
[`no-mirrored-resource-value`](/guide/routing/oxlint-rules#let-the-framework-do-the-step-declarative-preset)
rule keeps the pressure on the remote half, and
[`prefer-insert-state-react-on-mutation`](/guide/routing/oxlint-rules#let-the-framework-do-the-step-declarative-preset)
recommends the declarative form for the local half.

```typescript
// ✅ local history: no server source, read by a state
const send = yield* mutation('send', { method: (text: string) => text, loader: post });
yield* state(
  'history',
  [] as string[],
  insertStateReactOnMutation(send, {
    update: ({ mutationValue, stateValue }) => [...stateValue, mutationValue],
  }),
);

// ❌ remote duplication: the stock lives on the server, the state copies it
// ⚠ no-mirrored-resource-value
yield* state(
  'stock',
  0,
  insertStateReactOnMutation(addToBasket, {
    update: ({ mutationValue }) => mutationValue,
  }),
);

// ✅ derive it: the query owns the stock, the mutation reloads it
const stock = yield* query(
  'stock',
  { loader: fetchStock },
  insertReactOnMutation(addToBasket, { reload: { onMutationResolved: true } }),
);
```

`no-mirrored-resource-value` reports the two direct routes: an
`insertStateReactOnMutation` whose `update` returns `mutationValue` as it is, and
an `insertReactOnQuery` that writes `queryValue` as it is with `set()` or
`update()`. The value is remote by construction there (it comes from a mutation
loader or a query). A transformed or extracted value (`[...stateValue, mutationValue]`,
`mutationValue.items.map(...)`, `mutationValue.email`, `stateValue + 1`) stays
accepted: it may be local data or a legitimate derivation, and the rule does not
try to prove otherwise. Deriving instead of copying is what removed a real stock
leak from a ported basket.

## Legitimate fire-and-forget writes

Logout, telemetry and an export may intentionally have no query to refresh:

```typescript
assertMutationHasReactOn(graph.graph, {
  allow: ['logout', 'sendTelemetry', 'exportUsers'],
});
```

Keep the allowlist named and small so a newly orphaned mutation cannot hide in a
generic `allow: ['*']` convention.

### Waive one mutation in `architecture/waivers.ts`

`craft-architecture-check` and `architectureReport` do not take the `allow`
list: they read [`architecture/waivers.ts`](/guide/testing/architecture#waivers).
The `mutation-react-on` rule reports **one finding per mutation**, and each
finding names the waiver target of that mutation, `primitive:<owner>.<name>`:

```text
Mutation logout has no query or state reacting to it (src/session.ts:5). Add
insertReactOnMutation(logout, …) to the query this write makes stale, or
insertStateReactOnMutation(logout, …) to a state that owns purely local data. For a
fire-and-forget write (logout, telemetry, export), waive this mutation alone in
architecture/waivers.ts: { rule: 'mutation-react-on', target: 'primitive:Session.logout', reason }.
```

Before — a `'*'` waiver excuses every mutation of the application, including
the next one that forgets its `insertReactOnMutation`:

```typescript
// ❌ hides every future orphaned mutation
{
  rule: 'mutation-react-on',
  target: '*',
  reason: 'A logout has no read side to refresh.',
},
```

After — the waiver names the one legitimate fire-and-forget mutation; any other
mutation without a reaction still fails the check:

```typescript
// ✅ excuses Session.logout only
{
  rule: 'mutation-react-on',
  target: 'primitive:Session.logout',
  reason: 'A logout has no read side to refresh.',
},
```

The fix is a choice, not an autofix: either add `insertReactOnMutation(...)` to
the query the write makes stale, or, when nothing on screen reads what the
mutation writes, copy the target from the message into a reasoned waiver. A
targeted waiver becomes **stale**, and fails the check, once its mutation gains
a reaction or is removed.

A `'*'` waiver for `mutation-react-on` is still accepted, so existing waiver
files keep passing, but prefer one targeted waiver per fire-and-forget mutation.

## See also

- [Reacting to mutations](/guide/state/react-on-mutation)
- [Write server data](/learn/06-mutate-data)
