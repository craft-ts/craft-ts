# @craft-ts/browser

Browser state as craft-ts primitives: media queries, window size, clipboard and
element directives.

```bash
npm install @craft-ts/browser
```

It needs `@craft-ts/core` of the same version.
[Guide](https://craft-ts.github.io/craft/guide/app/browser).

```ts
import { mediaQuery, preferredColorScheme } from '@craft-ts/browser';
import { craftComponent, p } from '@craft-ts/component';
import { craftComputed, craftService, withProviders } from '@craft-ts/core';

const { Screen, provideScreen } = craftService(
  { name: 'screen', providedIn: 'toProvide' },
  function* () {
    // boolean and 'light' | 'dark', both read-only
    const narrow = yield* mediaQuery('narrow', '(max-width: 40rem)', {
      server: false,
    });
    const scheme = yield* preferredColorScheme('scheme', { server: 'light' });
    yield* craftComputed('summary', function* () {
      const width = (yield* narrow()) ? 'narrow' : 'wide';
      return `${width}, ${yield* scheme()}`;
    });
  },
);

export const Layout = craftComponent('Layout', () => p(Screen.summary)).pipe(
  withProviders(() => [provideScreen()]),
);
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

## Reduced motion, window size, clipboard

```ts
import { preferredReducedMotion, windowSize } from '@craft-ts/browser';
import { craftComponent, p } from '@craft-ts/component';
import { craftComputed, craftService, withProviders } from '@craft-ts/core';

const { Viewport, provideViewport } = craftService(
  { name: 'viewport', providedIn: 'toProvide' },
  function* () {
    // boolean, never recorded
    const still = yield* preferredReducedMotion('still', { server: false });
    // { width: number; height: number }
    const size = yield* windowSize('size', {
      server: { width: 1280, height: 800 },
    });
    yield* craftComputed('summary', function* () {
      const { width, height } = yield* size();
      const motion = (yield* still()) ? 'still' : 'animated';
      return `${width}x${height}, ${motion}`;
    });
  },
);

export const Stage = craftComponent('Stage', () => p(Viewport.summary)).pipe(
  withProviders(() => [provideViewport()]),
);
```

`windowSize` shares one `resize` and `orientationchange` listener, renders only
when a dimension changes, and is recorded. While a window is dragged, the page
follows every change but the session keeps one value per 80 ms, the last one
included. A debug session also records the viewport: the dashboard resizes the
replayed page to it, so both agree.

`copyText(text)` runs in a `mutation` loader, started by a user gesture.
"Copied" is derived from the mutation, with no timer to clear by hand:

```ts
import { copyText } from '@craft-ts/browser';
import { button, craftComponent } from '@craft-ts/component';
import {
  craftComputed,
  craftGen,
  craftMethod,
  craftService,
  craftSleep,
  mutation,
  query,
  state,
  withProviders,
} from '@craft-ts/core';

const { ShareLink, provideShareLink } = craftService(
  { name: 'shareLink', providedIn: 'toProvide' },
  function* () {
    const link = yield* state('link', 'https://example.com');
    const copy = yield* mutation('copy', {
      method: (text: string) => ({ text }),
      loader: craftGen(function* ({ params }) {
        return yield* copyText(params.text);
      }),
    });
    // Loads for two seconds after each successful copy.
    const confirmation = yield* query('confirmation', {
      params: function* () {
        return (yield* copy.status()) === 'resolved'
          ? yield* copy.value()
          : undefined;
      },
      loader: craftGen(function* () {
        yield* craftSleep(2_000);
        return true;
      }),
    });
    yield* craftComputed('label', function* () {
      const failure = (yield* copy.exceptions()).loader?._tag;
      if (failure) {
        // One message per tag: a missing one does not compile.
        const messages: Record<typeof failure, string> = {
          CLIPBOARD_UNAVAILABLE: 'Copy is not available here',
          CLIPBOARD_DENIED: 'Copy refused by the browser',
          CLIPBOARD_WRITE_FAILED: 'Copy failed',
        };
        return messages[failure];
      }
      const copied =
        (yield* copy.status()) === 'resolved' &&
        (yield* confirmation.status()) === 'loading';
      return copied ? 'Copied' : 'Copy link';
    });
    yield* craftMethod('share', function* () {
      yield* copy.mutate(yield* link());
    });
  },
);

export const CopyLink = craftComponent('CopyLink', () =>
  button('copy', { type: 'button', click: ShareLink.share }, ShareLink.label),
).pipe(withProviders(() => [provideShareLink()]));
```

- Its failures are typed in `copy.exceptions()`:
  - `CLIPBOARD_UNAVAILABLE`: no clipboard (server, insecure context, old
    browser);
  - `CLIPBOARD_DENIED`: the browser refused the permission (`NotAllowedError`),
    with the refusal in `payload.cause`;
  - `CLIPBOARD_WRITE_FAILED`: the write failed for any other reason, with that
    reason in `payload.cause`.
- A debug session records that the mutation ran and how it ended, not its
  argument. A text you keep in a `state` is recorded like any other state.
- While a replay is under way, `copyText` never writes to the clipboard, and a
  recorded failure is shown again. Once the replay has completed, the page is
  live again.

With the fake browser:

```ts
import { createFakeBrowser } from '@craft-ts/browser/testing';

const browser = createFakeBrowser({
  windowSize: { width: 400, height: 800 },
  clipboard: 'denied',
});
browser.resize({ width: 900, height: 800 });
browser.windowListenerCount('resize'); // listeners still attached
browser.setClipboard({ rejects: new TypeError('defect') }); // write failed
browser.setClipboard('granted');
browser.clipboardWrites; // the texts written so far
```

## Recording and replay

```ts
import { provideCraftBrowser } from '@craft-ts/browser';
import {
  craftComponent,
  h1,
  provideCraftRootComponent,
  startCraft,
} from '@craft-ts/component';

const App = craftComponent('app', () => h1({}, 'Hello'));

startCraft({
  config: {
    providers: [provideCraftRootComponent(App), ...provideCraftBrowser()],
  },
});
```

With `provideCraftBrowser()`, a debug session records the value and each change,
and a replay feeds them back without calling `matchMedia`. Without it the
sources work, but are neither recorded nor replayed.

When a recording starts again, after an idle pause with `webSocketUrl` for
example, each source records its current value again.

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

A template or directive handler runs synchronously: call `copyText` from a
`mutation` loader, never from the handler itself.

## Elements

`@craft-ts/browser/element` holds node directives for one element. They do
nothing on the server or during a replay session, and let go with their node.
Handle an exception raised in a directive handler in the handler: a `catchNode`
does not receive it.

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
  craftMethod,
  craftService,
  state,
  withProviders,
} from '@craft-ts/core';
import { button, craftComponent, div, input, p } from '@craft-ts/component';

const { PanelView, providePanelView } = craftService(
  { name: 'panelView', providedIn: 'toProvide' },
  function* () {
    const width = yield* state('width', 0, function* ({ set }) {
      yield* craftMethod('measure', (size: CraftElementSize) =>
        set(size.width),
      );
    });
    const seen = yield* state('seen', false, function* ({ set }) {
      yield* craftMethod('watch', ({ isVisible }: CraftElementVisibility) =>
        set(isVisible),
      );
    });
    yield* state('rows', 20, function* ({ state, update }) {
      yield* craftMethod('loadMore', () => update((count) => count + 20));
      yield* craftComputed('more', function* () {
        return (yield* state()) < 100;
      });
      yield* craftComputed('label', function* () {
        return `${yield* state()} rows`;
      });
    });
    yield* state('open', true, function* ({ set }) {
      yield* craftMethod('close', () => set(false));
    });
    yield* craftComputed('summary', function* () {
      return `${yield* width()}px, ${(yield* seen()) ? 'in view' : 'hidden'}`;
    });
    yield* craftComputed('menuLabel', () => 'Menu');
  },
);

export const Panel = craftComponent('Panel', () =>
  div([
    input('search', { type: 'search' }).pipe(focusOnMount),
    p({ id: 'summary' }, PanelView.summary)
      .pipe(elementSize({ onElementSize: PanelView.width.measure }))
      .pipe(elementVisibility({ onElementVisibility: PanelView.seen.watch })),
    p({ id: 'rows' }, PanelView.rows.label),
    div({ id: 'end' }).pipe(
      reachEnd({
        reachEndEnabled: PanelView.rows.more,
        onReachEnd: PanelView.rows.loadMore,
      }),
    ),
    div([button('menu', { type: 'button' }, PanelView.menuLabel)]).pipe(
      dismissable({
        dismissEnabled: PanelView.open,
        onDismiss: PanelView.open.close,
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
  `threshold`. A value the browser refuses, here or in `reachEnd`, is a defect
  of the program: an uncaught `Error` names the directive, the option and the
  value.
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
