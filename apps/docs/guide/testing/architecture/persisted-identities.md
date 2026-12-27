# Persisted primitives need a unique identity

`assertPersistedPrimitiveHasUnique` checks the inverse of the general identity
rule: every primitive using storage persistence must receive a `craftUnique`
identity.

<<< @/tests/snippets/guide/testing/architecture/persisted-identities.spec.ts#example

## What it prevents

A `query` persists with `insertQueryCache`, and only when the call carries an
identity; a `state`, a `mutation` or an `asyncProcess` persists with
`insertPersisted`. The graph reads the call, not just the name. This is not safe
enough for a persisted query:

```typescript
insertQueryCache({
  storeName: 'shop',
  key: 'user-list',
});
```

The persister may work, but the graph cannot prove that the identity is static
or that another primitive does not use the same slot. A refactor can silently
make two resources share storage.

Make the boundary explicit:

```typescript
insertQueryCache(
  craftUnique({ storeName: 'shop', key: 'user-list' }),
);
```

This rule and [`assertCraftUnique`](./unique-identities) are complementary:

```text
assertPersistedPrimitiveHasUnique → every persisted primitive has an identity
assertCraftUnique                  → every identity is unique and verifiable
```

## When persistence is deliberately absent

An in-memory `query` or `state` has no persister and needs no identity. The same
insertion in its memory form, `insertQueryCache()` or
`insertQueryCache({ staleTime, gcTime })`, persists nothing: the graph does not
mark the primitive as persisted and asks for no `craftUnique`. Only the form
that takes an identity first, `insertQueryCache(identity, options)`, is checked,
as is every `insertPersisted(identity, options)`.
Do not wrap every primitive in `craftUnique`; add it where storage, persistence
or another identity-indexed integration needs one.

## See also

- [Persistence](/guide/state/persistence)
- [Unique identities](./unique-identities)
