# source$

An event source: something you `emit()` to, that others react to — with
automatic cleanup and signal-based value tracking.

**Use it when** several independent pieces of state must react to one event: a
"reset everything" action, a refresh trigger, a cross-cutting notification.
**Not for** a direct call from A to B — that is just a method.

## Overview

`source$` provides a lightweight event streaming solution that combines:

- Event emission and subscription capabilities
- Automatic subscription cleanup via `DestroyRef`
- Signal-based value tracking for reactive access
- Optional memory for late subscribers (`{ replay }`, `{ initial }`)
- Read-only variants for encapsulation

## Import

```typescript
import { craftComputed, source$ } from '@craft-ts/core';
```

## Signature

```typescript
function source$<T = void, Name extends string = SourceNameNotInferred>(
  name: Name,
  options?: SourceOptions<T>,
): Source$<T, Name>;

type SourceOptions<T> = {
  /** A new subscriber first receives the last `replay` emitted values. */
  replay?: number;
  /** Starts the source holding this value; `value()` is then never `undefined`. */
  initial?: T;
};
```

### Parameters

- **`name: string`** - Name matching the variable/property this source is assigned to. Used for host tagging and dev-tools snapshot reporting, consistent with `craftComputed`/`craftEffect`. The [`craft-ts/craft-source-name-match`](/guide/routing/oxlint-rules) Oxlint rule enforces the match and offers a quick fix.

### Type arguments

Write none for a source without payload: `source$('reset$')` is a `void`
source and keeps the literal name `'reset$'`. Once `T` is written, TypeScript
infers no other type argument, so the name is written next to it:
`source$<string, 'query$'>('query$')`. `source$<string>('query$')` does not
compile — its name would widen to `string`, and a service only exposes a source
whose name is a literal. `craft-source-name-match` adds the missing type
argument. A name that really is dynamic says so: `source$<T, string>(name)`.

### Returns

`Source$<T>` is directly usable as a source and can also be consumed with
`yield*`:

```typescript
// Direct source API
const source = source$('reset$');
source.emit();

// Yieldable primitive API
const reset$ = yield* source$('reset$');
```

The yielded value is the source instance. Its source API is unchanged:

- **`emit(value: T)`** - Updates `value()`, then notifies every subscriber synchronously (ignored once the owner is destroyed)
- **`subscribe(callback | observer)`** - Subscribes with a callback or a `{ next, complete }` observer
- **`value: Signal<T | undefined>`** - A read-only signal containing the last emitted value (or `undefined` if no value has been emitted)
- **`asReadonly()`** - Returns a read-only version of the source (no `emit`)
- **`pipe(...operators)`** - A source is a hot `CraftStream`: `@craft-ts/stream` operators apply directly

## Types

### Source$

```typescript
type Source$<T, Name extends string> = SourceInstance<T, Name> &
  NamedCraftPrimitiveGen<Name, SourceInstance<T, Name>>;

type SourceInstance<T, Name extends string> = CraftStream<
  T,
  SourceStreamYielded<Name>
> & {
  emit: (value: T) => void;
  subscribe: {
    (callback: (value: T) => void): Unsubscribable;
    (observer: Partial<StreamObserver<T>>): Unsubscribable;
  };
  value: Signal<T | undefined>;
  asReadonly: () => ReadonlySource$<T, Name>;
};
```

The generator side yields `{ [name]: SourceInstance<T> }`. The source side
is a hot `CraftStream` whose `Y` records the dependency on the service that
declares it (`SourceStreamYielded<Name>`).

### ReadonlySource$

```typescript
type ReadonlySource$<T, Name extends string> = CraftStream<
  T,
  SourceStreamYielded<Name>
> & {
  subscribe: SourceInstance<T, Name>['subscribe'];
  value: Signal<T | undefined>;
};
```

## Key Features

### Source services and dependency tracking

Use a `craftService` as the dependency handle when a source is shared by
multiple consumers. The service exposes its source under its name, and
`on$(Service, ...)` subscribes to the one source a service exposes:

