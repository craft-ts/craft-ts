# Content projection

Projection is a **rendering context, not a category of component**. The same
`craftComponent` can be rendered directly or passed to a slot — its definition
doesn't change either way.

**Use it when** a component composes content it doesn't own: a card with a
caller-supplied body, a toolbar filled with actions, a dialog with its buttons.
**Not when** the child is fixed — just render it.

Both forms go through one primitive:

```ts
renderContent(value);
```

It accepts deferred DOM content (`RenderableContent`) or an existing component
invocation. There is **no runtime registry** like
`contentChildren`, and no special projection component.

## The common case — free DOM content

`ContentSlot` describes optional or free-form DOM content. `RequiredContent`
adds a structural contract that TypeScript checks.

```typescript
import {
  content,
  craftComponent,
  div,
  renderContent,
  section,
  type ContentRequirement,
  type ContentSlot,
  type RequiredContent,
} from '@craft-ts/component';

export const cardBody = {
  selector: { tag: 'div', 'data-slot': 'body' },
} as const satisfies ContentRequirement;

export type CardInput = {
  readonly header?: ContentSlot;
  readonly body: RequiredContent<typeof cardBody>;
};

export const Card = craftComponent('Card', (input: CardInput) =>
  section([
    input.header ? renderContent('header', input.header) : 'Default title',
    renderContent('body', input.body),
  ]),
);

Card({
  header: content(() => div('Title supplied by the caller')),
  body: content(() => div({ 'data-slot': 'body' }, 'Card content')),
});
```

Consumers can inspect `cardBody.selector` directly. They do not need to annotate
or cast their `content(...)` callback. TypeScript rejects the call if the slot is
missing or its content does not show a matching `div[data-slot="body"]`:

```ts
Card({
  // @ts-expect-error the content does not satisfy the slot's DOM contract.
  body: content(() => div({ 'data-slot': 'footer' })),
});

Card({
  // @ts-expect-error a matching tag is not enough: data-slot is required.
  body: content(() => div('No data-slot attribute')),
});
```

Prefer a `data-*` attribute as a public hook in the markup. Literal class tokens
can also be checked, but generated style classes are not stable public names.

The selector check looks for a statically visible match in nested arrays,
conditions, loop templates and `renderTemplate` fragments whose output type is
preserved. It does not prove that a matching branch will run or that a loop will
be nonempty:

```ts
import {
  craftTemplate,
  forNode,
  ifNode,
  renderTemplate,
} from '@craft-ts/component';
import { deepYieldable } from '@craft-ts/core';

const cardRow = craftTemplate((label: string) =>
  div({ 'data-slot': 'body' }, label),
);

const body = content(() => [
  // `showIntro` and `rows` are reactive values, for example two `state`s
  ifNode(showIntro, () => div({ 'data-slot': 'body' }, 'Introduction')),
  forNode(deepYieldable(rows), { track: (row) => row.id }, (row) =>
    div({ 'data-slot': 'body' }, row.label),
  ),
  renderTemplate(cardRow, 'Summary'),
]);

Card({ body });
```

The constraint creates no wrapper and adds no runtime validation.

## Explicit collections, order and stable keys

Use ordinary component invocations in a keyed collection. Each entry supplies a
**stable key**, which `forNode` uses to reuse, move or remove that entry. No
projection declaration is needed on the rendered component.

<<< @/tests/snippets/guide/components/content-projection/toolbaraction.spec.ts#toolbaraction

```ts
import {
  craftComponent,
  div,
  forNode,
  renderContent,
  type KeyedComponentNode,
} from '@craft-ts/component';

const Toolbar = craftComponent(
  'Toolbar',
  (input: { readonly actions: readonly KeyedComponentNode[] }) =>
    div(
      { role: 'toolbar' },
      forNode(input.actions, { track: (action) => action.key }, renderContent),
    ),
);

Toolbar({
  actions: [
    ToolbarAction({ key: 'save', content: () => 'Save', trigger: save }),
    ToolbarAction({ key: 'cancel', content: () => 'Cancel', trigger: close }),
  ],
});
```

The same `ToolbarAction` stays usable on its own:

```ts
const Page = craftComponent('Page', () => [
  ToolbarAction({
    key: 'standalone',
    content: () => 'Direct action',
    trigger: save,
  }),
  Toolbar({
    actions: [
      ToolbarAction({
        key: 'projected',
        content: () => 'Projected action',
        trigger: save,
      }),
    ],
  }),
]);
```

## Styling projected content

The component styles **its own frame** around the slot; the content is styled
by whoever writes it, with their own sheet. What the frame offers its content
travels the way everything crosses a component boundary in `@craft-ts/style`:
inherited properties — `color`, fonts — and variables declared with
`{ inherits: true }` that the content's sheet chooses to read.

<<< @/tests/snippets/guide/components/content-projection/styledcard.style.ts#sheet

<<< @/tests/snippets/guide/components/content-projection/styledcard.spec.ts#styledcard

Nothing reaches into the content: a caller that does not read
`styledCardVars.accent` is unaffected by it, and a nested Craft component keeps
its own classes.

## Pitfalls

**Forgetting the stable key.** Without it the renderer cannot tell one projected
unit from another across updates, and reuse breaks.

A component invocation without a `key` can still render directly, but is not a
`KeyedComponentNode` and cannot be passed to a keyed collection.

::: details Combining optional content and keyed actions — a dialog
A component can mix optional DOM content and an explicit keyed collection:

```ts
const Dialog = craftComponent(
  'Dialog',
  ({
    body,
    actions,
  }: {
    readonly body?: ContentSlot;
    readonly actions: readonly KeyedComponentNode[];
  }) =>
    section({ role: 'dialog' }, [
      body ? renderContent(body) : [],
      footer(
        forNode(actions, { track: (action) => action.key }, renderContent),
      ),
    ]),
);

Dialog({
  body: content(() =>
    div(['Delete the account', 'This action cannot be undone.']),
  ),
  actions: [
    ToolbarAction({
      key: 'cancel',
      content: () => 'Cancel',
      trigger: closeDialog,
    }),
    ToolbarAction({
      key: 'delete',
      content: () => 'Delete',
      trigger: deleteAccount,
    }),
  ],
});
```

`closeDialog` and `deleteAccount` are captured by the caller's closures.
Projection preserves the lexical context **and the injector** of wherever the
unit or the content was declared.
:::

On update `forNode` adds, removes and moves entries by key. Pass `renderContent`
by reference to reuse the item renderer rather than creating a new callback on
each render. On teardown projected content and its effects are cleaned up with
the rest of the tree.

Content declared in a row or in a `matchNode` handler is kept when that row or
handler renders again, so a field typed into is not reset. It resolves its
services where it was declared.

## API summary

- `content(renderer)` — create deferred DOM content
- `renderContent(value)` and `renderContent(slotName, value)` — render it
- `RenderableContent`, `ContentSlot` — free-form slots
- `RequiredContent<Requirement>` — static DOM contracts
- `KeyedComponentNode` — an ordinary component invocation with an explicit key

The older fragment and slot primitives are no longer part of the public API.

## See Also

- [Customization](/guide/components/customization)
- [Styling a component](/guide/components/styles)
- [Directives and `.pipe(...)`](/guide/components/directives)
