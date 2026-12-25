# Function registry MCP bridge

This package exposes the function registry of a running CraftTS app (any app
that installs `provideCraftDevTools`) through MCP over stdio. It also listens
on `ws://127.0.0.1:3333` for the browser application.

```sh
npm run start --workspace @craft-ts/function-registry-mcp
```

Set `REGISTRY_BRIDGE_HOST` and `REGISTRY_BRIDGE_PORT` to override the WebSocket
listener. MCP tools are `page`, `bridge.timings`, `registry.clients`,
`registry.list`, `registry.get`, `registry.call`, `registry.resource`,
`registry.override`, `registry.restore`, and `registry.logs`, plus the guided
resume tools (`resume.doctor`, `scenario.*`, `app.*`, `checkpoint.*`,
`recipe.*`): 28 tools in all. Their WebSocket
methods use slash forms internally (`page`, `registry/list`, `registry/resource/update`,
etc.), and each request and response carries a `callId`. The core dev tools
answer `registry/*`; when a tab does not, the error says to use `app.state` (live
values and replayable method addresses) and `page` instead.

**Breaking change:** `registry.resource { kind, op }` replaces the 16 per-kind
tools (`registry.<kind>.<op>`, kinds `query`, `mutation`, `asyncProcess`,
`queryParams`, ops `get`, `set`, `update`, `patch`):
`registry.query.update { key, source }` becomes
`registry.resource { kind: 'query', op: 'update', key, source }`. A client
written for the old names keeps working with `CRAFT_REGISTRY_LEGACY_TOOLS=1`
(or `legacyResourceTools: true` in `createRegistryMcpServer`), which adds them
back as deprecated aliases of the same bridge methods.

`page.act` accepts an ordered action array, so batch deterministic navigation and
control changes into one call and inspect the returned page once. `bridge.timings`
shows recent request duration, page readiness wait, and browser round-trip time;
compare it with the agent host's tool duration to spot time spent outside the
shared bridge. Timing history is in memory and keeps the latest 200 calls.

`page` reads the named interactive surface (`data-craft-name`) on the connected
tab and can `act` (goto, fill, click, press) in the same round-trip. A read
without `act` still asks the live tab. Omit `clientId` when exactly one tab is
`ready`. A ghost `reloading` card (HMR, F5) does not count. After a navigation
the answer waits until the new route settled. Default `detail` is `controls`,
with `notices: [{ role, text }]` when the page shows alerts, status or error
messages; `dom-styles` is opt-in debug. The broker keeps the client card while
the dev server rebuilds and `page` waits until the tab is `ready` again. See the
demo docs page `/guide/ai/dev-page`.

Each browser tab keeps a stable `clientId` in `sessionStorage`. Duplicating a
tab copies it; the broker assigns a new id (`hello/ok`) so the two tabs do not
fight. Closing the tab sends `page/goodbye` and drops the card; opening a new
tab is a new id. Closing without goodbye (crash) looks like reload for up to
20s. The broker keeps one socket and one snapshot per client instead of
choosing a global "latest" socket. Call `registry.clients` to list every card
(id, status, url). Two `ready` tabs require `clientId` — the error is
`Multiple ready page clients; clientId is required. Available clients: <id> ready <url>, <id> ready <url>`. If
`page client "<id>" is not connected`, list clients and retry without id when a
single ready remains. Never pick “latest”.

Runtime overrides are supported for insertion methods from `state`,
`insertSelect`, `query`, `asyncProcess`, `mutation`, and `queryParams`. The
override receives the matching primitive capability (`state`, `query`,
`asyncProcess`, `mutation`, or `queryParams`) plus `args`. Insertion methods are
published when their primitive is created, before their first UI invocation.

Primitive values from `query`, `asyncProcess`, `mutation`, and `queryParams` are
also published directly. Use `registry.resource` on the root primitive entry
with `kind` and `op` (`get`, `set` + `value`, `update` / `patch` + `source`),
for example `{ kind: "query", op: "update" }` on
`query <= route:list#1 > component:List#2`, or
`{ kind: "queryParams", op: "patch" }` on
`queryParams <= route:list#1 > component:List#2`. For `query`, `asyncProcess`,
and `mutation` primitives with identifiers, pass `id` to target the selected
instance; without `id`, the operation targets the by-id state record.

When the connected application publishes `GET /__craft/scenarios`,
`scenario.search` returns its compact operation and scenario inventory, and
`scenario.get` loads one case. A mocked recipe success may store the returned
`operationId`, `scenarioId`, and `catalogVersion` instead of copying a response
payload. The tab resolves that reference through the owning app's codec before
installing the mock; missing or stale references stop the run with a repairable
error. Inline responses remain available for calls without an application
catalog.