<<< @/tests/snippets/guide/reactivity/source/example-6.spec.ts#example-6

`on$(Reset, ...)` records `Reset` as a dependency of the primitive. Calling
`reset.emit()` only publishes an event; it does not create or modify the
dependency graph.

### Automatic Cleanup

A source lives as long as the injection context that created it. Destroying
that context completes every subscriber and releases it:

```typescript
const userAction$ = source$<string, 'userAction$'>('userAction$');

// Completed and released when the owner is destroyed
userAction$.subscribe((action) => console.log(action));
```

### Signal Integration

The `value` property provides reactive access to the last emitted value:

```typescript
import { craftComputed, source$ } from '@craft-ts/core';

const message$ = source$<string, 'message$'>('message$');

message$.emit('Hello');
console.log(message$.value()); // 'Hello'

// Use in templates or craftComputed
const uppercased = yield* craftComputed('uppercased', () =>
  message$.value()?.toUpperCase(),
);
```

### Replay and initial value

Give the source a memory with options, instead of deriving a variant:

```typescript
const notifications$ = source$<string, 'notifications$'>('notifications$', { replay: 2 });
notifications$.emit('a');
notifications$.emit('b');
notifications$.emit('c');
// A late subscriber receives 'b' then 'c', then live emissions.
notifications$.subscribe((message) => console.log(message));

// `initial` seeds the source: `value()` is typed `T` (never undefined) and a
// subscriber receives the current value first.
const theme$ = source$<'light' | 'dark', 'theme$'>('theme$', { initial: 'light' });
theme$.value(); // 'light'
```

`replay` keeps the last `n` values; `initial` implies `replay >= 1`.

### A source is a stream

A `source$` is a hot `CraftStream`: `@craft-ts/stream` operators, `on$` and
the `method` of a query, mutation or asyncProcess take it as is.

```typescript
const results = yield* streamSignal(
  'results',
  query$.pipe(debounce(300), switchMap((text) => searchApi(text))),
);
```

