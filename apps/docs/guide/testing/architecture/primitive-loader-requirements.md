# Primitive loader requirements

`assertPrimitiveLoaderRequirements` is the configurable form of the server-state
rule. It says what a primitive loader must reach, without hard-coding one
transport library into the graph:

<<< @/tests/snippets/guide/testing/architecture/primitive-loader-requirements.spec.ts#example

## What it prevents

A query can look perfectly typed while accidentally becoming a local
computation:

```typescript
const users = yield* query('users', {
  params: () => filter(),
  loader: () => Promise.resolve(localFixture),
});
```

That is a valid program, but it does not prove that the feature reaches a
repository, gateway or other server-state boundary. The rule makes the policy
explicit and catches the accidental local fallback.

## Requirements are OR-ed

A project can accept several boundary styles:

```typescript
requirements: [
  { label: 'domain gateway', matches: isDomainGateway },
  { label: 'server function', matches: isServerFunctionFamily },
]
```

Each requirement receives the graph, the primitive, the target node and the
edge that links them, so a requirement can match on the target's kind or on the
details of the edge.

## Use `allow` as a documented exception

```typescript
assertPrimitiveLoaderRequirements(graph.graph, {
  primitives: ['query'],
  requirements: [{ label: 'domain gateway', matches: isDomainGateway }],
  allow: ['currentUserQuery'], // app-level DI bridge; intentionally local
});
```

The name should explain the exception. A broad allowlist defeats the point of a
loader-boundary rule.

## See also

- [Server-state loader rule](./server-state-loader)
