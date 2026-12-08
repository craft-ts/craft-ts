# 2. Derive instead of duplicate

**Goal:** attach methods and derived values to your state, instead of scattering
them across the component.

## The insertion argument

The last argument of a primitive is an **insertion**: a generator function that
receives the primitive's internals and **yields** whatever you want exposed on
it — named methods with `craftMethod`, derived values with `craftComputed`.

<<< @/tests/snippets/learn/02-derive/tasks-insertion.spec.ts#tasks-insertion

Everything the insertion yields is now on the ref:

```typescript
yield* tasks(); // the array
yield* tasks.add('Learn insertions');
yield* tasks.remaining(); // 1
```

The context gives you `state` (the current value as a yieldable reader), `set`
and `update`. Non-generator insertion methods may return `update(...)` directly
— the wrapper consumes the write. `remaining` is a `craftComputed`: it does not
own `state()`, so it yields it. That is how the computed's own dependency graph
records the read.

## The whole component

```typescript
import {
  button,
  craftComponent,
  forNode,
  h1,
  input,
  li,
  ul,
} from '@craft-ts/component';

export const Tasks = craftComponent('Tasks', function* () {
  const tasks = yield* state('tasks', [] as Task[], /* … as above … */);

  return [
    h1(function* () {
      return `Tasks — ${yield* tasks.remaining()} left`;
    }),

    input({
      type: 'text',
      placeholder: 'New task…',
      *keydown(event) {
        if (event.key !== 'Enter') return;
        const field = event.target as HTMLInputElement;
        yield* tasks.add(field.value);
        field.value = '';
      },
    }),

    ul(
      forNode(
        tasks,
        { track: (task) => task.id, empty: () => li('Nothing to do 🎉') },
        (task) =>
          li([
            input({
              type: 'checkbox',
              checked: task.done,
              *change() {
                yield* tasks.toggle(task.id);
              },
            }),
            task.title,
            button({
              *click() {
                yield* tasks.remove(task.id);
              },
            }, '×'),
          ]),
      ),
    ),
  ];
});
```

Two template things worth noting. `forNode(source, options, render)` takes a
`track` — the stable identity the renderer uses to reuse, move and remove
nodes — and an optional `empty` branch. Pass the reader itself (`tasks`) rather
than `() => tasks()`. When a binding must format or call a method, use a
generator and `yield*`.

What the component declares is now three lines. That's the point: **behaviour
lives on the state, not around it.**

## Control flow

Craft templates are TypeScript, so control flow is made of functions rather than
syntax. Each block is a typed function with an explicit contract:

| Block                  | Purpose                                                                |
| ---------------------- | ---------------------------------------------------------------------- |
| `forNode`              | Renders a collection with stable tracking and an optional empty branch |
| `ifNode`               | Preserves a conditional branch in the render contract                  |
| `matchNode.exhaustive` | Matches every member of a discriminated union                          |
| `deferNode`            | Loads a branch lazily                                                  |

`matchNode.exhaustive` matches on a **discriminant key** of a union and the
handler map must cover every member — a missing case is a compile error.

```typescript
matchNode.exhaustive(() => tasksQuery.exceptions().loader, '_tag', {
  TASK_NOT_FOUND: () => p('This task no longer exists.'),
  TASK_FORBIDDEN: () => p('You do not have access to it.'),
});
```

### Why not a plain ternary or `switch`?

Because a raw TypeScript conditional **collapses**. The template type ends up
holding the _result_ of the branch, not the fact that a branch existed:

```typescript
// works at runtime, but the contract is now opaque
tasks.isEmpty() ? p('Nothing to do') : ul(/* … */);
```

`ifNode` and `matchNode` keep the condition **and both branches** in the node
contract. That is what lets you assert, at compile time, that an element renders
_only_ when a condition holds, or that a label renders for every item of a
non-empty list — see [Type-level tests](/guide/testing/type-level). With a
ternary those assertions have nothing to inspect.

The renderer also uses the block structure to update surgically instead of
rebuilding the subtree.

::: tip When a ternary is fine
For a leaf value — a class name, a piece of text, an attribute — a ternary is
the right tool. The rule concerns **structure**: whenever a branch decides
whether an element exists, reach for `ifNode` or `matchNode`.
:::

`ifNode` takes a **named** reactive value as its condition (a primitive ref, or
a value marked with `markYieldableValue`), because that name is what the
visibility contract records.

## Reusing behaviour across components

An insertion factors logic out of a **primitive**. Its counterpart for
**components** is a directive: `craftDirective` transforms the service a
component takes and the template it returns, and you attach it with `.pipe(...)`:

```typescript
export const Card = craftComponent('Card', function* (inputs: {
  readonly user: Input<User>;
}) {
  const { user } = yield* CardView(inputs);
  return div(user.name);
}).pipe(InteractivePermissions);
```

The directive can enrich what the component reads from its service — here a
`permissions` façade the component never had to declare — and directives compose
left to right. That is how a tooltip, focus management or interaction analytics
get added to several components without any of them knowing about it.

The full pattern — writing a directive, what it can require from its host, and
how styles compose — is on
[Directives and `.pipe(...)`](/guide/components/directives). See also
[Customization](/guide/components/customization) for the three layers of
component customization, and [Styling a component](/guide/components/styles).

## Every exception a component picks up must be handled

If a component — or one of its providers — can raise a `craftException`, that
code becomes part of the component's contract. It has to
be dealt with, and the compiler is the one that says so:

```typescript
export const Restricted = MyComponent.pipe(
  catchNode.exhaustive({
    NO_ACCESS: () => p('You do not have access to this data.'),
  }),
);
```

`catchNode.exhaustive` is the one you want most of the time: it renders a
**fallback**. When the failure happens while the component is declaring what it
takes — before there are any nodes — the fallback simply renders alone.

Handle it here and the code disappears from the contract. Leave it and it flows
up to the route, where `handleExceptions` **must** cover it — a reachable code
with no handler doesn't compile, and neither does a handler for a code nothing
can produce.

::: warning Where the error actually lands today
The compile-time enforcement is at the **route**
(`assertExhaustiveRouteExceptions`). The component `.pipe(...)` overload is
currently kept permissive to avoid excessive TypeScript instantiation depth, so
an unhandled code there is caught by runtime dispatch instead. Practical
consequence: a component rendered outside any route gets no compile-time
reminder — handle its codes explicitly.

The whole rule is on [An unhandled exception doesn't just
disappear](/guide/concepts/exceptions).
:::

`matchNode.exhaustive` is the sibling for rendering from an exception _value_
or signal. Reach for `catchTag.exhaustive` only when the reaction is pure
logic — a toast, a log — and produces no DOM.

## Several insertions at once

One insertion function gets crowded fast. Split it and compose with `insertStatePipe`:

<<< @/tests/snippets/learn/02-derive/insert-state-pipe.spec.ts#insert-state-pipe

Each function in the pipe receives the same context and contributes its own
slice. This is what makes behaviour **reusable**: an insertion is just a
function, so it can be extracted, parameterised and shared.

::: tip That's what "insertions" are
The library ships ready-made ones — storage persistence, optimistic updates,
pagination placeholders, forms. They are the exact same shape as the functions
you just wrote. See [Insertions](/guide/concepts/insertions).
:::

## What you gained

State that carries its own behaviour, a template that only renders, and a
composition mechanism that scales past the first three methods.

<div style="display: flex; justify-content: space-between; margin-top: 2rem">

[← 1. Your first state](/learn/01-first-state)

[3. Move logic out of the component →](/learn/03-service)

</div>
