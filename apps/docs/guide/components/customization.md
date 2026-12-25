# Customizing components and directives

Craft splits customization into three layers, and which one you reach for
depends on how far the change should travel:

| Layer                 | Changes                               |
| --------------------- | ------------------------------------- |
| Root element          | The component's own root defaults     |
| A `*.style.ts` sheet  | Its appearance                        |
| Composable directives | Behaviour, reusable across components |

**Start with the root element** for one component's defaults, and move to a directive only
when the same customization needs to apply somewhere else too.

## Customizing the root element

Define defaults directly on the component’s root element. The caller can extend
or override them:

<<< @/tests/snippets/guide/components/customization/card.style.ts#sheet

<<< @/tests/snippets/guide/components/customization/card.spec.ts#card

Classes, attributes, styles, and events recognized as host properties are
applied to the component root. Other properties remain factory props. A caller's
`class` is **added** to the root element’s class, so the two classes must not write the same
property — `featured` writes the border, which `root` leaves alone. Everything
else, `attrs` included, replaces the root element’s value.

Because those names belong to the root element, a component cannot use them as
input names: an input called `title`, `id`, `slot`, `data-*`, `aria-*`, `error`
or `onClick` would never reach the component. Give the input a
component-specific name such as `titleText`; the
[`craft-ts/no-reserved-component-input-name`](/guide/routing/oxlint-rules#component-inputs-with-reserved-names)
rule reports the declaration.

Values can be reactive. The class stays constant; what moves is an attribute the
sheet reads as an axis:

```ts
Card({
  class: cardSheet.featured,
  'data-cardActive': function* () {
    return String(yield* active());
  },
});
```

## Customizing the appearance

A component's look lives in a sheet beside it and nowhere else — see
[Styling a component: the only way](/guide/components/styles). The template
binds the sheet's classes:

```typescript
import { panel } from './panel.style';

const Panel = craftComponent('Panel', () =>
  div({ class: panel.root }, [
    h2({ class: panel.title }, 'Panel'),
    button('save', { class: panel.action, type: 'button' }, 'Save'),
  ]),
);
```

A sheet's classes are atomic: they apply where they are bound and nowhere else,
so there is no scope to manage and nothing leaks into a child component.

## Adding reusable customization with a directive

A directive transforms the service a component takes and the template it
returns. It is applied from left to right with `.pipe(...)`:

```ts
import { craftDirective, withHostProps } from '@craft-ts/component';
import { highlight } from './highlight.style';

const Highlight = craftDirective(
  'Highlight',
  {},
  {
    template: (baseTemplate) => (inputs) =>
      withHostProps(baseTemplate(inputs), { class: highlight.root }),
  },
);

const HighlightedPanel = Panel.pipe(Highlight);
```

The inputs a template transform reads become public inputs of the composed
component:

```ts
import { craftDirective, type Input } from '@craft-ts/component';
import { craftUse } from '@craft-ts/core';

const WithPermission = craftDirective(
  'WithPermission',
  {},
  {
    template: (baseTemplate) => (inputs: { readonly user: Input<User> }) =>
      craftUse(inputs.user()).permissions.includes('edit')
        ? baseTemplate(inputs)
        : [],
  },
);

const EditablePanel = Panel.pipe(WithPermission);
```

A directive brings its own sheet and adds its class to the host's, so the same
directive can be reused by several components without introducing an HTML
wrapper.

## Composing providers and exception handlers

`withProviders(callback)` from `@craft-ts/core` configures the provider scope of a
component before it is invoked. The scope is built once per rendered instance and stays stable;
see [Providers configured by component inputs](#providers-configured-by-component-inputs).
`catchTag.exhaustive` is a logic boundary: each handler is a
generator that can call a service or perform another logic operation. It must
not return template children. Use `catchNode.exhaustive` or
`matchNode.exhaustive` when the exception should produce DOM.

```ts
import { abstract, craftException, craftService, withProviders } from '@craft-ts/core';
import { catchTag, craftComponent, p } from '@craft-ts/component';

const noAccess = craftException({ _tag: 'NO_ACCESS' });
const { RestrictedData, provideRestrictedData } = craftService(
  { name: 'restrictedData', providedIn: 'abstract' },
  abstract<string | typeof noAccess>(),
);

const MyRestrictedCraftComponent = craftComponent(
  'MyRestrictedCraftComponent',
  function* () {
    const value = yield* RestrictedData();
    return p(`Private data: ${value}`);
  },
);

const Restricted = MyRestrictedCraftComponent.pipe(
  withProviders(() => [
    provideRestrictedData(() =>
      currentUserCanRead() ? 'available' : noAccess,
    ),
  ]),
  catchTag.exhaustive({
    NO_ACCESS: function* () {
      // yield* ToastService.show(() => 'No access');
    },
  }),
);

Restricted();
```

Providers are evaluated once, before the component template; their scope is not
recreated when a signal changes. The handler generator runs for the exception
state. Since `catchTag` does not render a template, use `catchNode` or
`matchNode` for a visual fallback.

The component adapter reuses the exhaustive `catchTag` rules from the core and
the composed component carries the exception codes produced by its initializer
and providers. The providers also participate in the normal Craft DI graph, so
they can satisfy dependencies used by the component and its children. A
`.pipe(...)` pairing `withProviders` with another provider declaration or an
exception handler keeps the component's type contract. The legacy two-directive
form without `withProviders` remains permissive; runtime dispatch still rejects
an unhandled exception code.

## Providers configured by component inputs

Use `withProviders(callback)` from `@craft-ts/core` for component-local providers.
Its input-bound callback receives the template's typed `Input<T>` readers, like
`craftRoute(...).withProviders(helpers => [...])` on a route, and runs once per
rendered instance. Each instance owns a stable provider scope: the list and its
order are fixed, and the services stay alive when an input, the template, or a
host prop changes. The position in `.pipe(...)` does not matter, and several
`withProviders` in one pipe keep their declaration order. A callback with no
parameters is read when applied to a component and can also be reused on a
primitive or `craftAppConfig()`; those hosts cannot supply component inputs.

Before, a provider could only refer to values available outside the component
instance, such as a global signal:

```ts
const Profile = craftComponent(
  'Profile',
  (_inputs: { profileId: Input<string> }) => p(ProfileContext.label),
).pipe(
  withProviders(() => [provideProfileContext({ profileId: selectedProfileId })]),
);
```

After, pass the component's reader through `$provided`. The service consumes it
as `CraftServiceInput<T>` inside a reactive primitive:

<<< @/tests/snippets/guide/components/component-providers.spec.ts#component-providers

The providers satisfy local dependencies and contribute their own dependencies
and exception codes to the component's type contract. Chain another `.pipe(...)`
to add an exception handler while preserving type inference.

The list and its order are fixed. Variation goes through a reader (`Input<T>`)
passed in the service's `$provided` and consumed by a `craftComputed` or a
query's `params`, or through [`withDynamicProviders`](#providers-that-depend-on-a-condition).
A provider that reads a signal directly in its factory does not make the scope
reactive. Do not conditionally add, remove, or reorder providers. The recommended
Oxlint preset enforces this with
[`craft-ts/require-fixed-component-provider-list`](/guide/routing/oxlint-rules#fixed-component-provider-lists).
The callback must be a concise arrow returning an array literal, without spreads
or provider-selection branches. Helpers may contain their own implementation
logic; the rule checks the declared list only.

Use a `toProvide` service for state or context owned by this component, even if
this component is its only consumer. `withProviders` passes its inputs
once into that service's `$provided` configuration; the component and its
children then resolve the same `X()` instance without repeating those inputs.
Use a `function` service for reusable per-call logic composed by other services,
where each `X(inputs)` call should get a fresh context. See
[service scopes](/guide/app/service-scopes) for the full choice.

## Providers that depend on a condition

`withDynamicProviders` chooses the providers of a **child scope** from the
component's inputs. Its callback receives the same input readers as
`withProviders`:

```typescript
const Page = craftComponent('Page', function* (inputs: {
  userId: Input<string>;
}) {
  const stable = yield* StableView();
  const service = yield* Service();
  return p(`${stable.label}: ${service.label}`);
});

const Profile = Page.pipe(withProviders(() => [provideStableView()])).pipe(
  withDynamicProviders((input) => ({
    when: function* () {
      return (yield* input.userId()) === '1';
    },
    then: () => [provideService1()],
    else: () => [provideService2()],
  })),
);
```

- **Scopes.** Providers of `withProviders` live in the stable parent scope.
  The dynamic scope is a child: when `when` changes, the previous child is
  destroyed before the next one is built, and the parent's instances are kept.
- **Typing.** `then` and `else` are checked separately: what the component
  needs must be provided by each branch. `catchTag` and `catchNode` cover the
  exceptions of both branches.
- **Failure.** Only the active branch is resolved. If it fails, the component
  does not go back to the previous scope, and `when` stays observed.
- **Lint.** `craft-ts/prefer-stable-dynamic-providers` warns when a provider is
  declared identically in both branches without reading the inputs; move it to
  `withProviders`.

## Choosing an exception utility

Craft exposes three complementary utilities. The important distinction is
whether the exception is handled in logic or rendered in a template:

- `catchTag.exhaustive` handles component initialization exceptions in logic;
- `catchNode.exhaustive` creates a template boundary and can insert a fallback
  before or after its source block;
- `matchNode.exhaustive` renders a fallback from an exception value or signal.

### `catchTag.exhaustive`: logic only

Handlers are generator functions. They can call services and yield other Craft
operations, but they cannot return `p(...)`, an element, or any other template
children. A DOM fallback belongs to `catchNode` or `matchNode`.

```ts
const SafeComponent = MyRestrictedCraftComponent.pipe(
  withProviders(() => [
    provideRestrictedData(() =>
      currentUserCanRead() ? 'available' : noAccess,
    ),
  ]),
  catchTag.exhaustive({
    NO_ACCESS: function* (exception) {
      yield* ToastService.show(() => `Access denied: ${exception._tag}`);
    },
  }),
);
```

### `catchNode.exhaustive`: preserve a source block

Apply it to a rendered VNode when the source subtree may throw. The source is
kept and the fallback is inserted at the requested position. Applying it to a
component in `.pipe(...)` also creates a residual component boundary and
removes the handled codes from the component and route contracts.

```ts
const view = SourceComponent({}).pipe(
  catchNode.exhaustive(
    {
      UserNotFoundException: () => p('User not found'),
    },
    { position: 'after' },
  ),
);
```

For a template boundary, the source block remains visible by default. When
`catchNode` is piped onto a component and the exception comes from its
composed scope, a function handler keeps the existing component behavior and
replaces the source. A handler can keep that source visible by using the object
form and setting `showSource: true`:

```ts
const view = SourceComponent({}).pipe(
  catchNode.exhaustive({
    UserNotFoundException: {
      render: () => p('User not found'),
      showSource: true,
      position: 'after',
    },
  }),
);
```

With `showSource: true`, the source and fallback are both rendered. Use
`showSource: false` to hide the source explicitly. `position` can be set on
each handler (`before` or `after`); the second argument remains available as a
default for handlers that do not specify their own position. Existing function
handlers keep their previous behavior. If the component fails while it declares
what it takes, or one of its providers does, there are no nodes to preserve, so
the fallback is rendered alone.

### `matchNode.exhaustive`: render a resource exception

Use it when a query, mutation, or another primitive exposes an exception as a
signal instead of throwing from the template subtree. The block renders no
children while the source is empty and switches reactively to the matching
handler when an exception appears.

```ts
matchNode.exhaustive(userQuery.exception, '_tag', {
  UserNotFoundException: () => p('User not found'),
  UserConsentMissingException: () => p('Consent is required'),
  HttpError: () => p('The request failed'), // a request can always fail
});
```

## What Craft handles directly

Craft supports compositions that are not native properties of a standard
the host component or directive:

- a Craft directive can add its own classes to the root of the component using
  it, without a wrapper;
- multiple directives can compose their service transforms, template and host
  classes through `.pipe(...)`;
- the CSS itself is emitted once, at build time, by the `@craft-ts/style`
  plugin: nothing is injected or reference-counted at runtime.

## Choosing the right level

- the root element: its identity, attributes, classes, and behavior;
- a `*.style.ts` sheet: the component's appearance, its variants as axes, its
  runtime values as typed variables;
- `craftDirective`: behavior or customization reusable across components;
- the component's own service: component-specific state and dependencies.

### How a parent reaches a child

A parent never styles a child's internals. It has two doors, both visible in
the child's contract: a class it passes to the child's host, and a variable
declared with `{ inherits: true }` that the child's sheet reads.

<<< @/tests/snippets/guide/components/customization/card-2.style.ts#sheet

<<< @/tests/snippets/guide/components/customization/card-2.spec.ts#card-2

The card sets `data-cardActive`, its sheet writes `cardVars.ink`, and the title,
a separate component, reads it. Nothing in the card knows how the title is
built.

Names passed to `craftComponent` and `craftDirective` must be unique and match
their declaration names. The dedicated Oxlint rules detect missing or
inconsistent names.

## See Also

- [Styling a component](/guide/components/styles)
- [Directives and `.pipe(...)`](/guide/components/directives)
- [Content projection](/guide/components/content-projection)
