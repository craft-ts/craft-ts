# Queries and mutations must reach server state

`assertQueryMutationHasServerState` verifies that `query` and `mutation`
loaders reach an approved server-state boundary, such as `CraftHttpClient` or a
client-exposed server-function family:

<<< @/tests/snippets/guide/testing/architecture/server-state-loader.spec.ts#example

## What it prevents

This resource is named like server state but only returns local data:

```typescript
const users = yield* query('users', {
  params: () => filter(),
  loader: () => cachedUsers,
});
```

That can be intentional in a demo, but in a production feature it hides a
missing API call or accidentally replaces a remote source with a fixture. The
query's loading and cache semantics then give a false impression that the server
has been consulted.

## Applications choose their boundary

An application can use a custom requirement instead of making every loader call
`CraftHttpClient`, for example to accept server functions only:

```typescript
assertPrimitiveLoaderRequirements(graph.graph, {
  primitives: ['query', 'mutation'],
  requirements: [
    {
      label: 'a server function',
      matches: ({ edge }) => edge.details?.serverFunction === true,
    },
  ],
});
```

For local fixtures, use a narrow named `allow` entry and explain why it is not
server state. Do not disable the rule for every primitive.

## See also

- [Which primitive should I use?](/guide/concepts/choose-primitive)
- [Primitive loader requirements](./primitive-loader-requirements)
