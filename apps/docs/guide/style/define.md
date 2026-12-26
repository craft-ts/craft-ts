# Defining your design system

The other pages in this section spend `bp`, `scheme`, `palette`, `v`, `space`
and `unit` as if they were already in scope. They are not built in — except
`scheme`, which is. This page is where the rest come from.

Everything here goes in one sheet, conventionally `foundation.style.ts`. A
`*.style.ts` may import vocabulary and nothing else — the `style-file-boundary`
rule enforces it — which is exactly what makes it safe for the build plugin to
import the file in Node: there is no application code in it to run.

<<< @/tests/snippets/guide/style/define/foundation.spec.ts#imports

## The palette

`definePalette` takes a group-of-tokens shape where every token carries **both**
of its values at once:

<<< @/tests/snippets/guide/style/define/foundation.spec.ts#palette

`@craft-ts/style` already exports a `palette` built the same way — the same four
groups, with neutral defaults. Spend it as-is to get moving, and call
`definePalette` when you want your own colours; the pages that follow use the
name `palette` for whichever one is in scope.

A token is not a colour string; it is a pair plus a role, and the role comes from
the group it sits in (`surface`, `text`, `border`, `accent`). `darkOf(token)` is
how a sheet reaches the other side of the pair, and the role travels with it —
the dark side of a surface is still a surface.

Components never read the palette directly. They read a **theme variable**, and
the theme is the single place that decides what a variable holds in light and in
dark. That indirection is what makes dark mode one rule instead of one rule per
component.

## Axes

A component may only vary along an axis you declared. There are four ways to
declare one, and the choice is about what drives the variation.

### `defineBreakpoints` — the viewport

<<< @/tests/snippets/guide/style/define/foundation.spec.ts#breakpoints

Breakpoints are an **ordered** axis: two points can be compared, which is what
lets the matrix reduce by interval instead of by product, and what makes a rule
that can never apply detectable. `above(...)` and `below(...)` turn a point into
an explicit bound.

### `defineStateAxis` — an attribute you set

<<< @/tests/snippets/guide/style/define/foundation.spec.ts#state-axis

Each point carries the driver that reaches it — here `data-tone='danger'` — so a
scenario the matrix enumerates is a scenario a test can actually produce. The
attribute-_value_ form, rather than one attribute per state, is what makes the
states mutually exclusive by construction: an element cannot be two of them at
once, so the matrix does not have to be told.

The attribute has to hold the point's name, as a string. A boolean does not:
`true` writes `data-open=""` and `false` removes the attribute, so neither
matches `[data-open='true']` or `[data-open='false']`. For an axis declared as
`defineStateAxis('open', ['true'])`, bind `'true'` or `undefined`:

```typescript
div({ 'data-open': () => (isOpen() ? 'true' : undefined) });
```

In development, the renderer warns once per attribute when a boolean is bound to
an attribute whose axis, used by a sheet, expects `'true'` or `'false'`. The
value written does not change.

### `defineAxis` — a state axis with a write constraint

<<< @/tests/snippets/guide/style/define/foundation.spec.ts#constrained-axis

`onlyVarsOfKind(kind.color)` says this axis may write `<color>` custom
properties and nothing else. An axis that can only write colours cannot move a
box, so it crosses **additively** with the axes that do rather than multiplying
them. The constraint is checked where it is cheap — at the `when` call site —
instead of by reading the emitted CSS afterwards.

`defineStateAxis` is `defineAxis` without the options object; it stays a
separate name because the unconstrained case is the common one and reads better
without them.

### `defineContainer` — the size of a box, not of the window

<<< @/tests/snippets/guide/style/define/foundation.spec.ts#container

A container axis answers "how wide is _my_ box", which nobody above the container
can change. So it is closed at the element that declares the container: the
matrix prunes it there rather than letting every ancestor inherit scenarios it
has no way to affect.

`at.minInlineSize(...)` describes a lower bound. Use
`at.maxInlineSize(...)` for a container that should match at or below a width;
the scenario runner sets the container to that boundary:

```typescript
const panelSize = defineContainer(
  { name: 'panel', type: 'inline-size' },
  { compact: at.maxInlineSize(unit.rem(32)) },
);
```

The query is inclusive (`max-width`), so the generated scenario uses exactly
the declared width. Viewport breakpoints remain lower-bound only.

### The standard axes

