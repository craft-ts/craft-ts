# Every state axis is fed by schema data

`state-axis-schema-bound` reports a `data-*` axis
(`defineStateAxis`) that no derived data case drives. Such an axis has variants
that are never fed by the application's own data, and nothing else says so.

It is **off by default**. Most axes of an application show interface state
(open, hovered, selected) rather than data: turn the rule on, and waive those
with the reason.

## Before and after

Rejected: the spec redeclares the contract, so a change to the real schema
leaves the test passing.

```typescript
// order.spec.ts — rejected
const Copy = Schema.Struct({ status: Schema.Literals(['pending', 'paid']) });
const { cases } = schemaCases(Copy, { bind: { status: statusTone } });
contentCases(visualMatrix(sheets), toContentCases(cases));
```

Preferred: export the schema where the application declares it, and derive from
that one. The Standard Schema handed to a `query` or a server function is the
same object, so it works too.

```typescript
// order.ts
export const Order = Schema.Struct({
  status: Schema.Literals(['pending', 'paid']),
});
export const orderInput = Schema.toStandardSchemaV1(Order);

// order.spec.ts
const { cases } = schemaCases(Order, { bind: { status: statusTone } });
contentCases(visualMatrix(sheets), toContentCases(cases));
```

There is no autofix: which field drives an axis is an application decision.

## Turning it on

The axes and their bindings come from an opt-in graph collector. It reads the
spec files under the project directory, so it disables the graph cache.

```typescript
const graph = analyzeDependencyGraph({
  tsConfigFilePath: 'tsconfig.graph.json',
  collectors: [collectSchemaAxisBindings],
});
const report = architectureReport(graph, {
  severity: { 'state-axis-schema-bound': 'error' },
  waivers: [
    {
      rule: 'state-axis-schema-bound',
      target: 'axis:src/shell.style.ts#drawerState',
      reason: 'Opened by the user; no data drives it.',
    },
  ],
});
```

With the rule on and the collector missing, the report fails rather than
finding nothing.

## What makes a binding count

A `bind` entry is accepted only when all of this holds:

- the path exists in the schema and is a closed set of literals;
- every point of the axis is one of those literals;
- the application declares the schema and the field, not the spec;
- the cases reach `contentCases`, directly or through `toContentCases`, in a
  test that is not skipped;
- some template sets the `data-*` attribute from a value.

A literal that no point styles is not reported here; `coverage.unboundLiterals`
of `schemaCases` lists it.

## What it does not prove

- **That the template writes the bound field.** Two fields with the same
  literals are indistinguishable to this rule.
- **That the matrix is rendered.** It follows the cases to `contentCases`, not
  to a capture, and does not check that your test runner includes the spec.
- **Axes declared outside the project directory**, for example by a shared
  design system. Check them in that library's own graph.
