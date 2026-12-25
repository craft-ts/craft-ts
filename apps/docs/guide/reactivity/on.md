# on$

Binds a callback to a [`source$`](/guide/reactivity/source), with automatic
cleanup.

**Use it inside an insertion** to let a primitive react to an event:
`yield* on$(source, callback)`.

::: warning A listener bound with `on$` is not exposed
It works internally, driven by the source, and does not appear on the primitive's
ref. That is intentional: the source is the trigger, not the caller.
:::

## Overview

`on$` enables reactive side effects by:

- Listening to source emissions and executing callbacks
- Automatically unsubscribing when the injection context is destroyed
- Working with `source$`, `@craft-ts/stream` streams, and any object with a
  compatible `subscribe`
- Accepting a source-returning `craftService` helper directly
- Returning a yieldable listener: `yield* on$(…)` subscribes it in an insertion
  and records the source's dependencies, but never exposes it
- Providing a clean way to coordinate state updates with source events

## Signature

```typescript
function on$<State, SourceType>(
  source: {
    subscribe(next: (value: SourceType) => void): { unsubscribe(): void };
  },
  callback: (source: SourceType) => State,
): OnListener;

function on$<State, SourceService>(
  source: SourceService,
  callback: (source: SourceServiceOutput) => State,
): OnListener<ServiceDependencies>;
```

### Parameters

- **`source`** - A source, a stream, or an object with a compatible `subscribe`
- **`callback`** - Function executed when the source emits. Receives the emitted value and can perform side effects

### Returns

A listener to `yield*` in the insertion. Yielding it is a no-op for the
primitive's API — nothing is exposed — and carries the dependencies of the
source, so a service helper passed as `source` is tracked by the containing
primitive.

When `source` is a Craft service helper returning a `Source$`, `on$` resolves
the helper in the current injection context and tracks that helper as a
dependency of the containing primitive.

```typescript
import { craftService, on$, source$, state } from '@craft-ts/core';

const { Reset } = craftService(
  { name: 'Reset', providedIn: 'global' },
  function* () {
    yield* source$<void, 'reset$'>('reset$');
  },
);

const counter = yield* state('counter', 0, function* ({ set }) {
  yield* on$(Reset, () => set(0));
});
```

`on$(Reset.reset$, ...)` is the dependency edge. The service exposes the
yielded source under `reset$`; consumers can emit through
`yield* Reset.reset$()`.

## Primary Use Case

Subscribe internal listeners in insertions that respond to sources without being exposed:

```typescript
import { craftMethod, on$, source$, state } from '@craft-ts/core';

const resetSource$ = source$('resetSource$');

const myState = yield* state('myState', 0, function* ({ set, update }) {
  // Exposed method
  yield* craftMethod('increment', () => update((v) => v + 1));
  // Internal reactive method (not exposed)
  yield* on$(resetSource$, () => set(0));
});

yield* myState.increment(); // ✅ Available as a yieldable method (`yield*` / pass the reference)
// the on$ listener adds no member to myState
```

## Sources and streams

`on$` accepts a `source$`, a source service, any subscribable and any
`@craft-ts/stream` stream — a piped source included:

```typescript
yield* on$(query$.pipe(debounce(300)), (text) => set(text));
```

