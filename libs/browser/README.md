# @craft-ts/browser

Browser state as craft-ts primitives. **Prototype: private, not published.**

```ts
import { mediaQuery, preferredColorScheme } from '@craft-ts/browser';
import { craftComponent, p } from '@craft-ts/component';

export const Layout = craftComponent('Layout', function* () {
  const narrow = yield* mediaQuery('narrow', '(max-width: 40rem)', {
    server: false,
  });
  const scheme = yield* preferredColorScheme('scheme', { server: 'light' });

  return p(function* () {
    // narrow: boolean, scheme: 'light' | 'dark'; both read-only
    return `${(yield* narrow()) ? 'narrow' : 'wide'}, ${yield* scheme()}`;
  });
});
```

## Behaviour

- `server` is required. It is the value on the server, and the value of the
  first pass when a server render is resumed, so that hydration matches. The
  browser's value follows right after.
- A client render without a server render reads the browser at once.
- Sources reading the same query share one listener, removed when the last
  scope reading it is destroyed.
- Without `matchMedia`, or for a query the browser cannot parse, the value
  stays `server`. An unparsable query is reported on the console in dev mode.

## Recording and replay

```ts
import { provideCraftBrowser } from '@craft-ts/browser';
import { startCraft } from '@craft-ts/component';

startCraft({ config: { providers: [...provideCraftBrowser()] } });
```

With `provideCraftBrowser()`, a debug session records the value and each change,
and a replay feeds them back without calling `matchMedia`. Without it the
sources work, but are neither recorded nor replayed.

Accessibility preferences (`prefers-reduced-motion`, `prefers-contrast`,
`forced-colors`, `inverted-colors`…) can reveal a disability. They are never
recorded: a replay shows their `server` value.

## Testing

```ts
import { provideCraftBrowser } from '@craft-ts/browser';
import { createFakeBrowser } from '@craft-ts/browser/testing';

const browser = createFakeBrowser({ media: { '(max-width: 40rem)': false } });
const providers = provideCraftBrowser({ environment: browser.environment });
// …
browser.setMedia('(max-width: 40rem)', true);
```

No global is replaced.

## Elements

`@craft-ts/browser/element` holds node directives for one element. They do
nothing on the server or during a replay session, and let go with their node.

```ts
import {
  dismissable,
  elementSize,
  elementVisibility,
  focusOnMount,
  reachEnd,
  type CraftElementSize,
  type CraftElementVisibility,
} from '@craft-ts/browser/element';
import {
  craftComputed,
  craftService,
  on$,
  source$,
  state,
  withProviders,
} from '@craft-ts/core';
import {
  button,
  craftComponent,
  div,
  input,
  p,
} from '@craft-ts/component';

const { PanelView, providePanelView } = craftService(
  { name: 'panelView', providedIn: 'toProvide' },
  function* () {
    const resized$ = yield* source$<CraftElementSize, 'resized$'>('resized$');
    const visibility$ = yield* source$<CraftElementVisibility, 'visibility$'>(
      'visibility$',
    );
    const reachedEnd$ = yield* source$('reachedEnd$');
    const dismissed$ = yield* source$('dismissed$');

    const width = yield* state('width', 0, function* ({ set }) {
      yield* on$(resized$, (size) => set(size.width));
    });
    const seen = yield* state('seen', false, function* ({ set }) {
      yield* on$(visibility$, ({ isVisible }) => set(isVisible));
    });
    const rows = yield* state('rows', 20, function* ({ update }) {
      yield* on$(reachedEnd$, () => update((count) => count + 20));
    });
    yield* state('open', true, function* ({ set }) {
      yield* on$(dismissed$, () => set(false));
    });
    yield* craftComputed('more', function* () {
      return (yield* rows()) < 100;
    });
    yield* craftComputed('summary', function* () {
      return `${yield* width()}px, ${(yield* seen()) ? 'in view' : 'hidden'}`;
    });
    yield* craftComputed('rowCount', function* () {
      return `${yield* rows()} rows`;
    });
  },
);

export const Panel = craftComponent('Panel', () =>
  div([
    input({ name: 'search' }).pipe(focusOnMount),
    p(PanelView.summary)
      .pipe(elementSize({ onElementSize: PanelView.resized$.emit }))
      .pipe(
        elementVisibility({ onElementVisibility: PanelView.visibility$.emit }),
      ),
    p(PanelView.rowCount),
    div({}).pipe(
      reachEnd({
        reachEndEnabled: PanelView.more,
        onReachEnd: () => PanelView.reachedEnd$.emit(),
      }),
    ),
    div([button({}, 'Menu')]).pipe(
      dismissable({
        dismissEnabled: PanelView.open,
        onDismiss: () => PanelView.dismissed$.emit(),
      }),
    ),
  ]),
).pipe(withProviders(() => [providePanelView()]));
```

- `focusOnMount` focuses the element once it is in the page. When a server
  render is resumed, it leaves a focus the person already moved, and does not
  scroll.
- `elementSize` reports the content box, one task after the layout, so that
  resizing from the handler does not loop.
- `elementVisibility` takes `rootSelector` (an ancestor), `rootMargin` and
  `threshold`.
- `reachEnd` signals once each time the element comes into view. While
  `reachEndEnabled` is false, nothing is observed; turning it true looks again.
- `dismissable` asks for a dismissal on Escape, or on a press released outside;
  a scroll is not one. Escape reaches the top menu only. Keep the toggle button
  inside the element. A press inside an iframe is not seen. It has not been
  tried on an iOS device.

A browser without `ResizeObserver` or `IntersectionObserver` leaves the element
unobserved, with a warning in dev mode.

To test them, `createFakeElementBrowser` of `@craft-ts/browser/testing` drives
both observers:

```ts
import { provideCraftBrowser } from '@craft-ts/browser';
import { createFakeElementBrowser } from '@craft-ts/browser/testing';

const browser = createFakeElementBrowser();
const providers = provideCraftBrowser({ environment: browser.environment });
// …once rendered:
const panel = document.querySelector('p');
if (panel) browser.resize(panel, { width: 320, height: 40 });
```
