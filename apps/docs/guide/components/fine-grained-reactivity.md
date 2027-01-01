# Fine-grained reactivity

Craft templates are reactive at the **binding** level. When a signal changes,
Craft updates the text node, DOM property, class, style, or host binding that
read it. It does not need to execute the surrounding component template again.

```ts
// `counterSheet` is the component's sheet, from counter.style.ts.
({ counter }) =>
  div([
    h2('Counter'),
    p({ class: counterSheet.value }, counter),
    button({ click: counter.increment }, '+'),
  ]);
```

Here, `counter` is passed to `p` as a yieldable reader. The renderer drives the
read for that text binding. Incrementing the counter evaluates that binding and
patches its text node; the `div`, heading, button, and component template remain
untouched.

## The binding is the reactive boundary

A function in a rendered position declares a binding. The callback only reads
values already derived by the primitive layer; comparisons, formatting, and UI
decisions stay out of the template:

```ts
p(items.totalLabel);

button(
  {
    disabled: items.isEmpty,
    title: items.clearTitle,
  },
  'Clear',
);

div({
  class: items.emptyClass,
  style: items.emptyStyle,
});
```

`totalLabel`, `isEmpty`, `clearTitle`, `emptyClass`, and `emptyStyle` are named
derived values exposed by the state, query, insertion, or component context.
Pass the reader. If only an item-related dependency changes, Craft evaluates
only the affected bindings. A sibling binding depending on another reader does
not run.

Static values do not need callbacks:

```ts
h2('Shopping cart');
button({ type: 'button' }, 'Clear');
```

## Do not read reactive values while building the template

A direct read happens while the component constructs its VNodes. It cannot be
assigned to one precise DOM binding and becomes a structural template
dependency instead:

```ts
// Avoid: these reads happen in the component template.
p(items.totalLabel());
button({ disabled: items.isEmpty() }, 'Clear');
div({ class: items.emptyClass() });
```

Move each read into the binding that consumes it:

```ts
p(items.totalLabel);
button({ disabled: items.isEmpty }, 'Clear');
div({ class: items.emptyClass });
```

This is also the rule for component inputs. Pass a yieldable reader directly
when the child must observe a changing value. When the child needs fields of
an object, explicitly adapt the input with `deepYieldable`:

```ts
UserCard({ user: selectedUser });
```

The reader is lazy: constructing the parent template does not read
`selectedUser`. Craft installs it as the source of the child's `user` input.
The child then decides which granular binding observes it:

```ts
import { craftComponent, h2, type Input } from '@craft-ts/component';
import { deepYieldable } from '@craft-ts/core';

const UserCard = craftComponent(
  'UserCard',
  ({ user }: { readonly user: Input<User> }) =>
    h2(deepYieldable(user).displayName),
);
```

When the `h2` binding first evaluates, `yield* user()` invokes the reader,
which reads `selectedUser`. That text binding becomes the signal consumer.
When the selected user changes, only the binding evaluates again and patches
the existing `h2`; neither the parent template nor the child component template
runs again.

Reading the input eagerly in the child would move the dependency back to the
component boundary and is rejected by `require-reactive-template-bindings`:

```ts
// Avoid: resolving the input while the child template is built.
h2(craftUse(user()).displayName);
```

## Structure has its own reactive scopes

Bindings update an existing node. Blocks own changes to the shape of the tree:

```ts
ifNode(
  hasItems,
  () => CartItems({ items: () => items() }),
  () => p('Your cart is empty.'),
);

forNode(deepYieldable(items), { track: (item) => item.id }, (item) =>
  p(item.name),
);
```

`ifNode`, `forNode`, `matchNode.exhaustive`, and `deferNode` isolate their own
structural work. A branch or list can change without making the parent
component rebuild unrelated siblings. Use these helpers for structure and
binding callbacks for values on existing nodes.

### Name the condition

`ifNode(condition, …)` takes its name from the condition. A generator, an
`Input<boolean>` or a member such as `Users.query.hasValue` carries none: give
the name as the first argument. The condition callback can then return a
yieldable reader, which the renderer drives.

```ts
ifNode(
  'showEmpty',
  () => SearchView.searchQuery.showEmpty(),
  () => p('No books found.'),
);

forNode(deepYieldable(rows), { track: (row) => row.id }, (row) =>
  ifNode('rowOn', row.on, () => li('on')),
);
```

Without the name, the type error reads
`ERROR_ifNode_condition_has_no_name`.

### Keeping a view that leaves: `keepAlive`

By default, the branch or the row that leaves is destroyed, and coming back
builds a new one. `ifNode` and `forNode` can hold it in reserve instead:

```ts
ifNode(onBoard, () => Board({}), () => Notes({}), { keepAlive: true });

forNode(rows, { track: (row) => row.id, keepAlive: true }, renderRow);
forNode(rows, { track: (row) => row.id, keepAlive: { max: 20 } }, renderRow);
```

