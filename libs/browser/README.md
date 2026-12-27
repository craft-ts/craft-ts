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
