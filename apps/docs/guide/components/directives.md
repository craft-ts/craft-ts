# Directives and `.pipe(...)`

A Craft directive declares **transformations**: it can change the service a
component takes, and it can wrap the template the component returns — so
behaviour and markup travel together, and compose.

**Use one when** the same behaviour must be added to several components:
a tooltip, a highlight, focus management, analytics on interaction.
**Not when** the behaviour belongs to one component — put it in that component's
own service.

Directives are applied from left to right.

## Long press

Use Craft's `longPress` directive for a press-and-hold action. A local timer
does not record the semantic trigger that invocation replay needs:

```ts
// Avoid a custom pointerdown + timer + pointerup implementation.
element.addEventListener('pointerdown', () => {
  timer = setTimeout(onLongPress, 450);
});
element.addEventListener('pointerup', () => clearTimeout(timer));
```

The `prefer-craft-long-press` rule reports this pattern. Replace it with the
shared directive, which handles release and pointer cancellation, suppresses
the click after a successful hold, and records the semantic replay trigger:

```ts
import { button } from '@craft-ts/component';
import { longPress } from '@craft-ts/core';

button('item', {
  *onLongPress() {
    yield* Items.selectWithContextMenu();
  },
}).pipe(longPress);
```

For a different native gesture that calls Craft work, use the replay trigger
helper around the semantic handler. `require-craft-replay-trigger` reports
direct pointer, touch, keyboard, and other native event listeners whose
callbacks contain Craft generators or `executeYieldable(...)` without this
boundary. Craft template event bindings already receive normal interaction
correlation from the renderer.

## Drag and swipe

Use the core `drag` directive for pointer-based movement and `swipe` for a
single directional action. Craft manages the pointer listeners, pointer
capture, click suppression, and semantic replay markers:

```ts
import { div } from '@craft-ts/component';
import { drag, swipe } from '@craft-ts/core';

div({ class: 'draggable' }, 'Move me').pipe(
  drag({
    onDragPreview: (gesture) => previewOffset(gesture.deltaX, gesture.deltaY),
    onDrop: function* (gesture) {
      yield* Board.moveTo(gesture.end);
    },
  }),
);

div({ class: 'swipeable' }, 'Swipe me').pipe(
  swipe({
    onSwipe: function* (gesture) {
      yield* Carousel.move(gesture.direction);
    },
  }),
);
```

`onDragStart` and `onDragPreview` are transient presentation hooks. Put durable
state changes in `onDrop`, `onDragCancel`, or `onSwipe`; Craft records those
handlers behind semantic replay triggers. The optional second callback argument
is the directive host element. By default, gestures that start on buttons,
links, or form controls inside the element are ignored; the element itself may
be one of them. While a gesture is in progress, the browser does not start its
own drag of a link or an image. Configure thresholds with `dragThreshold`,
`swipeMinDistance`, and `swipeMaxDurationMs`, and the ignore selectors with
`dragIgnoreSelector` or `swipeIgnoreSelector`.

Set CSS `touch-action` to match the interaction: use `none` when the gesture
must own touch movement, or preserve vertical page scrolling for horizontal
swipes with `pan-y`.

The `prefer-craft-pointer-gestures` Oxlint rule flags files that combine native
pointer listeners, coordinate tracking, and gesture phases. It has no autofix:
move the interaction to `drag` or `swipe`, or wrap durable Craft work in
`runCraftReplayTrigger(...)` when the gesture is genuinely custom.

## Event actions and DOM modifiers

`eventAction(...)` is an element directive. Use it when an element must adjust
a DOM event before invoking one action. The action stays on the element; no
`craftMethod` wrapper is needed:

```ts
import { button, eventAction } from '@craft-ts/component';

button(
  'navToggle',
  {
    type: 'button',
    'aria-expanded': navOpen,
  },
  navOpen.navToggleLabel,
).pipe(
  eventAction({
    click: { action: navOpen.toggle, stopPropagation: true },
  }),
);
```