`emit` updates `value()` first, then notifies every subscriber synchronously;
a throwing subscriber does not stop the others (the error is rethrown to the
emitter afterwards). When the source's owner is destroyed, subscribers receive
`complete` and later emissions are ignored. See
[source$ and @craft-ts/stream](/guide/reactivity/streams#source-and-craft-ts-stream).

### One emission site per source: `sourceGroup$` {#one-emission-site-per-source-sourcegroup}

A `source$` is emitted from a single place in the code. When several places
produce the same kind of payload, `emit` only shows _what_ changed, not _why_.
`sourceGroup$` keeps a single stream for the listeners and gives every
emission site its own name:

```typescript
import { on$, sourceGroup$ } from '@craft-ts/core';

const localPatches$ = sourceGroup$<PatchBatch>()('localPatches$', [
  'boxSelected',
  'boxRenamed',
  'boxMoved',
]);

// Each emission site calls its own member.
localPatches$.boxSelected(selectionPatches); // in select
localPatches$.boxRenamed(renamePatches); // in rename
localPatches$.boxMoved(movePatches); // in dragTo

// Listeners are unchanged: they read one source and receive the payload as is.
yield* on$(localPatches$, (patches) => applyPatches(patches));
```

- The type argument is written on the first call, so the name and the member
  list are inferred on the second: `sourceGroup$<T>()('name', [...members])`.
- A group has every reading face of a `source$` (`subscribe`, `pipe`, `value`,
  `asReadonly()`, `on$`, resource `method`) and the same options (`replay`,
  `initial`). It has no generic `emit`: an anonymous emitter would lose the
  context again.
- Give one member to each call site, even when two sites send the same
  payload (`selectionClearedByCanvasClick`, `selectionClearedByEscape`): the
  name records what happened.
- `emit`, `subscribe`, `pipe`, `value`, `asReadonly` and other names of the
  source itself are rejected as members, as are duplicates.
- Recorded debug sessions keep the source name; an emission that is not a
  native DOM event also records its member name.

The Oxlint rule
[`craft-ts/no-multiple-source-emissions`](/guide/routing/oxlint-rules#one-emission-site-per-source)
reports a `source$` emitted, or a group member called, from more than one
place.

## Common Patterns

### Event Broadcasting

```typescript
const buttonClick$ = source$<MouseEvent, 'buttonClick$'>('buttonClick$');

// Multiple subscribers
buttonClick$.subscribe((event) => console.log('Logger:', event));
buttonClick$.subscribe((event) => trackEvent('button_click'));

// Emit events
button.addEventListener('click', (e) => buttonClick$.emit(e));
```

### Read-Only Access

```typescript
class DataService {
  private dataUpdated$ = source$<Data, 'dataUpdated$'>('dataUpdated$');

  // Expose read-only version
  readonly dataUpdated = this.dataUpdated$.asReadonly();

  updateData(data: Data) {
    this.dataUpdated$.emit(data);
  }
}
```

### Coordination with State

```typescript
import { craftMethod, on$, source$, state } from '@craft-ts/core';

const resetTrigger$ = source$('resetTrigger$');

const counter = yield* state('counter', 0, function* ({ set, update }) {
  yield* craftMethod('increment', () => update((v) => v + 1));
  yield* craftMethod('decrement', () => update((v) => v - 1));
  // Reset when source emits
  yield* on$(resetTrigger$, () => set(0));
});
```

## Examples

### Basic Usage with on$

```typescript
import { button, craftComponent, p } from '@craft-ts/component';
import { craftComputed, on$, source$, state, craftMethod } from '@craft-ts/core';

export const Counter = craftComponent('Counter', function* () {
  // a source for reset events
  const reset$ = source$('reset$');

  const counter = yield* state('counter', 0, function* ({ set, update }) {
    yield* craftMethod('increment', () => update((v) => v + 1));
    yield* craftMethod('decrement', () => update((v) => v - 1));
    // internal: listens to reset$ and sets counter to 0.
    // NOT exposed on the ref, because it is bound with on$
    yield* on$(reset$, () => set(0));
  });

  const countLabel = yield* craftComputed('countLabel', function* () {
    return `Count: ${yield* counter()}`;
  });

  return [
    p(countLabel),
    button({ click: counter.increment }, '+1'),
    button({ click: counter.decrement }, '-1'),
    button({ click: () => reset$.emit() }, 'Reset'),
  ];
});
```

### Multi-Source Coordination

```typescript
import { source$, state, on$ } from '@craft-ts/core';

interface User {
  id: number;
  name: string;
}

// Multiple sources for different events
const userLogin$ = source$<User, 'userLogin$'>('userLogin$');
const userLogout$ = source$('userLogout$');

const authState = yield* state(
  'authState',
  null as User | null,
  function* ({ set }) {
    // Respond to multiple sources
    yield* on$(userLogin$, (user) => set(user));
    yield* on$(userLogout$, () => set(null));
  },
);

// Trigger events
userLogin$.emit({ id: 1, name: 'Alice' });
console.log(yield* authState()); // { id: 1, name: 'Alice' }

userLogout$.emit();
console.log(yield* authState()); // null
```

### Late Subscriber Pattern

```typescript
import { source$ } from '@craft-ts/core';

const notifications$ = source$<string, 'notifications$'>('notifications$', { replay: 1 });

// Emit before any subscribers
notifications$.emit('Server started');
notifications$.emit('Database connected');

// Late subscriber receives the last value immediately
setTimeout(() => {
  notifications$.subscribe((msg) => {
    console.log('Late subscriber:', msg); // Logs: Late subscriber: Database connected
  });
}, 1000);
```

## Related

- [on$](/guide/reactivity/on) - Subscribe to sources with automatic cleanup in state insertions

## See Also

- [on$](/guide/reactivity/on) — reacting to a source
- [fromEventToSource$](/guide/reactivity/from-event-to-source)
- [sourceFromEvent](/guide/reactivity/source-from-event)
