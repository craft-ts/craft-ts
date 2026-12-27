# Primitive method usage

`assertPrimitiveMethodsUsedOnce` requires every method exposed by a primitive
insertion to have one source-level call site. It complements
`craft-ts/no-reused-primitive-method`, which checks usages inside one file.

<<< @/tests/snippets/guide/testing/architecture/primitive-method-usage.spec.ts#example

The rule applies to methods exposed by insertions on `state`, `query`,
`mutation`, `asyncProcess` and `queryParams`. A callback reference counts as a
usage just like an explicit generator call:

```typescript
button({ click: counter.increment });
yield* counter.increment();
```

A call counts however the service is read:

```typescript
yield* CounterView.counter.increment();
yield* (yield* CounterView()).counter.increment();

const { counter } = yield* CounterView();
yield* counter.increment();
```

Exposing a method with `craftExpose` only names it and is not a call.

Two distinct source locations must have distinct names so the method itself
explains its context:

```typescript
const counter = yield* state('counter', 0, function* ({ update }) {
  yield* craftMethod('incrementFromToolbar', () => update((value) => value + 1));
  yield* craftMethod('incrementFromKeyboard', () => update((value) => value + 1));
});
```

Methods bound internally with `on$` are not exposed and are not checked. A
single call inside a loop is also one call site: the rule concerns the source
shape, not how many times the application executes it. Several buttons that call
the same method with different values can therefore come from one list:

```typescript
forNode(TOASTS, { track: (toast) => toast.tone }, (toast) =>
  button('pushToast', {
    *click() {
      const { tone, message } = yield* toast();
      yield* (yield* DocToastQueue()).push(tone, message);
    },
  }),
);
```

The architecture assertion keeps the invariant across service, component and
feature-file boundaries, including unchanged method references forwarded
through a component template context. Its error lists every known file and
line so the method can be split into context-specific insertion methods.

## See also

- [`craft-ts/no-reused-primitive-method`](/guide/routing/oxlint-rules)
- [Insertions](/guide/concepts/insertions)
- [The architecture graph](/guide/testing/architecture)
