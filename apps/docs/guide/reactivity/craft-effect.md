# craftEffect

An `effect` that can resolve craft dependencies with `yield*`.

**Use it when** a side effect needs a service.
**Not as a way to sync state** — if a value is a function of another, derive it
with `computed` instead of writing it from an effect.

## Import

```typescript
import { craftEffect, craftUse } from '@craft-ts/core';
```

```typescript
craftUse(craftEffect('myEffect', function* () {
  const counter = yield* Counter();
  return () => {
    // do some stuff: runs again when a signal read here changes
  };
}));
```

The generator runs once, to resolve the dependencies. It must return the
function to run; an effect whose generator returns nothing throws.

## Resource triggers

In generator code, primitive triggers are yieldable and must be consumed with
`yield*`:

```typescript
function* submit(term: string) {
  yield* searchQuery.call(term);
  yield* saveMutation.mutate({ term });
  yield* validateProcess.method(term);
}
```

Imperative triggers from ordinary UI callbacks remain valid:

```typescript
import { button } from '@craft-ts/component';

button(
  {
    click: function* () {
      yield* saveMutation.mutate({ term: yield* input() });
    },
  },
  'Save',
);
```

Do not use those triggers as dependencies of a `craftEffect`. Prefer a
declarative `params` signal, a `source$`, or a mutation/query insertion. The
`craft-ts/no-imperative-craft-resource-trigger` rule also follows a
`craftGen`, so wrapping the call does not bypass the restriction:

```typescript
import { craftEffect, craftGen, craftUse } from '@craft-ts/core';

const triggerSearch = craftGen(function* (term: string) {
  yield* searchQuery.call(term);
});

craftUse(craftEffect('load', function* () {
  yield* triggerSearch(yield* input()); // forbidden: indirect imperative trigger
  return () => {};
}));
```

Use a reactive query instead when the data depends on a signal:

```typescript
import { query } from '@craft-ts/core';

const user = yield* query('user', {
  params: function* () {
    return yield* userId();
  },
  loader: function* ({ params }) {
    return yield* UserApi.get(params);
  },
});
```

## See Also

- [Destruction and cleanup failures](/guide/reactivity/lifecycle) — all cleanups run before errors are reported

- [craftComputed](/guide/reactivity/craft-computed)
- [craftMethod](/guide/reactivity/craft-method)
- [Local state](/guide/state/local-state) — deriving instead of writing from an effect
- [Architecture rules](/guide/testing/architecture) — `assertCraftEffectNoNetwork` when an effect calls HTTP or a mutation, `assertCraftEffectNoImperativeSync` when it writes a `state`/`source$` or triggers a query/mutation