A held view is out of the document but whole. Its template bindings, the
effects created in it (`craftEffect`, including those of the services its
components provide) and the `params` of its queries do not run: nothing is
written and nothing new is asked for. When it comes back, you get the same DOM
nodes and the same component instances, and only what a change reached meanwhile
runs again, seeing the latest value and not the ones in between. So that a view
never runs ahead of the condition or the list that guards it, what is created in
a view made with the option, shown or coming back, runs after the other effects
of the same write, in the order it was created.

`ifNode` holds at most its two branches. `forNode` holds up to 100 rows with
`keepAlive: true`; `max` sets another number (`0` holds none, `Infinity` has no
limit). Beyond it, the row held for the longest is destroyed. A row is found
again by its key.

What changes for the application:

- State, typed input and component instances are kept.
- `onDestroy` waits until the view is evicted or its parent is destroyed.
- A query (or an `asyncProcess`) with `params` does not follow the state while
  its view is held, including one declared by a service that a held component
  provides. If its params changed meanwhile, it loads when the view comes back.
- What is already going on does not stop: requests in flight, streams, timers,
  global listeners and persistence. Calling a `mutation`, or a query or async
  process declared with a `method`, loads as usual, and so does a source
  connected to one.
- A derived value can still be computed, the `params` of a query included, if
  something depends on it. It may then see a value the condition excludes; its
  error is kept for whoever reads it, and is not thrown by the write.
- The memory of a held view stays in use.
- A `pendingNode` or `catchNode` around a held view no longer shows its
  fallback for it, and does again when the view returns.
- The browser may reset the focus, the scroll position, an `iframe`, a media
  element or a modal dialog when their element leaves the document. The content
  of a `portalNode` comes back at the end of its target.

A server render ignores the option, and hydrating a page that has it works as
usual.

What it costs. Coming back to a held view is fast because nothing is rebuilt,
but a view made with the option is slower while it is shown: its effects wait
for their turn. On the benchmark page, whose tabs and main list have the option
(1,735 component instances, in Chromium):

- coming back to a held tab takes 1 ms instead of 11, and showing filtered rows
  again 0.9 ms instead of 7.7;
- mounting the page takes about 9% longer, and a write that reaches every
  component (a theme change) about 17% longer;
- the page uses about 9% more memory once mounted, and about 40% more while a
  tab is held.

Without the option, nothing measurable changes.

A known limit. In a view made with the option, an effect that a component
creates while it mounts runs at the end of the write that mounts it, not in the
middle. A component that, in its own body, writes a state and then reads at
once a value that one of its effects keeps in step with that state reads the old
value, and the write that mounts it is stopped with a
`CraftReactiveCycleError`. Derive the value with a named `craftComputed`, or
read it in a binding: both see the new value. The same component is already
stopped in the rows of a `forNode` without the option.

Leave it off for a view that is rarely reopened, for one that must close a
resource when it leaves, for rows whose keys are never used again, and for a
view that contains a router outlet: the pages it loads are not suspended.

### What a block mounts must not write what the block read

A block renders in one pass: it reads its condition or its values, then mounts
its content. If that content writes, while it mounts, a state the block has
already read, the block does not render again for that write. A branch can
stay open although its condition became false, and a text can keep the old
value.

```ts
const Panel = craftComponent('Panel', function* () {
  // Runs while the ifNode below is still mounting the panel.
  yield* craftEffect('closeIt', () => {
    closed.set(true);
  });
  return p('panel');
});

ifNode(
  'showPanel',
  function* () {
    return !closed();
  },
  () => Panel({}),
);
```

In development, an `ifNode` or a `matchNode` that was written to in this way
says so:

```text
[craft render] component:Page > ifNode "showPanel" had read a state that was
written while it rendered, most often by a component it was mounting. A block
does not render again for that write: if the write changed what it chose, the
branch it shows is out of date.
```

It is said once for a block of the source, and never in production. The block
only knows that it was written to, not whether its condition changed: a write
that leaves the condition as it was is reported too. A text that is out of
date, in a row or in a component body, is not reported.

Write from an event handler, a method or a mutation, or derive the value with
`craftComputed`: a state written after the mount is seen by the block like any
other change.

The router outlet is not such a block. A page that navigates while the outlet
draws it is replaced by the target. After 20 pages in a row that navigate while
being drawn, with none that stays, the navigations of the next one are ignored,
and reported once to the error handler. All the calls of one page count for one:
a list whose rows each write their query is not a loop. Going to the address
already shown does not count, and draws nothing again. Coming back 20 times to
one address, with none that stays, is cut like 20 pages.