Each event entry requires `action` and can set `preventDefault`,
`stopPropagation`, or `stopImmediatePropagation` to `true`. The modifiers run
before the action in the same DOM listener. The action remains in Craft's normal
event pipeline, including event hooks and generator callbacks. Use the event
name as the key, such as `click`, `submit`, or `keydown`. Do not also put that
event in the element's props; `eventAction` rejects duplicate handlers.

The recommended Oxlint rule `craft-ts/no-event-only-craft-method` reports a
`craftMethod` that only modifies an event and delegates to one action, even when
that method is declared in a different file from the element. The architecture
rule of the same name makes the same check and is off by default: turn it on
with `severity: { 'no-event-only-craft-method': 'error' }` in a project that does
not run the lint.

```ts
import {
  button,
  craftComponent,
  craftDirective,
  div,
  p,
  type Input,
} from '@craft-ts/component';
import { overrideService } from '@craft-ts/core';
```

## The shape

```ts
craftDirective(name, meta, transforms);
```

| Key                   | What it does                                           |
| --------------------- | ------------------------------------------------------ |
| `transforms.service`  | replaces a service in the scope the directive installs |
| `transforms.template` | wraps the template, and may decide not to render it    |

Both are optional: a directive may transform only the service, only the
template, or both.

## `InteractivePermissions`

The examples below use a directive that enriches the service a component reads
with a permission façade. Its configuration is internal to the directive; the
component caller only provides the original `user` input.

<<< @/tests/snippets/guide/components/directives/interactivepermissions.spec.ts#interactivepermissions

## Basic composition

`.pipe(...)` installs the transformation in the component's own scope:

```ts
const Card = craftComponent(
  'Card',
  function* (_inputs: { readonly user: Input<User> }) {
    const { user } = yield* UserPanelView();
    return div(deepYieldable(user).name);
  },
)
  .pipe(withProviders(({ user }) => [provideUserPanelView({ user })]))
  .pipe(InteractivePermissions);
```

What the component reads is resolved in the scope the directive installed:

```text
component inputs
        ↓
service the component yields
        ↓
service transform installed by the directive
        ↓
the nodes the component returns
        ↓
template transform installed by the directive
```

The service the directive overrides must be the one the component takes.
`overrideService` reaches the original instance with `skipSelf`, so the
replacement can build on it instead of duplicating it.

## Directive configuration

A fixed configuration can be supplied when the directive is created:

```ts
const hasPermission = (permission: Permission) =>
  craftDirective('hasPermission', {}, {
    service: overrideService(UserPanelView, (base) => ({
      ...base,
      canAccess: () => craftUse(base.user()).permissions.includes(permission),
    })),
  });

const Card = craftComponent(
  'Card',
  function* (_inputs: { readonly user: Input<User> }) {
    const { user } = yield* UserPanelView();
    return div(deepYieldable(user).name);
  },
)
  .pipe(withProviders(({ user }) => [provideUserPanelView({ user })]))
  .pipe(hasPermission('edit'));
```

`edit` is internal configuration. The caller of `Card` does not provide it.

## Input supplied by the component caller

A template transform reads the inputs it needs, and those inputs become inputs
of the composed component:

```ts
const hasPermissionInput = craftDirective('hasPermissionInput', {}, {
  template:
    (baseTemplate) =>
    (inputs: {
      readonly user: Input<User>;
      readonly permission: Input<Permission>;
    }) =>
      craftUse(inputs.user()).permissions.includes(
        craftUse(inputs.permission()),
      )
        ? baseTemplate(inputs)
        : [],
});

const Card = craftComponent(
  'Card',
  ({ user }: { readonly user: Input<User> }) =>
    div(deepYieldable(user).name),
).pipe(hasPermissionInput);

Card({
  user: currentUser, // a reactive value of type User, such as a `state`
  permission: function* () {
    return 'edit' as const;
  },
});
```

The directive adds `permission` to `Card`'s public props. A service transform
never does: it may enrich or restrict what the template reads, but the public
surface of a component stays what its own parameter declares.