`scheme`, `motion`, `forcedColors`, `contrast`, `scrollState` and `descendant`
ship with `@craft-ts/style` and need no declaration — they are driven by the
user agent or by the element's own state, not by an attribute you own. `scheme`
is the one the theme below uses.

`interaction` (`hover`, `focus`, `focusVisible`, `active`, `disabled`) reads the
element's own pseudo-classes. The visual-matrix harness must use keyboard input
for `focusVisible`; calling `.focus()` from JavaScript does not reliably set
the browser's keyboard modality. Five more read an ARIA attribute instead of a
`data-*` one, so the look and what assistive technology announces cannot
disagree:

| Axis                    | Opens on                 | Typical element                 |
| ----------------------- | ------------------------ | ------------------------------- |
| `ariaCurrent.page`      | `[aria-current='page']`  | the router's active link        |
| `ariaCurrent.true`      | `[aria-current='true']`  | the current item of a list      |
| `ariaPressed.pressed`   | `[aria-pressed='true']`  | a toggle button that is on      |
| `ariaInvalid.true`      | `[aria-invalid='true']`  | a field whose value was refused |
| `ariaChecked.checked`   | `[aria-checked='true']`  | a checked composite widget      |
| `ariaSelected.selected` | `[aria-selected='true']` | a selected composite option     |

Set the attribute for accessibility; the sheet follows it. A second `data-*`
attribute for the same state would be one more thing to keep in sync.

`asyncPhase` (`idle`, `loading`, `reloading`, `resolved`, `local`, `exception`,
and the `slow` tier) follows the state of a query, a mutation or an
asyncProcess bound to the element (`div({ class, asyncPhase: quote })`). It is a
**paint-only** axis: it accepts opacity, colour, background, transform, filter,
outline, shadow, cursor and visibility, and refuses anything that moves the
layout (`ERROR_this_state_must_not_move_the_layout_but_it_sets_<property>`;
`shiftsLayout(reason, …)` is the way out). Room for a feedback is reserved by an
`asyncSlot` (`overlay`, `stack`, `reserved({ block })`, `shift(reason)`), a
[context obligation](./obligations.md#an-obligation-that-crosses-to-the-component-asyncslot)
that an `asyncStateNode` demands from its ancestors. See
[asyncPhase](../components/async-state-node.md#asyncphase-animate-an-existing-element-in-css).

### `axisPoint` — the escape hatch

`axisPoint(axis, point, open, driver, extra)` builds a point by hand, for a
selector none of the standard axes or constructors produce. Prefer
`defineContainer(..., at.maxInlineSize(...))` for upper container bounds,
`interaction.focusVisible` for keyboard focus, and `ariaChecked` / `ariaSelected`
for those announced states. Use `axisPoint` only when no built-in constructor
matches; then verify that its `driver` really reaches its `open` selector.

## The theme

`cssVars(prefix, specs)` declares the typed custom properties. Each is registered
through `@property`, so the browser validates it: assigning a length where a
colour belongs paints nothing rather than painting wrong.

<<< @/tests/snippets/guide/style/define/foundation.spec.ts#theme

Two things on that block are worth stopping on.

**`inherits: true` belongs to theme variables and to nothing else.** The default
is `false`, and that is the right default for a variable an element sets on
itself and reads on itself — it bounds invalidation to that element. A theme
variable is the opposite case: set once on a wrapper, read by everything below.
A non-inheriting theme hands every descendant the initial value instead, which
looks exactly like dark mode not working, with no error anywhere.

**`kind.length(unit.px(16))`, not `unit.rem(1)`.** `@property` requires a
computationally independent initial value; a relative one makes the browser drop
the registration entirely, and silently. The theme writes the `rem` value in the
rule below.

::: tip One `cssVars` for the theme and for a component
The same `cssVars` declares a design system's theme and a single component's
styling API — per-instance variants, inheritance, forwarding, runtime values.
See [Typed CSS variables](../components/css-variables.md).
:::

## `assertContextSatisfied` — checking a subtree

`assertContextSatisfied(node)` from `@craft-ts/component` checks
[context obligations](./obligations.md). Until that point an unanswered
requirement keeps travelling, because an ancestor can still answer it.

Put the assertion around the layout subtree that owns the context, not around
the child that raised the requirement. It preserves the node unchanged.

## Next

- [Tokens and typed variables](./tokens.md) — spending what you just declared.
- [Axes and the visual matrix](./variants.md) — `when`, and the matrix the axes
  above generate.
- [Context obligations](./obligations.md) — `requires`, `provides`, and `assertContextSatisfied`.
