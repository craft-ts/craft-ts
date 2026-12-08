---
name: craft-ts-recipe-ready-app
description: Make a CraftTS app "recettable" by an AI agent — wire dev tools, guided resume and session capture, name controls, expose state methods, publish a scenario catalog with codecs, show refusals, and check readiness. Use when an app author asks how to let an agent record, resume, simulate or replay their app, when resume.doctor reports missing providers, or when recipes cannot find controls, state or scenarios.
---

# Recipe-ready CraftTS app

An agent verifies a business behavior by preparing state, driving named
controls, simulating server answers and asserting what the person sees. Each
of these needs a hook the app provides. Reference app:
`apps/demo-ecommerce` (config in `src/client/app.config.ts`, catalog in
`src/shared/scenario-catalog.ts`).

## 1. Providers (dev only)

Add them under `import.meta.env.DEV` so production ships none of them:

```ts
...provideCraftDevTools({ logServerUrl: `${logServerUrl}/logs` }),  // registry + page bridge
provideCraftDebugSessionCapture({
  webSocketUrl: `${logServerUrl.replace(/^http/, 'ws')}/sessions/ws`,
  captureInputValues: loopback, captureReplayArguments: loopback,  // only to a loopback log server
  captureReplaySnapshots: { appVersion: 'my-app', debounceMs: 120 },
}),
...provideCraftGuidedResume({ logServerUrl }),      // resume.*, recipe.run, mocked network
...provideCraftGuidedResumeChat({ logServerUrl }),  // the « À vous » panel in the app tab
...provideCraftDebugReplayBridge({ parentOrigins: [dashboardOrigin] }),  // dashboard iframe
```

Enable value capture only when the log server is on `localhost`/`127.0.0.1`
(see `isLoopbackUrl` in the demo config).

## 2. Stable, named controls

`page` acts on `data-craft-name`, which comes from the first argument of the
element helper: `button('confirm-order', { … })`, `input('catalog-search', …)`.

- Name every control a person uses; use business names, not positions.
- Keep a name stable across releases; recipes store it.
- In a list, give `forNode` a `track` on a business key
  (`{ track: (product) => product.id }`) so `page` can target
  `match.track: 'croissant'` instead of a fragile index.
- Do not reuse one name for different actions on the same route.

## 3. State methods instead of clicks

Recipes prepare data with `invoke` on a state method, then drive only the
behavior under test. Expose setup actions as `craftMethod`s:

<!-- prettier-ignore -->
```ts
const cartLines = yield* state('cartLines', [] as readonly CartLine[], function* ({ update }) {
  yield* craftMethod('add', function* (line: CartLine) { yield* update((lines) => mergeLine(lines, line)); });
  yield* craftMethod('clear', function* () { /* … */ });
});
```

- Methods take plain serializable arguments (a cart line with its formula
  selections), so a recorded `invocation` replays as is.
- Route side effects through server functions the catalog knows (below), so a
  mocked run never writes to the real server.
- Read time through `CraftTemporalRuntime` (`dateNow`, `schedule`), never
  `Date` directly, so a resume can control the clock.

## 4. Scenario catalog

Publish in dev `GET /__craft/scenarios` (a Vite middleware; see
`apps/demo-ecommerce/vite.config.ts`). The agent reads it through
`scenario.search` / `scenario.get` and stores
`{ operationId, scenarioId, catalogVersion }` references in recipes.

- **One operation per server function**, same id as `serverFunction('…')`,
  with a JSON codec (`encode`/`decode` built from an Effect `Schema`) that
  the client also uses to decode. Builders return business values; the codec
  produces the exact transport text.
- **Real routes**: `route` (primary page) plus `routes` (every page that may
  call it, path parameters as `/produit/:productId`). Copy them from the
  router file, in the app's language; test that each one exists there.
- **Cases per operation**: at least one `success`; for each refusal the
  server exposes, a `business-error` with the server's exact shape
  (`{ tag: 'StoreError', code: 'STORE_ERROR', message: 'Stock insuffisant : …' }`);
  a `transport-failure` for outages; `craft-exception` for auth refusals.
- **Consistent stories**: a cart scenario uses products the catalog scenario
  contains; a priced scenario carries what the live app applies (an active
  promotion, for instance) so the simulation shows the same prices.
- **Deterministic**: `catalogVersion` is a hash of the content. Never build
  from `Date.now()` or random values; use fixed ids and dates (a far-future
  promotion end), or every reload invalidates saved recipes.
- Guard it with tests: every `serverFunction` id has an operation, every
  success builder round-trips through its codec
  (`apps/demo-ecommerce/src/shared/scenario-catalog.spec.ts`), and
  `serverFunctionScenarioCatalogViolations` in the architecture spec.

## 5. Refusals are visible and kept in state

A query or mutation that ended in a Craft exception is captured as
`{ $craftException: 'StoreError', payload }`, so a recipe asserts it by
address (`path: 'payload.message'`) or by the visible message (`{ text }`).

- Show every refusal as text near the action, with `role: 'alert'`
  (`p({ class: 'notice error', role: 'alert' }, failureLabel)`), in French;
  `page` returns it in `notices`.
- Keep it readable from state too: a `craftComputed` over the mutation's
  value or `exception()` (`signInFailure`, `failureLabel`), so `app.state`
  shows why the action failed.
- Keep the user's input after a refusal (a refused order leaves the cart).

## 6. No secrets in recipes

- Demo identities in catalogs are synthetic (`synthetic-recipe-token-…`,
  `@example.test`) and cannot sign in.
- Mark password and code fields as such; `page` refuses to fill them and the
  recipe hands them back to the person (`handoff` with `until`).
- Never put credentials, tokens or personal data in a scenario, recipe or
  checkpoint probe; use `{{state <address> <path>}}` for live tokens.

## 7. Check readiness

With the log server, the app and (optionally) the dashboard running:

1. `resume.doctor` — log server up, one ready tab, guided resume present,
   bridge connected. A missing provider is named here.
2. `app.state` — your state methods appear with replayable addresses
   (`…cartLines.add`); no anonymous primitive the scenario depends on.
3. `page` (no `act`) on each route — every control has a stable `id`; list
   items expose a `track`.
4. `scenario.search { route: '/your-route' }` — returns the operations that
   page calls, with success and failure cases for each.
5. Record a short session, then resume it with the
   `craft-ts-guided-resume` skill: a mocked recipe must run with an empty
   `app.writes`.

See [guide/ai/guided-resume](../../../apps/docs/guide/ai/guided-resume.md)
and the `craft-ts-dev-page-mcp` skill for `page`.