## Structural directive

A structural directive decides whether the template produces nodes:

<<< @/tests/snippets/guide/components/directives/whendirective.spec.ts#whendirective

When `when()` becomes false, the renderer removes the template output. When it
becomes true again, the template is rendered again.

A structural directive can consume what a previous directive added:

```ts
const onlyEditable = craftDirective('onlyEditable', {}, {
  template: (baseTemplate) => (inputs) =>
    craftUse(UserPanelView().canEdit()) ? baseTemplate(inputs) : [],
});

const EditableCard = craftComponent(
  'EditableCard',
  function* (_inputs: { readonly user: Input<User> }) {
    const { user } = yield* UserPanelView();
    return div(deepYieldable(user).name);
  },
)
  .pipe(withProviders(({ user }) => [provideUserPanelView({ user })]))
  .pipe(InteractivePermissions, onlyEditable);
```

Transformations apply from left to right:

```text
the component's own service
  → InteractivePermissions  (adds `canEdit`)
  → onlyEditable            (reads it, renders or not)
```

## Directives on nodes

A component can also apply a directive to a hyperscript node. The transform is
then installed in a child scope limited to that subtree — the rest of the
component keeps the service it had:

```ts
const message = p('Message').pipe(whenDirective);
```

Craft directives can therefore transform part of a template without introducing
an intermediate component.

Functional DOM directives can also receive their configuration directly and be
applied with `.pipe(...)`. The configuration is owned by the directive instead
of becoming a DOM attribute:

```ts
a({}, 'Tasks').pipe(CraftRouterLink(link));
```

A field configured with `selectFormTree` must be selected before it is
bound, so its lazy insertions (including validators) are registered:

```ts
input({ type: 'email' }).pipe(
  CraftFieldDirective(loginForm.form.selectEmail()),
);
```

## Reach the element: a node directive

When a component needs the DOM element itself (focus, measure, a third-party
widget), write a node directive with `craftNodeDirective`. Its function receives
the element, already attached to the document, and may return a cleanup:

```ts
const autofocus = craftNodeDirective('autofocus', [], ({ element }) => {
  const field = element as HTMLInputElement;
  field.focus();
  return () => field.blur();
});

input('query', { type: 'search' }).pipe(autofocus);
```

The cleanup runs when the element is removed. A node directive is piped onto an
element, not onto a component call: `Search({}).pipe(autofocus)` throws.

## Binding a form field through a component

A node directive goes on an element. A component call does not take one:
`directives` is refused there. Give the component the field as an input, through
a reader, and pipe the directive inside:

```ts
const Field = craftComponent(
  'Field',
  function* (inputs: { readonly field: Input<CraftFieldTree<string>> }) {
    const field = yield* inputs.field();
    return input('control', { type: 'text' }).pipe(CraftFieldDirective(field));
  },
);

Field({
  field: function* () {
    return form.selectA();
  },
});
```

The input is typed: a number field is refused here. It receives a selected field.
For `form.a`, read from the form without a selector, see
[Give a field to a component](/guide/forms/#give-a-field-to-a-component).

## Composition rules

- Create a configurable directive with `craftDirective(...)`, then pass it to
  `.pipe(...)`.
- A **template** transform can add public inputs; they appear in the final
  component props. A **service** transform cannot: it changes what the template
  reads, never what the caller passes.
- `.pipe(...)` on a component installs the transformation in the component's
  scope; `.pipe(...)` on a node limits it to that subtree.
- A directive placed after another sees the already transformed service and
  template, so it can consume what the previous one added.
- `withProviders(callback)` and the exception handlers travel through the same
  `.pipe(...)`, as environment operators rather than service transforms.
- Generator functions continue to be executed by the Craft runtime.
  Dependencies from the component and from its directives remain part of the
  component dependency contract.

## See Also

- [Customization](/guide/components/customization)
- [Styling a component](/guide/components/styles)
- [Testing components](/guide/testing/components)
