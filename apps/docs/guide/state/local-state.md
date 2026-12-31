---
description: "Hold a value owned by the application with state, and attach its methods and derived values to it."
---

# Local state

`state` holds a value you own, in memory, as a signal — with its methods and
derived values attached to it rather than scattered around it.

**Use it when** the value's home is your application: a form draft, a selection,
a toggle, a counter.
**Not when** the value lives on a server ([`query`](/guide/state/server-state)),
in the URL ([`queryParams`](/guide/state/url-state)), or is the result of an
async action ([`asyncProcess`](/guide/state/async-process)).

## The common case

```typescript
import { craftComputed, state, craftMethod } from '@craft-ts/core';

const counter =
  yield* state('counter', 0, function* ({ state, update, set }) {
    yield* craftMethod('increment', () => update((value) => value + 1));
    yield* craftMethod('decrement', () => update((value) => value - 1));
    yield* craftMethod('reset', () => set(0));
    yield* craftComputed('isEven', function* () {
      return (yield* state()) % 2 === 0;
    });
  });

yield* counter(); // 0
yield* counter.increment();
yield* counter.isEven(); // false
yield* counter.reset();
```

The insertion context gives you `state` (the current value as a yieldable
reader), `set` and `update`. Non-generator methods may return `update(...)`
directly — the insertion wrapper consumes the write. `isEven` yields `state()`
because the computed does not own that reader. In a template, pass the reader
or the method: `p(counter)`, `button({ click: counter.increment }, '+')`. At a
synchronous boundary, `craftUse(counter.increment())`.

::: tip New to the shape?
The name, the returned reference, the `yield*` driver and the single-use rule are
the same for all six primitives — see
[Anatomy of a primitive](/guide/concepts/primitive-anatomy).
:::

## Deriving from another reader

The initial value can be a Craft reader, in which case the state follows it:

```typescript
import { craftComputed, craftUse, state } from '@craft-ts/core';

const origin = yield* state('origin', 5);

const doubled =
  yield* state(
    'doubled',
    craftUse(
      craftComputed('originDoubled', function* () {
        return (yield* origin()) * 2;
      }),
    ),
  );

yield* doubled(); // 10
```

The source is followed read-only. A value written by an insertion (`set`,
`update`) stays until the source changes, and is never written back.

To copy the source once instead, for a form draft for example, give a factory:

```typescript
const draft = yield* state('draft', function* () {
  return yield* origin();
});
```

If the followed computation throws, reading the state throws the same error until
a source change makes the computation succeed again.

## Composing several insertions

One insertion function gets crowded. Split it and compose with [`craftPipe`](/guide/concepts/insertion-pipes):

```typescript
import {
  craftComputed,
  craftPipe,
  state,
  craftMethod,
} from '@craft-ts/core';

const counter =
  yield* state(
    'counter',
    0,
    function* (context) {
      yield* craftPipe(
        context,
        function* ({ update, set }) {
          yield* craftMethod('increment', () => update((current) => current + 1));
          yield* craftMethod('reset', () => set(0));
        },
        function* ({ state }) {
          yield* craftComputed('isOdd', function* () {
            return (yield* state()) % 2 === 1;
          });
        },
      );
    },
  );

yield* counter.increment();
yield* counter.isOdd(); // true
```

Each function receives the same context and contributes its own slice. See
[Insertions](/guide/concepts/insertions).

## Keep transitions with their state

Pass an intent to the state that owns a value. Do not read the value in a
caller, calculate a replacement there, and pass the replacement back through
a generic method such as `replace` or `update`.

```typescript
const todos =
  yield* state('todos', initialTodos, function* ({ update }) {
    yield* craftMethod('move', (todoId: string, direction: 'up' | 'down') =>
      update((current) => {
        const from = current.findIndex((todo) => todo.id === todoId);
        const to = from + (direction === 'up' ? -1 : 1);
        if (from < 0 || to < 0 || to >= current.length) return current;
        const next = [...current];
        const [todo] = next.splice(from, 1);
        if (!todo) return current;
        next.splice(to, 0, todo);
        return next;
      }));
  });

// The caller supplies only the intent.
yield* todos.move(todoId, 'up');
```

