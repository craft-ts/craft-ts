# CraftTS DevTools extension

A Manifest V3 browser extension for Chrome and Firefox that adds a **CraftTS**
panel to DevTools: the services, components and primitives of a CraftTS
application running in development mode, their current values, a detail of the
selection and a timeline of events. It is read only.

Not published yet (`publish:private`): load it unpacked from a build. The user
guide is [Browser DevTools](https://craft-ts.github.io/craft/guide/advanced/devtools-extension).

## Use it on an application

The application installs the page hook the panel reads, in development only.
`provideCraftDevTools()` includes it; `provideCraftDevToolsHook()` installs it
alone:

```ts
import { provideCraftDevToolsHook } from '@craft-ts/core/devtools';

export const developmentProviders = [provideCraftDevToolsHook()];
```

`apps/demo` provides it in its development providers.

## Build and load

```sh
npx nx build devtools-extension
```

The unpacked extension is in `dist/packages/devtools-extension`:

- Chrome / Edge: `chrome://extensions` → Developer mode → Load unpacked → that
  folder. After a rebuild, press the reload arrow of the extension, then reload
  the inspected page (its content scripts are injected at load).
- Firefox 128+: `about:debugging#/runtime/this-firefox` → Load Temporary
  Add-on… → `manifest.json` in that folder.

Open DevTools on the application, then the **CraftTS** tab. On a page without
the hook, the panel says so.

## Architecture

| File                       | Runs in                                   | Role                                                                                                                                                                           |
| -------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/page/page-agent.ts`   | the page's main world (`"world": "MAIN"`) | Reads `__CRAFT_DEVTOOLS__` while a panel listens, serialises values, diffs snapshots into timeline events                                                                      |
| `src/content/relay.ts`     | the isolated content script               | Forwards tagged messages of its own window to a runtime port, and commands back; opens the port only for a CraftTS page or a listening panel, reconnects while a panel listens |
| `src/background/router.ts` | the service worker                        | Pairs each tab's content port with its panel port, replays the last snapshot to a new panel, wakes the content script (`tabs.sendMessage`) when a panel opens                  |
| `src/panel/*`              | `panel.html`, created by `devtools.html`  | State reducer (`model.ts`), vanilla DOM view (`view.ts`), port with reconnection (`connection.ts`)                                                                             |
| `src/shared/protocol.ts`   | everywhere                                | Message shapes, source tags, validation                                                                                                                                        |
| `src/shared/serialize.ts`  | page agent, panel                         | Turns any value into bounded, cloneable data, and back into text                                                                                                               |

Security: page ↔ content script messages are accepted only when
`event.source` is the window itself and they carry the other side's explicit
`source` tag and a valid shape. The page agent only answers `ping`, `connect`
and `disconnect`; nothing writes into the application. Text is rendered
through text nodes, never as HTML.

The panel is written in vanilla DOM: it runs in an extension page under the
extension CSP, and keeping it free of the runtime it inspects means an
application bug cannot break the tool used to look at it.

## Tests

```sh
npx nx test devtools-extension --skipSync   # protocol, serialisation, reconnection, panel in jsdom
npx nx typecheck devtools-extension --skipSync
npx nx lint devtools-extension --skipSync
npx nx e2e devtools-extension --skipSync    # builds, then loads the extension in Chromium
```

The end-to-end test runs on a fixture page. To run it on the demo too, start
the demo in development and point the test at it:

```sh
npx nx serve demo --port 3000
CRAFT_DEVTOOLS_DEMO_URL=http://localhost:3000 npx nx e2e devtools-extension --skipSync
```

By hand: load the extension, open the demo, open DevTools → CraftTS, and
change a counter: its row and the timeline update.
