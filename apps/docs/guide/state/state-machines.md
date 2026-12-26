# State machines

`craftStateMachine` models a finite workflow as a named, typed, reactive
primitive. It is useful when a feature has a small set of meaningful modes —
for example, an editor that is either reading or editing, a form that moves
through validation and submission, or a resource that moves through loading,
success and failure.

The important part is not only that the machine has states. It is that the
states and the transitions are **100% declarative**: the machine describes
which events can enter each state, and Craft derives the current state from
those declarations at runtime.

## Generated checks and replay

Test transition logic with a deterministic command generator, an initial model,
a transition function, and an invariant. `checkCraftMachine` uses an explicit
seed, checks the invariant after every command, and reports a minimized command
sequence when an invariant throws. No runtime dependency is added to production.

```ts
checkCraftMachine({
  seed: 42,
  runs: 100,
  steps: 30,
  initial: () => ({ count: 0 }),
  generate: random => Math.floor(random.next() * 3),
  transition: (state, command) => ({ count: state.count + command }),
  invariant: state => {
    if (state.count < 0) throw new Error('count must remain non-negative');
  },
});
```

A failure exposes `error.failure.replay`; run that exact case with
`replayCraftMachine(options, error.failure.replay)` while debugging. The random
stream is stable for the same seed and run index: `random` is the
`SeededCraftRandomRuntime` that session recordings already use. Generators are
plain explicit functions, so command domains remain typed and need no schema
library.

## A different perspective on transitions

Many state-machine APIs describe a transition from the current state:

```text
while in reading, when edit happens, go to editing
```

That perspective makes the target explicit in the transition itself. You look
at the `reading` state's handlers to discover where an `edit` event goes.

Craft reverses the perspective. Each entry in the transitions record describes
**how to enter that step**. The record key is the target step, and `transit()`
inside that step's block means “attempt to enter this step”. It does not take a
state name because the surrounding key already supplies it.

If you are used to XState or a similar state-machine API, the difference is
the direction in which you read the same workflow graph. You may usually start
from `reading` and ask “where does `edit` go?”. In Craft, you start from
`editing` and ask “which event makes the machine enter `editing`?”. The graph
is still explicit; its declarations are owned by their destination step.

```typescript
function* (context, transit) {
  return {
    reading: transitionStep(function* () {
      yield* initStateMachine(() => transit());
      yield* on$(context.commit$, () => transit());
      yield* on$(context.cancel$, () => transit());
    }),

    editing: transitionStep(function* () {
      yield* on$(context.edit$, () => transit());
    }),
  };
}
```

Reading this declaration tells you immediately:

- `reading` is entered during initialisation, after `commit`, or after
  `cancel`;
- `editing` is entered after `edit`.

There is no `currentStep = ...`, no imperative transition table, and no string
such as `transit('editing')`. The destination is the step whose block declared
the event. If an event attempts to enter the step that is already active, the
attempt is a no-op.

This makes the transition logic especially easy to inspect: to answer “when
can the machine enter `reading`?”, read the `reading` block and look at the
events it listens to. The machine's transition behavior is visible in the
declarations themselves.

The same principle applies to the steps themselves. Each step registered in a
`craftStateMachine` can be 100% declarative: its context can be assembled from
Craft primitives, its event reactions can be expressed with `on$`, and its
view can be selected from the typed step context. A step does not need an
imperative “enter” function that manually changes the machine or coordinates
the rest of the feature.

## Context from named primitives

The context factory can yield named primitives just like a service. If it does
not return an object, the yielded names are the context properties. Explicit
returned context is still supported; it selects the exact context shape.
An omitted step projection is valid: that step still exists and exposes only
its `step` discriminant.

```typescript
function* () {
  yield* state('count', 0);
  yield* source$<void, 'saved$'>('saved$');
  // Transitions can read context.count and listen to context.saved$.
}
```