The recommended Oxlint preset enables
`craft-ts/no-external-state-transition`. It flags calls such as
`todos.replace(nextTodos)` or `todos.update(transition)` outside the state
insertion. Named state commands remain available to callers; simple values
such as an input's `setValue(value)` are allowed. Prefer not to expose generic
whole-state mutators from domain states.

The rule checks generic mutator method names on values created by Craft's
`state(...)` primitive. It does not infer whether an arbitrarily named method
such as `replaceTodos(nextTodos)` is a generic replacement; the state interface
should make its command semantics clear.

## Driving it from events

Bind a method to a [`source$`](/guide/reactivity/source) with
[`on$`](/guide/reactivity/on) when the trigger is an event rather than a call:

```typescript
import { on$, source$, state } from '@craft-ts/core';

const increment = source$('increment');
const reset = source$('reset');

const myState =
  yield* state('myState', 0, function* ({ update, set }) {
    yield* on$(increment, () => update((v) => v + 1));
    yield* on$(reset, () => set(0));
  });

increment.emit(); // after yield* / craftUse, myState is 1
reset.emit(); // after yield* / craftUse, myState is 0
```

Like every craft primitive, a source is **named**, and the name must match the
variable it is assigned to — the `craft-ts/craft-source-name-match` Oxlint rule
enforces it and autofixes it.

Note that the two `on$` bindings expose **nothing** on `myState`. A transition
bound to a source works internally only.

## Yielding dependencies

An insertion can be a `function*`, so it can pull in services:

```typescript
import { Console, craftMethod, state } from '@craft-ts/core';

yield* state('counter', 0, function* ({ state }) {
    yield* craftMethod('logValue', function* () {
      yield* Console.log(`State value: ${yield* state()}`);
    });
  });
```

Prefer yielding a craft service over reaching into a runtime container — yielding is
what makes the dependency visible to the start check and to test registers.

## Pitfalls

**Don't duplicate derived state.** If a value is a function of another, it is a
`craftComputed` inside an insertion that `yield*`s its readers, or a `state`
whose second argument is that source — not a second `state` kept in sync by an
effect. [`assertCraftEffectNoImperativeSync`](/guide/testing/architecture#assertcrafteffectnoimperativesync)
fails the architecture suite when an effect writes another primitive.

**Some member names are refused.** A state is a function, and its own members
cannot be named `apply`, `bind`, `toString`, `then`, `__proto__`, `exceptions`,
`hasException` or `hasSchema`: a reader of the service would not reach them. The
insertion that declares one does not compile, and the message names it. The same
goes for `queryParams`, where only `hasSchema` is free. A `query`, a `mutation`
and an `asyncProcess` refuse `apply`, `bind`, `toString`, `then` and
`__proto__`; the three other names are yours there. The members of
`insertByIdentifierQuery` are read on the selected resource and are not checked.
A name computed at run time (`string`) is not checked either. Nor is a helper
that is generic over the insertion or over a member name: neither the names its
callers pass nor the ones it writes itself are reported.

**Keep slices granular.** One `state` per coherent concern. A single object
holding five unrelated things makes every consumer depend on all five.

::: details Advanced — scoping providers to one state
Use the object form with `$self` and pipe `withProviders` when a state needs
its own provider scope:

```typescript
import { craftMethod, state, withProviders } from '@craft-ts/core';

const counter =
  yield* state(
    'counter',
    {
      $self: function* () {
        return yield* CounterPreferences.initialValue();
      },
    },
    function* ({ update }) {
      yield* craftMethod('increment', function* () {
        yield* CounterAnalytics.track('increment');
        return yield* update((value) => value + 1);
      });
    },
  ).pipe(
    withProviders(() => [
      provideCounterPreferences(),
      provideCounterAnalytics(),
    ]),
  );
```

:::

::: tip Advanced — injectable writes
Insertion methods also provide `injectStateMethodRuntimeContext()`, which
recovers `get`, `set`, `update`, and `patch` from DI. Use it from wrappers,
WebMCP tools, and other advanced patterns — everyday insertions already
receive those methods as arguments. See
[Anatomy of a primitive](/guide/concepts/primitive-anatomy#injectable-runtime-context).
:::

## See Also

- [Anatomy of a primitive](/guide/concepts/primitive-anatomy)
- [Insertions](/guide/concepts/insertions)
- [craftService](/guide/app/craft-service) — packaging state behind a reusable boundary
