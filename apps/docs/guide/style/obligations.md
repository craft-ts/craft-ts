# Context obligations

Level 3. **Adopted per whole route**, and that granularity is the whole point of
this page.

## What it is for

A sticky element needs a scroll port. A scroll-state query needs an element
declaring the container. Get either wrong and nothing errors — the component
simply never appears, or sticks to the wrong box, and you find out in a
screenshot weeks later.

```ts
import {
  craftStyles,
  display,
  insetBlockEnd,
  position,
  provides,
  requires,
  scrollPort,
  space,
} from '@craft-ts/style';

export const backToTop = craftStyles('backToTop', {
  anchor: [
    requires(scrollPort.block),
    position.sticky,
    insetBlockEnd(space(4)),
  ],
});

export const shell = craftStyles('appShell', {
  main: [provides(scrollPort.block), display.block],
});
```

`requires` is attached to the **class**, not the sheet, so the error names a
rule rather than a file. And `provides(...)` returns the CSS effect **and** the
discharge in the same object: since `overflow` is not in the property table,
this is the only road to `overflow-block: auto`. Claiming to provide without
laying the CSS is not something anyone can write.

## Looking for `overflow`?

There is no `overflow` helper, on purpose. Pick by intent:

- the area scrolls: `provides(scrollPort.block)` on the component that owns it;
- content must be cut off, without scrolling: `clipOverflow`, see
  [without Craft](./without-craft.md);
- the scroll port is owned by code outside the app: `unsafeAssume`, below.

## Where it becomes an error

Put `assertContextSatisfied(...)` around the subtree whose layout owns the
context — including the element that provides it:

```ts
import {
  assertContextSatisfied,
  button,
  craftComponent,
  div,
} from '@craft-ts/component';

const BackToTop = craftComponent('BackToTop', () =>
  button({ type: 'button', class: backToTop.anchor }, 'Back to top'),
);

export const AppShell = craftComponent('AppShell', () =>
  assertContextSatisfied(div({ class: shell.main }, [BackToTop()])),
);
```

The requirement **travels** until the assertion: an ancestor can still answer
it. Don't assert inside `BackToTop`, or around it alone, because that would
exclude the providing layout. The assertion returns the same subtree with its
inferred type: it adds no DOM wrapper and runs no runtime check.

Remove `provides(scrollPort.block)` from `shell.main` and TypeScript reports the
missing context at `assertContextSatisfied(...)`:

> `ERROR_unmet_context_requirement: "'scrollPort.block' is required by this
subtree and nothing above it provides one. declare it on the layout component
that owns the scrollable area. An overflow on the direct parent would create a
second scroll port, and the sticky element would stick to the wrong container."`

What is missing, where to put it, and what the obvious wrong fix would do.

## What the check can see

Only an ancestor element can satisfy a requirement. A provider on a sibling,
inside another branch, or on the element that requests it does not count.

One case is approximated: content passed to a component, such as a slot, is
answered by what that component's template provides, so a layout can offer a
scroll port around its slot. The call site cannot see where the slot sits in
that template, so a provider that is only a sibling of the slot is accepted too.

The requirement is carried by the inferred type of the render tree. If a
component on that path returns a broad `CraftNodeChildren` type, the checker
may no longer see the obligation; an accepted assertion is not a proof about
content whose types were erased. The dependency graph separately reports
coverage gaps; its summary is not a proof of ancestry:

```ts
import { extractionGaps, undischargedObligations } from '@craft-ts/dev-tools';

extractionGaps(graph); // components no sheet is known to style
undischargedObligations(graph); // required somewhere, discharged nowhere
```

## An obligation that crosses to the component: `asyncSlot`

`asyncSlot.overlay`, `stack`, `reserved({ block })` and `shift(reason)` use this
channel: the strategy lays the CSS and discharges the obligation in one
declaration, so they cannot be separated. `asyncStateNode` demands one from its
parent; `craftComponent` checks the demand (`ComponentSlotErrors`), because
context obligations are not verified by default. The strategy also says how the
feedback sits (`overlay` lies over the data, the others replace it): the
renderer reads it from the class, so `asyncStateNode` has no option for it. See
[asyncStateNode](../components/async-state-node.md).

## The marked way out

```ts
import { scrollPort, unsafeAssume } from '@craft-ts/style';

unsafeAssume(scrollPort.block, 'the host page owns the scroll port');
```

Discharges without laying the CSS, for the cases the model cannot see — a shell
owned by someone else. It propagates `unproven`, so the graph counts it as debt.
An escape hatch that did not bubble up would be a design bug, not a convenience.
