# Generic components

`craftGenericComponent` declares a component whose template has type parameters.
They are inferred again at each call.

**Use it for** components that work on rows they do not know: tables, lists,
pickers. For every other component, use
[`craftComponent`](/guide/components/), which refuses a generic template: its
type parameters would be fixed to their constraint.

## The shape

```typescript
craftGenericComponent(name, template, callProps, { providers });
```

| Argument    | What it is                                                  |
| ----------- | ----------------------------------------------------------- |
| `name`      | the component's name                                        |
| `template`  | a generic function: it takes the inputs and returns nodes   |
| `callProps` | always `callProps`; it keeps the exact props of each call   |
| `providers` | optional: the providers of each instance, built from inputs |

<<< @/tests/snippets/guide/components/generic-components/table.spec.ts#table

The template is checked as it is for any component, and so is each call.

## Providers

A generic component is a plain function: it has no `.pipe(...)`. Declare its
providers in the fourth argument. They receive the inputs, as with
[`withProviders`](/guide/components/directives), and the list must be written
in place.

<<< @/tests/snippets/guide/components/generic-components/titled-table.spec.ts#providers

Other `.pipe(...)` operators are not available. When you need one, apply it to
the component that calls the generic one.

## Passing a state directly

A `state` or a computed passed as is (`rows`) is checked against the constraint
of the type parameter, but it does not fix that parameter. A callback that reads
the row then needs an annotation, as `picked` has below.

Two inputs passed this way are **not compared with each other**: a `rows` of
users and a `selected` product are both accepted. Read them through a function to
have them compared:

```typescript
Picker({
  rows: function* () {
    return yield* rows();
  },
  selected: function* () {
    return yield* selected();
  },
});
```

## Testing through a host

The testing helpers take a component whose types are already fixed. Declare a
host that calls the generic component with real types, then render the host.

<<< @/tests/snippets/guide/components/generic-components/table.spec.ts#host

<<< @/tests/snippets/guide/components/generic-components/table.spec.ts#test
