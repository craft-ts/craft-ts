# fromEventToSource$

Turns a DOM event into a readonly [`source$`](/guide/reactivity/source), with
automatic cleanup.

**Use it when** a primitive should react to something happening on the page:
a scroll, a key, a window resize.

## Overview

`fromEventToSource$` bridges DOM events with craft-ts's reactive system by combining:

- Event conversion to `ReadonlySource$` emissions
- Automatic event listener cleanup via `DestroyRef`
- Optional event payload transformation
- Signal-based reactive access to the last emitted value
- Manual disposal capability for dynamic use cases

## Import

```typescript
import { fromEventToSource$ } from '@craft-ts/core';
```

The component examples below also use the hyperscript helpers:

```typescript
import { button, craftComponent, div, forNode, form, input, p } from '@craft-ts/component';
```

## Signature

```typescript
function fromEventToSource$<T>(
  target: EventTarget,
  eventName: string,
  options?: {
    event?: boolean | AddEventListenerOptions;
    computedValue?: never;
  },
): FromEventToSource$<T>;

function fromEventToSource$<T, ComputedValue>(
  target: EventTarget,
  eventName: string,
  options?: {
    event?: boolean | AddEventListenerOptions;
    computedValue: (event: T) => ComputedValue;
  },
): FromEventToSource$<ComputedValue>;
```

### Parameters

- **`target`** - The DOM element or event target to listen to (HTMLElement, Window, Document, etc.)
- **`eventName`** - The event name to listen for ('click', 'input', 'scroll', etc.)
- **`options`** (optional)
  - **`event`** - Event listener options (capture, passive, once, etc.)
  - **`computedValue`** - Function to transform the event before emission

### Returns

`FromEventToSource$<T>` - A readonly source with:

- **`subscribe(callback: (value: T) => void)`** - Subscribe to event emissions
- **`value: Signal<T | undefined>`** - Read-only signal containing the last emitted value;
  read it by calling it, `source.value()`
- **`pipe(...operators)`** - Apply [`@craft-ts/stream`](/guide/reactivity/streams) operators
- **`dispose()`** - Method to manually remove the event listener

The result is also a named yieldable primitive. The yielded source remains
readonly and keeps `dispose()`:

```typescript
const button = document.querySelector('button')!;
const clickSource = fromEventToSource$(button, 'click');
const click = yield* clickSource;

click.subscribe((event) => console.log(event));
click.dispose();
```

## Types

### FromEventToSource$

```typescript
type FromEventToSource$<T> = ReadonlySource$<T> & {
  dispose: () => void;
} & NamedCraftPrimitiveGen<
    string,
    ReadonlySource$<T> & {
      dispose: () => void;
    }
  >;
```

### ReadonlySource$

```typescript
type ReadonlySource$<T> = {
  subscribe: (callback: (value: T) => void) => Subscription;
  value: Signal<T | undefined>;
};
```

## Key Features

### Source services and dependency tracking

Expose the event source through a `craftService` when consumers should depend
on the event handle:

```typescript
import { craftService, fromEventToSource$, on$, state } from '@craft-ts/core';

const button = document.querySelector('button')!;

const { Click } = craftService(
  { name: 'Click', providedIn: 'global' },
  function* () {
    yield* fromEventToSource$(button, 'click');
  },
);

const counter = yield* state('counter', 0, function* ({ set }) {
  yield* on$(Click, () => set(1));
});
```

The service exposes the event source as `click`. A service exposing a single
source can be given to `on$` directly: `on$(Click, ...)` tracks that source. Calling `dispose()` only removes the DOM listener and does
not alter dependency metadata.

### Automatic Cleanup

Event listeners are automatically removed when the injection context is destroyed:

<<< @/tests/snippets/guide/reactivity/from-event-to-source/demo.spec.ts#demo

### Signal Integration

Access the last emitted value reactively via the `value` signal:

```typescript
import { craftComputed, fromEventToSource$ } from '@craft-ts/core';

const inputElement = document.querySelector('input')!;
const input$ = fromEventToSource$(inputElement, 'input', {
  computedValue: (event: Event) => (event.target as HTMLInputElement).value,
});

// Use in template or computed
const trimmedValue = yield* craftComputed(
  'trimmedValue',
  () => input$.value()?.trim() ?? '',
);
```

### Event Transformation

Transform events before emission using `computedValue`:

```typescript
const resize$ = fromEventToSource$(window, 'resize', {
  computedValue: () => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }),
});

// resize$.value() returns { width: number; height: number } | undefined
```

### Integration with State

Use with `on$()` to trigger state updates on DOM events:

```typescript
import { state, on$, fromEventToSource$ } from '@craft-ts/core';

const button = document.querySelector('button')!;
const click$ = fromEventToSource$<MouseEvent>(button, 'click');

const counter = yield* state('counter', 0, function* ({ update }) {
  yield* on$(click$, () => update((count) => count + 1));
});
```

