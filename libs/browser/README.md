# @craft-ts/browser

Browser state as craft-ts primitives. **Prototype: private, not published.**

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
  withProviders,
} from '@craft-ts/core';

const { ShareLink, provideShareLink } = craftService(
  { name: 'shareLink', providedIn: 'toProvide' },
  function* () {
    const copy = yield* mutation('copy', {
      method: (link: string) => ({ link }),
      loader: craftGen(function* ({ params }) {
        return yield* copyText(params.link);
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
      const copied =
        (yield* copy.status()) === 'resolved' &&
        (yield* confirmation.status()) === 'loading';
      return copied ? 'Copied' : 'Copy link';
    });
    yield* craftMethod('share', function* () {
      yield* copy.mutate('https://example.com');
    });
  },
);

export const CopyLink = craftComponent('CopyLink', () =>
  button('copy', { type: 'button', click: ShareLink.share }, ShareLink.label),
).pipe(withProviders(() => [provideShareLink()]));
```

- It fails with `CLIPBOARD_UNAVAILABLE` (server, insecure context, old browser)
  or `CLIPBOARD_DENIED` (the browser refused the write), both typed in
  `copy.exceptions()`.
- A debug session records that the mutation ran and how it ended, not its
  argument. A text you keep in a `state` is recorded like any other state.
- While a replay is under way, `copyText` succeeds without writing. Once the
  replay has completed, the page is live again.

With the fake browser:

```ts
import { createFakeBrowser } from '@craft-ts/browser/testing';

const browser = createFakeBrowser({
  windowSize: { width: 400, height: 800 },
  clipboard: 'denied',
});
browser.resize({ width: 900, height: 800 });
browser.windowListenerCount('resize'); // listeners still attached
browser.setClipboard('granted');
browser.clipboardWrites; // the texts written so far
```

## Recording and replay

```ts
import { provideCraftBrowser } from '@craft-ts/browser';
import { startCraft } from '@craft-ts/component';

startCraft({ config: { providers: [...provideCraftBrowser()] } });
```

With `provideCraftBrowser()`, a debug session records the value and each change,
and a replay feeds them back without calling `matchMedia`. Without it the
sources work, but are neither recorded nor replayed.

A debug session keeps all its events by default. When the recording starts
again (after an idle pause with `webSocketUrl`, or a `clear()`), a source that
has not changed since is missing from the new session: its replay shows the
`server` value until the next change.

On the server, do not add `provideCraftDebugSessionCapture()`: a `mutation` or
`query` then throws `SendContextSession is not provided`.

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
