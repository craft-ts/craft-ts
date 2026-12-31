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

The container pays for the room the feedback takes, with a sheet from a `*.style` module:

<<< @/tests/snippets/guide/components/async-state-node.style.ts#sheet

<<< @/tests/snippets/guide/components/async-state-node.spec.ts#async-state-node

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

## `busy`: one indicator for both

When `loading` and `reloading` show the same thing, `busy` answers both:

```ts
asyncStateNode(users, { busy: () => Spinner() });
asyncStateNode([users, teams], { busy: () => Spinner() }); // shared by the group
```

An explicit `loading` or `reloading` wins over `busy` for its own phase:
`{ busy: () => Spinner(), loading: () => Skeleton() }` shows the skeleton on the
first load and the spinner on every reload. `busy` does not answer `idle` or
exceptions.

## `noFeedback(reason)`: no feedback, on purpose

Silence is a UX decision too. `noFeedback` assumes it explicitly, with the
reason, and lifts the obligation exactly like a handler:

```ts
import { noFeedback } from '@craft-ts/component';

asyncStateNode(price, {
  loading: () => Skeleton(),
  reloading: noFeedback('Le prix précédent reste valable pendant le recalcul.'),
});
```

It works wherever a handler is accepted (`loading`, `reloading`, `idle`,
`busy`). The `reason` must be a non-empty string literal — `noFeedback('')` does
not compile — and it stays readable on the handler (`handler.reason`) and in its
type. At runtime nothing is rendered for the phase, as with `() => []`; a mutation
without `reloading` still reuses `loading` for a new attempt, but an explicit
`reloading: noFeedback(...)` keeps that retry silent.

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