## Examples

### Basic Click Counter

```typescript
import { craftComponent, p } from '@craft-ts/component';
import { craftComputed, fromEventToSource$, on$, state } from '@craft-ts/core';

export const Clicker = craftComponent('Clicker', function* () {
  const click$ = fromEventToSource$<MouseEvent>(document, 'click');

  const clicks = yield* state('clicks', 0, function* ({ update }) {
    // bound to the source, so NOT exposed on the ref
    yield* on$(click$, () => update((count) => count + 1));
  });

  const clicksLabel = yield* craftComputed('clicksLabel', function* () {
    return `Clicks: ${yield* clicks()}`;
  });

  return p(clicksLabel);
});
```

### Input Value Tracking

```typescript
import { craftComponent, input, p } from '@craft-ts/component';
import { craftComputed, fromEventToSource$ } from '@craft-ts/core';

export const Search = craftComponent('Search', function* () {
  const input$ = fromEventToSource$(document, 'input', {
    computedValue: (event: Event) => (event.target as HTMLInputElement).value,
  });

  // reactive access to the current input value
  const searchTerm = input$.value;

  const typedLabel = yield* craftComputed('typedLabel', () => {
    return `You typed: ${searchTerm() || 'nothing yet'}`;
  });

  return [input({ type: 'text', placeholder: 'Search…' }), p(typedLabel)];
});
```

### Window Scroll Tracking

```typescript
import { craftComponent, div, p } from '@craft-ts/component';
import { craftComputed, fromEventToSource$ } from '@craft-ts/core';

export const InfiniteScroll = craftComponent(
  'InfiniteScroll',
  function* () {
    const loadMoreData = () => console.log('Load more');
    const scroll$ = fromEventToSource$(window, 'scroll', {
      computedValue: () => ({
        scrollY: window.scrollY,
        scrollHeight: document.documentElement.scrollHeight,
        clientHeight: window.innerHeight,
      }),
      event: { passive: true }, // optimize performance
    });

    scroll$.subscribe((data) => {
      const nearBottom =
        data.scrollY + data.clientHeight >= data.scrollHeight - 100;

      if (nearBottom) {
        loadMoreData();
      }
    });

    const positionLabel = yield* craftComputed('positionLabel', () => {
      return `Scroll position: ${scroll$.value()?.scrollY ?? 0}`;
    });

    return div(p(positionLabel));
  },
);
```

### Window Resize Handling

```typescript
import { craftComponent, div, p } from '@craft-ts/component';
import { craftComputed, fromEventToSource$ } from '@craft-ts/core';

export const Responsive = craftComponent('Responsive', function* () {
  const resize$ = fromEventToSource$(window, 'resize', {
    computedValue: () => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }),
  });

  const isMobile = yield* craftComputed('isMobile', () => {
    const dims = resize$.value();
    return dims ? dims.width < 768 : false;
  });

  const viewportLabel = yield* craftComputed('viewportLabel', () => {
    const dims = resize$.value();
    return dims ? `Viewport: ${dims.width} x ${dims.height}` : 'Resize me';
  });

  return div({ 'data-mobile': isMobile }, p(viewportLabel));
});
```

### Keyboard Shortcuts

<<< @/tests/snippets/guide/reactivity/from-event-to-source/shortcuts.spec.ts#shortcuts

### Dynamic Element Listening

`fromEventToSource$` needs a craft context, which an event handler no longer
has. Attach the listener from a [`craftMethod`](/guide/reactivity/craft-method):
it runs in the context it was created in.

```typescript
import { button, craftComponent, div } from '@craft-ts/component';
import {
  craftMethod,
  fromEventToSource$,
  type FromEventToSource$,
} from '@craft-ts/core';

export const Dynamic = craftComponent('Dynamic', function* () {
  let listener$: FromEventToSource$<MouseEvent> | undefined;

  const attachListener = yield* craftMethod(
    'attachListener',
    function* (element: EventTarget) {
      // remove the previous listener, if any
      listener$?.dispose();

      listener$ = fromEventToSource$<MouseEvent>(element, 'click');
      listener$.subscribe((event) => {
        console.log('Element clicked:', event);
      });
    },
  );

  return div([
    button(
      {
        click: (event: MouseEvent) =>
          attachListener(
            (event.currentTarget as HTMLElement).nextElementSibling!,
          ),
      },
      'Attach listener',
    ),
    button('Listened button'),
  ]);
});
```

### Mouse Position Tracker