For IO outcomes prefer `on$(resource.events$, …)` to reconstructing a retry from
status changes. See [Reacting to an attempt](/guide/state/server-state#reacting-to-an-attempt).

## Recomputations as transition triggers

When a transition is caused by a value derived inside Craft, keep that value in
the machine. Register `on$(toChanges(...), ...)` in the destination step and
pass the value to `transit(...)`:

```typescript
reading: transitionStep(function* () {
  yield* on$(
    toChanges(context.saveProfile.status).pipe(
      filter((status) => status === 'resolved'),
    ),
    function* (status) {
      yield* transit(status);
    },
  );
}),
```

Here `transit(status)` attempts to enter `reading`, because that is the step
that declares the callback. Add a `transitionGuard(({ from, event }) => ... )`
when only particular source steps or values may enter it. Do not forward a
derived value through a second `source$` and an insertion method that switches
on `currentStep()`; that moves the transition graph out of the machine.

Craft installs callbacks from every declared step, so a guard must control
which attempts are accepted. A guard should decide whether to transition, not
perform state updates or resource actions. If one derived event chooses among
several destinations and needs state changes only after the chosen transition
is accepted, the target-oriented API may not express that cleanly. Treat that
as an API gap to design explicitly rather than rebuilding an imperative
dispatcher in the insertion.

## The text editor example

The demo application contains a complete [declarative text editor
example](https://github.com/craft-ts/craft-ts/blob/main/apps/demo/src/app/examples/primitives/state-machine/text-editor.ts).
It has two steps:

```text
reading  ← initialisation, commit, cancel
editing  ← edit
```

The machine's context owns the events and the text state. The transitions only
declare which events enter which step:

```typescript
const machine =
  yield* craftStateMachine(
    'textEditor',

    function* () {
      const edit$ = yield* source$('text.edit');
      const commit$ = yield* source$('text.commit');
      const cancel$ = yield* source$('text.cancel');

      const text = yield* state(
        'text',
        { committedValue: '', value: '' },
        function* (context) {
          yield* craftPipe(
            context,
            insertDeepYieldable(),
            function* ({ patch }) {
              yield* craftMethod('change', (value: string) =>
                patch(() => ({ value })),
              );
              yield* on$(commit$, () =>
                patch((current) => ({ committedValue: current.value })),
              );
              yield* on$(cancel$, () =>
                patch((current) => ({ value: current.committedValue })),
              );
            },
          );
        },
      );

      return { edit$, commit$, cancel$, text };
    },

    function* (context, transit) {
      return {
        reading: transitionStep(function* () {
          yield* initStateMachine(() => transit());
          yield* on$(context.commit$, () => transit());
          yield* on$(context.cancel$, () => transit());
        }),
        editing: transitionStep(function* () {
          yield* on$(context.edit$, () => transit());
        }),
      };
    },

    function* ({ text, cancel$, commit$, edit$ }) {
      return {
        reading: { text, edit$ },
        editing: { text, commit$, cancel$ },
      };
    },
  );
```

The first factory creates the shared context. The second factory declares the
machine's steps and their incoming events. The third factory gives each step a
typed context for its view: the reading view can edit, while the editing view
can commit or cancel.

`insertDeepYieldable()` makes the object-valued `text` state deeply readable.
The template can therefore bind to `reading.text.value` and
`reading.text.committedValue` without creating a separate `craftComputed` for
each property.

## Rendering the current step

The machine exposes `currentStep` as a union of step names and
`currentStepWithContext` as a discriminated union. Use the latter when each
step needs different data or actions:

```typescript
matchNode.exhaustive(machine.currentStepWithContext, 'step', {
  reading: (reading) =>
    div([
      p(['Committed value: ', reading.text.committedValue]),
      p(['Current value: ', reading.text.value]),
      button({ click: () => reading.edit$.emit() }, 'Edit'),
    ]),

  editing: (editing) =>
    div([
      input({
        value: editing.text.value,
        input: function* (event) {
          yield* editing.text.change(event.currentTarget.value);
        },
      }),
      button({ click: () => editing.commit$.emit() }, 'Commit'),
      button({ click: () => editing.cancel$.emit() }, 'Cancel'),
    ]),
});
```

`matchNode.exhaustive` checks that every step is handled, and narrows the
handler argument to that step's context. Adding a new step therefore produces
compile-time feedback both in the machine's transition record and in the
rendering code.

If the view only needs the name, use the shorter scalar form:

```typescript
matchNode.exhaustive(machine.currentStep, {
  reading: () => p('Reading'),
  editing: () => p('Editing'),
});
```

## Guards

The event declaration says when a transition is attempted. A
`transitionGuard` says whether that attempt is accepted. Guards can be local to
one step, global to the machine, or attached to one particular attempt:

```typescript
editing: transitionStep(function* () {
  yield* on$(context.edit$, () =>
    transit().pipe(
      transitionGuard(({ context }) => context.form.isValid()),
    ),
  );
}),
```

A guard can also be a generator and yield Craft services. Those dependencies
become part of the machine's dependency graph. This keeps the condition
declarative as well: the transition is still described by its event and its
accepted predicate, rather than by an imperative event handler that manually
coordinates state.

### An asynchronous guard

A transition guard must answer synchronously. For an asynchronous policy check,
do not put the work in a guard: use `asyncProcess`, `query` or `mutation`, then
model the `pending`, success and failure outcomes as explicit machine steps. An
asynchronous decision is a workflow state.

## Leave a step after a delay

`stepHeldFor(step, ms)` from `@craft-ts/stream` emits once the machine has been
on `step` for `ms` milliseconds. Listen to it in the step the machine must go
to:

<<< @/tests/snippets/guide/state/state-machines/leave-after-delay.spec.ts#machine

- The delay starts when the machine enters `step`, and is cancelled when it
  leaves. Entering the step again starts a new, full delay.
- A transition to the current step does nothing, so it does not restart the
  delay.
- It fires once per entry: if a guard refuses the move, the machine stays.
- After a restoration (history, session), the full delay starts again: the time
  already spent on the step is not restored. Going back in the history to a
  timed step therefore arms its delay again, and moving on then drops the forward
  history.
- A server render starts no delay and does not wait for it.
- A step name the machine does not declare is a type error that names it.

::: warning
Do not delay the event that entered the step:

```ts
yield* on$(context.saved$.pipe(delay(2_000)), () => transit());
```

This delay knows nothing about the machine. If the user starts editing again
after 500 ms, it still fires and moves them back to `reading`. A guard on the
current step is not enough either: leaving `saved` and entering it again lets the
first delay end the second visit early. The
[`no-delayed-transition`](/guide/routing/oxlint-rules#no-delayed-transition)
rule reports this.
:::

## Composition and extensions

The final machine insertion has the same role as an insertion on `state`,
`query`, or `mutation`. Use it for derived values, view helpers, selectors, or
reusable behavior. For several machine insertions, use
`insertStateMachinePipe`:

```typescript
import {
  craftComputed,
  craftStateMachine,
  craftUnique,
  insertStateMachinePipe,
  withBackNavigation,
  withStateMachineHistory,
} from '@craft-ts/core';

const machine =
  yield* craftStateMachine(
    'editor',
    contextFactory,
    transitions,
    stepContextFactory,
    insertStateMachinePipe(
      withStateMachineHistory(
        { persist: craftUnique({ storeName: 'demo', key: 'editor' }) },
        withBackNavigation(),
      ),
      function* ({ currentStep }) {
        yield* craftComputed('isReading', function* () {
          return (yield* currentStep()) === 'reading';
        });
      },
    ),
  );
```

History, back/forward navigation, and derived flags are therefore extensions
of the machine rather than hidden responsibilities of its core. The machine
remains focused on declaring steps and the events that enter them.

## When to use a state machine

Use `craftStateMachine` when:

- the feature has a finite set of named workflow steps;
- different steps expose different actions or view data;
- events, recomputations, or initialisation determine when a step is entered;
- exhaustive handling of steps is valuable;
- guards or reusable workflow extensions belong on the state-machine boundary.

For a single independent value, use [`state`](/guide/state/local-state). For a
server read or write, use [`query`](/guide/state/server-state) or
[`mutation`](/guide/state/mutations). A state machine can compose those
primitives in its context when the workflow needs them.

## API summary

| API                      | Role                                                   |
| ------------------------ | ------------------------------------------------------ |
| `craftStateMachine`      | Creates the named state-machine primitive              |
| `transitionStep`         | Declares how one step is entered                       |
| `transit()`              | Creates an attempt to enter the surrounding step       |
| `initStateMachine`       | Declares the attempt that establishes the initial step |
| `stepHeldFor`            | Emits when a step has been held for a delay            |
| `transitionGuard`        | Accepts or rejects a transition attempt                |
| `currentStep`            | Reactive union of step names                           |
| `currentStepWithContext` | Reactive discriminated union of step contexts          |
| `insertStateMachinePipe` | Composes machine insertions                            |

## See also

- [Local state](/guide/state/local-state)
- [Composing insertions](/guide/concepts/insertion-pipes)
- [Fine-grained reactivity](/guide/components/fine-grained-reactivity)
- [The text editor example on GitHub](https://github.com/craft-ts/craft-ts/blob/main/apps/demo/src/app/examples/primitives/state-machine/text-editor.ts)