The typed query params follow the same rule. A page that writes them while it is
drawn is not written again for the same values, and writes that change them at
every drawing are cut after 20 pages, with the same error. A write that
`limitUrlUpdates` delays with a timer is not waited for, so a loop through it is
not cut: it runs at the pace of the timer, without freezing the tab. During
hydration, a typed write made while drawing may be reported as a `text-mismatch`,
since the server rendered the page before that write.

A page behind a guard is drawn again when its query changes. If its components
write different queries at every drawing, such a page never stays, and it is cut
in the same way: write the query from an event, a method or the guard.

### Progressive `forNode` rendering

See the dedicated [Progressive `forNode` rendering](/guide/components/schedule-for)
guide for the complete usage and trade-offs.

`forNode` is synchronous by default. For a large collection, opt into frame-based
batching on the `forNode` node itself:

```ts
forNode(deepYieldable(items), { track: (item) => item.id }, (item) =>
  p(item.name),
).pipe(
  scheduleFor({
    enabled: true,
    strategy: 'frame',
    frameBudgetMs: 4,
  }),
);
```

Use `frame` when the list should begin appearing quickly while leaving room for
input and painting between batches. `enabled: false` restores synchronous
rendering, regardless of the selected strategy. The first delivery supports
`sync` and `frame`; `idle` is reserved for a later scheduler implementation.

Scheduling improves perceived responsiveness, but it does not reduce the total
work needed to create or update the list. For very large or continuously
scrolling collections, virtualisation is still preferable because it reduces
the number of DOM nodes and bindings that exist at once.

## Keep bindings pure and free of logic

A binding reads a value already derived by the primitive layer. It does not
format data, make business decisions, or write state:

```ts
// Correct: the primitive exposes the render-ready reader.
p(cart.formattedTotal);

// Incorrect: rendering changes application state.
p(function* () {
  yield* counter.update((value) => value + 1);
  return yield* counter();
});
```

Perform writes from DOM events, outputs, mutations, or explicit business
effects. Purity makes a binding safe to evaluate whenever one of its
dependencies changes.

## Enforce the model with Oxlint

Both renderer rules are in the `recommended` preset. To enable them alone:

```ts
// oxlint.config.mts
import craftRules from '@craft-ts/dev-tools/oxlint-rules';
import { defineConfig } from 'oxlint';

export default defineConfig({
  jsPlugins: craftRules.configs.recommended.jsPlugins,
  rules: {
    'craft-ts/require-reactive-template-bindings': 'error',
    'craft-ts/no-render-writes': 'error',
  },
});
```

They read TypeScript types from the `tsconfig.json` nearest to each file, with
nothing to configure.

- `require-reactive-template-bindings` rejects direct reads of signals,
  Craft values, and component inputs during VNode construction.
- `no-render-writes` rejects detectable `set`, `update`, and `mutate` calls from
  templates and binding callbacks while allowing event and output handlers.

See the [Oxlint rules reference](/guide/routing/oxlint-rules) for the complete
configuration.

## What you should observe

After a binding dependency changes:

- the affected DOM value changes;
- the node keeps its identity;
- unrelated bindings do not evaluate;
- the component template does not emit a new `component / update` trace.

The current template trace reports component and structural renders, not each
individual text or property effect. The absence of a component update therefore
confirms that the change stayed below the component boundary; a DOM assertion
confirms that the expected binding was patched.

Effects are owned by their rendered nodes. Removing a branch, list item, or
component destroys its binding effects, so their dependencies are released with
the DOM they served.

## Migration checklist

1. Move comparisons, formatting, and display decisions into named derived
   primitive values such as `items.isEmpty`.
2. Pass yieldable readers to text bindings (`p(counter)`). When a text needs
   formatting, build it in a named `craftComputed` and pass it (`p(countLabel)`).
3. Pass yieldable readers to DOM properties such as `value`, `disabled`, and
   `title`.
4. Return complete reactive class and style readers from the primitive.
5. Pass changing component inputs as yieldable readers.
6. Express structural changes with `ifNode`, `forNode`,
   `matchNode.exhaustive`, or `deferNode`.
7. Enable the two Oxlint rules and remove every direct reactive template read.

Continue with [Components](/guide/components/) for the complete
`craftComponent` model or [Observability](/guide/advanced/observability) to
inspect rendering and correlated interactions.

### List index dependencies

`forNode` passes two readers to its render callback: the item and its numeric
position. Read the position with `yield* index()` inside the exact text,
attribute or event generator that consumes it. On a keyed move, only those
bindings update; item-only bindings and child instances stay in place.
Passing `index` to an `Input<number>` preserves that reactive dependency in a
child. If the row callback itself reads the position, that callback depends on
the index and reruns when it changes. Keep reads inside bindings when only a
small part of the row uses the position.

<<< @/tests/snippets/guide/components/index/reactive-index-input.spec.ts#reactive-index-input
