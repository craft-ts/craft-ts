# Browser DevTools

A **CraftTS** panel in the browser's DevTools shows the services, components
and primitives of the page you are looking at, with their current values, as
they change.

**Use it when** you want to see what a running development build holds — the
value of a `state`, the status of a `query`, which component owns which
`mutation` — without adding logs.
**Not when** an agent should read or drive the page — use the
[Live page MCP](/guide/ai/dev-page) and the `registry.*` tools. **Not when**
you need a production trace — see [Observability](/guide/advanced/observability).

The extension is read only: it never writes into the application.

## Open the app to the panel

The panel reads a page hook, `globalThis.__CRAFT_DEVTOOLS__`, that the
application installs in development mode only. `provideCraftDevTools()`
already includes it; an app that wants nothing else provides the hook alone:

```ts
import { craftAppConfig, withProviders } from '@craft-ts/core';
import { provideCraftDevToolsHook } from '@craft-ts/core/devtools';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    ...(import.meta.env.DEV ? [provideCraftDevToolsHook()] : []),
  ]),
);
```

The hook installs nothing in production mode, nor outside a browser.

## Install the extension

The extension is not on the stores yet; load it from the repository:

```sh
npx nx build devtools-extension
```

- **Chrome / Edge**: `chrome://extensions` → _Developer mode_ → _Load
  unpacked_ → `dist/packages/devtools-extension`.
- **Firefox (128+)**: `about:debugging#/runtime/this-firefox` → _Load
  Temporary Add-on…_ → `dist/packages/devtools-extension/manifest.json`.

Open DevTools on the app and choose the **CraftTS** tab.

## What the panel shows

| Area      | What it holds                                                                                                                                                                                                        |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tree      | Owners (`service:Cart#1`, `component:Checkout#2`, `route:…`) and, under them, each `state`, `query`, `mutation`, `asyncProcess`, `queryParams`, `craftComputed`, `craftMethod` and effect, with its value and status |
| Selection | The owner chain, the full value, the error of a failed resource, what the node owns, the queries and mutations beneath it with their status, and its recent activity                                                 |
| Timeline  | Every primitive registered or released, every value change and every status transition (`loading → resolved`), newest first                                                                                          |

A primitive scopes its own insertions: the `craftMethod` and `craftComputed`
declared in a `state` sit under that state. The filter keeps the nodes whose
name matches, with the owners leading to them.

## How it connects

```text
page (main world)            content script         service worker        DevTools panel
__CRAFT_DEVTOOLS__  ──read──▶ page agent ──postMessage──▶ relay ──port──▶ router ──port──▶ panel
```

- The page agent reads the hook only while a panel is open, and serialises
  every value first: functions, DOM nodes, class instances, cycles, `Map`,
  `Set`, `BigInt`, long strings and deep graphs all become plain bounded data.
- Page and content script only accept a message posted by their own window
  and tagged with the other side's source; anything an iframe or another
  script posts is dropped.
- The service worker keeps the last snapshot of each tab and pairs it with the
  panel. A page without CraftTS never wakes it, and a CraftTS page lets it
  stop when no panel is open; while a panel is open, both sides reconnect
  after the browser stopped the idle worker.

## Limits

- Values are a snapshot taken when a primitive settles, plus a one-second poll
  for registrations and loading statuses; a value that changes and changes back
  within one frame is not seen.
- A `craftMethod` shows that it exists, not its calls.
- The panel reads the top frame of the tab only.