The fragments of this page leave out the `asyncSlot` of the container to stay
short; any of them that answers `loading`, `reloading` or `busy` needs one on an
ancestor, see [below](#a-feedback-needs-a-slot-asyncslot).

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

<<< @/tests/snippets/guide/components/async-state-node-idle.spec.ts#idle

`idle: () => []` is legitimate: it says « nothing to show until the user acts »
and is **not** the same as `reloading: () => []`, which hides a refresh while
the old value stays on screen. Prefer `noFeedback(reason)` for that silence.

Idle is distinct from loading at runtime: `CraftNotSettled` carries
`reason: 'idle' | 'loading'`. A `pendingNode` holds nothing back for an idle
source: only `asyncStateNode` answers it.

## Mutations

A component displaying a query that reacts to a mutation must also answer the
**write**, even if it never reads the mutation result. `insertReactOnMutation`
records updates, patches, optimistic variants and enabled reloads. A disabled
reload alone creates no obligation. A query spinner is not a save indicator:
there may be no query request at all, or the request may start after the write.

<<< @/tests/snippets/guide/components/async-state-node-idle.spec.ts#mutation

The write needs its own handler for each of its exceptions, here `HttpError`:
catching query errors does not handle a failed write. When multiple displayed
queries share this write, answer it once. There is no mutation `idle` obligation
unless the mutation result itself is rendered.

An isolated invocation with no displayed result or linked read is not a
settled read. For optional feedback only, use the observer:

```typescript
button({ click: function* () { yield* save.mutate(1); } }, ['Save']),
asyncStateNode.observe(save, { loading: () => p('Saving…') }),
```

A component that does render `save.settledValue` answers `idle` (never
triggered), `loading` and its exceptions with `asyncStateNode(save, …)`.

## A feedback needs a slot: `asyncSlot`

A loading feedback that arrives without room pushes the page. The compiler now
asks the container to say what the feedback takes from the layout. An
`asyncStateNode` with a `loading`, `reloading`, `busy` or `observe` handler
(not `noFeedback`) must sit under an ancestor, in the same template, that
declares a slot. Without one, `craftComponent` reports
`ERROR_async_feedback_without_a_slot`.

```ts
import { asyncSlot, craftStyles, unit } from '@craft-ts/style';

const ui = craftStyles('orders', {
  // Before: minBlockSize(unit.rem(1.5)), a number copied from the content.
  status: [asyncSlot.reserved({ block: unit.rem(1.5) })],
  // The skeleton and the list share one cell.
  body: [asyncSlot.stack],
  cell: [asyncSlot.cell],
});

div({ class: ui.status }, [
  asyncStateNode(orders, { loading: () => span('Chargement…') }),
]);
```

| Slot                                    | What the feedback takes from the layout                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------- |
| `asyncSlot.overlay`                     | nothing: it lies over the container (`position: relative` + inset 0)               |
| `asyncSlot.reserved({ block, inline })` | a fixed room, paid by the container; the feedback is clamped to it                 |
| `asyncSlot.stack`                       | the cell of a grid it shares with the content (the content takes `asyncSlot.cell`) |
| `asyncSlot.shift('reason')`             | something, on purpose: the reason is mandatory and counted as debt                 |

The slot also tells the renderer how the feedback sits, so a site declares
nothing about it: under `overlay` the feedback lies **over** the data, which
shows at once; under `stack`, `reserved` and `shift` it **replaces** the data
for its minimum time (see [smart loading](#smart-loading-when-the-indicator-shows)).
The nearest slot above wins.

The renderer marks the element that holds a feedback in flight with
`data-craft-async-slot`, and only then; the CSS of the slot reads it. The mark
disappears once the source has settled.

`shift` is named after the container, not `layoutShift`, because the
obligation lives in the style channel of the container that answers it.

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
| `ERROR_handler_exception_must_be_caught_in_the_handler`          | a handler, such as a `click`, raises an exception it does not catch       |
| `ERROR_handler_cannot_wait`                                      | a handler returns a program that waits: start a `mutation` instead        |
| `ERROR_async_state_handles_exceptions_not_raised_here`           | an exception handler for a code the sources never raise                   |
| `ERROR_async_state_exception_handled_twice`                      | an exception code answered by a node **and** a `catchNode`                |
| `ERROR_async_state_answered_inside_a_pendingNode`                | an answer placed under a boundary that hides it, e.g. `users:loading`     |
| `ERROR_async_feedback_without_a_slot`                            | a loading feedback with no `asyncSlot` on an ancestor                     |

The obligations follow the value through services. A member read through a
service, with `yield* View.rows()` in a computation or in a template binding,
asks for the same answers as the source it derives from, and the message names
that source, however many services stand between them.

```typescript
// `View.rows` derives from the query `list` of `Users`.
div([
  asyncStateNode(Users.list, { busy: () => p('Loading…') }),
  ul(forNode(View.rows, { track: (user) => user.id }, (user) => li(user.name))),
]);
```

The same holds for an event handler and for the `method` of a `mutation` that
read through a service, although they render nothing. When the value is known to
be there by the time they run, say so on the template with
`asyncStateNode(Users.list, { busy: noFeedback('the button waits') })`.
`asyncStateNode.observe` is not enough, since it answers nothing.

An exception code takes two answers, one for the handler and one for the source:

```typescript
const greet = craftGen(function* () {
  return yield* Welcome.greeting(); // derives from `Profile.user`
});

div([
  asyncStateNode(Profile.user, {
    busy: noFeedback('the button waits'),
    exception: { NOT_FOUND: () => p('No profile') },
  }),
  button(
    {
      *click() {
        yield* greet().pipe(
          catchTag('NOT_FOUND', function* () {
            return '';
          }),
        );
      },
    },
    'Greet',
  ),
]);
```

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

## Raw reads carry the same obligations

Reading `users.value`, `users.status`, `users.isLoading` (or the same members of
`users.resource`) in a template binding or in a generator `craftComputed` is
not a way around the check: the read carries the same `loading` obligation as
`settled()`, plus `reloading` when the source can reload. It propagates through
every computed derived from it, so a value derived twice still asks for an
answer.

```typescript
// ❌ ERROR_async_source_loading_without_a_handler: 'users'
div([span(function* () { return (yield* users.value())?.length; })]);

// ✅
div([
  asyncStateNode(users, { busy: noFeedback('The count is cosmetic.') }),
  span(function* () { return (yield* users.value())?.length; }),
]);
```

Raw reads carry no `idle` obligation (a source that never started shows its
empty value, as before) and no exception obligation.

### Showing the phase answers it

`.value()` (and any read of data) keeps the obligations. A read of **`isLoading`
or `status`** — of the resource, or of a computed derived from it — discharges
`loading` (and `reloading`, when the source can reload) as soon as it sits in a
**visible property**. The list is closed:

| Visible property             | Example                                              |
| ---------------------------- | ---------------------------------------------------- |
| `disabled`                   | `button({ disabled: save.isLoading }, 'Save')`       |
| `aria-busy`                  | `div({ 'aria-busy': save.isLoading }, [...])`        |
| a rendered text child        | `p(save.status)`, `span(function* () { ... })`       |
| `class` (and class variants) | `div({ class: tone })` with `tone` reading the phase |
| `data-*` attributes          | `div({ 'data-busy': save.status })`                  |

```typescript
// ✅ the button shows the phase: nothing else to write
button({ type: 'submit', disabled: save.isLoading }, 'Save');

// ❌ read but shown nowhere (ifNode condition, title, ...): nothing is discharged
div({ title: users.status });
```

Displayed **data** from the same source still owes its answer unless a
visible phase read of that source sits somewhere in the component:
`span(users.value…)` plus `button({ disabled: users.isLoading })` is accepted.

`asyncStateNode(save, { loading })` **and** `disabled: save.isLoading` on the
same source are both accepted: showing the phase is a discharge, not a
handler, so it never raises `ERROR_async_state_handled_twice`. That error
stays for two nodes answering the same state.

### A computed as a source

A `craftComputed` that reads resources (through `settled()` or a raw read in a
generator) keeps a runtime link to them. `asyncStateNode` and the `asyncPhase`
option accept it and follow the aggregated phase of its sources (`loading`
before `reloading` before `idle`), as they do for an array of sources. This
lets you drop a `craftExpose` that only existed to give the template something
to answer.

```typescript
const userName = yield* craftComputed('userName', function* () {
  return (yield* user.value())?.name ?? '';
});
div([
  // `card.status` is an `asyncSlot.reserved({ block: unit.rem(1.5) })`.
  div({ class: card.status }, asyncStateNode(userName, { loading: () => p('Loading…') })),
  p(userName),
]);
```

Limits: a function-form computed (`() => user.hasValue()`) has no link, and a
source read only in a branch not yet taken is linked once that branch runs.

### A second run that keeps the old value

- A **query**'s `preservePreviousValue` defaults to `true`; a query whose
  `params` read reactive values asks for `reloading` (or `busy`), also for the
  `craftComputed`s of its insertions.
- An **asyncProcess** that declares `preservePreviousValue` (any function:
  TypeScript widens `() => false` to `() => boolean`, so the return value is not
  read) asks for `reloading`, `busy` or `noFeedback`, because the second run
  keeps the previous result on screen. Without the option, the second run
  empties the value and a plain `loading` is enough.
- A **mutation** keeps accepting `loading` alone, even with
  `preservePreviousValue`: the renderer reuses the `loading` handler for a
  repeated mutation run when no `reloading` handler exists. A mutation that was
  never triggered stays silent (`idle` is not demanded).

## `asyncPhase`: animate an existing element in CSS

`asyncStateNode` inserts a new element. To give feedback on an element that is
already there (a price that fades while it reloads), bind the resource to it and
style the phase in the class. CSS costs no DOM write per frame. The phase
axis only takes paint properties (`opacity`, colour, `filter`, `transform`,
shadow…): a layout property such as `display` or `padding` is a type error
(`ERROR_this_state_must_not_move_the_layout_but_it_sets_<property>`). To move
the layout on purpose, wrap it: `shiftsLayout('reason', display.none)`.

```ts
import { asyncPhase, craftStyles, opacity, num, transitions, prop, unit, when } from '@craft-ts/style';

const timing = craftStyles('timing', {
  price: [
    ...transitions([prop.opacity], { duration: unit.ms(160) }),
    when(asyncPhase.reloading, [opacity(num(0.55))]),
  ],
});

strong({ class: timing.price, asyncPhase: quote }, quote.label);
// several sources: asyncPhase: [quote, delivery] (the most urgent phase wins)
```

The element carries `data-async-phase="idle | loading | reloading | resolved |
local | exception"`, following the resource.

**Discharge.** The binding answers `loading` only if the class styles
`asyncPhase.loading`, and `reloading` only if it styles `asyncPhase.reloading`
(even nested under another condition). Otherwise the usual
`ERROR_async_source_*` stays. With a union of classes, every branch must style
the phase. `idle` and `exception` are never discharged: keep an `asyncStateNode`.

**`observePhase`.** Same attribute, answers nothing. Use it when an
`asyncStateNode` already answers the phase, otherwise the compiler reports
`ERROR_async_state_handled_twice`.

**Reduced motion.** The global foundation neutralises animations and transitions
under `prefers-reduced-motion`, so static declarations (opacity, colour) stay as
the static feedback. A class can also give `motion.reduced` an explicit look.

Limits: the class is checked by its type brand only (a dynamic class is not
seen); the runtime answers both phases whatever the class; `asyncPhase` and
`observePhase` cannot be combined on one element.

## Smart loading: when the indicator shows

An indicator that flashes for 80 ms is noise. The **displayed** phase (what
`asyncStateNode` renders and what `data-async-phase` carries) follows three
tiers, set once for the app:

```ts
provideAsyncTimings({ after: 300, minimum: 400, slow: 3000 }); // the defaults
```

- **`after`** – a source answering sooner shows no indicator at all: the data is
  there directly. Aligned with the router's `stayMs`.
- **`minimum`** – once shown, an indicator stays at least this long, so an
  answer landing just after it does not make it blink.
- **`slow`** – this long after the request started, the `slow` handler and
  `asyncPhase.slow` step in, laid over `loading` / `reloading`.

Only the display is delayed. `status()`, `isLoading()` and `aria-busy` stay the
immediate truth; an empty live region is busy at once, even before the
indicator exists. On the server, and while hydrating, there is no timer: the
indicator is rendered as before.

Two options at the site, with no new obligation:

```ts
asyncStateNode(rows, {
  loading: () => Skeleton(),
  slow: () => p('Still working…'),   // past `slow` ms
});
asyncStateNode(save, {
  loading: () => p('Saving…'),
  timing: 'immediate',               // no `after`: an acknowledged action
});
```

- `timing: 'smart' | 'immediate'`. A **mutation** or an **asyncProcess** is a
  user action: `immediate` by default, since an unacknowledged click feels
  broken. A **query** follows its params: `smart`. `minimum` applies to both.
- **Replace or over** is not an option: the nearest `asyncSlot` above says it.
  Under `asyncSlot.overlay` the indicator lies **over** the content, so data
  shows at once and only the indicator lingers. Under `stack`, `reserved` or
  `shift` it **replaces** the content (a skeleton): data is held back until
  `minimum` has elapsed. A mutation or an asyncProcess never holds its own
  result. A site therefore cannot contradict its container. The slot is read
  from the container's class when it mounts; a class that is not a Craft style
  carries no slot, and a query then replaces.
- `slow: () => …`, see above.

On an element: `div({ asyncPhase: rows, asyncTiming: 'immediate' })`, and
`when(asyncPhase.slow, [...])` in CSS (`data-async-slow`, paint only).

Tests: the shared vitest setup `instant-async-timings.vitest-setup` provides
`{ after: 0, minimum: 0 }`; a spec about the tiers provides its own
`provideAsyncTimings` and drives them with fake timers.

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
- A query run again (a `method` with an argument, or a plain `params` function
  that may read a signal) keeps its previous value, so it owes `reloading`
  (or `busy` / `noFeedback`). Only a generator `params` without reactive read,
  or a function returning a literal typed as such (`() => true as const`), is
  seen as constant: a bare `() => true` is widened to `boolean`. A `method`
  with no argument is not a method (no `call`). The public `status()` reads
  `'reloading'` on that second run, as for an explicit `reload()`: a run that
  starts while a previous value is kept is a reload (`isLoading()` stays
  `true`). Without a kept value (first load, `defaultValue` only, or
  `preservePreviousValue: () => false`) it stays `'loading'`.
- An insertion that does not know what precedes it accepts any reload source of
  the query it joins: that check is not strict there.
- `hasValue()` and `resource.snapshot` are not tracked. A function-form
  `craftComputed` cannot read a yieldable ref, so it has nothing to carry.
- The `preservePreviousValue` rule covers the main `asyncProcess` overloads;
  the specialised stream and schema ones are not covered yet.
- Server rendering follows the route's suspension policy for loading, not idle.
  Unexpected technical errors propagate to the host, not a business-code handler.