Every listener runs the same way: subscribed at once, callback run inside the
host's craft context (a returned generator is driven), released with the host.
A stream ending with a defect or a typed exception is reported to the
`CraftErrorHandler`; a callback that throws propagates to the emitter. See
[source$ and @craft-ts/stream](/guide/reactivity/streams#source-and-craft-ts-stream).

## Automatic Cleanup

`on$` automatically unsubscribes from the source when the injection context is
destroyed, preventing memory leaks.

## Common Patterns

- **State reset**: `on$(resetSource, () => set(initialValue))` - reset state on source emission
- **State synchronization**: `on$(source, (value) => set(value))` - sync state with source
- **Multi-state coordination**: Multiple states can use `on$` with the same source
- **Conditional updates**: `on$(source, (value) => { if(condition) set(value) })` - conditional state changes

## Examples

### Basic state reset on source emission

```typescript
import { state, source$, craftMethod } from '@craft-ts/core';
import { on$ } from '@craft-ts/core';

const resetSource = source$('resetSource');

const counter = yield* state('counter', 0, function* ({ set, update }) {
  // Exposed methods
  yield* craftMethod('increment', () => update((v) => v + 1));
  yield* craftMethod('decrement', () => update((v) => v - 1));
  // Internal: resets when resetSource emits
  yield* on$(resetSource, () => set(0));
});

console.log(yield* counter()); // 0
yield* counter.increment();
console.log(yield* counter()); // 1

resetSource.emit(); // Triggers reset
console.log(yield* counter()); // 0

// counter.reset() ❌ TypeScript error - not exposed
```

### Syncing state with a source

```typescript
import { state, source$, craftMethod } from '@craft-ts/core';
import { on$ } from '@craft-ts/core';

interface User {
  id: string;
  name: string;
}

const userUpdateSource = source$<User, 'userUpdateSource'>('userUpdateSource');

const currentUser = yield* state(
  'currentUser',
  null as User | null,
  function* ({ set }) {
    // Exposed method
    yield* craftMethod('clear', () => set(null));
    // Internal: updates when source emits
    yield* on$(userUpdateSource, (user) => set(user));
  },
);

console.log(yield* currentUser()); // null

userUpdateSource.emit({ id: '1', name: 'Alice' });
console.log(yield* currentUser()); // { id: '1', name: 'Alice' }

userUpdateSource.emit({ id: '2', name: 'Bob' });
console.log(yield* currentUser()); // { id: '2', name: 'Bob' }
```

### Coordinating multiple states with a single source

```typescript
import { state, source$, craftExpose, craftMethod } from '@craft-ts/core';
import { on$ } from '@craft-ts/core';

const resetAllSource = source$('resetAllSource');

const search = yield* state('search', '', function* ({ set }) {
  yield* craftExpose('set', set);
  yield* craftMethod('clear', () => set(''));
  // Reset when resetAllSource emits
  yield* on$(resetAllSource, () => set(''));
});

const page = yield* state('page', 1, function* ({ set, update }) {
  yield* craftMethod('next', () => update((v) => v + 1));
  yield* craftMethod('previous', () => update((v) => Math.max(1, v - 1)));
  // Reset when resetAllSource emits
  yield* on$(resetAllSource, () => set(1));
});

const filters = yield* state('filters', [] as string[], function* ({ set, update }) {
  yield* craftMethod('add', (filter: string) => update((current) => [...current, filter]));
  // Reset when resetAllSource emits
  yield* on$(resetAllSource, () => set([]));
});

// Set some values
yield* search.set('craft');
yield* page.next();
yield* page.next();
yield* filters.add('tutorial');
yield* filters.add('advanced');

console.log(yield* search()); // 'craft'
console.log(yield* page()); // 3
console.log(yield* filters()); // ['tutorial', 'advanced']

// Reset all states at once
resetAllSource.emit();

console.log(yield* search()); // ''
console.log(yield* page()); // 1
console.log(yield* filters()); // []
```

### Using on$ in a craft service

```typescript
import { craftPrivate, craftService, state, source$, craftExpose } from '@craft-ts/core';
import { on$ } from '@craft-ts/core';

const { Filters } = craftService({ name: 'Filters', providedIn: 'global' }, function* () {
  const reset = yield* craftPrivate(source$('reset'));
  yield* state('search', '', function* ({ set }) {
    yield* craftExpose('set', set);
    // Internal: reset on source emission
    yield* on$(reset, () => set(''));
  });
  yield* state('category', 'all', function* ({ set }) {
    yield* craftExpose('set', set);
    // Internal: reset on source emission
    yield* on$(reset, () => set('all'));
  });

  yield* craftExpose('resetFilters', () => reset.emit());
});

const filters = yield* Filters();

yield* filters.search.set('craft');
yield* filters.category.set('frameworks');

console.log(yield* filters.search()); // 'craft'
console.log(yield* filters.category()); // 'frameworks'

// Reset all filters
filters.resetFilters();

console.log(yield* filters.search()); // ''
console.log(yield* filters.category()); // 'all'
```

### Conditional state updates

```typescript
import { state, source$, craftMethod } from '@craft-ts/core';
import { on$ } from '@craft-ts/core';

interface DataUpdate {
  value: number;
  force?: boolean;
}

const dataSource = source$<DataUpdate, 'dataSource'>('dataSource');

const data = yield* state('data', 0, function* ({ state, set }) {
  // Exposed methods
  yield* craftMethod('setValue', (value: number) => set(value));
  // Internal: conditionally update based on source data
  yield* on$(dataSource, function* (update) {
    // Only update if value is higher or force flag is set
    if (update.force || update.value > (yield* state())) {
      yield* set(update.value);
    }
  });
});

console.log(yield* data()); // 0

dataSource.emit({ value: 10 });
console.log(yield* data()); // 10

dataSource.emit({ value: 5 });
console.log(yield* data()); // 10 (not updated, 5 < 10)

dataSource.emit({ value: 3, force: true });
console.log(yield* data()); // 3 (updated due to force flag)
```

### Working with complex transformations

```typescript
import { state, source$, craftMethod } from '@craft-ts/core';
import { on$ } from '@craft-ts/core';

interface ApiResponse {
  data: {
    items: Array<{ id: string; value: number }>;
  };
  metadata: {
    total: number;
  };
}

const apiResponseSource = source$<ApiResponse, 'apiResponseSource'>('apiResponseSource');

const items = yield* state(
  'items',
  [] as Array<{ id: string; value: number }>,
  function* ({ set, update }) {
    yield* craftMethod('add', (item: { id: string; value: number }) =>
      update((current) => [...current, item]));
    // Internal: extract and set items from API response
    yield* on$(apiResponseSource, (response) => {
      set(response.data.items);
    });
  },
);

const totalCount = yield* state('totalCount', 0, function* ({ set }) {
  // Internal: extract and set total from API response
  yield* on$(apiResponseSource, (response) => {
    set(response.metadata.total);
  });
});

apiResponseSource.emit({
  data: {
    items: [
      { id: '1', value: 100 },
      { id: '2', value: 200 },
    ],
  },
  metadata: {
    total: 2,
  },
});

console.log(yield* items()); // [{ id: '1', value: 100 }, { id: '2', value: 200 }]
console.log(yield* totalCount()); // 2
```

### Using with an external emitter

Any object with a compatible `subscribe` works:

```typescript
import { craftMethod, on$, state } from '@craft-ts/core';

type Position = { x: number; y: number };

const listeners = new Set<(position: Position) => void>();
const clickEmitter = {
  subscribe(
    next:
      | ((position: Position) => void)
      | { next?: (position: Position) => void },
  ) {
    const listener =
      typeof next === 'function'
        ? next
        : (position: Position) => next.next?.(position);
    listeners.add(listener);
    return { unsubscribe: () => void listeners.delete(listener) };
  },
  emit: (position: Position) =>
    listeners.forEach((listener) => listener(position)),
};

const lastClick = yield* state(
  'lastClick',
  null as { x: number; y: number } | null,
  function* ({ set }) {
    yield* craftMethod('clear', () => set(null));
    // Internal: update on emitter events
    yield* on$(clickEmitter, (position) => set(position));
  },
);

clickEmitter.emit({ x: 100, y: 200 });
console.log(yield* lastClick()); // { x: 100, y: 200 }

clickEmitter.emit({ x: 150, y: 250 });
console.log(yield* lastClick()); // { x: 150, y: 250 }
```

## Best Practices

✅ **Use for internal state coordination** - Perfect for state updates that shouldn't be exposed as methods
✅ **Coordinate multiple states** - Use the same source with multiple `on$` calls across different states
✅ **Keep callbacks simple** - Focus on state updates, avoid heavy computation
✅ **Leverage automatic cleanup** - No need to manually unsubscribe
✅ **React to a reactive value with a stream** - `on$(toChanges(reader), …)` for each change, `on$(toStream(reader), …)` when the value held now counts too

❌ **Don't expose complex logic** - Keep the callback focused on state changes
❌ **Don't use for query/mutation params** - Pass the source or the stream as the `method` instead
❌ **Don't chain multiple on$ calls** - Keep it simple and flat

## Related

- [`source$`](/guide/reactivity/source) - Create reactive sources
- [`toChanges` and `toStream`](/guide/reactivity/streams#reactive-values-as-streams) - Turn a reactive value into a stream `on$` can listen to
- [`state`](/guide/state/local-state) - Create reactive state with insertions
- [`craftService`](/guide/app/craft-service) - Organize coordinated states inside reusable services

## See Also

- [source$](/guide/reactivity/source) — what `on$` listens to
- [fromEventToSource$](/guide/reactivity/from-event-to-source)
- [Local state](/guide/state/local-state) — event-driven methods
