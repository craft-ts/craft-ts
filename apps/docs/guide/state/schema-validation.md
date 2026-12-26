# Schema validation

Primitives accept any schema implementing `StandardSchemaV1`, so Zod, Valibot,
ArkType, Effect Schema or a hand-written schema all work — and none of them
becomes a dependency of `@craft-ts`. (Effect needs one conversion call; see
[Effect Schema](#effect-schema).)

**Use it when** data crosses a boundary you don't control: a method argument, a
server response, a restored value.
**Not when** the value never leaves your own typed code — TypeScript covers
that already.

## Resource schemas

Resource schemas correspond to different configurations. They are shown
separately here so the documentation does not suggest that they can be combined
in one declaration.

### Validating a method argument

```typescript
import { query } from '@craft-ts/core';

const search = yield* query('search', {
  methodSchema: SearchInputSchema,
  method: (input) => ({ term: input.term }),
  loader: function* ({ params }) {
    return yield* SearchApi.find(params);
  },
});
```

`methodSchema` validates the argument received by `call`, `mutate` or `method`;
the method then receives the schema output value.

### Validating reactive params

```typescript
const products = yield* query('products', {
  paramsSchema: FiltersSchema,
  params: function* () {
    return { page: 1, term: yield* searchTerm() };
  },
  loader: function* ({ params }) {
    return yield* ProductsApi.search(params);
  },
});
```

`paramsSchema` validates the value produced by `params` or a reactive source.

### Validating the loader result

This is the one that matters most: the loader is where **data you don't control**
enters the app.

```typescript
const products = yield* query('products', {
  loaderSchema: ProductsSchema,
  params: () => ({ page: 1 }),
  loader: function* ({ params }) {
    return yield* ProductsApi.list(params);
  },
});
```

`loaderSchema` covers more than the initial fetch — it validates loader results,
**stream values**, and **local writes** through `set`, `update` and `patch`. So a
value that enters the resource later, by any path, is checked the same way.

If the schema transforms (a `.trim()`, a coercion, a rename), the resource
publishes the **output** type — the rest of your code sees the transformed shape,
not the raw one.

::: warning `response<User>()` is a claim, not a check
With `CraftHttpClient`, the type parameter only _asserts_ what the endpoint
returns. Nothing verifies it at runtime:

```typescript
loader: function* () {
  return yield* CraftHttpClient.get(({ response }) => ({
    url: '/api/products',
    success: response<Product[]>(), // trusted, never verified
  }));
}
```

Two ways to make it real. Add `loaderSchema` to the query, which validates
whatever the loader returns:

```typescript
yield* query('products', {
  loaderSchema: ProductsSchema,
  loader: /* the CraftHttpClient call above */,
});
```

Or decode at the request itself — `response(...)` takes any
`{ decode(input: unknown) }`, which every schema library provides:

```typescript
success: response({ decode: (input) => ProductsSchema.parse(input) }),
```

Use `loaderSchema` when you want the failure to surface as a craft exception
under `exceptions().parse.loader` and to obey the validation policy; use `decode`
when the decoding belongs to the endpoint's own contract.

`decode` also receives the response metadata as a second argument,
`{ headers, status }` (`headers` is the Fetch `Headers`). That is where a header
becomes business data. Headers are untrusted input: an absent or malformed one
must not break the decoding. `parseLinkHeader` reads the `rel` targets of a
`Link` header and never throws — an absent or malformed entry is simply missing.
A decoder that throws still ends as `HttpResponseDecodeError`.

```typescript
// Before: the decoder only saw the body, so "is there a next page?" was guessed
// from "the page is full" — one empty extra page when the total is a multiple of
// the page size.
success: response({
  decode: (body) => ({ repos: body as Repo[], hasMore: (body as Repo[]).length === 30 }),
}),

// After: the decoder reads the `Link` header and produces the business value.
success: response({
  decode: (body, { headers }) => ({
    repos: body as Repo[],
    nextPage: parseLinkHeader(headers.get('Link')).next, // string | undefined
  }),
}),
```

A schema library's own `parse` accepts options as its second argument: wrap it
(`(input) => Schema.parse(input)`) rather than passing it as `decode`.
:::

## State

State schemas are declared beside `$self` and validate initial values, writes,
insertions and values produced by `craftComputed`:

```typescript
const user = yield* state('user', {
  $self: { id: 123, name: 'Alice' },
  schema: UserSchema,
});
```

The input type constrains `$self`; the exposed reader uses the schema output
type. Invalid derived values keep the last valid value when the policy rejects
them.

### Derived state

A schema also validates every new value produced by a `craftComputed` while
keeping the dependency reactive:

```typescript
import { craftComputed, craftExpose, craftUse, state } from '@craft-ts/core';

const price = yield* state('price', 10);
const quantity = yield* state('quantity', 2, function* ({ set }) {
  yield* craftExpose('set', set);
});

const total = yield* state('total', {
  $self: craftUse(craftComputed('totalSelf', function* () {
    return (yield* price()) * (yield* quantity());
  })),
  schema: NonNegativeNumberSchema,
});

console.log(yield* total()); // 20
yield* quantity.set(3);
console.log(yield* total()); // 30
```

When a derived value fails validation, the configured policy decides whether
the last valid value is retained or the new value is accepted.

## Policy and exceptions

The default policy rejects invalid values in development and accepts them in
production. The mode is `process.env.NODE_ENV`, which your bundler replaces when
it builds; a browser given no mode is in production
([0.21 changes this](/guide/migration/production-mode)). The policy can be
replaced globally or locally:

```typescript
import {
  isCraftDevMode,
  provideCraftSchemaValidationPolicy,
} from '@craft-ts/core';

provideCraftSchemaValidationPolicy(({ exception }) => {
  monitoring.captureException(exception);
  return { action: isCraftDevMode() ? 'reject' : 'accept' };
});
```

```typescript
query('products', {
  loaderSchema: ProductsSchema,
  schemaValidationPolicy: () => ({ action: 'reject' }),
  params: () => ({ page: 1 }),
  loader: function* ({ params }) {
    return yield* ProductsApi.list(params);
  },
});
```

Rejected parses produce a `SCHEMA_VALIDATION_ERROR` with `scope: 'parse'`.
Resource exceptions expose the stage through `exceptions().parse.method`,
`exceptions().parse.params` and `exceptions().parse.loader`; states expose
`exceptions().parse.state`.

On `query`, `mutation` and `asyncProcess`, the same refusal is also one of the
source's own exception codes: it is listed under `exceptions().params`
(`methodSchema`, `paramsSchema`, with `scope: 'params'`) or
`exceptions().loader` (`loaderSchema`, with `scope: 'loader'`).
`asyncStateNode` therefore requires a `SCHEMA_VALIDATION_ERROR` handler in
`exception` for a source that declares a schema. With `accept`, the refusal
never occurs and the handler is never rendered; this is the default in
production.

`state`, `query`, `mutation` and `asyncProcess` expose `hasSchema()`, a reader
that is `true` when at least one schema is configured.

## Effect Schema

Effect Schema works, but not by handing the schema over directly. An
`effect/Schema` is **not** itself a Standard Schema — you convert it once with
`Schema.toStandardSchemaV1`, and the result goes anywhere a schema goes:

```typescript
import { Schema } from 'effect';

const Person = Schema.Struct({
  name: Schema.String,
  age: Schema.Number,
});

const people = yield* query('people', {
  loaderSchema: Schema.toStandardSchemaV1(Schema.Array(Person)),
  params: () => true,
  loader: function* () {
    return yield* PeopleApi.list();
  },
});
```

Nothing in `@craft-ts/core` knows about Effect, and no adapter is needed: the
whole interop is the Standard Schema spec, which both sides already implement.
Effect Schema is a plain schema library for CraftTS.

Failures behave like any other schema failure. Effect's issues become a
`SCHEMA_VALIDATION_ERROR` on the parse channel — they are never thrown, and
never surface as an Effect `Cause`:

```typescript
craftUse(person.exceptions()).parse.state?._tag; // 'SCHEMA_VALIDATION_ERROR'
```

### The one thing to watch: async decoding

`paramsSchema`, `methodSchema` and the local writes (`set`, `update`, `patch`)
are **synchronous** stages. They throw if a schema returns a `Promise`:

> The query:people params schema returned a Promise where a synchronous result
> is required.

A plain Effect schema decodes synchronously, so it is fine at every stage. But
a schema with an asynchronous transformation is only usable in `loaderSchema`,
which is the one stage that awaits. If you need to validate against something
async — a uniqueness check, a remote lookup — do it in the loader and return
a `craftException`, rather than hiding it in a schema.

### Decoded output, not encoded input

Craft publishes the schema **output**. When the Effect schema decodes into a
different type than it accepts, it is the decoded type the rest of your code
sees:

```typescript
// `Schema.Date` accepts a Date and REJECTS a string. The one that decodes is
// `Schema.DateFromString` — encoded: string, decoded: Date.
const createdAt = yield* state('createdAt', {
  $self: rawFromServer, // string
  schema: Schema.toStandardSchemaV1(Schema.DateFromString),
});

craftUse(createdAt()); // Date
```

## See Also

- [Anatomy of a primitive](/guide/concepts/primitive-anatomy)
- [Persistence](/guide/state/persistence) — validating restored values
- [Exceptions as values](/guide/concepts/exceptions)