```typescript
import { craftComponent, div, p } from '@craft-ts/component';
import { craftComputed, fromEventToSource$ } from '@craft-ts/core';

export const CursorTracker = craftComponent('CursorTracker', function* () {
  const mouseMove$ = fromEventToSource$(document, 'mousemove', {
    computedValue: (event: MouseEvent) => ({
      x: event.clientX,
      y: event.clientY,
    }),
    event: { passive: true },
  });

  const positionLabel = yield* craftComputed('positionLabel', () => {
    const pos = mouseMove$.value();
    return pos ? `Mouse position: ${pos.x}, ${pos.y}` : 'Move the mouse';
  });

  return div(p(positionLabel));
});
```

### Form Submission

<<< @/tests/snippets/guide/reactivity/from-event-to-source/submitdemo.spec.ts#submitdemo

## Comparison with sourceFromEvent

| Feature       | `fromEventToSource$`                                        | `sourceFromEvent`                                |
| ------------- | ----------------------------------------------------------- | ------------------------------------------------ |
| Return type   | `ReadonlySource$<T>` (with `subscribe`, `value`, `dispose`) | `SignalSource<T>` (with `set`, mutation methods) |
| Modification  | Read-only, no `emit` method                                 | Writable via `set` method                        |
| Use case      | Event observation and subscription                          | Event-driven source with manual control          |
| Signal access | ✅ via `value` property                                     | ✅ as direct signal                              |
| Subscription  | ✅ via `subscribe` method                                   | ❌ (uses `computedSource()`)                     |

## Best Practices

### Use Passive Event Listeners

For scroll and mouse events, use `passive: true` to improve performance:

```typescript
const scroll$ = fromEventToSource$(window, 'scroll', {
  computedValue: () => window.scrollY,
  event: { passive: true },
});
```

### Extract Only Needed Data

Transform events to extract only the data you need:

```typescript
const button = document.querySelector('button')!;

// ❌ Bad - stores entire event object
const event$ = fromEventToSource$<MouseEvent>(button, 'click');

// ✅ Good - extracts only needed properties
const position$ = fromEventToSource$(button, 'click', {
  computedValue: (event: MouseEvent) => ({
    x: event.clientX,
    y: event.clientY,
  }),
});
```

### Cleanup Dynamic Listeners

For dynamic elements, call `dispose()` before attaching a new listener, as in
[Dynamic Element Listening](#dynamic-element-listening). The last listener is
removed when the component is destroyed.

### Drive a Query

To load data from an event, pass the source as the `method` of a
[`query`](/guide/state/server-state) instead of writing a state from `on$`:

```typescript
import { fromEventToSource$, query } from '@craft-ts/core';

const inputElement = document.querySelector('input')!;
const input$ = fromEventToSource$(inputElement, 'input', {
  computedValue: (e: Event) => (e.target as HTMLInputElement).value,
});

const searchResults = yield* query('searchResults', {
  method: input$,
  loader: function* ({ params }) {
    return yield* SearchApi.find(params);
  },
});
```

## Common Patterns

### Debounced Input

The source takes [`@craft-ts/stream`](/guide/reactivity/streams) operators, and
`on$` or a `method` accept the piped stream:

```typescript
import { fromEventToSource$, on$, state } from '@craft-ts/core';
import { debounce } from '@craft-ts/stream';

const inputElement = document.querySelector('input')!;
const input$ = fromEventToSource$(inputElement, 'input', {
  computedValue: (e: Event) => (e.target as HTMLInputElement).value,
});

const term = yield* state('term', '', function* ({ set }) {
  yield* on$(input$.pipe(debounce(300)), (value) => set(value));
});
```

### Multiple Event Handlers

```typescript
const button = document.querySelector('button')!;
const buttonClick$ = fromEventToSource$(button, 'click');
const buttonHover$ = fromEventToSource$(button, 'mouseenter');

buttonClick$.subscribe(() => console.log('Clicked'));
buttonHover$.subscribe(() => console.log('Hovered'));
```

### Conditional Event Processing

```typescript
const keydown$ = fromEventToSource$(document, 'keydown', {
  computedValue: (event: KeyboardEvent) => event.key,
});

const closeModal = () => console.log('close');
const submit = () => console.log('submit');

keydown$.subscribe((key) => {
  if (key === 'Escape') {
    closeModal();
  } else if (key === 'Enter') {
    submit();
  }
});
```

## Notes

- Must be called within an injection context
- Event listeners are automatically removed on component destruction
- Returns a **readonly** source - no `emit` method is exposed
- The `value` signal is `undefined` until the first event is emitted
- Use `dispose()` for manual cleanup when needed

## See Also

- [source$](/guide/reactivity/source) - Event emitter with signal tracking
- [sourceFromEvent](/guide/reactivity/source-from-event) - Writable source from events
- [on$](/guide/reactivity/on) - Subscribe to sources in state management
- [state](/guide/state/local-state) - State primitive with source integration
