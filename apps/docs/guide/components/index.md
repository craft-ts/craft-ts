---
description: "Write components as TypeScript functions, with inputs, outputs, their own providers and no separate template."
---

# Components

A Craft component is a **function**, not a class. No decorator, no separate
template file, no host element wrapped around your markup.

**Use it for** application components. [`loadCraftComponent`](/guide/routing/setup)
mounts a Craft component on a route.

## Install

The component renderer is published as a separate package:

```shell
npm i @craft-ts/core @craft-ts/component
```

See [`@craft-ts/component` on npm](https://www.npmjs.com/package/@craft-ts/component).

## The shape

```typescript
craftComponent(name, template);
```

| Argument   | What it is                                                        |
| ---------- | ----------------------------------------------------------------- |
| `name`     | the component's name — used for host tags, snapshots, diagnostics |
| `template` | the component: it declares what it takes, then returns nodes      |

<<< @/tests/snippets/guide/components/index/tasks.spec.ts#tasks

One function, read top to bottom. What the component takes — its service, its
primitives, its inputs — is declared with `yield*`; what it renders is what it
returns. The **service** is the seam: it holds the behaviour, so it can be
tested without a DOM while the template is tested against it. See
[Testing components](/guide/testing/components).

## The function

A `function*` when it needs dependencies — every `yield*` is tracked and folds
into the component's dependency type:

```typescript
function* () {
  const tasks = yield* TaskList();
  return ul(/* … */);
}
```

A plain arrow when it needs none:

```typescript
() => ul(/* … */);
```

Local state that must survive a rerender belongs to a primitive or to the
component's service — never to a plain `const` in the body, which is rebuilt on
every render.

## Inputs and outputs

They are the **members of the single parameter**, typed with `Input<T>` and
`Output<Handler>`:

<<< @/tests/snippets/guide/components/index/usercard.spec.ts#usercard

An `Input<T>` **is a yieldable reader** — `yield* user()` reads the current
value. Call an `Output<H>` with `yield* emitOutput(inputs.pick, value)`
(`@craft-ts/core`). It also runs a handler written as a generator, and accepts an
output the caller left out. A direct call does neither: `craft-ts/require-emit-output`
reports it.

Rendering a child is a function call, so there is no binding layer to get wrong:

```typescript
UserCard({ user: currentUser, onRemove: removeUser });
```

| Contract               | Craft                                                    |
| ---------------------- | -------------------------------------------------------- |
| Input                  | an `Input<T>` member of the inputs object                |
| Output                 | an `Output<H>` member, run with `yield* emitOutput(...)` |
| Component call         | `UserCard({ user: u, onRemove: fn })`                    |
| Missing required input | **compile error**                                        |

When the value never changes, an input typed with a primitive also takes the
value itself, and a text input takes what a text child does:

```typescript
UserBadge({ size: 'sm', label: I18nService.translate('badge') });
```

The component reads them like any other input. A function, an object or a list
is still given as a reader, and so is each input: there is no way to pass the
whole inputs object. A value read in the component factory is read once, so pass
the reader rather than the value (`craft-ts/no-early-read-in-component-inputs`).

An input given as `undefined` is absent: `inputs.title` is `undefined`, as when
the key is left out. An input that gets a value on a later render reaches the
instance already on screen. If the component had looked for it while it was
absent, the instance is mounted again instead, and its local state starts over.

## What it returns

Nodes are built with hyperscript helpers — `div`, `ul`, `button`, `video`,
`source`, `canvas`, `kbd`… — and `h(tag, …)` for anything without one.
Pass a yieldable reader to a binding. When a text needs formatting, build it in a
named `craftComputed` and pass that reader:

```typescript
const title = yield* craftComputed('title', function* () {
  return `Tasks — ${yield* tasks.remaining()} left`;
});

return [
  h1(title),
  h1(`Tasks — static`), // static text needs no reader
];
```

SVG icons use the same typed nodes and bindings:

```typescript
import { svg, path } from '@craft-ts/component';

return svg({ viewBox: '0 0 24 24', 'aria-hidden': true }, [
  path({ d: 'M5 12h14', stroke: 'currentColor', 'stroke-width': 2 }),
]);
```

`svg` and its descendants are created in the SVG namespace, including during
server rendering. `foreignObject` switches its children back to HTML. Shape
helpers include `path`, `circle`, `rect`, `g`, `linearGradient`, `stop`, `tspan`
and `svgText` (the `<text>` element); `h()` also accepts SVG tags.
URL bindings retain the usual security checks. To show a file the user has just
chosen, see [Preview a chosen image](/guide/app/file-uploads#preview).

The same binding boundary applies to attributes, DOM properties, classes,
styles, and host props. Prefer exposing a derived reader on the primitive
(`tasks.isEmpty`) and passing it (`disabled: tasks.isEmpty`) over wrapping a
synchronous call.

See [Fine-grained reactivity](/guide/components/fine-grained-reactivity) for
the complete rendering model, structural scopes, observability expectations,
and migration checklist.

A checkbox takes `indeterminate`. It is a property of the live control: the
server HTML does not carry it, so style it with `:indeterminate`, not with
`[indeterminate]`. On a control that handles `input` or `change`, a click that
changes nothing in your state gives the value back.

See [Progressive `forNode` rendering](/guide/components/schedule-for) when a
large collection needs frame-based scheduling.

See [Keeping a view that leaves](/guide/components/fine-grained-reactivity#keeping-a-view-that-leaves-keepalive)
when a branch or a row should come back as it was.

Keep render callbacks pure. They may read signals and calculate values, but
must not call `set`, `update`, or `mutate`. Perform writes from DOM events,
outputs, mutations, or explicit business effects. Enable
`craft-ts/no-render-writes` to diagnose common violations.

Control flow is made of functions rather than syntax — `forNode`, `ifNode`,
`matchNode`, `deferNode`. The relationship between these blocks, and why a raw
ternary is the wrong tool for **structure**, is in
[Learn step 2](/learn/02-derive#control-flow).

To load a component lazily, return its module from the `deferNode` loader and
name the export with `.pick` — the component's dependency contract then
reaches the check of the parent:

```ts
deferNode(({ withRetry }) => withRetry(import('./lazy-message'))).pick(
  'lazyMessage',
  { trigger: 'interaction', placeholder: () => p('Load') },
);
```

## Bound fields

A field bound with `value` or `checked` is controlled: the state is the truth,
and a change the state did not follow is undone.

A number field is the one case where the screen can say more than `value`: while
the person types `-` or `1.`, the browser reports an empty string. Craft leaves
the field alone as long as it is focused and its text is not a number yet, or
already says the number the state holds (`1.0`, `1e3`). Note that
`Number('')` is `0`: keep the raw string, or ignore the empty value, when an
empty field must not mean zero.

## The component's own providers

```typescript
craftComponent('Card', /* … */).pipe(withProviders(() => [provideCardStore()]));
```

`withProviders(callback)` opens the component's own DI scope, built once per
rendered instance and mounted before the function runs; the callback receives the
component's typed input readers. `craftComponent` takes no configuration object: providers, exception
handlers and every other behaviour are operators piped onto the component.

A component carries no CSS. A component's look lives in a `*.style.ts` sheet
beside it — see [Styling a component: the only way](/guide/components/styles).
`craft-ts/no-component-css` refuses any `.css` import.

## Composing behaviour

`.pipe(...)` attaches directives, which transform **the service the component
takes** and **the template it returns**, left to right:

```typescript
const EditablePanel = Panel.pipe(WithPermission);
```

The same mechanism carries `withProviders(...)` and the exception handlers below.
[`withProviders(...)`](/guide/components/customization#providers-configured-by-component-inputs)
configures instance-local services from the component's typed input readers, and
[`withDynamicProviders(...)`](/guide/components/customization#providers-that-depend-on-a-condition)
when those inputs decide which providers apply.
See [Directives and `.pipe(...)`](/guide/components/directives).

## Mounting the root

The app root is a Craft component too:

```typescript
// app.config.ts
export const appConfig = craftAppConfig().pipe(
  withProviders(() => [provideCraftRootComponent(App)]),
);
```

```typescript
// main.ts
import { bootstrapCraft } from '@craft-ts/component';
import { appConfig } from './app.config';

bootstrapCraft({ config: appConfig });
```

`bootstrapCraft` builds the root injector, runs the app-start hooks, waits
for them, then mounts the root component into `<craft-root>` (or the element you pass as
`host`).

## Pitfalls

**Reading a reader outside a binding.** `h1(tasks().length)` evaluates once at
build time. Pass the reader itself: `p(tasks.remaining)`. A text or a
calculation composed from readers belongs in a `craftComputed` of the service,
whose reader you pass the same way.

**Forgetting `track` in `forNode`.** Without a stable identity the renderer cannot
reuse, move or remove the right node.

**Exceptions raised while the component declares itself, or by its providers,
don't vanish.** They become the component's initialization exceptions and flow
up to the route unless handled
with `.pipe(catchNode.exhaustive(...))` — see
[Exceptions as values](/guide/concepts/exceptions).

**Naming mismatch.** The first argument must match the exported binding; the
`craft-component-name-match` rule enforces it.

**Unknown keys.** A key that is not an event name is an attribute, and a function
there is its reader: it runs while rendering. `div({ advance: () => next() })`
calls `next` at once. When the key is neither a standard HTML attribute nor a
property of the element and the function returns nothing, the console says so;
name an event (`click`, `onClick`) instead.

## See Also

- [Learn: your first state](/learn/01-first-state) — the guided version
- [Directives and `.pipe(...)`](/guide/components/directives)
- [Accessibility](/guide/components/accessibility)
- [Composition boundaries: `sealComponent`](/guide/components/composition-boundaries)
- [Testing components](/guide/testing/components)

### Reactive list positions

The render callback's second argument is a read-only `InputValue<number>`.
Read it in the binding or action that needs the current position:

<<< @/tests/snippets/guide/components/index/reactive-index.spec.ts#reactive-index

Pass the reader directly to a child input, for example `Row({ position: index })`
when `Row` declares `position: Input<number>`. Its identity stays stable for the
lifetime of the key. `renderTemplate(row, { index })` also accepts the reader;
it resolves that context field reactively before calling the template.

Reordering moves existing DOM and updates index consumers. Where the browser has
`moveBefore`, a moved row keeps the focus it holds. A row template that
does not read its index does not rerun solely because its position changed.
An item replacement or a changed render callback still updates the row.

The `track(item, index)` callback continues to receive a plain numeric index.
Use a stable item key such as `user.id` for reorderable lists. There is no
numeric render-callback overload: replace `index + 1` with
`(yield* index()) + 1` inside a generator binding. Interpolation of the reader
(`String(index)` or `` `${index}` ``) is rejected by
[`craft-ts/no-raw-for-index`](/guide/routing/oxlint-rules#reactive-fornode-indexes).

## Overlays outside the component DOM

Use [`portalNode`](/guide/components/portals) to mount an overlay in the document
body or an application overlay root while keeping its template's injector,
reactivity and cleanup.

## Attributes and unread props

A component call takes its inputs and a few host properties (`class`, `style`,
events, `data-*`, `aria-*`…). Any other prop is an input: it is not written on an
element. Set an element attribute with `attrs`, which takes a value or a reader:

```ts
MenuButton({ attrs: { popovertarget: 'menu' } });
```

In development, a prop that the component did not read while it rendered is
reported once in the console. It is usually a misspelt input name. An input that
the component names but reads later, in an event handler, is not reported.
