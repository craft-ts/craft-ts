## 0.15.0 (2026-12-18)

### 🚀 Features

- require independent template coverage for declared resource reloads ([6199a9b3d](https://github.com/craft-ts/craft-ts/commit/6199a9b3d))
- **cli:** add craft-ts di-diagnostics for the dependency-injection codes ([80d5d5e68](https://github.com/craft-ts/craft-ts/commit/80d5d5e68))
- **component:** add deterministic craftScene test API ([16674062d](https://github.com/craft-ts/craft-ts/commit/16674062d))
- **component:** share one pending indicator across initial loads and refreshes ([ccffddf42](https://github.com/craft-ts/craft-ts/commit/ccffddf42))
- **component:** add pendingNode.only and switch exhaustive skeletons to the next pending source ([424206ab8](https://github.com/craft-ts/craft-ts/commit/424206ab8))
- **component:** asyncStateNode and the idle obligation ([#123](https://github.com/craft-ts/craft-ts/pull/123))
- **core:** add generated state machine checks ([fcb2fd117](https://github.com/craft-ts/craft-ts/commit/fcb2fd117))
- **core:** give the injector's four errors a stable CRAFT_DI_* code ([2a3386a33](https://github.com/craft-ts/craft-ts/commit/2a3386a33))
- **core:** insertCancelOnLeave, a switchMap per key for an indexed query ([1acf7b289](https://github.com/craft-ts/craft-ts/commit/1acf7b289))
- **core:** craftEntityCache and insertEntityCache ([8447c91e2](https://github.com/craft-ts/craft-ts/commit/8447c91e2))
- **core:** insertEntityCacheStorage ([506794fb0](https://github.com/craft-ts/craft-ts/commit/506794fb0))
- ⚠️  **core:** route query params are definitions read by yield*, an array per route ([3bf3954b2](https://github.com/craft-ts/craft-ts/commit/3bf3954b2))
- **core:** add query method settlement hook ([b2a3293da](https://github.com/craft-ts/craft-ts/commit/b2a3293da))
- **demo:** share entities between a list and a detail with craftEntityCache ([00add311e](https://github.com/craft-ts/craft-ts/commit/00add311e))
- ⚠️  **deploy:** remove the `functions` field from the deployment manifest ([e0c7de897](https://github.com/craft-ts/craft-ts/commit/e0c7de897))
- ⚠️  **dev-tools:** craft create no longer generates an Effect project ([49477b3f2](https://github.com/craft-ts/craft-ts/commit/49477b3f2))
- **dev-tools:** lint a service read hoisted away from its loader, and a cast of a route parameter ([783e09ecb](https://github.com/craft-ts/craft-ts/commit/783e09ecb))
- **dev-tools:** prefer-insert-entity-cache ([afadfa46d](https://github.com/craft-ts/craft-ts/commit/afadfa46d))
- ⚠️  **stream:** toChanges, and remove afterRecomputation ([69c21b386](https://github.com/craft-ts/craft-ts/commit/69c21b386))

### 🩹 Fixes

- scope reload subscriptions to live readers and isolate registry snapshots ([3a7f0aa85](https://github.com/craft-ts/craft-ts/commit/3a7f0aa85))
- **ai:** the chat no longer redraws on the recorder's own performance events ([85238a77e](https://github.com/craft-ts/craft-ts/commit/85238a77e))
- **component:** respect virtual time budget and allow named intermediate work ([62115980f](https://github.com/craft-ts/craft-ts/commit/62115980f))
- **component:** keep craftScene to the renderCraftComponent contract ([939f70d70](https://github.com/craft-ts/craft-ts/commit/939f70d70))
- **component:** track settled list reads and delegate refetch UI to ancestors ([f5ce6d596](https://github.com/craft-ts/craft-ts/commit/f5ce6d596))
- **component:** refuse an asyncStateNode source that cannot answer, and correct the effect changelog sentence ([f38663a6a](https://github.com/craft-ts/craft-ts/commit/f38663a6a))
- **core:** preserve machine check failure signatures ([60960ff2b](https://github.com/craft-ts/craft-ts/commit/60960ff2b))
- **core:** keep check errors compatible with erasable syntax ([424d347ff](https://github.com/craft-ts/craft-ts/commit/424d347ff))
- **core:** refuse an Effect middleware on a portable server function ([0dc36a88d](https://github.com/craft-ts/craft-ts/commit/0dc36a88d))
- **core:** strip the route helper names only from what the providers yield ([7a601b827](https://github.com/craft-ts/craft-ts/commit/7a601b827))
- **core:** a batch ended inside a re-running effect no longer runs the other effects inside it ([f6c963597](https://github.com/craft-ts/craft-ts/commit/f6c963597))
- **core:** registry wrapper reads the primitive runtime context without throwing ([7620ec4a8](https://github.com/craft-ts/craft-ts/commit/7620ec4a8))
- **core:** record settled method query invocations ([3485c5222](https://github.com/craft-ts/craft-ts/commit/3485c5222))
- **core:** typecheck cancellation proof test ([a35ff8d43](https://github.com/craft-ts/craft-ts/commit/a35ff8d43))
- **core:** prevent reactive query call loops ([b509a4b31](https://github.com/craft-ts/craft-ts/commit/b509a4b31))
- **dashboard:** prevent replay source query loop ([6bc1f8714](https://github.com/craft-ts/craft-ts/commit/6bc1f8714))
- **demo:** render people search results under a settled loading boundary ([9d56d9490](https://github.com/craft-ts/craft-ts/commit/9d56d9490))
- **demo:** close the effect-ui prefer-browser-boundaries block to specs ([d7490a4ad](https://github.com/craft-ts/craft-ts/commit/d7490a4ad))
- **demo:** build the local types from the tsconfig references ([7673fc39a](https://github.com/craft-ts/craft-ts/commit/7673fc39a))
- **dev-tools:** the architecture graph sees portableServerFunction in a functions.ts file ([ee135396a](https://github.com/craft-ts/craft-ts/commit/ee135396a))
- **dev-tools:** let a list item hand its data to one action, and refuse closest() in template handlers ([e55a66fad](https://github.com/craft-ts/craft-ts/commit/e55a66fad))
- **release:** point the lockfile at the published dev-tools 0.14.0 ([13fb643b1](https://github.com/craft-ts/craft-ts/commit/13fb643b1))
- **release:** change only the dev-tools entry of the lockfile ([e5bf47a29](https://github.com/craft-ts/craft-ts/commit/e5bf47a29))
- **session-trace:** read the calls of a CraftHttpClient, recorded as their decoded value ([cef576f46](https://github.com/craft-ts/craft-ts/commit/cef576f46))
- **style:** create the folder of the style graph dump before writing it ([160a32c28](https://github.com/craft-ts/craft-ts/commit/160a32c28))

### ⚠️  Breaking Changes

- **core:** route query params are definitions read by yield*, an array per route  ([3bf3954b2](https://github.com/craft-ts/craft-ts/commit/3bf3954b2))
- **deploy:** remove the `functions` field from the deployment manifest  ([e0c7de897](https://github.com/craft-ts/craft-ts/commit/e0c7de897))
- **stream:** toChanges, and remove afterRecomputation  ([69c21b386](https://github.com/craft-ts/craft-ts/commit/69c21b386))
- **dev-tools:** craft create no longer generates an Effect project  ([49477b3f2](https://github.com/craft-ts/craft-ts/commit/49477b3f2))

### ❤️ Thank You

- Romain
- RomainDood

## Unreleased

### ⚠️ Breaking changes

- **The Effect adapters are removed:** `@craft-ts/effect`, `@craft-ts/stream-effect` and `@craft-ts/i18n-effect` are no longer published, so a release is nineteen packages instead of twenty-two. Versions up to 0.14.0 stay on npm and keep working; nothing newer exists to upgrade to.
  - Gone with `@craft-ts/effect`: `queryEffect`, `mutationEffect`, `asyncProcessEffect`, `computedEffect`, `methodEffect`, `runEffect`, `syncEffect` / `SyncOp`, `transitionGuardEffect`, `provideLayer`, `installCraftEffectBridge`, `effectService`, `mockEffectService`, `effectServerMiddleware`, `executeEffect`, `AsEffect` and the rest of its 44 exports. With `@craft-ts/stream-effect`: `fromStream`, `toStream`, `craftTemporalClock` and the Queue / PubSub / Schedule adapters. With `@craft-ts/i18n-effect`: `provideI18nRuntime` and `translateEffect`.
  - What to do: write the loader of a `query`, `mutation` or `asyncProcess` as a Craft generator (or a Promise) and call what you need from it, including `Effect.runPromise(...)` if you keep Effect programs. A server registry that runs Effect programs gives `createServer({ execute })` a function that runs them (`Effect.runPromise(Effect.provide(program, layer))`). Use a `craftService` for what a `Layer` provided.
  - **Effect Schema keeps working:** `import { Schema } from 'effect'` describes contracts, state schemas and server-function input and output with no adapter, through the Standard Schema spec. `@craft-ts/style-testing`'s `schemaCases` is unchanged. `effect` stays an optional peer dependency of `@craft-ts/core` and of `@craft-ts/style-testing`, and `@craft-ts/core/server` still needs `effect` installed: its server-middleware engine runs Effect programs. **The client path goes through it too:** `craftMiddleware` is exported only by `@craft-ts/core/server`, and `.client(...)` lives on the same builder, so a client middleware written with `craftMiddleware(...).client(...)` imports `@craft-ts/core/server` and pulls `effect` into the browser bundle (14 modules, about 16 KB minified for a bundle of `craftMiddleware` alone, measured with esbuild). A client middleware that provides a handshake can avoid it: `craftHandshakeMiddleware(handshake, run)` comes from `@craft-ts/core` and a bundle of it contains no `effect` module (measured with esbuild).
  - ESLint: `require-effect-adapters`, `sync-effect-body`, `no-effect-outside-loaders` (and its alias `no-effect-in-params`), `no-explicit-effect-type` and `prefer-inline-effect-insertion` are removed, and so is the `effect` preset of `craftRules.configs`: use `recommended`. The remaining rules no longer recognise the adapters. `no-effect-import-in-frontend` stays.
  - Also removed: the `craft-ts-effect-v4` agent skill of `@craft-ts/mcp`, the `effect-check` Nx target and `tools/run-effect-tsgo.mjs`, the learn-with-Effect course and the Effect pages of the documentation, `apps/demo-effect` and `apps/quickstart-effect`. The architecture graph no longer produces `effect-service`, `effect-operation` and `effect-layer` nodes nor the `requires-service`, `provided-by-layer` and `composes-layer` relations; `assertPrimitiveLoaderRequirements` keeps its API, and `effectServerMiddleware(...)` is no longer recognised as a middleware constructor.
- **`craft create` no longer generates an Effect project:** the Effect starter is gone, because the packages it depended on are removed (see below). A generated project no longer has `tsconfig.effect.json`, an `effect-check` script, `@effect/tsgo`, or the `craft-ts-effect-v4` agent skill, and its server functions are Promise programs.
  - CLI: `--effect`, `--no-effect`, `--frontend-runtime`, `--effect-scope`, `--effect-ts-ref`, `--clone-effect-ts` and `--no-clone-effect-ts` no longer exist and are rejected as unknown options. `--backend-runtime` takes `none` or `promise` (a full-stack project is `promise` by default). `--references` takes `none` or `craft-ts`: EffectTS is no longer vendored, and `all` is rejected.
  - API: `createCraftProject` and `normalizeCreateOptions` lose `mode`, `frontendRuntime`, `effectScope`, `cloneEffectTs` and `effectTsRef`; `createModeFromFlag`, `CreateMode` and `FrontendRuntime` are removed; the result has no `mode` or `frontendRuntime`. `.craft/starter.json` no longer records `frontendRuntime`.
  - Projects already generated are not touched. **Effect Schema keeps working** in a new project too: `import { Schema } from 'effect'` describes contracts with no adapter, and `@craft-ts/core/server` still needs `effect` installed.
- **`afterRecomputation` is removed:** react to a reactive value with a stream, `on$(toChanges(reader), …)`, and bind a resource to one with `method: toChanges(reader)` or `method: toStream(reader)`. `afterRecomputation` skipped `undefined`, and so `0`, `''` and `false` on its first run, without saying so; the two streams do not, so each use says what it needs.
  - `on$(toChanges(reader), callback)` runs for each change of the reader, not for the value it holds when it starts. `on$(toStream(reader), callback)` also runs for that value (the search a page opens on). Both come from `@craft-ts/stream`.
  - **A process's `value` empties when a run starts**, and `afterRecomputation` ignored that. To react to "the run ended", read the status: `on$(toChanges(process.status).pipe(filter((status) => status === 'resolved')), …)`.
  - A source mapped for a `method` keeps `computedSource(source, mapper)`. A `signalSource` can no longer be listened to by a state or a `queryParams` insertion: use a `source$` and `on$`.
  - ESLint: `no-mutation-bound-to-state`, `no-mirrored-resource-value`, `no-reactive-navigation`, `prefer-insert-state-react-on-mutation` and `actions-only-from-gestures` follow `on$(toStream(…))`, `on$(toChanges(…))` and `method: toStream(…)` the way they followed `afterRecomputation`. `no-mutation-bound-to-state` now reports both bridges.
  - The page `/guide/reactivity/after-recomputation` is gone; `/guide/reactivity/streams#reactive-values-as-streams` replaces it.
- **`craft-ts/require-settled-template-read` is an `error` in `recommended`:** a template that renders a raw `value` of a `query`, `mutation` or `asyncProcess` no longer lints: a pending request can look like an empty list. Bind `settledValue` (or read `yield* settled(...)`) so the template checker sees the loading and exception states, and give a `forNode` over a `settledValue` an `empty` block (`empty: () => []` for an intentionally silent result). A query that declares a reload trigger (`insertReloadOnFocus`, `insertReloadOn`, …) also demands that its refresh be answered, with the `reloading` handler of an `asyncStateNode`. There is no autofix: switching to a suspending read changes what the user sees.
- **`pendingNode` is a suspension boundary and nothing else:** it no longer takes `fallback`, `loading`, `reloading` or `idle`. It hides the subtree it wraps while a source below loads, and `asyncStateNode` is the only node that answers a state (`pendingNode({ fallback: () => Spinner() })` becomes `asyncStateNode(users, { loading: () => Spinner() })` next to `pendingNode()`). A source that suspends with no `asyncStateNode` answering its state fails at compile time, and at run time with `CraftUnhandledPendingError`. A query with an `identifier` keeps one resource per key: a change of key is `loading` for the new key, never `reloading`.
- **The deployment manifest no longer declares `functions`:** `@craft-ts/deploy` drops the `functions` field (`entry`, `basePath`, `ids`) and the types `CraftDeploymentFunctions` and `CraftDeploymentFunctionsInput`, because server functions are being removed. `CRAFT_DEPLOY_FUNCTION_ID_DUPLICATE` and `CRAFT_DEPLOY_FUNCTION_ID_UNKNOWN` are gone with it, and `craft-ts check` no longer reads `functions.entry`.
  - What to do: delete `functions` from `craft.deploy.ts` (or from a `craft.deploy.json`) and rebuild the serialised manifest with `craft-ts manifest`. `protocolVersion` stays `'1'`, since a manifest without `functions` is unchanged; one that still carries `functions`, in a definition or in a serialised manifest, is refused with `CRAFT_DEPLOY_MANIFEST_INVALID_FIELD` on `functions` instead of being read without it.
  - `@craft-ts/deploy-alchemy`: the AWS and Cloudflare presets no longer print server-function notes, and the Cloudflare Worker resource loses its `serverFunctionsBasePath` property.
- **The guided-resume, session and MCP tooling no longer reads server functions:** an app call is an HTTP call, named `METHOD /path` (`POST /api/orders`), and nothing recognises `/__server-functions` or the `{ id, input }` body any more, because server functions are being removed.
  - `@craft-ts/ai`: a recipe's `create` step and its cleanup send an HTTP request, `{ type: 'create', method, url, headers, body }`, in place of `{ address, input, serverFunction, endpoint }`; to call a Craft method use an `invoke` step. A mocked network's `call` is the exact `METHOD URL` of the call (`GET /api/catalog`), never a server-function id, and a mock key is no longer read from a body `id`. The write journal (`app/writes`) lists every request with a body, drops the `call` and `effect` fields and no longer counts `reads`. The recorded-response resolver of a replay matches a request by `METHOD URL` then body, in the order of the recording, and no longer special-cases `/__server-functions`.
  - `@craft-ts/session-trace`: `NormalizeSessionTraceOptions.serverFunctionPaths` is removed. An HTTP call is the step `http:<METHOD>:<path>` and the coverage unit `http:<METHOD>:<path>:ok|error:…`; the `server-fn:` step, unit family and `CoverageBehaviorMatch` variant are gone. A recorded call is named `METHOD /path` in the story, in `session.recordedCall` and in the signed-in probes, which send the live token in `Authorization: Bearer`.
  - `@craft-ts/log-mcp` and `@craft-ts/function-registry-mcp`: the recipe builder's `recipe.create` takes `'METHOD /path'` and `{ headers, body }`, `recipe.mockAll` needs the scenario's `operationId` (a call is no longer one), and the `recipe.save` schema drops `serverFunction`, `endpoint`, `input` and `address` from `create` and cleanup calls. `@craft-ts/graph-mcp` no longer maps server-function nodes to sessions.
  - What to do: re-record the sessions and recipes that name `ecommerce.*`-style ids; replace them with the HTTP call they made.
- **A route's `queryParams` and `pathParams` are definitions the page reads with `yield*`:** `craftRoute('contacts', { queryParams: [contactsQueryParams] })` takes an array of definitions made with the new `routeQueryParams(name, config, insertion?)` (the signature of `queryParams`), and `pathParams: { userId: userIdPathParam }` keeps its form. The page reads `yield* contactsQueryParams()` and `yield* userIdPathParam()`: the route creates the state for its own URL and provides it, `RouteCheckedDI` and `ValidateCascadeRoutesFile` refuse a page that reads a definition its route does not list, and the new `RouteProvidedNamesOf<typeof route>` gives the names a route provides to a hand-written proof.
  - Removed: the object form `queryParams: function* () {…}` of a route (a function no longer type-checks there); the `QueryParams` and `<Param>PathParams` helpers of the `.withProviders(...)` callback, and the abstract service plus `provideX(function* () { return yield* QueryParams(); })` bridge they fed; and the collection helpers `<Collection><Path>QueryParams` and `<Collection><Path><Param>PathParams` (`DemoQueryParamsQueryParams`). The raw `<Param>Params` helpers stay.
  - What to do: move the `queryParams(...)` call of the route to a file next to the page, as `routeQueryParams(name, config, insertion?)`; list it in the route's `queryParams` array; delete the abstract service, its `Ref` type and the `.withProviders(...)` bridge; read the definition where the abstract service was read. A `pathParams(...)` is read the same way: replace `yield* UserIdPathParams()` by `yield* userIdPathParam()`. Service names are derived from the name: `routeQueryParams('contacts', …)` provides `ContactsQueryParams` and `pathParams('userId')` provides `UserIdPathParams`.
  - Several definitions per route are allowed, each readable alone; two of them owning the same key is a compile error that names the key and both definitions. `queryParamsHandling: ''` is refused on a `routeQueryParams` (a route's keys never replace the others), at the type and at run time. The keys of every definition type `navigate({ to, queryParams })`.
  - `queryParams(...)` stays for a URL state that belongs to no route, and the new `craft-ts/no-query-params-outside-route` (a `warn` in `recommended`) asks to declare it on its route; a legitimate exception carries `eslint-disable-next-line craft-ts/no-query-params-outside-route -- <reason>`.

### Added

- **`insertCancelOnLeave()`:** a `switchMap` per key for a `query` with an `identifier`. Leaving a key whose load is pending aborts its request, and a key left before its first answer loads again when it becomes the current one; a key left while it reloads goes back to its previous value and is not asked again. `select(key).cancelLoading()` keeps its contract: an explicit gesture on one key that never loads, so used on the key you leave it left an empty `idle` key that nothing loaded again. Compose it with `insertQueryPipe(insertCancelOnLeave(), insertPaginationPlaceholderData(…))`; `/guide/state/pagination-placeholder#drop-the-page-you-leave` has the rules, including that a node answering a page must be mounted while that page is the current one.
- **`checkCraftMachine`:** deterministic, model-based checks of a state machine. Given a `seed`, an `initial` model, a `generate` of commands that draws from a `SeededCraftRandomRuntime`, a `transition` and a synchronous `invariant`, it runs `runs` sequences of `steps` commands and checks the invariant after every one. A failure throws a `CraftMachineCheckError` whose `failure.replay` is the minimized command sequence (it must keep failing the same way, or the way `failureSignature` names); `replayCraftMachine` runs that exact case again. The stream of commands is stable for a given seed and run index.
- **`craftScene`:** `@craft-ts/component` renders a component in jsdom and drives its uniquely named controls (`data-craft-name`) with `click` and `type`, with no real timer. `stabilize` flushes Craft effects and, given `advanceTimersByTimeAsync`, advances fake timers in bounded 50 ms steps while the work named by `pending` is running; it fails with that work named when the pass limit is reached. `advanceTime` advances time explicitly. It takes the options of `renderCraftComponent`, so a service the component leaves unprovided is still a compile error.
- **Dependency-injection diagnostics:** the four errors the Craft injector throws now carry a `code` — `CRAFT_DI_MISSING_PROVIDER`, `CRAFT_DI_CIRCULAR_DEPENDENCY`, `CRAFT_DI_NO_INJECTION_CONTEXT` and `CRAFT_DI_PARENT_INJECTOR_DESTROYED` — each with a cause and a fix, exported from `@craft-ts/core` as `CRAFT_DI_DIAGNOSTIC_CODES` and `CRAFT_DI_DIAGNOSTICS`, documented in "Dependency-injection diagnostics", and printed by `craft-ts di-diagnostics [CODE]`. The page covers injection only, says so, and a test fails when a code and its entry disagree in either direction. Other `CRAFT_*` codes are still uncatalogued.
- **`asyncStateNode`:** `@craft-ts/component` answers the states of a `query`, `mutation` or `asyncProcess` — `idle`, `loading`, `reloading` and `exception` by code — once per component, wherever the indicator belongs, with the data left where it is: `asyncStateNode(users, { loading: () => Spinner(), reloading: () => Refreshing(), exception: { USERS_DOWN: () => Down() } })`. Several sources can share one handler set. The template checker demands an answer for every state a source can reach, including `idle` for a source that can be idle, and refuses a handler for a state or a code the source never produces. A source that carries replacement data, such as the `currentPageStatus` of `insertPaginationPlaceholderData`, demands no `loading` handler. A query with an `identifier` has no settled source of its own: answer the resource of one key, `select(key)`, and note that a change of key reaches `loading`, never `reloading`. Handing `asyncStateNode` or `asyncStateNode.observe` the whole query (or `undefined`, the value of `select(key)` while that key has no resource) was a compile error for the whole query but was accepted at run time and answered nothing; it now throws `CRAFT_ASYNC_STATE_SOURCE_INVALID`, naming `select(key)` and the `ifNode` guard.
- **`toChanges(reader)`:** `@craft-ts/stream` turns a `state`, a `queryParams` or a resource reader (`status`, `isLoading`, `value`, …) into a stream of its changes, without the value it holds when the subscription starts. It is the pair of `toStream(reader)`, which emits that value first. Both are cold, emit once for a batch of writes and not at all for a write of the value already held, and are released with the host when given to `on$`. `toStream` is now documented (it was exported without a page or a spec).
- **`craft-ts/no-dom-closest-in-template-handler`:** an `error` in `recommended`, it refuses `.closest(...)` inside a template event handler (a DOM event property, `onXxx` or a generator prop): the item's data was written into the DOM (`value`, `data-id`) and read back from `event.target`. A `forNode` item is a reader, so the handler reads it and calls one action: `click: function* () { yield* todos.remove((yield* todo()).id) }`; the action takes the id, not an `Event`. `no-imperative-template-action-chain` now shows that form in its message, and `/guide/routing/eslint-rules#template-item-action` has the example. The rule reads template handlers only, not a `closest` hidden in a helper function.
- **`craftEntityCache` and `insertEntityCache`:** queries share the entities they load, so an entity a list already received is displayed at once by the page of its detail. `craftEntityCache<User, User | UserSummary>('users', { id, merge })` declares the cache in a `craftService`: it lives in that service instance, so one injector is one cache and two mounts or two server requests share nothing. `insertEntityCache(UsersCache, { entities: (users) => users })` feeds it from a list and exposes `entities`; `insertEntityCache(UsersCache, { entity: ({ params }) => params })` exposes `entity` on a detail, the cached version while the query has no value of its own, then the cache. Only queries write the cache (a mutation makes a query react with `insertReactOnMutation`), the last version received wins, and a seed is never written back. `merge` is required as soon as the cache declares a union of shapes, every query is checked against that union, and the union is read only by the seed: `userRequest.value()` keeps its own type. An entity a list loses after a reaction (`update`, `patch`, `optimistic*`, or a reload a mutation asked for) leaves the cache; one it loses by an ordinary reload or a change of page stays. `entity` declares its source as replaced, like `currentPageStatus`: `asyncStateNode` demands no `loading` handler for it, and still demands the exception codes of its query, seed or not. Inside an `insertQueryPipe` the codes reach it too, but the pipe does not know the name of the query, so it declares no source. See "Sharing entities between queries" in the query guide.
- **`cause` on the `started` event of `events$`:** the attempt a reload asked for by `insertReactOnMutation` starts with `cause: 'mutation'` (type `ResourceAttemptStartCause`); every other attempt has none. An insertion can tell a reaction to a mutation from an ordinary reload.
- **`insertEntityCacheStorage`:** `craftEntityCache('users', { id, merge }, insertEntityCacheStorage(craftUnique({ storeName, key }), { keepStoredFor }))` keeps the entity cache between visits, in the storage the application provides once as the abstract `StoragePersister` (`LocalStoragePersister` or `SessionStoragePersister`). There is no `storage` option: without that provider, the service that declares the cache has an unprovided dependency and a route or component using it does not compile. The whole cache is kept as one JSON value, dated by the last change a query made, and expires after `keepStoredFor` (5 minutes by default). A restored entity is only a seed: a detail shows it while its query loads, it never gives a query a value, and it never replaces an entity a query received since. On the server nothing is kept or read and the persister is not asked for. `EntityCacheInsertion`, `EntityCacheInsertionContext` and `EntityCacheStorageRequest` are exported with it.
- **`craft-ts/prefer-route-param-codec` (error in `recommended`):** `Number(...)`, `parseInt(...)`, `parseFloat(...)`, `Number.parseInt(...)`, `Number.parseFloat(...)`, `JSON.parse(...)` and `Boolean(...)` applied to a string read of a `pathParams` or a `queryParams` are reported, and the message points at the `codec`. A `pathParams` codec that throws or returns a `craftException` reaches the route's `handleExceptions` (`PathParamDecodeError` for a throw); a `queryParams` codec falls back to `fallbackValue` and lists the exception in `exceptions`. The rule is typed (it needs type information), recognises the read by a type-only brand and not by the service's name, and has no autofix. `queryParams` refs gain the optional type-only property `__queryParamsRef`, as `pathParams` refs already had `__pathParamName`.
- **`craft-ts/prefer-query-inline-service-read` (error in `recommended`):** a `const x = yield* Service()` at the top of a `craftService` body that only the `params` or `loader` of a `query`, `mutation` or `asyncProcess` uses is reported; read it there, `(yield* Service()).…`. It is about locality: the service exposes nothing more either way, and the read costs one lookup per evaluation, with no extra construction or load. The move is offered as a suggestion, not as `--fix`.
- **`craft-ts/prefer-insert-entity-cache`:** an `error` in `recommended` and `plainFrontend`. It reports a `query` whose loader answers a list of objects with an `id` (a string or a number, read from the type: `Promise<User[]>`, a generator returning `readonly Order[]`) and that does not name `insertEntityCache`: if another query reads the same entity, share it through the entity cache. A list nobody else reads (a search, a page of a pagination) is declared so with `// eslint-disable-next-line craft-ts/prefer-insert-entity-cache -- <why>`; `no-forbidden-eslint-disable` now reports that directive without a reason. Tests, documentation snippets and `e2e` files are not looked at. There is no autofix. ESLint sees one file, so it cannot know whether a reader exists elsewhere: a check on the architecture graph would be more precise, and is not written.

### Fixed

- **A method-triggered `query.call(...)` proves its loader only after it settles:** a successful value records `succeeded`, a typed exception value or throw records `failed`, and a load aborted or replaced before settling records nothing. The loader's immediate function-wrapper event is suppressed for this call so pending success and duplicate proof steps cannot leak into tests or session traces.
- **`portableServerFunction(...).use(<Effect middleware>)` is refused instead of skipping the handler:** a middleware from `craftMiddleware(...).server(...)` compiled on a portable function, and `invoke` then returned the middleware's own value (`{ value, context }`) in place of the handler's result — the handler never ran, because an Effect middleware never calls `next`. `.use(...)` on a portable builder now takes no argument at compile time (the diagnostic names the remedy) and throws `CRAFT_PORTABLE_SERVER_FUNCTION_USE_REFUSED` at run time for untyped callers. Nothing that worked can break: no middleware ever made this chain run. Compose a portable function with `.pipe(serverLayer(...))`, or declare it with `serverFunction(...).use(...)` to keep an Effect middleware.
- **An `asyncProcess` whose `method` is a stream keeps its resource members:** with a `source$` or `toStream(…)` as `method`, the process was typed as a grouped one (`select(id)`), and `value`, `status` and `isLoading` were missing from its type.
- **`no-imperative-template-action-chain` no longer counts a deep-yieldable read as an action:** with type information, `yield* page.id()` on an item of a `forNode(deepYieldable(...))` was taken for a service method, so `yield* PageList.select(yield* page.id())` was reported as two chained actions and pushed the id into the DOM (`value` + `closest`). TypeScript spells the `__craftDeepYieldable` marker `___craftDeepYieldable` internally, and the rule compared the escaped name.
- **A service named like a route helper is no longer taken for provided:** a routed component that needs a service merely named `ContactsQueryParams` (for the route `contacts`) or `UserIdParams` passed `ValidateCascadeRoutesFile` and `META_DATA` without anything providing it, then failed at run time. The route-base helper names (`QueryParams`, `<Param>Params`, …) now count only for what the route's `.withProviders(...)` callback yields; a component needing such a service is reported until `.withProviders(...)` binds it.
- **`craftStyle({ dumpPath })` creates the folder of the dump:** the plugin wrote the style graph without creating its parent, so a build on a checkout with no `tmp/` (or `.craft/`) failed with `ENOENT` unless another task had created the folder first.

### Repository (contributors)

- **`npm run lint:file -- <path>` lints a file with the ESLint config of its project:** `npx eslint <path>` run from the repository root reads the root config alone, which the projects relax, so it reports errors `nx lint` does not (`no-unused-vars` is an error there and a warning in `libs/component`, `no-explicit-any` runs where the project turns it off).
- **CI caps the warnings that never fail a lint target:** every `lint` target tolerates warnings, so a rule set to `warn` bound nobody. `npm run lint:warnings` counts, per project, the warnings of `no-unused-vars`, `no-non-null-assertion` and the `craft-ts/*` rules, and fails above `tools/lint-warnings-baseline.json`. The ceiling only goes down: `--update` refuses to raise it.
- Fifteen `eslint-disable` directives that disabled nothing are removed.

## 0.14.0 (2026-12-16)

Upgrade all `@craft-ts/*` packages together. The full guide is "Upgrading to 0.14" in the documentation (`resources/migration`).

Read two parts before anything else: the changes of behaviour that no compiler reports, and, if your server transfers state to the browser, **Security**: in 0.13 the built-in filter on sensitive names never matched a primitive by its own name, and never recognised camelCase names such as `accessToken`.

### ⚠️ Breaking changes: behaviour that changes with no compile error

- **`queryParams` only writes its own keys:** the default is now `queryParamsHandling: 'merge'`. A write used to replace the whole query string, so two `queryParams` of one route erased each other. It now keeps every parameter it does not declare. Code that relied on the wipe to start from a clean URL says so: `queryParamsHandling: ''`, on the `queryParams` or per call (`filters.set(value, { queryParamsHandling: '' })`). The router's `navigate` is unchanged.
- **Primitives are created when `yield*` runs them:** `state`, `query`, `mutation`, `asyncProcess` and `craftMethod` used to be created by the call itself. A call that is never driven by `yield*` or `craftUse(...)` now creates nothing: no loader runs and nothing is registered.
- **Query reactions follow mutation attempts, not statuses:** `insertReactOnMutation` used to watch the status and value of the mutation. It now runs once per attempt.
  - A query created after a mutation has resolved no longer applies that past result.
  - A `set` or `update` written directly on the mutation no longer runs the reaction.
  - A streaming mutation runs `update` and `patch` for its first item only.
- **Bound `value` and `checked` are controlled:** on an element that handles `input` or `change`, the field is put back to the state's value as soon as the handler returns. A handler that ignores or refuses the edit no longer leaves the typed text on screen. A handler that writes the bound state later (debounced, or after an `await`) sees the field revert until the write lands: bind the field to a state written at once, and debounce what reads it.
- **One DOM handler, one publication:** the writes of a handler are batched, and the DOM is updated once it returns, not between two writes. Inside any batch, a value written back to what it was is no longer published.
- **`insertFormSubmit` ignores a second `submit()`** while the previous one is in flight. It used to start a new mutation that replaced it; `concurrency: 'switch'` keeps that behaviour.
- **Nested routes load in parallel:** a child's `canActivate` and `holdUntil` start as soon as the guards of its parent have passed, without waiting for the data of the parent. A route whose guard or data needs what only exists once the parent is displayed sets `resolveAfterParent: true`.
- **List rows are no longer restored from the server:** the `#n` of a primitive address counts creations, so it cannot say which row an instance is, and a list rendered with other items in the browser showed one row the data of another. A transferred value is now taken only when the server had one instance of the declaration, the browser creates one, and neither is in a `forNode` row. Otherwise a `state` starts from its initializer, a query loads again and `CRAFT_TRANSFER_PRIMING_UNMATCHED` is logged, even when both sides render the same list. The server no longer writes row values into the HTML: the snapshot gains an optional `untransferred` list of addresses. A 0.13 browser bundle rejects that field, so deploy server and browser together. To keep the transfer, hold the data in one primitive above the repeated part.
  - The rule counts instances and does not compare their inputs: outside `forNode`, two `ifNode` branches rendering one component with different inputs still give one instance on each side. Do not transfer such a primitive.
- **The transfer allowlist can now send what it did not:** `transfer.allow` entries are matched without their `#n` ordinals. An entry that had silently stopped matching in 0.13 matches again, so check that every listed primitive may be written into the HTML.
- **Fewer primitives are transferred:** one whose own name, or one of whose object keys, is treated as sensitive (`token`, `accessToken`, `password`, `session`, …, see **Security**) now stays on the server as a whole, and `CRAFT_TRANSFER_SENSITIVE_WITHHELD` reports it. It starts from its initializer or loads again. 0.13 removed a key such as `token` and sent the rest of the object.
- **Session recordings, guided resume and `page` withhold more:** values whose name says secret, including names that 0.13 let through (`credentials`, `jwt`, `pwd`, `signingKey`, a bare `session`), are now withheld. A primitive, a source and the arguments of a method are judged on their own name, not only object keys, and a JSON Web Token is masked whatever its name. So what 0.13 recorded may now read `[REDACTED]` or `craft-ref:…`, and `page` refuses to fill more fields. A replay, resume or recipe that relied on such a value can now fail until the live app or a person supplies it, and a scenario comparing HTTP bodies exactly may no longer match.

### ⚠️ Breaking changes

- **Components:** `withComponentProviders` is removed and `withProviders` now takes a callback, like `craftRoute(...).withProviders(helpers => [...])`: `withProviders(() => [provideCart()])` or `withProviders(({ profileId }) => [provideProfileContext({ profileId })])`. The list form `withProviders([...])` no longer exists.
  - Wherever it sits in `.pipe(...)`, `withProviders` builds one stable scope per rendered instance: the list and its order are fixed, and the services stay alive when an input, the template or a host prop changes. Several `withProviders` in a pipe keep their declaration order. A provider that reads a signal in its factory no longer makes the scope reactive: pass a reader (`Input<T>`) in the service's `$provided`, or choose providers with `withDynamicProviders`.
  - Migrate: run `craft-migrate-components --write`, which rewrites `withComponentProviders(` to `withProviders(` and `withProviders([` to `withProviders(() => [`. A list held in a variable becomes `withProviders(() => list)`; route `.withProviders(` calls are unchanged.
  - An abstract service implemented with an exception raises it as soon as the scope is built, whether the provider list was static or built from inputs; the template no longer has to read the service for the handlers to run.
  - ESLint: `craft-ts/require-fixed-component-provider-list` now targets `withProviders`.
- **Providers via pipe:** one way to attach providers, `.pipe(withProviders(() => [...]))`, exported by `@craft-ts/core` and shared by components, primitives and applications. `@craft-ts/component` no longer exports `withProviders`: import it from `@craft-ts/core`. No codemod moves an existing `withProviders` import (`craft-migrate-components` only rewrites `withComponentProviders`). There is no function form either: `withProviders(cb)(Component)` becomes `Component.pipe(withProviders(cb))`, and the type parameters are now `<Providers, Input>`. A service counts as provided only through a fixed list (a literal, a tuple or an `as const` constant): a conditional, widened or filtered list proves nothing. The callback is read once.
  - Primitives: `state`, `query`, `mutation`, `asyncProcess` and `craftMethod` lose the `providers: [...]` config key. They are now created lazily, when `yield*` runs them, so the pipe can add providers before creation: `query('users', { ... }).pipe(withProviders(() => [provideUserApi()]))` and `craftMethod('x', fn).pipe(withProviders(() => [...]))`. The services those piped providers satisfy are removed from the host service's dependencies (DI proof at the `yield*`). `providePrimitiveResourceRuntimeObserver(...)` and `provideFnWrapper(...)` go through the same pipe.
  - App: `craftAppConfig({ providers: [...] })` becomes `craftAppConfig().pipe(withProviders(() => [...]))`, or `craftAppConfig({ appStart: { Log } }).pipe(...)`. It can be piped several times from a shared base.
  - Routes: the `providers: [...]` key, the raw `providersFn` key and the second argument of `loadCraftComponent(loader, [providers])` are removed. `loadCraftComponent(loader)` is unary; `craftRoute(path, def, handlers?).withProviders(helpers => [...])` is the only way left.
  - Services: the `providers: [...]` key of `craftService` is removed. A service takes its own providers through `.pipe(withProviders(() => [...]))` on what `craftService(...)` returns: `craftService({ name: 'Checkout', providedIn: 'toProvide' }, function* () { yield* CartApi(); }).pipe(withProviders(() => [provideCartApi()]))`. The services those providers satisfy are removed from the service's dependencies (a fixed list only: a conditional or widened list proves nothing), and the dependencies of the providers themselves are added. It can be piped several times, the lists adding up in order, and is absent from `providedIn: 'abstract'`. A `global` service still cannot yield a `toProvide` one, piped or not. The dependency graph draws a `provides` edge from the service to each piped provider.
  - Unchanged: `provideX({ ... })` for `$provided`.
  - ESLint: the `craft-ts/prefer-inline-route-providers` rule is removed.
  - Migrate: run `craft-migrate-providers [files] --write` (options `--root`, `--check`, `--fail-on-manual`, `--core-module`). Uncertain cases (a spread in `craftAppConfig`, a route with providers in several places, `withProviders` imported from another module, `loadCraftComponent` outside a route list) are reported as manual diagnostics. The `providers` key of `craftService` is not covered by the codemod: move it by hand.
- **Route `resolve` is replaced by `holdUntil`:** a route no longer awaits a value, it names the query it waits for, and the component reads that query. The target mounts once the query has settled, its exceptions feed `handleExceptions` (the compiler checks that each has a handler), and pending phases, `stay`, redirects and preloading work as before.

  ```ts
  // Before
  craftRoute('users', {
    ...loadCraftComponent(() => import('./users')),
    resolve: craftResolve(function* () {
      return yield* loadUsers();
    }),
  });
  // component: injectUsersResolvedData()

  // After
  craftRoute('users', {
    ...loadCraftComponent(() => import('./users')),
    holdUntil: function* () {
      return (yield* UsersService()).users;
    },
  });
  // component: yield* users.settledValue()
  ```

  Removed with it: the `resolve` route field, the generated `injectXxxResolvedData()` helpers, `craftResolve`, `CraftResolveFn` and `CraftResolveResultFn`. A rule such as "an empty report is an error" moves into the loader of the query, and a route can no longer swap an exception for a fallback value. A `noop()` handler mounts the target while the held query is still in exception.

- **Inline route children are refused:** `children: [craftRoute(...)]` compiled, but the guards, providers and other metadata of the child never ran. Declare the child in its own collection and write `children: childRoutes.toRoutes()`. It is a type error, and compiling such routes throws.
- **One cache insertion:** `insertStoragePersister` is merged into the new `insertQueryCache`, in memory with `insertQueryCache(options?)`, persisted with `insertQueryCache(craftUnique({ storeName, key }), options?)`. `cacheTime` becomes `keepStoredFor` (default 300000 ms). `StoragePersisterIdentity` and `StoragePersisterOptions` are removed. The storage format is unchanged: keep the same `storeName` and `key` and stored values are read back.

  ```ts
  // Before
  insertStoragePersister(craftUnique({ storeName: 'app', key: 'users' }), {
    staleTime: 30_000,
    cacheTime: 600_000,
  });
  // After
  insertQueryCache(craftUnique({ storeName: 'app', key: 'users' }), {
    staleTime: 30_000,
    keepStoredFor: 600_000,
  });
  ```

  Carrying `staleTime` over changes what it does: it used to judge the restored value only. It now also judges the value in memory, and the reload policies (`insertReloadOnFocus`, …) declared after the cache skip reloading while the data is fresh. A cache with a `staleTime` declared after a reload policy is a type error.

- **Transfer redactors are keyed by address:** `transfer.redact` is no longer one `(address, value)` function, whose comparison with an address stopped matching as soon as an ordinal moved, but a map: `redact: { 'component:App / state:user': (value) => ({ ...(value as User), email: undefined }) }`. A redactor applies to every instance with that host chain and name. The function form fails the render with `CRAFT_SECURITY_POLICY_INVALID`; there is no codemod.
- **Resource origins live in the security policy:** `safeResourceUrl` and `safeUrlList(…, true)` no longer take `allowedOrigins`. List the origins in `provideCraftSecurityPolicy({ dom: { allowedResourceOrigins } })`, which the renderer already enforced. A list that was narrower than the policy no longer restricts anything.
- **`query` refuses `equalParams` without `identifier`:** it was silently ignored. It is now a type error and throws at creation. Use `equal`.
- **DOM events:** `currentTarget` is typed from the element that carries the handler (`value`, `checked`, `selectedOptions` without a cast), and `event.target` is no longer narrowed to that element, since any descendant can dispatch. Remove `(event: Event)` annotations, which widen `currentTarget` again.
- **Initialization exceptions:** what only runs on a call (a `mutation`, a `query` or `asyncProcess` driven by `method`, an `asyncProcess` driven by a source) no longer declares its loader exceptions as initialization exceptions, so routes and components stop asking for handlers that could not run.
- **Dependency proofs are stricter:** a provided value left open no longer discharges a requirement, a provider whose name widened to `string` proves nothing, and the requirements of a query's generator `params` or `loader` now reach its owner. An application that compiled can now report a missing provider it did miss.
- **Validators and machines:** `cValidate` must return `CraftException` values or `undefined`; any other value used to be ignored and now throws. In `craftStateMachine`, a step without a context factory no longer exposes `context: unknown`.
- **Reaction types:** `mutationParams` is no longer wrapped in `NonNullable`, and a literal returned by a state reaction no longer narrows the state it targets.
- **Dead abort checks in `query` loaders are errors:** `recommended`, and with it `effect` and `plainFrontend`, enables `craft-ts/no-dead-abort-check-in-query-loader` as `error`. In generator loaders of `query` and in `queryEffect` loaders, it reports `abortSignal.aborted`, `reason` and `throwIfAborted()`, which never see an abort there, and a `finally` around a `yield`, which is skipped once the attempt is aborted. Release from `abortSignal.addEventListener('abort', …)`, with `request.then(release, release)`, or with `Effect.ensuring`.
- **Reading a primitive in the component factory that declares it is an error:** `recommended`, and with it `effect` and `plainFrontend`, enables `craft-ts/no-component-primitive-read` as `error`. A factory that reads a `state`, `query`, `mutation`, `asyncProcess`, `queryParams`, `craftStateMachine`, `streamSignal` or Effect adapter it declares (`yield* users.status()`, `settled(users)`, `craftUse(users.status())`) runs again on each change and declares a new one, without end for a query. Pass the reader to a binding (`p(users.status)`), read it inside a binding, or declare the primitive in the component's `craftService`. There is no autofix. No file of this repository is refused.
- **ESLint:** `recommended` reports more errors, see **Lint and architecture verdicts**.

### Security

- **SSR transfer: a primitive named `token` or `password` was written into the HTML in clear.** The built-in filter on sensitive names tested the primitive's address (`component:App#0 / state:token#1`), where the name is followed by `#`, which the filter did not accept as the end of a word. It therefore never matched a primitive by its own name. It now tests the name. Concerned: applications whose `transfer.mode` is `'allowlist'` (with such a primitive listed) or `'legacy'`, and direct calls of `captureCraftTransferSnapshot` without a policy. The default, `'deny'`, transfers nothing.
- **SSR transfer: camelCase names were never recognised.** `accessToken`, `refreshToken`, `authToken`, `passwordHash`, `clientSecret`, `userPassword`, `jwt` and `credentials` were sent, as primitive names and as object keys. The filter now also reads the words of a name and judges the last one, so `tokenExpiresAt` or `passwordPolicy` still travel, as do `sessionId`, `userSession`, `tokens`, `designTokens`, `nextPageToken` and `cookies`. A recognised key, at any depth, keeps the whole primitive on the server, so the browser never receives an object with a field missing. `CRAFT_TRANSFER_SENSITIVE_WITHHELD` names the primitive and the key, in `'legacy'` mode too. If the field is not a secret, rename it: there is no exception by name, and `transfer.redact` does not bring a withheld primitive back.
- **It remains a safety net on names, not a protection.** It does not look for secrets inside values: a secret held under `value`, `data`, `userPass`, `accesstoken`, `otp` or inside a text is sent. What protects a secret is `transfer.mode: 'deny'` (the default), an explicit allowlist and `transfer.redact`.
- **What to do:**
  - Do not rely on the filter. Use `mode: 'allowlist'`, list only what may be public, and give every listed primitive that can hold a secret a `transfer.redact` entry that removes it (returning `undefined` sends nothing for that primitive).
  - Look at the HTML your server renders, in the snapshot script, for the values of your listed primitives (of every primitive in `'legacy'` mode), including the fields inside them.
  - If a secret was rendered by 0.13 or earlier, rotate it and purge the caches that may hold those pages.

### Added

- **Query cache and reload policies:** `insertQueryCache` with `staleTime`, `gcTime` (with `identifier`), and, persisted, `keepStoredFor` and `validate`. New `insertReloadOnVisible`, `insertReloadOnReconnect`, `insertReloadOn(source$)` and `insertReloadInterval(ms)`. `insertReloadOnFocus` now works on queries with an `identifier`, and listens through `BrowserWindow.eventTarget()`: a test that faked `BrowserWindow.onFocus` must fake that instead. `insertQueryPrefetch` prefetches query entries.
- **`insertCumulativePages`:** declarative "load more" on a query with an `identifier`: `pages()`, `items()`, `hasFurtherPages()`, `isExtending()` and `extend`. It cannot be composed with a finite `gcTime`. `parseLinkHeader` reads `Link` pagination headers.
- **`insertDeferWhenOffline`:** a mutation asked for while offline is kept and sent when the connection returns, with `deferredCount()`, `deferred()` and `isDeferring()`. In memory only.
- **`events$`** on `query`, `mutation` and `asyncProcess`: every `started` attempt is followed by exactly one `resolved`, `failed` or `cancelled` (with its `reason`), and each event carries the typed `params` of its attempt. In `insertReactOnMutation`, `update` and `patch` receive `mutationValue`, and `reload.onMutationException` receives `mutationError`.
- **Router:** `holdUntil`; `router.block({ when })` with Back and `beforeunload`; `router.preload` and link `preload: 'intent' | 'render'`; `withScrollRestoration()`; the `retainSearchParams` and `stripSearchParams` route fields; `attemptedUrl` in route exception handlers.
- **Contracts:** `ContractOf`, `SuccessOf`, `ExceptionsOf`, `ExceptionCodesOf`, `RequirementsOf` and `PendingSourcesOf` read the contract of a program, service, reactive value, resource, stream, component or route (`CraftRouteOf`).
- **`sourceGroup$`:** one source with a named emitter per emission site.
- **HTTP:** response decoders receive the `headers` and `status` of the response.
- **Schema-driven visual cases:** `@craft-ts/style-testing/schema-cases` derives data cases, layout thresholds and seeded samples from an Effect Schema (`effect` is an optional peer). The architecture rule `state-axis-schema-bound` reports the `data-*` axes no schema feeds; it is off by default.
- **Behaviour proofs:** `routeRenders` declares a route whose intended behaviour is to render a component for an exception, so that it can be proven without ever activating.

### Fixed

- **A primitive declared in a component factory no longer subscribes the component:** creating it read reactive values under the render of the factory, which then ran again and declared it again. A `query` or an `asyncProcess` reloaded without end, a `state` lost its value on every update, a `mutation` lost its outcome and a `streamSignal` opened a new stream. Services were not affected. Reading the primitive in that factory still runs it again, see **Breaking changes**.
- `insertSelect` threw a `ReferenceError` outside a browser (SSR, terminal, text and test hosts), and recorded `.state` instead of `<name>.state` in traces.
- An exception raised by a `craftGen` program in `params` or `method` threw instead of reaching the resource.
- Generator loaders: with `methodSchema` or `paramsSchema`, with an `identifier`, or returning a `craftException` themselves, they lost their value type, exceptions or requirements, or did not compile.
- Form members exposed with `craftExpose` were typed `never` through the service shortcut, and a settled member read through a shortcut lost its exception codes.
- Route providers holding a Craft service resolved to `any`, which hid missing providers and could end in TS2589.
- `state` with a configuration typed `any` was typed as an error; `AsEffect` projected every program's errors as `never`.
- A `renderComponent(...)` answer from a route exception handler could loop forever.
- A child route could read the guard data of its parent before it was published.
- Controlled inputs no longer lose IME composition, and a `select` keeps its value when its options arrive later.
- A throwing watcher no longer aborts the others.
- `stackedSource` no longer writes `console.log` on every `set`.
- ESLint autofixes of `global-exception-registry-match` and `prefer-relative-heading` produce code that compiles; `require-interactive-local-name` only checks helpers imported from `@craft-ts/component`; `e2e-session-contract` no longer reads `regex.test()` as a test; `prefer-insert-deep-yieldable` leaves `craftComputed` alone.

### Type checking

- **Global exception registry:** `CraftGlobalHandledException` and `injectCraftGlobalError` take the registry as a type parameter, defaulting to `CraftGlobalExceptionRegistry`. Declaring them no longer reads the registry entries, each of which names `typeof <routes>`: checking the library file used to infer the application's whole `craftRoutes(...)` call. Code that consumes the union is unchanged.
- **Route lists:** the routing guide recommends exporting the compiled list with an explicit type (`export const appRouteList: readonly CraftCompiledRoute[] = appRoutes.toRoutes()`) and mounting it in the app config, so the config does not infer the route collection a second time. The demo does it.
- On the demo, the two changes take the type check from 27.8 to 17.8 million instantiations (TypeScript 7.0.2), and the slowest file from 9.2 to 4.0 s.
- **Silent compiler limits:** `npm run type-limits` type-checks the demo with a trace and fails when the check hits the instantiation or union cross-product limit, which TypeScript skips without a diagnostic, or when deep comparisons that give up (`recursiveTypeRelatedTo`) exceed a ceiling. The demo is at 0, 0 and 599 (the ceiling is 690; it was 703 before this release).
- **Services with many dependencies:** the dependency map of a service is built by one mapped type over the union of what it yields, instead of a fold over `UnionToTuple` of that union. The fold was quadratic and nested one deferred merge per yielded service: a component using a service that yields about twenty-five services to provide failed with TS2589 and its DI proof read "contract could not be computed". The budget gains a scenario with forty. The nested tree used by the test helpers (`setupCraftServiceTest`) is unchanged.
- **Component tests check their providers:** `renderCraftComponent(Component, { providers })` refuses at compile time a test that leaves a service of the component unprovided, and names it (`'services to provide': 'Audit'`). The services the component provides itself through `withProviders` are taken into account; only a fixed list proves a service. A component typed by hand or cast to `never` is not checked. `CraftComponentMissingProviders<Component, Providers>` gives the same list. `ProvidedServiceNames` is exported from `@craft-ts/core` and stops unfolding the recursive `CraftServiceProvider` type, which hit TS2589 on a provider typed as `CraftServiceProvider`.
- **One DI proof per route file:** `ValidateCascadeRoutesFile` matches a `craftComponent` input (a yieldable reader) with the path params and data of its route by the value it reads. It used to compare the generator itself, so every such input was reported as unprovided and the proof could not be used on Craft components. It also visits the routes with a mapped type instead of a recursion that hit TS2589 around 200 routes; `npm run type-budget` now checks a file of 200 routes. The demo proves `app.routes.ts` and `effect-ui.routes.ts` with one alias each instead of 57 hand-written `CanRun<RouteCheckedDI<…>>`, which also listed route providers by hand.

### Lint and architecture verdicts

A project that upgrades can fail a check that passed.

- **New errors in the ESLint `recommended` preset:** `no-attempt-params-replay`, `no-component-primitive-read`, `no-dead-abort-check-in-query-loader`, `no-external-state-mutator`, `no-multiple-source-emissions`, `no-positional-form-binding-in-keyed-row`, `no-yield-star-nullish-fallback`, `prefer-boundary-shortcut` (autofix), `require-craft-fields-in-submitted-forms` and `server-function-client-match`. `prefer-insert-state-react-on-mutation` and `require-child-route-mount-check` (autofix) become errors.
- **Wider rules:** `require-primitive-context` refuses a primitive other than `state` declared inside an insertion (declare it in the service, and cache by key with `identifier` and `insertQueryCache`); `no-mirrored-resource-value` also reports a state that copies a mutation or query value through a reaction.
- **New warnings:** `require-listener-cleanup`, `no-mutation-bound-to-state` and `no-event-started-timer`. A `plainFrontend` preset adds `no-effect-import-in-frontend`.

### Repository (contributors)

- ESLint forbids bare browser globals (`no-restricted-globals`) in the libraries.
- CI runs `npm run eslint:globs`, which fails on an ESLint glob that matches nothing under `nx lint`, and on a source file no lint target reads. Lint targets cover their whole project, and a change of lint rules invalidates their cache.
- The tests of `libs/core` run in the `node` environment: a spec that needs a DOM declares `// @vitest-environment jsdom`.

## 0.13.0 (2026-12-09)

### ⚠️ Breaking changes

Upgrade all `@craft-ts/*` packages together. The full guide is "Upgrading to 0.13" in the documentation (`resources/migration`).

- **Insertions** are generators that yield what they expose; returning an object throws. Run `craft-migrate-insertions --write`.
- **Components:** `craftComponent(name, template)` takes no configuration. Use `.pipe(withProviders(() => [...]))`; `craft-migrate-components` handles the simple cases.
- **`seals` / `seal()`** → `assertContextSatisfied(node)`. Only an ancestor now satisfies `requires(...)`.
- **`projection<Contract>()`** is removed → `RequiredContent` / `KeyedComponentNode`.
- **AI tooling** moved to `@craft-ts/ai` (`craftAiLauncherPosition` from `@craft-ts/ai/style`); the other AI exports are removed.
- **`attest review`** now needs `@craft-ts/ai` installed (optional peer of `@craft-ts/style-testing`).
- **Core entry points:** test helpers → `@craft-ts/core/testing`; dev tools → `@craft-ts/core/devtools` (was `/dev-tools`); `ɵ` hooks → `@craft-ts/core/internal`.
- **Server functions and adapters** → `@craft-ts/core/server`; `effect` is an optional peer.
- **Renames:** `provideAppInitializer` / `APP_INITIALIZER` → `provideAppStart`; `EnvironmentProviders` → `CraftProviders`; `ɵInjector` / `ɵEnvironmentInjector` → `CraftInjector`; `ɵrunInInjectionContext` → `runInCraftContext`; `ɵisCraftDevMode` → `isCraftDevMode`.
- **Removed:** `collectActivatedRouteProps` (use `collectMatchProps`); `source$().preserveLastValue()` (use `{ replay: 1 }`); route `componentDeps`; `CRAFT_REPLAY_HOVER_ATTRIBUTE` (use `CRAFT_REPLAY_STATE_ATTRIBUTES.hover`); `setupTestingService`; the style helpers `scrollAxisLock` and `windowDrag`.
- **`source$` / `on$`:** `value()` updates before subscribers run; a throwing subscriber no longer blocks the others; later emits after the owner is destroyed are ignored; stream failures go to Craft's error handler.
- **Style:** no `@craft-ts/core` peer; `CRAFT_CHANNELS` / `CRAFT_REQUIREMENT` are string keys.
- **Visual attestation:** pages must declare `scenarios`; the `review-attest` `template` flag is removed.
- **SSR:** call `registerCraftSyncTemplateFlush` in an injection context or pass an injector; boundary ids restart at 0 per application.
- **Dev tools:** no Angular peers or `ts-node`; `typescript >=6` is a peer. Libraries are now compiled with TypeScript 7.
- **Registry MCP:** the 16 `registry.<kind>.<op>` tools → `registry.resource`; `CRAFT_REGISTRY_LEGACY_TOOLS=1` restores the old names.

### 🚀 Features

- ⚠️ **ai:** move the AI tooling out of core and component into @craft-ts/ai ([9178743f](https://github.com/craft-ts/craft-ts/commit/9178743f))
- **component:** add withDynamicProviders and its stable-provider lint warning ([4e75c315](https://github.com/craft-ts/craft-ts/commit/4e75c315))
- ⚠️ **core:** insertions expose what they yield ([92d029fc](https://github.com/craft-ts/craft-ts/commit/92d029fc))
- ⚠️ **core:** make source$ a hot CraftStream shared with @craft-ts/stream ([ef9b342b](https://github.com/craft-ts/craft-ts/commit/ef9b342b))
- **demo-ecommerce:** add an end-to-end agent debugging demo ([73303660](https://github.com/craft-ts/craft-ts/commit/73303660))
- **devtools:** add a browser DevTools extension for CraftTS apps ([70cf3c0e](https://github.com/craft-ts/craft-ts/commit/70cf3c0e))
- **guided-resume:** implement live-testing recommendations ([f9425361](https://github.com/craft-ts/craft-ts/commit/f9425361))
- **log-mcp:** code mode for guided resume (session.execute, recipe.compose) ([9c8aacac](https://github.com/craft-ts/craft-ts/commit/9c8aacac))
- ⚠️ **style:** make @craft-ts/style and style attestation usable without the CraftTS renderer ([93b74807](https://github.com/craft-ts/craft-ts/commit/93b74807))
- **ui:** publish @craft-ts/ui ([2dec88ae](https://github.com/craft-ts/craft-ts/commit/2dec88ae))

### 🩹 Fixes

- ⚠️ release what we publish, keep effect out of @craft-ts/core ([98aab7d9](https://github.com/craft-ts/craft-ts/commit/98aab7d9))
- clear the failing CI and behaviour checks on main ([f09acd1c](https://github.com/craft-ts/craft-ts/commit/f09acd1c))
- align the docs, template converter and same-file rule with craftComponent(name, template) ([c9a3c8f5](https://github.com/craft-ts/craft-ts/commit/c9a3c8f5))
- build referenced declarations before the ui, docs-ui and dashboard typechecks ([82240133](https://github.com/craft-ts/craft-ts/commit/82240133))
- make the published packages, exported demos and starters installable ([a03f2659](https://github.com/craft-ts/craft-ts/commit/a03f2659))
- **component:** verify DOM selectors on projected content ([20aaac75](https://github.com/craft-ts/craft-ts/commit/20aaac75))
- **component:** let a layout's providers answer the content put in its slot ([d20a6051](https://github.com/craft-ts/craft-ts/commit/d20a6051))
- **component:** block backslash protocol-relative URLs, keep comments closed and hydrate missing nodes in place ([75730ddc](https://github.com/craft-ts/craft-ts/commit/75730ddc))
- **component:** stop a template binding whose first evaluation throws ([19a85b7e](https://github.com/craft-ts/craft-ts/commit/19a85b7e))
- **component:** stop the component render effect after an initial render failure ([0225a8c5](https://github.com/craft-ts/craft-ts/commit/0225a8c5))
- **core:** build a yielded service outside its consumer's tracking ([2c06bc59](https://github.com/craft-ts/craft-ts/commit/2c06bc59))
- ⚠️ **core:** keep SSR runtime registries on each application's root injector ([e02bc84b](https://github.com/craft-ts/craft-ts/commit/e02bc84b))
- ⚠️ **core:** let libraries built on Craft emit their declarations ([0b8f989f](https://github.com/craft-ts/craft-ts/commit/0b8f989f))
- **core:** re-export the component brand keys as types ([d1c7ae15](https://github.com/craft-ts/craft-ts/commit/d1c7ae15))
- **core:** write CraftFieldDirective state classes through the renderer ([074a08ed](https://github.com/craft-ts/craft-ts/commit/074a08ed))
- **core:** write CraftFieldDirective control state through the renderer ([76329375](https://github.com/craft-ts/craft-ts/commit/76329375))
- **core:** keep a source$ in its service's type once its payload is typed ([38ebeb8f](https://github.com/craft-ts/craft-ts/commit/38ebeb8f))
- **dev-tools:** create the starter i18n runtime per application ([4604e3e0](https://github.com/craft-ts/craft-ts/commit/4604e3e0))
- **dev-tools:** let a fresh starter pass its own lint and architecture checks ([091ca90e](https://github.com/craft-ts/craft-ts/commit/091ca90e))
- **guided-resume:** make live recipe authoring work on apps without a registry bridge ([d0ce08cd](https://github.com/craft-ts/craft-ts/commit/d0ce08cd))
- **guided-resume:** address the review of the live-recipe PR ([6345c2d3](https://github.com/craft-ts/craft-ts/commit/6345c2d3))
- **render:** discharge context obligations only at ancestors ([43deb9b9](https://github.com/craft-ts/craft-ts/commit/43deb9b9))

### 🔥 Performance

- **component:** release detached subtrees without removing their nodes one by one ([ac11449f](https://github.com/craft-ts/craft-ts/commit/ac11449f))

### ⚠️ Breaking Changes

- **core:** let libraries built on Craft emit their declarations ([0b8f989f](https://github.com/craft-ts/craft-ts/commit/0b8f989f))
- **core:** make source$ a hot CraftStream shared with @craft-ts/stream ([ef9b342b](https://github.com/craft-ts/craft-ts/commit/ef9b342b))
  source$ emit updates value() before notifying; a throwing
  subscriber no longer prevents later ones (error rethrown afterwards); source$
  completes its subscribers when its owner is destroyed and ignores later emits;
  on$ callbacks on sources run in the host craft context and returned
  generators are driven; on$ reports stream failures to CraftErrorHandler instead
  of throwing into the producer; the CraftStream carrier moved to
  @craft-ts/core/internal (still re-exported by @craft-ts/stream); the pipe
  generator now writes libs/core/src/lib/stream-kernel/craft-stream-pipe.generated.ts.
- **ai:** move the AI tooling out of core and component into @craft-ts/ai ([9178743f](https://github.com/craft-ts/craft-ts/commit/9178743f))
  @craft-ts/core and @craft-ts/component no longer export any
  AI symbol. Import provideSendContextToAi, provideCraftDebugSessionCapture,
  provideCraftDebugReplayBridge, provideCraftGuidedResume(Chat) and the other
  remaining names from @craft-ts/ai, and craftAiLauncherPosition from
  @craft-ts/ai/style. The other AI exports are removed.
- **core:** keep SSR runtime registries on each application's root injector ([e02bc84b](https://github.com/craft-ts/craft-ts/commit/e02bc84b))
  registerCraftSyncTemplateFlush registers into the application
  of the given injector (default: the current injection context) and must be
  called inside one; boundary ids now restart at 0 for every application.
  The SSR guide lists what stays process-wide on purpose: definitions and
  registries filled at import time, weak or capped caches, retried dynamic
  imports, and browser-only debug tooling.
- **style:** make @craft-ts/style and style attestation usable without the CraftTS renderer ([93b74807](https://github.com/craft-ts/craft-ts/commit/93b74807))
  CRAFT_CHANNELS and CRAFT_REQUIREMENT are now string-literal
  keys instead of unique symbols, and @craft-ts/style no longer has a peer
  dependency on @craft-ts/core.
- release what we publish, keep effect out of @craft-ts/core ([98aab7d9](https://github.com/craft-ts/craft-ts/commit/98aab7d9))
  server-function APIs are imported from @craft-ts/core/server.
- **core:** insertions expose what they yield ([92d029fc](https://github.com/craft-ts/craft-ts/commit/92d029fc))
  an insertion must be a generator function that yields what
  it exposes. An insertion returning an object (arrow or `return { … }`) now
  throws at creation and is a type error. Run `craft-migrate-insertions --write`
  to migrate; see guide/migration/insertions-yield.

### ❤️ Thank You

- Claude Opus 5.5
- Romain

## 0.12.0 (2026-11-30)

### 🚀 Features

- combine declarative Craft examples and migration guidance ([3760730cb](https://github.com/craft-ts/craft-ts/commit/3760730cb))
- **component:** swappable render hosts, a text host and a terminal app ([21f0490f0](https://github.com/craft-ts/craft-ts/commit/21f0490f0))
- **demo:** add an Effect UI section rewritten the Craft way ([b49083536](https://github.com/craft-ts/craft-ts/commit/b49083536))
- **demo:** add effect-ui-direct, the Effect UI examples written declaratively ([ab3f2e874](https://github.com/craft-ts/craft-ts/commit/ab3f2e874))
- **dev-tools:** add the declarative ESLint preset ([71aa477ec](https://github.com/craft-ts/craft-ts/commit/71aa477ec))

### 🩹 Fixes

- clear the 0.12.0 release gates ([3dba10963](https://github.com/craft-ts/craft-ts/commit/3dba10963))
- **component:** address the review of the render hosts ([4f9ee7462](https://github.com/craft-ts/craft-ts/commit/4f9ee7462))
- **core:** give asyncProcess insertions cancelLoading and reload ([c259d029e](https://github.com/craft-ts/craft-ts/commit/c259d029e))
- **core:** execute on$ stream callbacks in their declaring injector ([85689777b](https://github.com/craft-ts/craft-ts/commit/85689777b))
- **deps:** sync package-lock.json with the 0.11.5 manifests ([bb61e43e8](https://github.com/craft-ts/craft-ts/commit/bb61e43e8))
- **release:** run the affected test suites one at a time ([3aa4fe283](https://github.com/craft-ts/craft-ts/commit/3aa4fe283))
- **tools:** give the demo contrast analysis an 8 GB heap ([577057872](https://github.com/craft-ts/craft-ts/commit/577057872))

### ❤️ Thank You

- Claude Opus 5.5
- Claude Sonnet 5.5
- Romain

## 0.11.5 (2026-11-26)

### 🚀 Features

- **component:** add sealComponent to keep a component's contracts without its template tree ([ae6cf6978](https://github.com/craft-ts/craft-ts/commit/ae6cf6978))
- **component,dev-tools:** load a deferred component by naming its module export with pick ([1a4379343](https://github.com/craft-ts/craft-ts/commit/1a4379343))
- **dev-tools:** report components typed by hand with CraftComponent<…> ([46b899d45](https://github.com/craft-ts/craft-ts/commit/46b899d45))

### 🩹 Fixes

- **component,core:** close the template-test escape hatch and name degraded contracts ([bf7a37d01](https://github.com/craft-ts/craft-ts/commit/bf7a37d01))
- **core:** keep query types when a pipe contains a mutation reaction ([48f2eb1bb](https://github.com/craft-ts/craft-ts/commit/48f2eb1bb))
- **core:** skip routes with no component in ValidateCascadeRoutesFile ([3e3d9272b](https://github.com/craft-ts/craft-ts/commit/3e3d9272b))
- **core,component:** fail DI proofs closed when a component contract is lost ([848a6723d](https://github.com/craft-ts/craft-ts/commit/848a6723d))
- **dashboard:** find replay elements without the CSS global ([3d44dab92](https://github.com/craft-ts/craft-ts/commit/3d44dab92))
- **demo:** seal ControlRoom instead of typing it by hand ([01042332a](https://github.com/craft-ts/craft-ts/commit/01042332a))

### ❤️ Thank You

- Romain

## 0.11.4 (2026-11-25)

### 🚀 Features

- **core:** add identifier query insertions ([2b6f511b2](https://github.com/craft-ts/craft-ts/commit/2b6f511b2))
- **core,dev-tools:** add craftLiteral and let require-i18n-text accept marked technical values ([#49](https://github.com/craft-ts/craft-ts/issues/49))
- **dev-tools:** reject component inputs named like host DOM properties or events ([#39](https://github.com/craft-ts/craft-ts/issues/39))

### 🩹 Fixes

- **component:** reject node directives piped onto non-element nodes ([#38](https://github.com/craft-ts/craft-ts/issues/38))
- **core:** fall back to getRandomValues when crypto.randomUUID is missing ([#42](https://github.com/craft-ts/craft-ts/issues/42))
- **core:** resolve the log server URL lazily so provideCraftDevTools no longer breaks bootstrapCraft ([#41](https://github.com/craft-ts/craft-ts/issues/41))
- **core:** seal component dependency contracts at component boundaries ([#40](https://github.com/craft-ts/craft-ts/issues/40))
- **dev-tools:** declare aria-query as a dependency of the ESLint rules ([#37](https://github.com/craft-ts/craft-ts/issues/37))
- **dev-tools:** resolve graph reads by TypeScript symbol, not by name ([#43](https://github.com/craft-ts/craft-ts/issues/43))
- **dev-tools:** accept NodeNext style imports that resolve to typed style modules ([#47](https://github.com/craft-ts/craft-ts/issues/47))
- **dev-tools:** only check event bindings in require-craft-method-for-yieldable-callback ([#50](https://github.com/craft-ts/craft-ts/issues/50))
- **dev-tools:** ignore \_-prefixed arguments in the generated no-unused-vars rule ([#45](https://github.com/craft-ts/craft-ts/issues/45))
- **dev-tools:** only suggest moving a dependency into a craftComputed that accepts it ([#44](https://github.com/craft-ts/craft-ts/issues/44))
- **dev-tools:** accept a bound i18n translator read in a craftComputed when its type proves it pure ([#46](https://github.com/craft-ts/craft-ts/issues/46))
- **dev-tools:** explain no-raw-class refusals of external /style entries and point to a local CraftTS adapter ([#51](https://github.com/craft-ts/craft-ts/issues/51))
- **dev-tools:** associate labels with every HTML labelable element and name controls from their label ([#52](https://github.com/craft-ts/craft-ts/issues/52))
- **dev-tools:** only count text siblings as composition in no-i18n-composition children arrays ([#53](https://github.com/craft-ts/craft-ts/issues/53))
- **dev-tools:** report mutation-react-on per mutation so a waiver can target one primitive ([#56](https://github.com/craft-ts/craft-ts/issues/56))
- **replay:** capture transport definitions in initializer ([c56054bcf](https://github.com/craft-ts/craft-ts/commit/c56054bcf))
- **replay:** surface replay transport injection errors and cover custom adapter replay ([#57](https://github.com/craft-ts/craft-ts/issues/57))
- **style:** default the evaluation alias of @craft-ts/style to the installed package entry ([#36](https://github.com/craft-ts/craft-ts/issues/36))
- **style,dev-tools:** guide undeclared CSS variable reads to the host's style contract or an adapter ([#55](https://github.com/craft-ts/craft-ts/issues/55))

### ❤️ Thank You

- Romain

## 0.11.3 (2026-11-21)

### 🚀 Features

- **style:** add testable upper container bounds, focus-visible and ARIA state axes
- **dev-tools:** guide agents from transition action errors to declarative machine handling
- **component:** render owned portals with SSR and hydration ([5d7c1fd33](https://github.com/craft-ts/craft-ts/commit/5d7c1fd33))
- **core:** hide raw reactive reader API ([8e1fa7996](https://github.com/craft-ts/craft-ts/commit/8e1fa7996))
- **demo:** add a control room page to measure large interactive pages ([682e4eddb](https://github.com/craft-ts/craft-ts/commit/682e4eddb))

### 🩹 Fixes

- restore Effect teardown and demo collection interactions ([35dafc70b](https://github.com/craft-ts/craft-ts/commit/35dafc70b))
- align service shortcuts, field bindings, testing registers and SDK awaits ([8f960c4d8](https://github.com/craft-ts/craft-ts/commit/8f960c4d8))
- clear lint and release gates ([8b4464dc7](https://github.com/craft-ts/craft-ts/commit/8b4464dc7))
- align docs snippet with Craft lint rules ([6da20ec52](https://github.com/craft-ts/craft-ts/commit/6da20ec52))
- stabilize release test fixtures ([2843a331d](https://github.com/craft-ts/craft-ts/commit/2843a331d))
- **architecture:** retain event ownership through component outputs and action aliases ([455d2d04d](https://github.com/craft-ts/craft-ts/commit/455d2d04d))
- **ci:** synchronize the npm lockfile for clean installs ([df08e18fb](https://github.com/craft-ts/craft-ts/commit/df08e18fb))
- **ci:** keep standalone benchmark configs out of Vitest inference ([a0183782b](https://github.com/craft-ts/craft-ts/commit/a0183782b))
- **ci:** align Nx package-manager detection with npm installs ([628ef6e36](https://github.com/craft-ts/craft-ts/commit/628ef6e36))
- **ci:** bound graph memory and retain shadowed binding identities ([1291085a6](https://github.com/craft-ts/craft-ts/commit/1291085a6))
- **component:** preserve the injector for scalar match sources ([51a8ce207](https://github.com/craft-ts/craft-ts/commit/51a8ce207))
- **component:** render typed SVG nodes with native namespaces ([fedbdad6c](https://github.com/craft-ts/craft-ts/commit/fedbdad6c))
- **core:** stop teardown loads and forward provided-service shortcut arguments ([d61231e84](https://github.com/craft-ts/craft-ts/commit/d61231e84))
- **dashboard:** read bridge values and restore replay page loading ([4206f33e4](https://github.com/craft-ts/craft-ts/commit/4206f33e4))
- **demo:** give interactions distinct actions and cover the control room route ([d923ba5c8](https://github.com/craft-ts/craft-ts/commit/d923ba5c8))
- **i18n:** align cardinal plurals and generated catalogues with CLDR ([636f151cf](https://github.com/craft-ts/craft-ts/commit/636f151cf))
- **testing:** observe prepared HTTP requests without executing them twice ([5fe7995dd](https://github.com/craft-ts/craft-ts/commit/5fe7995dd))

### 🔥 Performance

- **component:** create renderer effects through a direct EffectRef entry ([276768127](https://github.com/craft-ts/craft-ts/commit/276768127))
- **component:** keep renderer-only reactive data in private cells ([87cacc829](https://github.com/craft-ts/craft-ts/commit/87cacc829))
- **component:** reuse a component's HostName/HostTagList declarations ([a7aa64d9c](https://github.com/craft-ts/craft-ts/commit/a7aa64d9c))
- ⚠️ **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
- **core:** run plain craftEffect bodies without a dedicated scope ([eb77f743a](https://github.com/craft-ts/craft-ts/commit/eb77f743a))
- **core:** share the standard environment injector declarations ([5eb83a0a3](https://github.com/craft-ts/craft-ts/commit/5eb83a0a3))
- **core:** resolve useValue records through one shared method ([1bf9f8b37](https://github.com/craft-ts/craft-ts/commit/1bf9f8b37))
- **core:** allocate an injector's default cache and children on demand ([c735d48b9](https://github.com/craft-ts/craft-ts/commit/c735d48b9))
- **core:** skip the driver for an empty target wrapper chain ([cf67b8548](https://github.com/craft-ts/craft-ts/commit/cf67b8548))
- **core:** extend a runtime-built identity's hydration key ([45fef441f](https://github.com/craft-ts/craft-ts/commit/45fef441f))
- **core:** stop inscribing the empty target release ([7eff125f8](https://github.com/craft-ts/craft-ts/commit/7eff125f8))
- **core,component:** do the renderer's bookkeeping when it is asked for ([62f07669f](https://github.com/craft-ts/craft-ts/commit/62f07669f))
- **core,component:** read a forNode item without a generator object ([3f4ed1a92](https://github.com/craft-ts/craft-ts/commit/3f4ed1a92))
- **core,component:** resolve an absent optional service without an error ([ef10ac475](https://github.com/craft-ts/craft-ts/commit/ef10ac475))

### ⚠️ Breaking Changes

- **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
  a template that relied on running again at every render of
  its parent to read a non-reactive value (a module variable, a clock) is no
  longer refreshed by it. A composed component whose inputs and host properties
  are unchanged no longer rebuilds its injector when its parent renders.
  The effects of an updated component are no longer destroyed and recreated,
  so the effect reports read after a sequence of actions are the same ones in
  another order. runtime-only.mjs gets RUNTIME_ONLY_EXERCISED_ORDER_MAY_CHANGE
  to compare them as a set.

### ❤️ Thank You

- Claude Fable 5.2
- Claude Opus 5.5
- Romain

## 0.11.14 (2026-11-20)

### 🚀 Features

- **component:** render owned portals with SSR and hydration ([5d7c1fd33](https://github.com/craft-ts/craft-ts/commit/5d7c1fd33))
- **core:** hide raw reactive reader API ([8e1fa7996](https://github.com/craft-ts/craft-ts/commit/8e1fa7996))
- **demo:** add a control room page to measure large interactive pages ([682e4eddb](https://github.com/craft-ts/craft-ts/commit/682e4eddb))

### 🩹 Fixes

- restore Effect teardown and demo collection interactions ([35dafc70b](https://github.com/craft-ts/craft-ts/commit/35dafc70b))
- align service shortcuts, field bindings, testing registers and SDK awaits ([8f960c4d8](https://github.com/craft-ts/craft-ts/commit/8f960c4d8))
- clear lint and release gates ([8b4464dc7](https://github.com/craft-ts/craft-ts/commit/8b4464dc7))
- align docs snippet with Craft lint rules ([6da20ec52](https://github.com/craft-ts/craft-ts/commit/6da20ec52))
- stabilize release test fixtures ([2843a331d](https://github.com/craft-ts/craft-ts/commit/2843a331d))
- **architecture:** retain event ownership through component outputs and action aliases ([455d2d04d](https://github.com/craft-ts/craft-ts/commit/455d2d04d))
- **ci:** synchronize the npm lockfile for clean installs ([df08e18fb](https://github.com/craft-ts/craft-ts/commit/df08e18fb))
- **ci:** keep standalone benchmark configs out of Vitest inference ([a0183782b](https://github.com/craft-ts/craft-ts/commit/a0183782b))
- **ci:** align Nx package-manager detection with npm installs ([628ef6e36](https://github.com/craft-ts/craft-ts/commit/628ef6e36))
- **ci:** bound graph memory and retain shadowed binding identities ([1291085a6](https://github.com/craft-ts/craft-ts/commit/1291085a6))
- **component:** preserve the injector for scalar match sources ([51a8ce207](https://github.com/craft-ts/craft-ts/commit/51a8ce207))
- **component:** render typed SVG nodes with native namespaces ([fedbdad6c](https://github.com/craft-ts/craft-ts/commit/fedbdad6c))
- **core:** stop teardown loads and forward provided-service shortcut arguments ([d61231e84](https://github.com/craft-ts/craft-ts/commit/d61231e84))
- **dashboard:** read bridge values and restore replay page loading ([4206f33e4](https://github.com/craft-ts/craft-ts/commit/4206f33e4))
- **demo:** give interactions distinct actions and cover the control room route ([d923ba5c8](https://github.com/craft-ts/craft-ts/commit/d923ba5c8))
- **i18n:** align cardinal plurals and generated catalogues with CLDR ([636f151cf](https://github.com/craft-ts/craft-ts/commit/636f151cf))
- **testing:** observe prepared HTTP requests without executing them twice ([5fe7995dd](https://github.com/craft-ts/craft-ts/commit/5fe7995dd))

### 🔥 Performance

- **component:** create renderer effects through a direct EffectRef entry ([276768127](https://github.com/craft-ts/craft-ts/commit/276768127))
- **component:** keep renderer-only reactive data in private cells ([87cacc829](https://github.com/craft-ts/craft-ts/commit/87cacc829))
- **component:** reuse a component's HostName/HostTagList declarations ([a7aa64d9c](https://github.com/craft-ts/craft-ts/commit/a7aa64d9c))
- ⚠️ **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
- **core:** run plain craftEffect bodies without a dedicated scope ([eb77f743a](https://github.com/craft-ts/craft-ts/commit/eb77f743a))
- **core:** share the standard environment injector declarations ([5eb83a0a3](https://github.com/craft-ts/craft-ts/commit/5eb83a0a3))
- **core:** resolve useValue records through one shared method ([1bf9f8b37](https://github.com/craft-ts/craft-ts/commit/1bf9f8b37))
- **core:** allocate an injector's default cache and children on demand ([c735d48b9](https://github.com/craft-ts/craft-ts/commit/c735d48b9))
- **core:** skip the driver for an empty target wrapper chain ([cf67b8548](https://github.com/craft-ts/craft-ts/commit/cf67b8548))
- **core:** extend a runtime-built identity's hydration key ([45fef441f](https://github.com/craft-ts/craft-ts/commit/45fef441f))
- **core:** stop inscribing the empty target release ([7eff125f8](https://github.com/craft-ts/craft-ts/commit/7eff125f8))
- **core,component:** do the renderer's bookkeeping when it is asked for ([62f07669f](https://github.com/craft-ts/craft-ts/commit/62f07669f))
- **core,component:** read a forNode item without a generator object ([3f4ed1a92](https://github.com/craft-ts/craft-ts/commit/3f4ed1a92))
- **core,component:** resolve an absent optional service without an error ([ef10ac475](https://github.com/craft-ts/craft-ts/commit/ef10ac475))

### ⚠️ Breaking Changes

- **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
  a template that relied on running again at every render of
  its parent to read a non-reactive value (a module variable, a clock) is no
  longer refreshed by it. A composed component whose inputs and host properties
  are unchanged no longer rebuilds its injector when its parent renders.
  The effects of an updated component are no longer destroyed and recreated,
  so the effect reports read after a sequence of actions are the same ones in
  another order. runtime-only.mjs gets RUNTIME_ONLY_EXERCISED_ORDER_MAY_CHANGE
  to compare them as a set.

### ❤️ Thank You

- Claude Fable 5.2
- Claude Opus 5.5
- Romain

## 0.11.2 (2026-11-19)

### 🚀 Features

- **component:** render owned portals with SSR and hydration ([5d7c1fd33](https://github.com/craft-ts/craft-ts/commit/5d7c1fd33))
- **core:** hide raw reactive reader API ([8e1fa7996](https://github.com/craft-ts/craft-ts/commit/8e1fa7996))
- **demo:** add a control room page to measure large interactive pages ([682e4eddb](https://github.com/craft-ts/craft-ts/commit/682e4eddb))

### 🩹 Fixes

- restore Effect teardown and demo collection interactions ([35dafc70b](https://github.com/craft-ts/craft-ts/commit/35dafc70b))
- align service shortcuts, field bindings, testing registers and SDK awaits ([8f960c4d8](https://github.com/craft-ts/craft-ts/commit/8f960c4d8))
- clear lint and release gates ([8b4464dc7](https://github.com/craft-ts/craft-ts/commit/8b4464dc7))
- align docs snippet with Craft lint rules ([6da20ec52](https://github.com/craft-ts/craft-ts/commit/6da20ec52))
- stabilize release test fixtures ([2843a331d](https://github.com/craft-ts/craft-ts/commit/2843a331d))
- **architecture:** retain event ownership through component outputs and action aliases ([455d2d04d](https://github.com/craft-ts/craft-ts/commit/455d2d04d))
- **ci:** synchronize the npm lockfile for clean installs ([df08e18fb](https://github.com/craft-ts/craft-ts/commit/df08e18fb))
- **ci:** keep standalone benchmark configs out of Vitest inference ([a0183782b](https://github.com/craft-ts/craft-ts/commit/a0183782b))
- **ci:** align Nx package-manager detection with npm installs ([628ef6e36](https://github.com/craft-ts/craft-ts/commit/628ef6e36))
- **ci:** bound graph memory and retain shadowed binding identities ([1291085a6](https://github.com/craft-ts/craft-ts/commit/1291085a6))
- **component:** preserve the injector for scalar match sources ([51a8ce207](https://github.com/craft-ts/craft-ts/commit/51a8ce207))
- **component:** render typed SVG nodes with native namespaces ([fedbdad6c](https://github.com/craft-ts/craft-ts/commit/fedbdad6c))
- **core:** stop teardown loads and forward provided-service shortcut arguments ([d61231e84](https://github.com/craft-ts/craft-ts/commit/d61231e84))
- **dashboard:** read bridge values and restore replay page loading ([4206f33e4](https://github.com/craft-ts/craft-ts/commit/4206f33e4))
- **demo:** give interactions distinct actions and cover the control room route ([d923ba5c8](https://github.com/craft-ts/craft-ts/commit/d923ba5c8))
- **i18n:** align cardinal plurals and generated catalogues with CLDR ([636f151cf](https://github.com/craft-ts/craft-ts/commit/636f151cf))
- **testing:** observe prepared HTTP requests without executing them twice ([5fe7995dd](https://github.com/craft-ts/craft-ts/commit/5fe7995dd))

### 🔥 Performance

- **component:** create renderer effects through a direct EffectRef entry ([276768127](https://github.com/craft-ts/craft-ts/commit/276768127))
- **component:** keep renderer-only reactive data in private cells ([87cacc829](https://github.com/craft-ts/craft-ts/commit/87cacc829))
- **component:** reuse a component's HostName/HostTagList declarations ([a7aa64d9c](https://github.com/craft-ts/craft-ts/commit/a7aa64d9c))
- ⚠️ **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
- **core:** run plain craftEffect bodies without a dedicated scope ([eb77f743a](https://github.com/craft-ts/craft-ts/commit/eb77f743a))
- **core:** share the standard environment injector declarations ([5eb83a0a3](https://github.com/craft-ts/craft-ts/commit/5eb83a0a3))
- **core:** resolve useValue records through one shared method ([1bf9f8b37](https://github.com/craft-ts/craft-ts/commit/1bf9f8b37))
- **core:** allocate an injector's default cache and children on demand ([c735d48b9](https://github.com/craft-ts/craft-ts/commit/c735d48b9))
- **core:** skip the driver for an empty target wrapper chain ([cf67b8548](https://github.com/craft-ts/craft-ts/commit/cf67b8548))
- **core:** extend a runtime-built identity's hydration key ([45fef441f](https://github.com/craft-ts/craft-ts/commit/45fef441f))
- **core:** stop inscribing the empty target release ([7eff125f8](https://github.com/craft-ts/craft-ts/commit/7eff125f8))
- **core,component:** do the renderer's bookkeeping when it is asked for ([62f07669f](https://github.com/craft-ts/craft-ts/commit/62f07669f))
- **core,component:** read a forNode item without a generator object ([3f4ed1a92](https://github.com/craft-ts/craft-ts/commit/3f4ed1a92))
- **core,component:** resolve an absent optional service without an error ([ef10ac475](https://github.com/craft-ts/craft-ts/commit/ef10ac475))

### ⚠️ Breaking Changes

- **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
  a template that relied on running again at every render of
  its parent to read a non-reactive value (a module variable, a clock) is no
  longer refreshed by it. A composed component whose inputs and host properties
  are unchanged no longer rebuilds its injector when its parent renders.
  The effects of an updated component are no longer destroyed and recreated,
  so the effect reports read after a sequence of actions are the same ones in
  another order. runtime-only.mjs gets RUNTIME_ONLY_EXERCISED_ORDER_MAY_CHANGE
  to compare them as a set.

### ❤️ Thank You

- Claude Fable 5.2
- Claude Opus 5.5
- Romain

## 0.11.1 (2026-11-19)

### 🚀 Features

- **component:** render owned portals with SSR and hydration ([5d7c1fd33](https://github.com/craft-ts/craft-ts/commit/5d7c1fd33))
- **core:** hide raw reactive reader API ([8e1fa7996](https://github.com/craft-ts/craft-ts/commit/8e1fa7996))
- **demo:** add a control room page to measure large interactive pages ([682e4eddb](https://github.com/craft-ts/craft-ts/commit/682e4eddb))

### 🩹 Fixes

- restore Effect teardown and demo collection interactions ([35dafc70b](https://github.com/craft-ts/craft-ts/commit/35dafc70b))
- align service shortcuts, field bindings, testing registers and SDK awaits ([8f960c4d8](https://github.com/craft-ts/craft-ts/commit/8f960c4d8))
- clear lint and release gates ([8b4464dc7](https://github.com/craft-ts/craft-ts/commit/8b4464dc7))
- align docs snippet with Craft lint rules ([6da20ec52](https://github.com/craft-ts/craft-ts/commit/6da20ec52))
- stabilize release test fixtures ([2843a331d](https://github.com/craft-ts/craft-ts/commit/2843a331d))
- **architecture:** retain event ownership through component outputs and action aliases ([455d2d04d](https://github.com/craft-ts/craft-ts/commit/455d2d04d))
- **ci:** synchronize the npm lockfile for clean installs ([df08e18fb](https://github.com/craft-ts/craft-ts/commit/df08e18fb))
- **ci:** keep standalone benchmark configs out of Vitest inference ([a0183782b](https://github.com/craft-ts/craft-ts/commit/a0183782b))
- **ci:** align Nx package-manager detection with npm installs ([628ef6e36](https://github.com/craft-ts/craft-ts/commit/628ef6e36))
- **ci:** bound graph memory and retain shadowed binding identities ([1291085a6](https://github.com/craft-ts/craft-ts/commit/1291085a6))
- **component:** preserve the injector for scalar match sources ([51a8ce207](https://github.com/craft-ts/craft-ts/commit/51a8ce207))
- **component:** render typed SVG nodes with native namespaces ([fedbdad6c](https://github.com/craft-ts/craft-ts/commit/fedbdad6c))
- **core:** stop teardown loads and forward provided-service shortcut arguments ([d61231e84](https://github.com/craft-ts/craft-ts/commit/d61231e84))
- **dashboard:** read bridge values and restore replay page loading ([4206f33e4](https://github.com/craft-ts/craft-ts/commit/4206f33e4))
- **demo:** give interactions distinct actions and cover the control room route ([d923ba5c8](https://github.com/craft-ts/craft-ts/commit/d923ba5c8))
- **i18n:** align cardinal plurals and generated catalogues with CLDR ([636f151cf](https://github.com/craft-ts/craft-ts/commit/636f151cf))
- **testing:** observe prepared HTTP requests without executing them twice ([5fe7995dd](https://github.com/craft-ts/craft-ts/commit/5fe7995dd))

### 🔥 Performance

- **component:** create renderer effects through a direct EffectRef entry ([276768127](https://github.com/craft-ts/craft-ts/commit/276768127))
- **component:** keep renderer-only reactive data in private cells ([87cacc829](https://github.com/craft-ts/craft-ts/commit/87cacc829))
- **component:** reuse a component's HostName/HostTagList declarations ([a7aa64d9c](https://github.com/craft-ts/craft-ts/commit/a7aa64d9c))
- ⚠️ **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
- **core:** run plain craftEffect bodies without a dedicated scope ([eb77f743a](https://github.com/craft-ts/craft-ts/commit/eb77f743a))
- **core:** share the standard environment injector declarations ([5eb83a0a3](https://github.com/craft-ts/craft-ts/commit/5eb83a0a3))
- **core:** resolve useValue records through one shared method ([1bf9f8b37](https://github.com/craft-ts/craft-ts/commit/1bf9f8b37))
- **core:** allocate an injector's default cache and children on demand ([c735d48b9](https://github.com/craft-ts/craft-ts/commit/c735d48b9))
- **core:** skip the driver for an empty target wrapper chain ([cf67b8548](https://github.com/craft-ts/craft-ts/commit/cf67b8548))
- **core:** extend a runtime-built identity's hydration key ([45fef441f](https://github.com/craft-ts/craft-ts/commit/45fef441f))
- **core:** stop inscribing the empty target release ([7eff125f8](https://github.com/craft-ts/craft-ts/commit/7eff125f8))
- **core,component:** do the renderer's bookkeeping when it is asked for ([62f07669f](https://github.com/craft-ts/craft-ts/commit/62f07669f))
- **core,component:** read a forNode item without a generator object ([3f4ed1a92](https://github.com/craft-ts/craft-ts/commit/3f4ed1a92))
- **core,component:** resolve an absent optional service without an error ([ef10ac475](https://github.com/craft-ts/craft-ts/commit/ef10ac475))

### ⚠️ Breaking Changes

- **component:** run a component's template again only when it has to ([3294ef423](https://github.com/craft-ts/craft-ts/commit/3294ef423))
  a template that relied on running again at every render of
  its parent to read a non-reactive value (a module variable, a clock) is no
  longer refreshed by it. A composed component whose inputs and host properties
  are unchanged no longer rebuilds its injector when its parent renders.
  The effects of an updated component are no longer destroyed and recreated,
  so the effect reports read after a sequence of actions are the same ones in
  another order. runtime-only.mjs gets RUNTIME_ONLY_EXERCISED_ORDER_MAY_CHANGE
  to compare them as a set.

### ❤️ Thank You

- Claude Fable 5.2
- Claude Opus 5.5
- Romain

## 0.11.0 (2026-11-11)

### 🚀 Features

- sessions:check, the suite base against head on this machine ([dc5616c62](https://github.com/craft-ts/craft-ts/commit/dc5616c62))
- sessions:check --approve, and approved changes pass the check ([6eda63227](https://github.com/craft-ts/craft-ts/commit/6eda63227))
- sessions:check --select writes the app's suite, and the check replays it ([81bd0dd9c](https://github.com/craft-ts/craft-ts/commit/81bd0dd9c))
- **attest,playwright-sessions:** approve the very difference a session shows ([d27d7a15f](https://github.com/craft-ts/craft-ts/commit/d27d7a15f))
- ⚠️ **component:** make forNode indexes reactive ([e135eeec9](https://github.com/craft-ts/craft-ts/commit/e135eeec9))
- **component:** replay with the state recomputed and the actions dispatched ([d119e90c2](https://github.com/craft-ts/craft-ts/commit/d119e90c2))
- **component:** replay a person's gestures, and the part of a session that finished ([4772db9d2](https://github.com/craft-ts/craft-ts/commit/4772db9d2))
- **component:** dispatch on the recorded selector when the Craft address is gone ([3ea30af45](https://github.com/craft-ts/craft-ts/commit/3ea30af45))
- **component:** follow a page reload in a replay, as a tab of its own ([59ae75ddb](https://github.com/craft-ts/craft-ts/commit/59ae75ddb))
- **component,log-server,dashboard:** a session ends after half an hour without input ([60bfb472d](https://github.com/craft-ts/craft-ts/commit/60bfb472d))
- **core:** name each invocation the way the behaviour catalog does ([2bb5b00c6](https://github.com/craft-ts/craft-ts/commit/2bb5b00c6))
- **core:** a shortcut call runs a method; craftExpose exposes it ([77e97f6a4](https://github.com/craft-ts/craft-ts/commit/77e97f6a4))
- **dashboard,playwright-sessions:** a tab of a replay in several is photographed alone ([cf90156ef](https://github.com/craft-ts/craft-ts/commit/cf90156ef))
- **debug-dashboard:** rework the replay dashboard UX and fix its links ([ec4545e1a](https://github.com/craft-ts/craft-ts/commit/ec4545e1a))
- **debug-dashboard:** rework UX and enforce lint rules ([825d26927](https://github.com/craft-ts/craft-ts/commit/825d26927))
- **debug-dashboard:** show which behaviours no test proves, and the sessions that ran them ([5fa70be1b](https://github.com/craft-ts/craft-ts/commit/5fa70be1b))
- **debug-dashboard:** write the e2e of a behaviour seen in a session ([d644ce4ce](https://github.com/craft-ts/craft-ts/commit/d644ce4ce))
- **debug-session-dashboard:** show an app's regression suite and replay its sessions ([866a0d095](https://github.com/craft-ts/craft-ts/commit/866a0d095))
- **debug-session-dashboard:** replay the whole suite from its page ([bfeb0a270](https://github.com/craft-ts/craft-ts/commit/bfeb0a270))
- **debug-session-dashboard:** approve a change from the Suite page ([e27cd5b52](https://github.com/craft-ts/craft-ts/commit/e27cd5b52))
- **debug-session-dashboard:** base and head side by side on the Suite page ([9fed459bc](https://github.com/craft-ts/craft-ts/commit/9fed459bc))
- **demo-ecommerce:** the week's promotion, counting down to its end ([85bbe2679](https://github.com/craft-ts/craft-ts/commit/85bbe2679))
- **dev-tools:** enforce yieldable state facades ([f9ce4459b](https://github.com/craft-ts/craft-ts/commit/f9ce4459b))
- **dev-tools:** compute the folder layout from imports and enforce it ([d97281b08](https://github.com/craft-ts/craft-ts/commit/d97281b08))
- **dev-tools:** owe a test for every user-triggerable behaviour ([81b1da134](https://github.com/craft-ts/craft-ts/commit/81b1da134))
- **dev-tools:** prove behaviours from e2e reference traces ([3f26ece75](https://github.com/craft-ts/craft-ts/commit/3f26ece75))
- **dev-tools:** prove behaviours from service and template tests ([144015a15](https://github.com/craft-ts/craft-ts/commit/144015a15))
- **dev-tools:** count a step as a proof only when an assertion follows it ([b08f8ae70](https://github.com/craft-ts/craft-ts/commit/b08f8ae70))
- **dev-tools:** break each proven behaviour and check its tests notice ([e0bb94b6d](https://github.com/craft-ts/craft-ts/commit/e0bb94b6d))
- **dev-tools:** finish lot 1 of the behaviour tests in every app ([1b2478c4a](https://github.com/craft-ts/craft-ts/commit/1b2478c4a))
- **dev-tools:** let template tests render the view they are given ([37d8f9873](https://github.com/craft-ts/craft-ts/commit/37d8f9873))
- **dev-tools:** compare the unit proofs with the base branch's ([e8a90faf1](https://github.com/craft-ts/craft-ts/commit/e8a90faf1))
- **dev-tools:** mutate the e2e tests too ([21047e9c9](https://github.com/craft-ts/craft-ts/commit/21047e9c9))
- **dev-tools:** ask every behaviour for its proof, the first time too ([7d6ea8fc6](https://github.com/craft-ts/craft-ts/commit/7d6ea8fc6))
- **graph-mcp:** name the recorded sessions a change touches ([666fbdb8d](https://github.com/craft-ts/craft-ts/commit/666fbdb8d))
- **graph-mcp:** export the relevant sessions; a stylesheet reaches every session ([05ef34f17](https://github.com/craft-ts/craft-ts/commit/05ef34f17))
- **log-server:** replay a session as the regression suite does, on request ([48d3d8636](https://github.com/craft-ts/craft-ts/commit/48d3d8636))
- **log-server:** replay a list of sessions as the suite does ([7d3df5a51](https://github.com/craft-ts/craft-ts/commit/7d3df5a51))
- **log-server:** leave out of the golden set the sessions the resume tooling opened, and those recorded before version 8 ([7ea5d7689](https://github.com/craft-ts/craft-ts/commit/7ea5d7689))
- **log-server:** serve the last check and approve a change through it ([954029569](https://github.com/craft-ts/craft-ts/commit/954029569))
- **log-server:** serve the pictures of the last check ([b4284316d](https://github.com/craft-ts/craft-ts/commit/b4284316d))
- **log-server:** some tabs of a session copied into a session of their own ([c3a953887](https://github.com/craft-ts/craft-ts/commit/c3a953887))
- **log-server,component:** closing the tab in use ends its session ([2b2f038ba](https://github.com/craft-ts/craft-ts/commit/2b2f038ba))
- **playwright-sessions:** replay a golden set and compare base and head ([22357d476](https://github.com/craft-ts/craft-ts/commit/22357d476))
- **playwright-sessions:** photograph the page a session without action opens on ([4b2559352](https://github.com/craft-ts/craft-ts/commit/4b2559352))
- **playwright-sessions:** the base replayed n times to tell the noise ([530b1dede](https://github.com/craft-ts/craft-ts/commit/530b1dede))
- **session-trace:** choose a golden set of recorded sessions by coverage ([56adfe253](https://github.com/craft-ts/craft-ts/commit/56adfe253))
- **sessions-check,log-server:** the sessions of an app's suite kept in the repository ([53ecc79b8](https://github.com/craft-ts/craft-ts/commit/53ecc79b8))

### 🩹 Fixes

- a session with no action replays to its end ([0a9e8ffd0](https://github.com/craft-ts/craft-ts/commit/0a9e8ffd0))
- **component:** record a call returning a Craft exception as failed ([39f926a4b](https://github.com/craft-ts/craft-ts/commit/39f926a4b))
- **component:** wait as long for an action's element when dispatching it ([a897f8cd2](https://github.com/craft-ts/craft-ts/commit/a897f8cd2))
- **component:** hold a replayed app's startup requests until its recorded answers arrive ([fdddbd65f](https://github.com/craft-ts/craft-ts/commit/fdddbd65f))
- **component:** keep every kept operation's result when cutting a session's end ([0ab77a350](https://github.com/craft-ts/craft-ts/commit/0ab77a350))
- **component:** wait for a state to land before calling a replay gap ([3c4999643](https://github.com/craft-ts/craft-ts/commit/3c4999643))
- **component,demo-ecommerce:** a replay gives Date the hour of the recording ([a5a84804f](https://github.com/craft-ts/craft-ts/commit/a5a84804f))
- **core:** prove a behaviour by what a user triggered, and tell lazy routes apart ([04351cee4](https://github.com/craft-ts/craft-ts/commit/04351cee4))
- **core:** a shortcut onto a craftMethod exposes it instead of running it ([2bb561090](https://github.com/craft-ts/craft-ts/commit/2bb561090))
- **core:** render lists read through a service shortcut, prove guards and async loaders ([a50e6c29f](https://github.com/craft-ts/craft-ts/commit/a50e6c29f))
- **core:** keep a promised loader's success when called, turn it into a failure when it fails ([54771f7ee](https://github.com/craft-ts/craft-ts/commit/54771f7ee))
- **core:** read the correlation id without tracking it ([2af6e9a27](https://github.com/craft-ts/craft-ts/commit/2af6e9a27))
- **core:** keep the time a replay adapter gives a transport message ([7dadacedb](https://github.com/craft-ts/craft-ts/commit/7dadacedb))
- **core:** a scheduled callback runs in the flow that scheduled it ([e3dcb42c7](https://github.com/craft-ts/craft-ts/commit/e3dcb42c7))
- **core,component:** replay a click that navigates, a value set right before submit, a cut selector ([1d1664020](https://github.com/craft-ts/craft-ts/commit/1d1664020))
- **core,component:** a replay reads the hour of the recording ([347a95d13](https://github.com/craft-ts/craft-ts/commit/347a95d13))
- **core,demo-ecommerce:** a suspended flow no longer lends its click to what runs meanwhile ([05b0c9476](https://github.com/craft-ts/craft-ts/commit/05b0c9476))
- **debug-dashboard:** start the dashboard again after the folder reorganization ([6a674c5bd](https://github.com/craft-ts/craft-ts/commit/6a674c5bd))
- **debug-dashboard:** drop the placeholders the i18n migration left in 41 messages ([86574430f](https://github.com/craft-ts/craft-ts/commit/86574430f))
- **debug-session-dashboard:** keep the replay's cues out of its pictures ([f25657f45](https://github.com/craft-ts/craft-ts/commit/f25657f45))
- **debug-session-dashboard:** wait for a tab's app before asking for its replay bridge ([4bdc17723](https://github.com/craft-ts/craft-ts/commit/4bdc17723))
- **debug-session-dashboard:** keep a session's unfinished end in the journal ([0eb1192a1](https://github.com/craft-ts/craft-ts/commit/0eb1192a1))
- **debug-session-dashboard:** say a forced recovery happened when it restores a checkpoint ([e70ade1ac](https://github.com/craft-ts/craft-ts/commit/e70ade1ac))
- **debug-session-dashboard:** open the comparison's replay frames on this dashboard ([7b6f461d4](https://github.com/craft-ts/craft-ts/commit/7b6f461d4))
- **dev-tools:** rerun an e2e mutant when its test changes ([4f1dd628f](https://github.com/craft-ts/craft-ts/commit/4f1dd628f))
- **dev-tools:** stop rules from flagging data and declarations, follow named cross-file calls ([1542678a2](https://github.com/craft-ts/craft-ts/commit/1542678a2))
- **playwright-sessions:** a runner that only replays the suite is not a session config ([a94ca0431](https://github.com/craft-ts/craft-ts/commit/a94ca0431))
- **release:** unblock release preflight checks ([7e9f4f0bf](https://github.com/craft-ts/craft-ts/commit/7e9f4f0bf))
- **release:** avoid invalid generated project references ([680a1b5ea](https://github.com/craft-ts/craft-ts/commit/680a1b5ea))
- **release:** restore generated architecture catalogs ([40717e5fd](https://github.com/craft-ts/craft-ts/commit/40717e5fd))
- **release:** discard generated build metadata ([0e3e02acb](https://github.com/craft-ts/craft-ts/commit/0e3e02acb))
- **tests:** align replay contracts and browser storage ([99cb25525](https://github.com/craft-ts/craft-ts/commit/99cb25525))
- **ui:** a hidden tooltip no longer widens the page ([851171eee](https://github.com/craft-ts/craft-ts/commit/851171eee))

### 🔥 Performance

- **mcp:** batch agent work and expose bridge timings ([94bf75dc1](https://github.com/craft-ts/craft-ts/commit/94bf75dc1))

### ⚠️ Breaking Changes

- **component:** make forNode indexes reactive ([e135eeec9](https://github.com/craft-ts/craft-ts/commit/e135eeec9))
  forNode render callbacks receive InputValue<number> instead
  of a number. Consume the current position with yield\* index(). Tracking
  callbacks continue to receive numeric indexes.

### ❤️ Thank You

- Claude Opus 5.5
- Romain

## 0.10.0 (2026-10-31)

### 🚀 Features

- add scenario-based replay tolerances ([ef71f5430](https://github.com/craft-ts/craft-ts/commit/ef71f5430))
- extend replay tooling and demo coverage ([f40a123cb](https://github.com/craft-ts/craft-ts/commit/f40a123cb))
- capture e2e session histories ([f506e2f8f](https://github.com/craft-ts/craft-ts/commit/f506e2f8f))
- add E2E session comparison replay ([74f4fa774](https://github.com/craft-ts/craft-ts/commit/74f4fa774))
- implement functional recovery plan ([e109372d8](https://github.com/craft-ts/craft-ts/commit/e109372d8))
- share one session trace normalizer and comparator ([5bc1cb82d](https://github.com/craft-ts/craft-ts/commit/5bc1cb82d))
- finalize each e2e session once, by its exact id ([951051560](https://github.com/craft-ts/craft-ts/commit/951051560))
- read the e2e comparison and place both replays on its events ([97e1e1dc2](https://github.com/craft-ts/craft-ts/commit/97e1e1dc2))
- let the e2e baseline replay check the state of replayed methods ([08a3b5be3](https://github.com/craft-ts/craft-ts/commit/08a3b5be3))
- improve guided session resume ([29656e51e](https://github.com/craft-ts/craft-ts/commit/29656e51e))
- harden guided resume workflows ([af9c6afa8](https://github.com/craft-ts/craft-ts/commit/af9c6afa8))
- add mocked guided resume network profiles ([8bb6b0bcb](https://github.com/craft-ts/craft-ts/commit/8bb6b0bcb))
- mock Craft HTTP client calls in guided resumes ([ec5746897](https://github.com/craft-ts/craft-ts/commit/ec5746897))
- improve guided resume workflows ([8d54e4156](https://github.com/craft-ts/craft-ts/commit/8d54e4156))
- add scenario codecs and recipe prevalidation ([e53fa7e64](https://github.com/craft-ts/craft-ts/commit/e53fa7e64))
- prepare 0.10.0 release ([fd64ecdd0](https://github.com/craft-ts/craft-ts/commit/fd64ecdd0))
- **architecture:** keep query params within the route that owns the URL ([652049edd](https://github.com/craft-ts/craft-ts/commit/652049edd))
- **architecture:** enforce lazy route import boundaries ([a09564047](https://github.com/craft-ts/craft-ts/commit/a09564047))
- **component:** simplify and theme AI context tools with draggable launcher ([b1bb574ed](https://github.com/craft-ts/craft-ts/commit/b1bb574ed))
- **component:** customize AI context panel ([3b5f52ba7](https://github.com/craft-ts/craft-ts/commit/3b5f52ba7))
- **core:** provide replay-aware common interactions ([4fcc4eae7](https://github.com/craft-ts/craft-ts/commit/4fcc4eae7))
- **core:** add replay-aware drag and swipe gestures ([8b5a2f0c6](https://github.com/craft-ts/craft-ts/commit/8b5a2f0c6))
- **core:** add typed route path parameters ([6e2ed90ba](https://github.com/craft-ts/craft-ts/commit/6e2ed90ba))
- **core:** wait for route activation during replay ([8b453461a](https://github.com/craft-ts/craft-ts/commit/8b453461a))
- **dashboard:** dire ce que « Reprendre ici » vient de faire ([1c2075bcf](https://github.com/craft-ts/craft-ts/commit/1c2075bcf))
- **debug-session:** add local replay dashboard ([87d83c659](https://github.com/craft-ts/craft-ts/commit/87d83c659))
- **debug-session:** orchestrate reliable session replay ([22bc61d70](https://github.com/craft-ts/craft-ts/commit/22bc61d70))
- **debug-session:** prepare replay thumbnails in the archive and show them in the dashboard ([b7a3ebde5](https://github.com/craft-ts/craft-ts/commit/b7a3ebde5))
- **debug-session:** replay hover interactions ([bcfc69d88](https://github.com/craft-ts/craft-ts/commit/bcfc69d88))
- **debug-session-dashboard:** restart replay from beginning ([c2f0af259](https://github.com/craft-ts/craft-ts/commit/c2f0af259))
- **debug-session-dashboard:** redraw with the Herbier design system, no CSS ([d099d2bdc](https://github.com/craft-ts/craft-ts/commit/d099d2bdc))
- **debug-session-dashboard:** replay notes as dismissible toasts with a history ([872933916](https://github.com/craft-ts/craft-ts/commit/872933916))
- **debug-session-dashboard:** add a linear time progress bar to the replay ([a322f80e2](https://github.com/craft-ts/craft-ts/commit/a322f80e2))
- **debug-session-dashboard:** open the app live from the state of a recording ("Déboguer ici") ([2f133cfc6](https://github.com/craft-ts/craft-ts/commit/2f133cfc6))
- **debug-session-dashboard:** put the timeline over the replay like a video, thumbnails as points ([995ed7135](https://github.com/craft-ts/craft-ts/commit/995ed7135))
- **debug-session-dashboard:** route pages with hash location ([72a24c5f8](https://github.com/craft-ts/craft-ts/commit/72a24c5f8))
- **demo:** add CraftTS ecommerce app ([3ef32594a](https://github.com/craft-ts/craft-ts/commit/3ef32594a))
- **demo:** add a temporal stream replay example ([18f875274](https://github.com/craft-ts/craft-ts/commit/18f875274))
- **dev-tools:** add craft-ts/no-direct-craft-reactivity ([0cd329f40](https://github.com/craft-ts/craft-ts/commit/0cd329f40))
- **dev-tools:** keep replayed app code off direct temporal globals ([57669936d](https://github.com/craft-ts/craft-ts/commit/57669936d))
- **dev-tools:** warn on manual Craft routing ([87aacb2c2](https://github.com/craft-ts/craft-ts/commit/87aacb2c2))
- **replay:** capture semantic long press and route loads ([53b90a583](https://github.com/craft-ts/craft-ts/commit/53b90a583))
- **resume:** identité enregistrée, ressources vivantes, écarts évalués (C2-C4) ([52d3ebe2f](https://github.com/craft-ts/craft-ts/commit/52d3ebe2f))
- **resume:** lire une session pour la reprise guidée (G1) ([f737c253f](https://github.com/craft-ts/craft-ts/commit/f737c253f))
- **resume:** conduire l'onglet vers un point enregistré (G2) ([251e015ac](https://github.com/craft-ts/craft-ts/commit/251e015ac))
- **resume:** rendre la main à la personne (G3) ([2e060aa74](https://github.com/craft-ts/craft-ts/commit/2e060aa74))
- **resume:** figer et rouvrir un point de reprise (G4) ([b4d86a852](https://github.com/craft-ts/craft-ts/commit/b4d86a852))
- **resume:** méthode pour l'IA et e2e d'une reprise simulée (G5) ([f4f34ed90](https://github.com/craft-ts/craft-ts/commit/f4f34ed90))
- **resume:** barrière XHR, lectures distinguées, récit sans polling, pont en url ([6595b7a03](https://github.com/craft-ts/craft-ts/commit/6595b7a03))
- **resume:** suivre la reprise depuis le dashboard (proposition C) ([b0c6557a7](https://github.com/craft-ts/craft-ts/commit/b0c6557a7))
- **resume:** la demande de reprise porte sa méthode ([3abaceacc](https://github.com/craft-ts/craft-ts/commit/3abaceacc))
- **resume:** demander l'objectif, puis une mise en place qui tient seule ([9cf7d70c2](https://github.com/craft-ts/craft-ts/commit/9cf7d70c2))
- **ui:** one Herbier design system library, used by the docs and the demo ([17905d5f3](https://github.com/craft-ts/craft-ts/commit/17905d5f3))

### 🩹 Fixes

- satisfy dashboard architecture checks ([2aa643af3](https://github.com/craft-ts/craft-ts/commit/2aa643af3))
- read the e2e session contract the way Playwright does ([fb61fe13f](https://github.com/craft-ts/craft-ts/commit/fb61fe13f))
- mark the first divergence of a decoded comparison ([9d7497de2](https://github.com/craft-ts/craft-ts/commit/9d7497de2))
- give each pilot test the initial store, stop a stalled replay early ([a91ba84ac](https://github.com/craft-ts/craft-ts/commit/a91ba84ac))
- keep the replay going when the app repeats a recorded request ([4ca680111](https://github.com/craft-ts/craft-ts/commit/4ca680111))
- scope guided HTTP mock exceptions correctly ([4ceb0739b](https://github.com/craft-ts/craft-ts/commit/4ceb0739b))
- stabilize release checks and async handlers ([af086835d](https://github.com/craft-ts/craft-ts/commit/af086835d))
- install release workspace with pnpm ([23db3f7c9](https://github.com/craft-ts/craft-ts/commit/23db3f7c9))
- bypass Nx cache in release preflight ([db7986894](https://github.com/craft-ts/craft-ts/commit/db7986894))
- satisfy stream lint for no-injector cleanup ([2d43b7231](https://github.com/craft-ts/craft-ts/commit/2d43b7231))
- **component:** provenance correcte des références de session (C6) ([1bf88d30a](https://github.com/craft-ts/craft-ts/commit/1bf88d30a))
- **component:** drop the removed navigate command from interaction replay ([9abc3dcbf](https://github.com/craft-ts/craft-ts/commit/9abc3dcbf))
- **debug-session:** reject replay interactions with an invalid CSS selector ([d9120f03a](https://github.com/craft-ts/craft-ts/commit/d9120f03a))
- **debug-session:** make thumbnail seeking reliable and show the fast replay ([336cae706](https://github.com/craft-ts/craft-ts/commit/336cae706))
- **debug-session:** make replay difference notice dismissible ([2235311b6](https://github.com/craft-ts/craft-ts/commit/2235311b6))
- **demo:** close examples menu on outside click ([bf4dceeb1](https://github.com/craft-ts/craft-ts/commit/bf4dceeb1))
- **demo:** restore pixel matrix runtime and layout ([8b462a872](https://github.com/craft-ts/craft-ts/commit/8b462a872))
- **dev-tools:** lire une primitive n'appelle pas ses méthodes (C5) ([ef24c4479](https://github.com/craft-ts/craft-ts/commit/ef24c4479))
- **docs-ui:** make the docs layout fit a phone ([b130a4e7b](https://github.com/craft-ts/craft-ts/commit/b130a4e7b))
- **docs-ui:** keep the last sidebar group reachable on desktop ([330bde502](https://github.com/craft-ts/craft-ts/commit/330bde502))
- **replay:** rejouer un appel dont un argument a été expurgé ([b4770ae10](https://github.com/craft-ts/craft-ts/commit/b4770ae10))
- **resume:** corriger ce que l'essai réel de reprise a trouvé ([56fa5ce37](https://github.com/craft-ts/craft-ts/commit/56fa5ce37))

### ❤️ Thank You

- Claude Opus 5.5
- Claude Sonnet 5.5
- Romain

## 0.9.3 (2026-10-15)

### 🚀 Features

- **core,component:** dev loop guard, page alert and expectRouteToSettle ([ce5b4af75](https://github.com/craft-ts/craft-ts/commit/ce5b4af75))
- **dev-tools:** architecture rules requiring page stability tests ([767c36ae0](https://github.com/craft-ts/craft-ts/commit/767c36ae0))
- **dev-tools:** eslint rule require-loop-sleep-or-stop ([2b1954a38](https://github.com/craft-ts/craft-ts/commit/2b1954a38))

### 🩹 Fixes

- **component,dev-tools:** stop publishing declarations that point outside the package ([805e1b7e0](https://github.com/craft-ts/craft-ts/commit/805e1b7e0))
- **core:** run primitive observers untracked so provideSendContextToAi cannot loop a page ([1582acdc4](https://github.com/craft-ts/craft-ts/commit/1582acdc4))
- **docs-herbier:** list the page stability guide in the testing sidebar ([23ab28f57](https://github.com/craft-ts/craft-ts/commit/23ab28f57))
- **docs-ui:** drop the home figure caption and centre the mark on small screens ([c6f8b0200](https://github.com/craft-ts/craft-ts/commit/c6f8b0200))
- **release:** wait up to 10 minutes for npm to list the published versions ([23d8e1d82](https://github.com/craft-ts/craft-ts/commit/23d8e1d82))
- **release:** re-resolve the lockfile before npm ci ([c57892bf3](https://github.com/craft-ts/craft-ts/commit/c57892bf3))
- **release:** never untrack the whole index when no path is generated ([085ecefbc](https://github.com/craft-ts/craft-ts/commit/085ecefbc))

### ❤️ Thank You

- Claude Sonnet 5.5
- Romain

## 0.9.2 (2026-10-14)

### 🚀 Features

- **docs-ui:** dress the home page with the craft-ts mark and numbered, emblemed cards ([6506129a0](https://github.com/craft-ts/craft-ts/commit/6506129a0))

### 🩹 Fixes

- **release:** sync lockfile with the published @craft-ts/dev-tools 0.9.1 ([ffcb360b0](https://github.com/craft-ts/craft-ts/commit/ffcb360b0))

### ❤️ Thank You

- Claude Sonnet 5.5
- Romain

## 0.9.1 (2026-10-14)

### 🚀 Features

- **docs-herbier:** publish the Markdown of each page, llms files and a per-page head ([4f1187dde](https://github.com/craft-ts/craft-ts/commit/4f1187dde))
- **docs-ui:** give headings the ids VitePress gave them, and read {#id} ([1f0caaed7](https://github.com/craft-ts/craft-ts/commit/1f0caaed7))
- **docs-ui:** write each page as the Markdown an agent reads ([527fe53a8](https://github.com/craft-ts/craft-ts/commit/527fe53a8))

### 🩹 Fixes

- **docs-herbier:** scroll to the anchor of a page opened with one ([e1e7e2fc6](https://github.com/craft-ts/craft-ts/commit/e1e7e2fc6))
- **docs-ui:** keep the page's h1 the only one in the HTML ([936b75725](https://github.com/craft-ts/craft-ts/commit/936b75725))
- **docs-ui:** do not time-limit syntax highlighting ([a433112d0](https://github.com/craft-ts/craft-ts/commit/a433112d0))
- **release:** point directory imports at index.js and gate on resolution ([c92d4a84a](https://github.com/craft-ts/craft-ts/commit/c92d4a84a))
- **release:** sync lockfile with the published @craft-ts/dev-tools 0.9.0 ([888a727e1](https://github.com/craft-ts/craft-ts/commit/888a727e1))
- **release:** do not build script-built packages in the imports check ([dc1b5531c](https://github.com/craft-ts/craft-ts/commit/dc1b5531c))

### 🔥 Performance

- **core:** raise one error for a missing provider and remember the security policy ([80f5e1a09](https://github.com/craft-ts/craft-ts/commit/80f5e1a09))
- **docs-herbier:** fetch the search index on the first sign of intent ([6e2b4a907](https://github.com/craft-ts/craft-ts/commit/6e2b4a907))
- **docs-herbier:** serve the author portrait at the size it is drawn ([7358d6e01](https://github.com/craft-ts/craft-ts/commit/7358d6e01))
- **docs-ui:** shrink the logo masks and simplify the contours ([823788597](https://github.com/craft-ts/craft-ts/commit/823788597))

### ❤️ Thank You

- Claude Sonnet 5.5
- Romain

## 0.9.0 (2026-10-13)

### 🚀 Features

- **codemod:** core renames, operator-type hints and a minimal import diff ([dd8042dc8](https://github.com/craft-ts/craft-ts/commit/dd8042dc8))
- **component:** drive a component from one service-aware template ([60d6fbab6](https://github.com/craft-ts/craft-ts/commit/60d6fbab6))
- **component:** lier un membre de service au point d'usage ([2f5ea1e53](https://github.com/craft-ts/craft-ts/commit/2f5ea1e53))
- **component:** export and replay debug sessions ([0b1f9b0ad](https://github.com/craft-ts/craft-ts/commit/0b1f9b0ad))
- **component:** require session recording opt-in ([7ecf75c1e](https://github.com/craft-ts/craft-ts/commit/7ecf75c1e))
- **core:** add hash location routing ([#12](https://github.com/craft-ts/craft-ts/pull/12))
- **core:** expose a craftService's named primitives, forbid return ([e0feb673c](https://github.com/craft-ts/craft-ts/commit/e0feb673c))
- **core:** craftExpose exposes any value on a craftService ([17fda6118](https://github.com/craft-ts/craft-ts/commit/17fda6118))
- **core:** accept service property shortcuts in insertFormSubmit ([56b1a90e6](https://github.com/craft-ts/craft-ts/commit/56b1a90e6))
- **core:** deep service shortcuts that read reactive members ([b2e04c293](https://github.com/craft-ts/craft-ts/commit/b2e04c293))
- **core:** keep reload private to insertions ([8ec219c77](https://github.com/craft-ts/craft-ts/commit/8ec219c77))
- **demo-stream:** a real app exercising typed streams and their observability ([43a3a384e](https://github.com/craft-ts/craft-ts/commit/43a3a384e))
- **demo-stream:** style the demo with the design system ([01b0069d5](https://github.com/craft-ts/craft-ts/commit/01b0069d5))
- **dev-tools:** migrate-service-auto-expose codemod ([dd78ceaba](https://github.com/craft-ts/craft-ts/commit/dd78ceaba))
- **dev-tools:** no-craft-service-return and primitive name-match rules ([ec4c8977b](https://github.com/craft-ts/craft-ts/commit/ec4c8977b))
- **dev-tools:** tell a reactive read from an action in no-imperative-template-action-chain ([fc3d38ef2](https://github.com/craft-ts/craft-ts/commit/fc3d38ef2))
- **dev-tools:** link every service read in the graph and warn on unused services ([618bd93f0](https://github.com/craft-ts/craft-ts/commit/618bd93f0))
- **dev-tools:** link every service read in the graph and warn on unused services ([1d11ecb94](https://github.com/craft-ts/craft-ts/commit/1d11ecb94))
- **docs-herbier:** the docs drawn with docs-ui, next to the VitePress site ([44d2d34c2](https://github.com/craft-ts/craft-ts/commit/44d2d34c2))
- **docs-herbier:** move between pages without loading them ([be80d1f6f](https://github.com/craft-ts/craft-ts/commit/be80d1f6f))
- **docs-ui:** documentation components baseline (renamed from storm-ui) ([ba3898836](https://github.com/craft-ts/craft-ts/commit/ba3898836))
- **docs-ui:** Herbier foundation, icons, and restyled callout, code and prose ([06a8bc418](https://github.com/craft-ts/craft-ts/commit/06a8bc418))
- **docs-ui:** button, icon button, badge and kbd ([a8bb602e9](https://github.com/craft-ts/craft-ts/commit/a8bb602e9))
- **docs-ui:** navigation, tabs, copy button and code groups ([99ccabb20](https://github.com/craft-ts/craft-ts/commit/99ccabb20))
- **docs-ui:** field, switch, toast, dialog, menu and tooltip ([347801fa6](https://github.com/craft-ts/craft-ts/commit/347801fa6))
- **docs-ui:** layout, home, 404, search, footer, decor and site model ([ae7eaa20c](https://github.com/craft-ts/craft-ts/commit/ae7eaa20c))
- **docs-ui:** lint presets, preview harness, layout fixes ([7da34ff1e](https://github.com/craft-ts/craft-ts/commit/7da34ff1e))
- **docs-ui:** site model, node entry, modal dialog fix, plan status ([562ad14b3](https://github.com/craft-ts/craft-ts/commit/562ad14b3))
- **docs-ui:** seasonal variants of Herbier, chosen like the light/dark mode ([6b646bf4e](https://github.com/craft-ts/craft-ts/commit/6b646bf4e))
- **docs-ui:** the craft-ts logo, recoloured by season and by day or night ([7a005c346](https://github.com/craft-ts/craft-ts/commit/7a005c346))
- **docs-ui:** draw the craft-ts logo from its own pixels, with real gradients ([ed232c748](https://github.com/craft-ts/craft-ts/commit/ed232c748))
- **stream:** typed streams replacing RxJS, Effect adapters and migration codemod ([2e920b116](https://github.com/craft-ts/craft-ts/commit/2e920b116))
- **stream:** observability hooks for typed streams ([8c44676df](https://github.com/craft-ts/craft-ts/commit/8c44676df))
- **stream:** traceStage operator to mark pipeline points in traces ([4d8f365c6](https://github.com/craft-ts/craft-ts/commit/4d8f365c6))
- **stream:** aggregate, emptiness, forkJoin, partition and other missing RxJS operators ([76643c32b](https://github.com/craft-ts/craft-ts/commit/76643c32b))
- **stream:** audit, sampleTime, delayWhen and codemod coverage for the new operators ([c0c8d631b](https://github.com/craft-ts/craft-ts/commit/c0c8d631b))
- **stream-effect:** craftTemporalClock — one clock for craft and Effect ([f3c62e7e3](https://github.com/craft-ts/craft-ts/commit/f3c62e7e3))

### 🩹 Fixes

- migrate demo and review app services to exposed APIs ([a69fe9e03](https://github.com/craft-ts/craft-ts/commit/a69fe9e03))
- make the merged branch typecheck, lint and test clean ([7c6ffcdc7](https://github.com/craft-ts/craft-ts/commit/7c6ffcdc7))
- prepare Craft 0.9.0 release gates ([73794adc4](https://github.com/craft-ts/craft-ts/commit/73794adc4))
- clear Craft 0.9.0 release gates ([2f44fa1a7](https://github.com/craft-ts/craft-ts/commit/2f44fa1a7))
- restore typed template testing and mutation insertion ([0115fc740](https://github.com/craft-ts/craft-ts/commit/0115fc740))
- declare mutation computations in owner generator ([36a17e2cb](https://github.com/craft-ts/craft-ts/commit/36a17e2cb))
- keep menu and quickstart views reactive ([f77f3e430](https://github.com/craft-ts/craft-ts/commit/f77f3e430))
- unblock release checks for pagination and pnpm ([b5684e4f0](https://github.com/craft-ts/craft-ts/commit/b5684e4f0))
- order dependent typechecks in release preflight ([3afc9c35c](https://github.com/craft-ts/craft-ts/commit/3afc9c35c))
- **attestation-app:** enforce ESLint and architecture rules ([34bf6473c](https://github.com/craft-ts/craft-ts/commit/34bf6473c))
- **component:** start session recording at app launch ([ca25e3664](https://github.com/craft-ts/craft-ts/commit/ca25e3664))
- **core:** give each scope its own service inputs ([3bc95397e](https://github.com/craft-ts/craft-ts/commit/3bc95397e))
- **core:** slot helpers yield never, untyped exposure names its cause ([0f341dffb](https://github.com/craft-ts/craft-ts/commit/0f341dffb))
- **core:** on$ takes a service exposing one source, inputs yield read requests ([99012c92f](https://github.com/craft-ts/craft-ts/commit/99012c92f))
- **core:** publish a router outlet change as one step ([208fe2db0](https://github.com/craft-ts/craft-ts/commit/208fe2db0))
- **core:** publish a form field change as one step ([0036706d9](https://github.com/craft-ts/craft-ts/commit/0036706d9))
- **core:** follow the URL in queryParams as one step ([2559c6d09](https://github.com/craft-ts/craft-ts/commit/2559c6d09))
- **core:** replace the records of a resourceById as one step ([1a8d24eee](https://github.com/craft-ts/craft-ts/commit/1a8d24eee))
- **core:** record a machine moment and move its cursor as one step ([842515181](https://github.com/craft-ts/craft-ts/commit/842515181))
- **core:** keep injected services internal by default ([d039a855d](https://github.com/craft-ts/craft-ts/commit/d039a855d))
- **core:** restore typed shortcut and test behavior ([83ad76014](https://github.com/craft-ts/craft-ts/commit/83ad76014))
- **demo-ssr:** follow the transfer addresses the service scope adds ([e857c4f35](https://github.com/craft-ts/craft-ts/commit/e857c4f35))
- **dev-tools:** read the template where a component now keeps it ([2cf940e50](https://github.com/craft-ts/craft-ts/commit/2cf940e50))
- **dev-tools:** two more rules were reading declarations as bindings ([c14b1a3cd](https://github.com/craft-ts/craft-ts/commit/c14b1a3cd))
- **dev-tools:** only consume craftComputed imported from core ([d27ae6909](https://github.com/craft-ts/craft-ts/commit/d27ae6909))
- **dev-tools:** primitive unwrap sees through type assertions ([9f799af59](https://github.com/craft-ts/craft-ts/commit/9f799af59))
- **dev-tools:** route verification fixture uses a generator service ([e09b09791](https://github.com/craft-ts/craft-ts/commit/e09b09791))
- **dev-tools:** dependency graph sees primitives through craftPrivate/craftUse ([43f64191c](https://github.com/craft-ts/craft-ts/commit/43f64191c))
- **dev-tools:** scaffolders emit services without return ([a4bd2efd3](https://github.com/craft-ts/craft-ts/commit/a4bd2efd3))
- **docs-ui:** a closed search dialog no longer shows at the foot of the page ([16b6aae29](https://github.com/craft-ts/craft-ts/commit/16b6aae29))
- **docs-ui:** light a single section in the top bar ([2b6bb4420](https://github.com/craft-ts/craft-ts/commit/2b6bb4420))
- **docs-ui:** a menu row states its own face, so a button row is not grey ([c0b29bb5d](https://github.com/craft-ts/craft-ts/commit/c0b29bb5d))
- **release:** sync lockfile with published packages ([fc53884f6](https://github.com/craft-ts/craft-ts/commit/fc53884f6))

### ❤️ Thank You

- Claude Opus 5
- Claude Opus 5.5
- Claude Sonnet 5.5
- Romain
- RomainDood

## 0.8.8 (2026-09-25)

### 🚀 Features

- **dev-tools:** add deterministic architecture organizer ([b807f2dc4](https://github.com/craft-ts/craft-ts/commit/b807f2dc4))
- **review:** attest folder layout proposals ([e2d04c9f2](https://github.com/craft-ts/craft-ts/commit/e2d04c9f2))
- **style:** make the design system the only way to style a component ([d61cbe40d](https://github.com/craft-ts/craft-ts/commit/d61cbe40d))
- **style:** migrate quickstart-effect, demo-ssr and the server-function demo ([94cf45a17](https://github.com/craft-ts/craft-ts/commit/94cf45a17))
- **style:** migrate demo-effect and demo to the design system ([e653c6971](https://github.com/craft-ts/craft-ts/commit/e653c6971))
- **style:** migrate the review app to the design system ([a068f2155](https://github.com/craft-ts/craft-ts/commit/a068f2155))
- **style:** generate projects that style only through @craft-ts/style ([07c4e8bcc](https://github.com/craft-ts/craft-ts/commit/07c4e8bcc))

### 🩹 Fixes

- restore release checks and starter variants ([6b6ed8089](https://github.com/craft-ts/craft-ts/commit/6b6ed8089))
- **release:** discard generated check snapshots ([a0da645f4](https://github.com/craft-ts/craft-ts/commit/a0da645f4))
- **review:** break bootstrap service cycles ([a0e3e991e](https://github.com/craft-ts/craft-ts/commit/a0e3e991e))
- **review:** do not pre-transform modules in the review server ([7f4327d26](https://github.com/craft-ts/craft-ts/commit/7f4327d26))
- **review-app:** resolve architecture checks ([96ca70b39](https://github.com/craft-ts/craft-ts/commit/96ca70b39))
- **review-app:** stabilize capture checks ([974b5364b](https://github.com/craft-ts/craft-ts/commit/974b5364b))
- **style:** isolate example test dependency ([a3d60c734](https://github.com/craft-ts/craft-ts/commit/a3d60c734))
- **style-testing:** omit app tests from package assets ([e764e970c](https://github.com/craft-ts/craft-ts/commit/e764e970c))

### ❤️ Thank You

- Claude Opus 5.5
- Romain

## 0.8.7 (2026-09-16)

### 🚀 Features

- expand generated project attestation configuration ([071cdc195](https://github.com/craft-ts/craft-ts/commit/071cdc195))
- **cli:** craft agents sync for projects created earlier ([8fa6e0cf4](https://github.com/craft-ts/craft-ts/commit/8fa6e0cf4))
- **create:** ship the graph MCP skill and a graph script in generated projects ([be0a3402e](https://github.com/craft-ts/craft-ts/commit/be0a3402e))
- **create:** point Claude Code at the graph before a Grep ([8274b58ac](https://github.com/craft-ts/craft-ts/commit/8274b58ac))
- **create:** name the graph tools for Codex, Cursor and Gemini too ([bd307ea26](https://github.com/craft-ts/craft-ts/commit/bd307ea26))
- **dev-tools:** per-node graph metrics, hotspots and metric thresholds ([647063381](https://github.com/craft-ts/craft-ts/commit/647063381))
- **dev-tools:** graph report and architectureViolations ([a418e59d2](https://github.com/craft-ts/craft-ts/commit/a418e59d2))
- **dev-tools:** coverage per node and per route ([edea533f8](https://github.com/craft-ts/craft-ts/commit/edea533f8))
- **dev-tools:** node documentation and an enriched graph explorer ([770f60802](https://github.com/craft-ts/craft-ts/commit/770f60802))
- **graph-mcp:** query the dependency graph from external projects ([3d8bda266](https://github.com/craft-ts/craft-ts/commit/3d8bda266))

### 🩹 Fixes

- preserve named elements through field directives ([f4719ac37](https://github.com/craft-ts/craft-ts/commit/f4719ac37))
- **cli:** read 'would create' in the agents sync dry run ([dc77303c6](https://github.com/craft-ts/craft-ts/commit/dc77303c6))

### 🔥 Performance

- **dev-tools:** index property accesses once for primitive method usage edges ([79a1fc804](https://github.com/craft-ts/craft-ts/commit/79a1fc804))

### ❤️ Thank You

- Claude Opus 5
- Romain

## 0.8.6 (2026-09-13)

### 🩹 Fixes

- make webhook context release-safe ([17c4e27a3](https://github.com/craft-ts/craft-ts/commit/17c4e27a3))

### ❤️ Thank You

- Romain

## 0.8.5 (2026-09-13)

### 🩹 Fixes

- **security:** ignore HTML comparisons in release check ([dc0f4f50f](https://github.com/craft-ts/craft-ts/commit/dc0f4f50f))

### ❤️ Thank You

- Romain

## 0.8.4 (2026-09-11)

### 🚀 Features

- add unified attestation devtool ([e06849b65](https://github.com/craft-ts/craft-ts/commit/e06849b65))
- **attest:** stable graph identity, code slices, and the attestation ledger ([f1622a10d](https://github.com/craft-ts/craft-ts/commit/f1622a10d))
- **attest:** the CLI, the layout digest, and the first human loop ([f9abecf8e](https://github.com/craft-ts/craft-ts/commit/f9abecf8e))
- **attest:** i18n axes, the browser suite, docs and the recorded measurements ([21e335ce4](https://github.com/craft-ts/craft-ts/commit/21e335ce4))
- **attest:** close the loop from a real route to a written verdict ([c4a986a96](https://github.com/craft-ts/craft-ts/commit/c4a986a96))
- **attest:** derive obligations from component templates ([f52452879](https://github.com/craft-ts/craft-ts/commit/f52452879))
- **review:** type the rejection, and refuse one filed on the wrong subject ([512e9fb94](https://github.com/craft-ts/craft-ts/commit/512e9fb94))
- **review:** drive the frozen document from outside it ([df7b58071](https://github.com/craft-ts/craft-ts/commit/df7b58071))
- **review:** show the page as it is, and say which part is being judged ([57b865db1](https://github.com/craft-ts/craft-ts/commit/57b865db1))
- **review:** three columns, and one reason that can point at several groups ([c39e93b78](https://github.com/craft-ts/craft-ts/commit/c39e93b78))
- **review:** references are chips in the reason, and say what they point at ([e83a8ef1e](https://github.com/craft-ts/craft-ts/commit/e83a8ef1e))
- **review:** English and French, light and dark, both taken from the machine first ([4d5fc3cc4](https://github.com/craft-ts/craft-ts/commit/4d5fc3cc4))
- **review:** selecting is referencing, and every control says what it does ([e4b77d3ae](https://github.com/craft-ts/craft-ts/commit/e4b77d3ae))
- **style:** add contrast analysis tooling ([70bfdcebc](https://github.com/craft-ts/craft-ts/commit/70bfdcebc))
- **style-testing:** capture the region, and say what nobody could see ([42d45c120](https://github.com/craft-ts/craft-ts/commit/42d45c120))
- **style-testing:** freeze the page at the moment it was measured ([119f84e29](https://github.com/craft-ts/craft-ts/commit/119f84e29))

### 🩹 Fixes

- unblock release validation ([39f908397](https://github.com/craft-ts/craft-ts/commit/39f908397))
- handle long press events consistently ([17e7d50e3](https://github.com/craft-ts/craft-ts/commit/17e7d50e3))
- **attest:** close a false negative found by running the plan's own check ([c1aae2d4d](https://github.com/craft-ts/craft-ts/commit/c1aae2d4d))
- **review:** name the controls, match the palette, say what went wrong ([7f1fa2fb2](https://github.com/craft-ts/craft-ts/commit/7f1fa2fb2))
- **review:** judge the card on screen, and say what the outlines mean ([3a70ee004](https://github.com/craft-ts/craft-ts/commit/3a70ee004))
- **review:** make "fit to window" fit the window ([a13684166](https://github.com/craft-ts/craft-ts/commit/a13684166))
- **review:** lift what is covering the component, and say what that is ([05af23d60](https://github.com/craft-ts/craft-ts/commit/05af23d60))
- **review:** stop imposing a colour scheme on the replay, and thin the card ([44fbaa7be](https://github.com/craft-ts/craft-ts/commit/44fbaa7be))

### ❤️ Thank You

- Claude Opus 5
- Romain

## 0.8.3 (2026-09-04)

### 🚀 Features

- strengthen primitive method architecture checks ([dea0f04aa](https://github.com/craft-ts/craft-ts/commit/dea0f04aa))

### 🩹 Fixes

- make demo action methods context-specific ([c2c5cc334](https://github.com/craft-ts/craft-ts/commit/c2c5cc334))

### ❤️ Thank You

- Romain

## 0.8.2 (2026-09-04)

### 🚀 Features

- update runtime and tooling compatibility ([1564697ae](https://github.com/craft-ts/craft-ts/commit/1564697ae))

### 🩹 Fixes

- enforce URL-backed resource params in starters ([cbc3f623e](https://github.com/craft-ts/craft-ts/commit/cbc3f623e))
- unblock 0.8.2 release checks ([0845774b6](https://github.com/craft-ts/craft-ts/commit/0845774b6))

### ❤️ Thank You

- Romain

## 0.8.1 (2026-09-01)

### 🚀 Features

- **dev-tools:** detect state-backed resource params ([1783c1f42](https://github.com/craft-ts/craft-ts/commit/1783c1f42))
- **dev-tools:** enforce primitive method usage architecture ([14163b211](https://github.com/craft-ts/craft-ts/commit/14163b211))
- **eslint:** require components for exported node factories ([48f9ef009](https://github.com/craft-ts/craft-ts/commit/48f9ef009))

### 🩹 Fixes

- **demo-effect:** use distinct title input methods ([52372e283](https://github.com/craft-ts/craft-ts/commit/52372e283))
- **release:** keep workspace lockfile installable ([fb9299755](https://github.com/craft-ts/craft-ts/commit/fb9299755))
- **server-function:** expose public user error status ([34846032b](https://github.com/craft-ts/craft-ts/commit/34846032b))

### ❤️ Thank You

- Romain

## 0.8.0 (2026-08-30)

### 🚀 Features

- Enhance craft-service with provided input handling and branded service providers ([e3507f898](https://github.com/craft-ts/craft-ts/commit/e3507f898))
- add demo component for sending context to AI ([296c10eb5](https://github.com/craft-ts/craft-ts/commit/296c10eb5))
- add track functionality for dependency management in craftService ([56009ea07](https://github.com/craft-ts/craft-ts/commit/56009ea07))
- enhance route and service handling with typed providers and yield support ([c36489c38](https://github.com/craft-ts/craft-ts/commit/c36489c38))
- add route providers documentation and enhance abstract service functionality ([8c3a4dbcd](https://github.com/craft-ts/craft-ts/commit/8c3a4dbcd))
- implement generator-based redirectTo for type-safe dependency tracking in routes ([8223b4e27](https://github.com/craft-ts/craft-ts/commit/8223b4e27))
- introduce craftGen for reusable generator factories and enhance routing guards ([45e8f398f](https://github.com/craft-ts/craft-ts/commit/45e8f398f))
- enhance routing guards to support observables and async results ([6b2a77093](https://github.com/craft-ts/craft-ts/commit/6b2a77093))
- update version to 0.5.1-beta.0 in package.json ([5b2cace79](https://github.com/craft-ts/craft-ts/commit/5b2cace79))
- add per-file DI checks and ESLint workflow documentation ([f097662a7](https://github.com/craft-ts/craft-ts/commit/f097662a7))
- add yieldable template contracts ([da8ebf169](https://github.com/craft-ts/craft-ts/commit/da8ebf169))
- add fine-grained component reactivity ([31c1a78a6](https://github.com/craft-ts/craft-ts/commit/31c1a78a6))
- render Craft nodes through a native DOM adapter ([316c73908](https://github.com/craft-ts/craft-ts/commit/316c73908))
- run craftHttpClient on fetch ([97cc30f69](https://github.com/craft-ts/craft-ts/commit/97cc30f69))
- run craft reactivity on alien-signals ([77d2023cf](https://github.com/craft-ts/craft-ts/commit/77d2023cf))
- replace Angular EnvironmentInjector with CraftInjector ([57ababc6c](https://github.com/craft-ts/craft-ts/commit/57ababc6c))
- replace Angular Router with a Craft history matcher ([de4b1b854](https://github.com/craft-ts/craft-ts/commit/de4b1b854))
- list reloading page clients so agents can see ghosts ([c18641310](https://github.com/craft-ts/craft-ts/commit/c18641310))
- drop Angular peers from core and ship @craft-ng/angular ([e508a56ab](https://github.com/craft-ts/craft-ts/commit/e508a56ab))
- delete the Angular island and run the core suite without Angular ([2820439c1](https://github.com/craft-ts/craft-ts/commit/2820439c1))
- boot, build and serve the demo without Angular ([de1808c8d](https://github.com/craft-ts/craft-ts/commit/de1808c8d))
- add Effect server function architecture demo ([ef34067eb](https://github.com/craft-ts/craft-ts/commit/ef34067eb))
- enforce Effect v4 diagnostics ([d4147d7d9](https://github.com/craft-ts/craft-ts/commit/d4147d7d9))
- detect server functions defined outside \*.fn-serveur.ts files ([454e6ef0d](https://github.com/craft-ts/craft-ts/commit/454e6ef0d))
- add SSR and hydration runtime ([803b66a05](https://github.com/craft-ts/craft-ts/commit/803b66a05))
- pass npm OTP during release ([10b7c4c6f](https://github.com/craft-ts/craft-ts/commit/10b7c4c6f))
- make craftMiddleware yieldable ([59c24215d](https://github.com/craft-ts/craft-ts/commit/59c24215d))
- seal level 2 and record the matrix of the design system ([e80bcffc3](https://github.com/craft-ts/craft-ts/commit/e80bcffc3))
- context obligations that stop the build — wave 3, tasks 23 to 26 ([721d90c0e](https://github.com/craft-ts/craft-ts/commit/721d90c0e))
- style queries from the CLI and from MCP — wave 4, task 29 ([9d98b4963](https://github.com/craft-ts/craft-ts/commit/9d98b4963))
- **component:** merge component host properties ([099883b95](https://github.com/craft-ts/craft-ts/commit/099883b95))
- **component:** infer Angular directive inputs from node props ([50546af64](https://github.com/craft-ts/craft-ts/commit/50546af64))
- **component:** support configured Angular directive pipes ([e1076eb9b](https://github.com/craft-ts/craft-ts/commit/e1076eb9b))
- **component:** add scoped style registry and customization docs ([55f64325e](https://github.com/craft-ts/craft-ts/commit/55f64325e))
- **component:** CSS variables contract for craft components ([dc6d2e8ab](https://github.com/craft-ts/craft-ts/commit/dc6d2e8ab))
- **component:** settledValue + pendingBlock, type-safe suspension ([15a77abae](https://github.com/craft-ts/craft-ts/commit/15a77abae))
- **component:** pendingBlock reloading slot, and reliable boundary recovery ([7dbf7675f](https://github.com/craft-ts/craft-ts/commit/7dbf7675f))
- **component:** add fieldControl a11y prop bundles ([0b24c0210](https://github.com/craft-ts/craft-ts/commit/0b24c0210))
- **component:** add disclosureControl ARIA linking ([c775e3394](https://github.com/craft-ts/craft-ts/commit/c775e3394))
- **component:** add buttonControl with opt-in keepFocusable ([27f80e66b](https://github.com/craft-ts/craft-ts/commit/27f80e66b))
- **component:** keep liveRegion mounted as an optional landmark ([db7403eaf](https://github.com/craft-ts/craft-ts/commit/db7403eaf))
- **component:** add getByRole and getByLabel template queries ([d0aacf433](https://github.com/craft-ts/craft-ts/commit/d0aacf433))
- **component:** add clickFocus for gesture-sync focusing ([410cf0067](https://github.com/craft-ts/craft-ts/commit/410cf0067))
- **component:** propagate contract channels through every node ([b489b88b5](https://github.com/craft-ts/craft-ts/commit/b489b88b5))
- **component:** add scheduled each rendering ([2d7833b5c](https://github.com/craft-ts/craft-ts/commit/2d7833b5c))
- **core:** infrastructure CraftPrimitiveGen + craftUse ([03e2fc658](https://github.com/craft-ts/craft-ts/commit/03e2fc658))
- ⚠️ **core:** state/query/mutation/asyncProcess/queryParam retournent un générateur ([847ae73c5](https://github.com/craft-ts/craft-ts/commit/847ae73c5))
- ⚠️ **core:** suppression de track() ([f8780ce67](https://github.com/craft-ts/craft-ts/commit/f8780ce67))
- **core:** re-run loader on every imperative method call ([d72118d90](https://github.com/craft-ts/craft-ts/commit/d72118d90))
- **core:** add craftLazy for lazy service imports; rename untilSettled → craftUntilSettled ([c23c61696](https://github.com/craft-ts/craft-ts/commit/c23c61696))
- **core:** add craftMatch for exhaustive literal-union pattern matching ([1b2197c5e](https://github.com/craft-ts/craft-ts/commit/1b2197c5e))
- **core:** add Craft runtime registry ([02181eac5](https://github.com/craft-ts/craft-ts/commit/02181eac5))
- **core:** add Standard Schema validation primitives ([dfe47a4d2](https://github.com/craft-ts/craft-ts/commit/dfe47a4d2))
- **core:** add typed insertion pipes ([79d0ec936](https://github.com/craft-ts/craft-ts/commit/79d0ec936))
- **core:** sync document lang and dir through BrowserDocument ([b65847b5f](https://github.com/craft-ts/craft-ts/commit/b65847b5f))
- **core:** carry opaque contract channels through the vnode ([1460885ce](https://github.com/craft-ts/craft-ts/commit/1460885ce))
- **core:** craftStateMachine ([d6b5a6f51](https://github.com/craft-ts/craft-ts/commit/d6b5a6f51))
- **core:** accept bare transitions without transitionSetup ([04410fcd7](https://github.com/craft-ts/craft-ts/commit/04410fcd7))
- **core:** addressable primitive registry ([cc4cab6f0](https://github.com/craft-ts/craft-ts/commit/cc4cab6f0))
- **core:** machine history and back navigation ([da6c755c9](https://github.com/craft-ts/craft-ts/commit/da6c755c9))
- **core:** persist a machine history across a reload ([58ade6b3d](https://github.com/craft-ts/craft-ts/commit/58ade6b3d))
- **core:** mark replay writes, and stop poisoning unsettled resources ([2ec0e6046](https://github.com/craft-ts/craft-ts/commit/2ec0e6046))
- **core:** freeze a resource's params while its value is being restored ([fdaf15f7a](https://github.com/craft-ts/craft-ts/commit/fdaf15f7a))
- **core:** restore a resource without detaching it from its loader ([6f326bc95](https://github.com/craft-ts/craft-ts/commit/6f326bc95))
- **core:** tell apart hosts that can exist several times ([cace84347](https://github.com/craft-ts/craft-ts/commit/cace84347))
- **core:** do not record a moment identical to the current one ([4b37a5fd2](https://github.com/craft-ts/craft-ts/commit/4b37a5fd2))
- **demo:** add the yield\* Effect example, with a live pump trace ([347aa2df9](https://github.com/craft-ts/craft-ts/commit/347aa2df9))
- **demo:** profile editor state machine example ([273333c9b](https://github.com/craft-ts/craft-ts/commit/273333c9b))
- **demo:** history and back navigation on the profile editor ([84e3af6d3](https://github.com/craft-ts/craft-ts/commit/84e3af6d3))
- **demo:** one state machine per row ([94f743ede](https://github.com/craft-ts/craft-ts/commit/94f743ede))
- **demo:** a mini design system built on @craft-ts/style ([a649c2055](https://github.com/craft-ts/craft-ts/commit/a649c2055))
- **demo-effect:** route the sync/async members example and unblock syncEffect ([8f1349442](https://github.com/craft-ts/craft-ts/commit/8f1349442))
- **dev-tools:** codemod migrate-primitive-generators ([25c08b7a1](https://github.com/craft-ts/craft-ts/commit/25c08b7a1))
- **dev-tools:** règle require-primitive-generator-unwrap + maj des codemods ([3655a7e44](https://github.com/craft-ts/craft-ts/commit/3655a7e44))
- **dev-tools:** add template migration tooling ([5e2ae2ebd](https://github.com/craft-ts/craft-ts/commit/5e2ae2ebd))
- **dev-tools:** enforce Craft HTTP transports ([a75157c47](https://github.com/craft-ts/craft-ts/commit/a75157c47))
- **dev-tools:** forbid Angular input output APIs ([4a37fd954](https://github.com/craft-ts/craft-ts/commit/4a37fd954))
- **dev-tools:** enforce yielded resource triggers ([2c240a813](https://github.com/craft-ts/craft-ts/commit/2c240a813))
- **dev-tools:** prevent colocated craft services and components ([f6ee5d329](https://github.com/craft-ts/craft-ts/commit/f6ee5d329))
- **dev-tools:** extend architecture graph backends ([cd59da6e5](https://github.com/craft-ts/craft-ts/commit/cd59da6e5))
- **dev-tools:** make craftStateMachine a host in the dependency graph ([8f62caaee](https://github.com/craft-ts/craft-ts/commit/8f62caaee))
- **dev-tools:** style nodes in the graph, and the predicates over them ([f1d99ed67](https://github.com/craft-ts/craft-ts/commit/f1d99ed67))
- **dev-tools:** limit craft declarations per file ([2000dc3ea](https://github.com/craft-ts/craft-ts/commit/2000dc3ea))
- **effect:** wave-0 throwaway prototype — yield\* Effect in the craft pump ([cfdbaa49b](https://github.com/craft-ts/craft-ts/commit/cfdbaa49b))
- **effect:** wave 2 — the @craft-ts/effect bridge, on Effect v4 ([d26970345](https://github.com/craft-ts/craft-ts/commit/d26970345))
- **effect:** wave 3, and close the 2.6 scope leak ([39a4e7157](https://github.com/craft-ts/craft-ts/commit/39a4e7157))
- **effect:** close finding 0.1-b — Effect errors checked at compile time ([407eb146f](https://github.com/craft-ts/craft-ts/commit/407eb146f))
- **effect:** task 3.3 — fine dependency-graph edges, completing wave 3 ([0b088eb9e](https://github.com/craft-ts/craft-ts/commit/0b088eb9e))
- ⚠️ **effect:** task 1.4 — service scope becomes providedIn ([f5b19d144](https://github.com/craft-ts/craft-ts/commit/f5b19d144))
- ⚠️ **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4e](https://github.com/craft-ts/craft-ts/commit/d81618e4e))
- **effect:** add Effect-aware Craft adapters ([3a0372526](https://github.com/craft-ts/craft-ts/commit/3a0372526))
- **effect:** add Effect quickstart and adapter boundaries ([395b28801](https://github.com/craft-ts/craft-ts/commit/395b28801))
- **effect:** restrict Effect usage to loaders ([f5fe9d051](https://github.com/craft-ts/craft-ts/commit/f5fe9d051))
- **effect:** computedEffect becomes the Effect counterpart of craftComputed ([0aded2d30](https://github.com/craft-ts/craft-ts/commit/0aded2d30))
- **forms:** type submit exception rules ([608753c08](https://github.com/craft-ts/craft-ts/commit/608753c08))
- **forms:** support composed field insertions ([9dff8d8cb](https://github.com/craft-ts/craft-ts/commit/9dff8d8cb))
- **forms:** enforce grouped exception handling ([d807b88ea](https://github.com/craft-ts/craft-ts/commit/d807b88ea))
- **graph:** polish dependency graph visualization ([fa25d06d8](https://github.com/craft-ts/craft-ts/commit/fa25d06d8))
- **mcp:** ship a consumer MCP server, Agent Skills, and llms.txt ([690579d04](https://github.com/craft-ts/craft-ts/commit/690579d04))
- **mcp:** treat architecture tests as the agent graph contract ([e48effa3f](https://github.com/craft-ts/craft-ts/commit/e48effa3f))
- **release:** add local multi-repo release command ([1ba043621](https://github.com/craft-ts/craft-ts/commit/1ba043621))
- **release:** actionable git sync errors with fix commands ([e5892e6f3](https://github.com/craft-ts/craft-ts/commit/e5892e6f3))
- **routes:** implement exhaustive route exception handling and child route mounting checks ([9bb55e54e](https://github.com/craft-ts/craft-ts/commit/9bb55e54e))
- **routes:** make guarded data yieldable ([dddcd437c](https://github.com/craft-ts/craft-ts/commit/dddcd437c))
- **server-functions:** client boundary V2 — client middleware, client context, craftHandshake ([ec044d1a7](https://github.com/craft-ts/craft-ts/commit/ec044d1a7))
- **server-functions:** craftHandshakeMiddleware remplace requireClientDI ([83e1ddd9f](https://github.com/craft-ts/craft-ts/commit/83e1ddd9f))
- **style:** sketch the design system so the API problems surface now ([ae7e5901b](https://github.com/craft-ts/craft-ts/commit/ae7e5901b))
- **style:** turn the sketch into the package — wave 1 of the plan ([bf23cdae3](https://github.com/craft-ts/craft-ts/commit/bf23cdae3))
- **style:** seal level 1 with lint rules and migrate the witness component ([d5a422bd4](https://github.com/craft-ts/craft-ts/commit/d5a422bd4))
- **style:** the axis vocabulary — wave 2, tasks 12 to 14 ([cc1cb6bcd](https://github.com/craft-ts/craft-ts/commit/cc1cb6bcd))
- **style:** the axis budget and the branch sum — wave 2 complete ([fd112467f](https://github.com/craft-ts/craft-ts/commit/fd112467f))
- **style-testing:** the visual matrix — wave 2, tasks 17 to 20 ([92f23fc6d](https://github.com/craft-ts/craft-ts/commit/92f23fc6d))
- **tooling:** add local log server and logs MCP server ([70849b684](https://github.com/craft-ts/craft-ts/commit/70849b684))

### 🩹 Fixes

- using afterRecomputation with readonly source ([ae220a7a3](https://github.com/craft-ts/craft-ts/commit/ae220a7a3))
- improve documentation clarity and correct typos across multiple files ([52859fb64](https://github.com/craft-ts/craft-ts/commit/52859fb64))
- preserve demo template input state ([29efc15e6](https://github.com/craft-ts/craft-ts/commit/29efc15e6))
- stop leaking Angular types from craft public indexes ([1fcc0de6a](https://github.com/craft-ts/craft-ts/commit/1fcc0de6a))
- keep SignalSource yieldable and HostSignal readonly ([4568fc9a3](https://github.com/craft-ts/craft-ts/commit/4568fc9a3))
- keep defer interaction listening on non-element parents ([4009ed18b](https://github.com/craft-ts/craft-ts/commit/4009ed18b))
- preserve HTTP error status and repeated query params ([029955af7](https://github.com/craft-ts/craft-ts/commit/029955af7))
- connect Craft and Angular reactive graphs ([57a6deade](https://github.com/craft-ts/craft-ts/commit/57a6deade))
- preserve Angular signal consumers during Craft swap ([970da1484](https://github.com/craft-ts/craft-ts/commit/970da1484))
- retrace mixed Angular and Craft effect graphs ([b3e81262d](https://github.com/craft-ts/craft-ts/commit/b3e81262d))
- lazy Craft-to-Angular computed invalidation ([032b0a78f](https://github.com/craft-ts/craft-ts/commit/032b0a78f))
- evaluate craftComputed once per invalidation ([754254a37](https://github.com/craft-ts/craft-ts/commit/754254a37))
- recover thrown craftComputed and restore craftWatch options ([b88138a25](https://github.com/craft-ts/craft-ts/commit/b88138a25))
- restore Angular injection context in host injector run ([c34846c4e](https://github.com/craft-ts/craft-ts/commit/c34846c4e))
- keep interpreter queries and derived readers live ([7e3ca19ca](https://github.com/craft-ts/craft-ts/commit/7e3ca19ca))
- destroy linked Craft watches and finish TestBed migration ([d6566282f](https://github.com/craft-ts/craft-ts/commit/d6566282f))
- destroy linked Craft watches on resource and form eviction ([0e922b435](https://github.com/craft-ts/craft-ts/commit/0e922b435))
- destroy parallel form field state on eviction ([1e6d676f8](https://github.com/craft-ts/craft-ts/commit/1e6d676f8))
- bind parallel form item injectors to form DestroyRef ([e0cd77c8b](https://github.com/craft-ts/craft-ts/commit/e0cd77c8b))
- drop the page MCP client card on goodbye, not on every socket close ([8f204b85a](https://github.com/craft-ts/craft-ts/commit/8f204b85a))
- target the single ready page tab even when a reloading card remains ([c5c34c8bc](https://github.com/craft-ts/craft-ts/commit/c5c34c8bc))
- assign a new page clientId instead of evicting an already-open tab ([a432f387e](https://github.com/craft-ts/craft-ts/commit/a432f387e))
- treat a silent page WebSocket as reloading via protocol ping ([e5256f192](https://github.com/craft-ts/craft-ts/commit/e5256f192))
- load lazy route components and keep param signals live ([05d0672d0](https://github.com/craft-ts/craft-ts/commit/05d0672d0))
- wait for hello/ok, goodbye on tab close, and back off page MCP reconnects ([71ce4d274](https://github.com/craft-ts/craft-ts/commit/71ce4d274))
- resolve loadChildren and flush view transitions synchronously ([afed71f53](https://github.com/craft-ts/craft-ts/commit/afed71f53))
- keep page MCP navigate optional and destroy the badge on stop ([29947f596](https://github.com/craft-ts/craft-ts/commit/29947f596))
- stop stay loops and query remounts on Craft matches ([f64463a6c](https://github.com/craft-ts/craft-ts/commit/f64463a6c))
- say page targets one ready tab and wire demo navigate for goto ([5827e9132](https://github.com/craft-ts/craft-ts/commit/5827e9132))
- slice Craft matches per nested outlet depth ([61d43048a](https://github.com/craft-ts/craft-ts/commit/61d43048a))
- reuse parent outlets and honor Craft redirects ([52a4584b2](https://github.com/craft-ts/craft-ts/commit/52a4584b2))
- keep in-flight loadComponent across match reuse ([5c6eba9dd](https://github.com/craft-ts/craft-ts/commit/5c6eba9dd))
- close Craft router seam without Angular Router ([450f979ca](https://github.com/craft-ts/craft-ts/commit/450f979ca))
- isolate view-transition state and skipLocationChange url ([6ecb805c5](https://github.com/craft-ts/craft-ts/commit/6ecb805c5))
- clear view-transition state on skip and recover without Angular Router ([2caa38f7c](https://github.com/craft-ts/craft-ts/commit/2caa38f7c))
- subscribe Craft router trace to CRAFT_ROUTER events ([437265811](https://github.com/craft-ts/craft-ts/commit/437265811))
- move remaining Angular islands and restore TestBed tests ([b10e83e34](https://github.com/craft-ts/craft-ts/commit/b10e83e34))
- close Angular island cut without runtime require ([73df561d6](https://github.com/craft-ts/craft-ts/commit/73df561d6))
- restore DestroyRef on the Angular island ([d98612f99](https://github.com/craft-ts/craft-ts/commit/d98612f99))
- restore lib typecheck, CI coverage, and router contracts ([11b78e6e4](https://github.com/craft-ts/craft-ts/commit/11b78e6e4))
- keep TestBed remainder off CI until ngc is green ([8b5814702](https://github.com/craft-ts/craft-ts/commit/8b5814702))
- import CraftPendingComponentHost from @craft-ng/angular ([7fd880ee9](https://github.com/craft-ts/craft-ts/commit/7fd880ee9))
- treat Angular injection context as in-context for craftEffect ([c0fe42425](https://github.com/craft-ts/craft-ts/commit/c0fe42425))
- survive a destroyed Angular host injector and load templates as text ([7dba18049](https://github.com/craft-ts/craft-ts/commit/7dba18049))
- break the core<->angular build cycle and restore the interpreter suite ([56390ed6b](https://github.com/craft-ts/craft-ts/commit/56390ed6b))
- build both packages without Angular in the output ([c0fd44c7d](https://github.com/craft-ts/craft-ts/commit/c0fd44c7d))
- typecheck the demo cleanly ([820abcab7](https://github.com/craft-ts/craft-ts/commit/820abcab7))
- make a bound <select> show the value it is bound to ([ad110b12c](https://github.com/craft-ts/craft-ts/commit/ad110b12c))
- keep server function demo dependency free ([3e1b1b8b2](https://github.com/craft-ts/craft-ts/commit/3e1b1b8b2))
- support first publication after package rename ([aa8e97827](https://github.com/craft-ts/craft-ts/commit/aa8e97827))
- make demo release sync idempotent ([edcd82bef](https://github.com/craft-ts/craft-ts/commit/edcd82bef))
- push release commits before publishing ([a391b5ee5](https://github.com/craft-ts/craft-ts/commit/a391b5ee5))
- stabilize release validation ([caac4c930](https://github.com/craft-ts/craft-ts/commit/caac4c930))
- resume partial package releases ([72cf096bf](https://github.com/craft-ts/craft-ts/commit/72cf096bf))
- sync standalone demo style dependencies ([7ed98948c](https://github.com/craft-ts/craft-ts/commit/7ed98948c))
- allow demo cache reset reload ([3a32ddab3](https://github.com/craft-ts/craft-ts/commit/3a32ddab3))
- make demo architecture release-safe ([ad8f063fb](https://github.com/craft-ts/craft-ts/commit/ad8f063fb))
- infer generator query params correctly ([5e0643923](https://github.com/craft-ts/craft-ts/commit/5e0643923))
- exclude vendored references from nx graph ([1796136b8](https://github.com/craft-ts/craft-ts/commit/1796136b8))
- **architecture:** index fnUntraced Effect operations ([a547dfd15](https://github.com/craft-ts/craft-ts/commit/a547dfd15))
- **component:** accept literal element nodes ([28c752000](https://github.com/craft-ts/craft-ts/commit/28c752000))
- **component:** serialize htmlFor and boolean aria attributes ([2ddc6c2b8](https://github.com/craft-ts/craft-ts/commit/2ddc6c2b8))
- **component:** serialize boolean false on aria attributes ([594fc4314](https://github.com/craft-ts/craft-ts/commit/594fc4314))
- **component:** treat an explicit empty liveRegion label as provided ([1b6d4c104](https://github.com/craft-ts/craft-ts/commit/1b6d4c104))
- **component:** tighten getByRole errors and accessible names ([450eb2d34](https://github.com/craft-ts/craft-ts/commit/450eb2d34))
- **component:** restore RegExp lastIndex after getByRole name match ([85df08f54](https://github.com/craft-ts/craft-ts/commit/85df08f54))
- **component:** hide closed disclosure panels and clear label htmlFor ([5f04420d9](https://github.com/craft-ts/craft-ts/commit/5f04420d9))
- **component:** keep DOM listeners across patches and inherit parent route props ([51d1ae725](https://github.com/craft-ts/craft-ts/commit/51d1ae725))
- **component:** let a pendingBlock survive a synchronous suspension ([428603f00](https://github.com/craft-ts/craft-ts/commit/428603f00))
- **core:** yield insertion state reads and writes ([83c9a18f1](https://github.com/craft-ts/craft-ts/commit/83c9a18f1))
- **core:** attach runtime meta to abstract inject helpers ([aeb0dc240](https://github.com/craft-ts/craft-ts/commit/aeb0dc240))
- **core:** keep the persister independent of effect timing ([aae62441e](https://github.com/craft-ts/craft-ts/commit/aae62441e))
- **core:** keep sibling dependency maps when a primitive has none ([7f30357c0](https://github.com/craft-ts/craft-ts/commit/7f30357c0))
- **core:** close the type holes the spec type-check uncovered ([7b83102b6](https://github.com/craft-ts/craft-ts/commit/7b83102b6))
- **correlation-id:** stop every binding from depending on the correlation id ([eda8dceb0](https://github.com/craft-ts/craft-ts/commit/eda8dceb0))
- **demo:** use craft query status type ([c79a51d0c](https://github.com/craft-ts/craft-ts/commit/c79a51d0c))
- **demo:** keep app start callback synchronous ([c2939da22](https://github.com/craft-ts/craft-ts/commit/c2939da22))
- **demo:** give the pagination demos the boundary they were missing ([d16e4d9c6](https://github.com/craft-ts/craft-ts/commit/d16e4d9c6))
- **demo:** restore the btn class on the pagination buttons ([b287029b5](https://github.com/craft-ts/craft-ts/commit/b287029b5))
- **demo:** pass direct yieldable callback lint ([b77848001](https://github.com/craft-ts/craft-ts/commit/b77848001))
- **demo:** satisfy Craft lint rules ([10ef7a4e2](https://github.com/craft-ts/craft-ts/commit/10ef7a4e2))
- **demo:** allow local filter state in middleware example ([e0e50b3d6](https://github.com/craft-ts/craft-ts/commit/e0e50b3d6))
- **demo:** allow adapter casts in teaching loaders ([e54666bf8](https://github.com/craft-ts/craft-ts/commit/e54666bf8))
- **docs:** keep reactive snippet bindings granular ([a118c458a](https://github.com/craft-ts/craft-ts/commit/a118c458a))
- **effect:** route httpDeps were silently empty after the scope rename ([b8adf7911](https://github.com/craft-ts/craft-ts/commit/b8adf7911))
- **effect:** six more silently-broken type positions, found by sweeping ([1149e617c](https://github.com/craft-ts/craft-ts/commit/1149e617c))
- **effect:** merge main, and purge the old API the compiler could not see ([b1076de2f](https://github.com/craft-ts/craft-ts/commit/b1076de2f))
- **effect:** align examples and starters with Effect patterns ([106b87f4e](https://github.com/craft-ts/craft-ts/commit/106b87f4e))
- **effect:** type todo mutation failures ([7abcef32d](https://github.com/craft-ts/craft-ts/commit/7abcef32d))
- **mutation:** run the loader once per call, on the right params ([e4f1075ae](https://github.com/craft-ts/craft-ts/commit/e4f1075ae))
- **pagination:** keep the previous rows while the next page loads ([d4b416c53](https://github.com/craft-ts/craft-ts/commit/d4b416c53))
- **pagination:** make `state` agree with the rows on screen ([7e26f84ea](https://github.com/craft-ts/craft-ts/commit/7e26f84ea))
- **release:** install dependencies before local builds ([cd65e34ba](https://github.com/craft-ts/craft-ts/commit/cd65e34ba))
- **release:** publish fixed-group packages from dist ([09d60da52](https://github.com/craft-ts/craft-ts/commit/09d60da52))
- **release:** sync internal dependencies and demo tooling ([812fd0e07](https://github.com/craft-ts/craft-ts/commit/812fd0e07))
- **release:** retry npm registry verification ([8fc95908a](https://github.com/craft-ts/craft-ts/commit/8fc95908a))
- **release:** keep correlation tracking disabled in target ([72c35d82d](https://github.com/craft-ts/craft-ts/commit/72c35d82d))
- **release:** disable target log forwarding ([d34036b55](https://github.com/craft-ts/craft-ts/commit/d34036b55))
- **release:** version @craft-ng/mcp from its package.json ([f56c276a9](https://github.com/craft-ts/craft-ts/commit/f56c276a9))
- **release:** allow package-lock.json in the version bump ([bde68e9fd](https://github.com/craft-ts/craft-ts/commit/bde68e9fd))
- **release:** pack @craft-ng/mcp from an absolute path ([f11297394](https://github.com/craft-ts/craft-ts/commit/f11297394))
- **release:** sync Effect demo i18n dependencies ([03e358965](https://github.com/craft-ts/craft-ts/commit/03e358965))
- **release:** sync internal dependency ranges before versioning ([aa3c932fa](https://github.com/craft-ts/craft-ts/commit/aa3c932fa))
- **release:** update workspace lock entries locally ([2585de2a5](https://github.com/craft-ts/craft-ts/commit/2585de2a5))
- **router:** keep the route component alive across a param change ([6d9933048](https://github.com/craft-ts/craft-ts/commit/6d9933048))
- **signals:** stop alien-signals from overruling craft's own semantics ([5c95e956d](https://github.com/craft-ts/craft-ts/commit/5c95e956d))
- **signals:** let a self-referential read stay undefined, not throw ([d11dbe6a9](https://github.com/craft-ts/craft-ts/commit/d11dbe6a9))
- **style:** give the plugin's imports real specifiers ([f9e0d929e](https://github.com/craft-ts/craft-ts/commit/f9e0d929e))

### 🔥 Performance

- **insert-select:** stop a selected item from depending on the whole collection ([21471f16b](https://github.com/craft-ts/craft-ts/commit/21471f16b))

### ⚠️ Breaking Changes

- **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4e](https://github.com/craft-ts/craft-ts/commit/d81618e4e))
  two public API renames.
  craftException({ code }) -> craftException({ \_tag })
  craftService({ scope }) -> craftService({ providedIn })
  Everything the Effect dossier needed is now on one branch: waves 0 through 3,
  finding 0.1-b closed, and the 2.6 scope leak fixed.
  Measured before merging (tools/effect-typecost/bench-wave1.mjs):
  type-check published build -0.00% instantiations; component specs -0.03%;
  effect specs -0.04% (marginally CHEAPER, because
  EffectExceptionOf collapsed from a transposition to the
  identity once craft adopted \_tag). Core specs read +0.89%, but
  that program carries 32 diagnostics more than its baseline and
  TypeScript explores further in error recovery — the figure is
  confounded, not a cost.
  runtime identical. Discrimination is 6.8 ns/op on both sides; the
  apparent +7.5% on isCraftException sits inside the reference
  branch's own noise band (11.9-13.3 ns over three runs).
  MIGRATION HAZARD, and it is not visible in those numbers. `scope ->
providedIn` fails loudly: the field is required, so every call site errors.
  `code -> _tag` can fail SILENTLY: exception plumbing written as
  `X extends { code: infer C }` or `Extract<X, { readonly code: string }>`
  resolves to `never` instead of erroring. That is how route exhaustiveness
  stayed switched off across several commits here while every library test
  passed. Anyone with generic types over craft exceptions should grep for those
  two shapes before trusting a green build.
  tools/craft-migrate-errors/ ships the codemod that did ~90% of this.
- **effect:** task 1.4 — service scope becomes providedIn ([f5b19d144](https://github.com/craft-ts/craft-ts/commit/f5b19d144))
- **core:** suppression de track() ([f8780ce67](https://github.com/craft-ts/craft-ts/commit/f8780ce67))
- **core:** state/query/mutation/asyncProcess/queryParam retournent un générateur ([847ae73c5](https://github.com/craft-ts/craft-ts/commit/847ae73c5))

### ❤️ Thank You

- Claude
- Claude Fable 5
- Claude Opus 4.8
- Claude Opus 5
- Claude Sonnet 5
- Cursor @cursoragent
- Romain

## 0.7.0-beta.22 (2026-08-29)

### 🩹 Fixes

- **release:** sync Effect demo i18n dependencies ([03e358965](https://github.com/craft-ts/craft-ts/commit/03e358965))

### ❤️ Thank You

- Romain

## 0.7.0-beta.21 (2026-08-29)

### 🩹 Fixes

- exclude vendored references from nx graph ([1796136b8](https://github.com/craft-ts/craft-ts/commit/1796136b8))

### ❤️ Thank You

- Romain

## 0.7.0-beta.20 (2026-08-29)

### 🚀 Features

- **dev-tools:** limit craft declarations per file ([2000dc3e](https://github.com/craft-ts/craft-ts/commit/2000dc3e))

### 🩹 Fixes

- **architecture:** index fnUntraced Effect operations ([a547dfd1](https://github.com/craft-ts/craft-ts/commit/a547dfd1))
- **core:** close the type holes the spec type-check uncovered ([7b83102b](https://github.com/craft-ts/craft-ts/commit/7b83102b))
- **demo:** satisfy Craft lint rules ([10ef7a4e](https://github.com/craft-ts/craft-ts/commit/10ef7a4e))
- **docs:** keep reactive snippet bindings granular ([a118c458](https://github.com/craft-ts/craft-ts/commit/a118c458))
- **effect:** align examples and starters with Effect patterns ([106b87f4](https://github.com/craft-ts/craft-ts/commit/106b87f4))
- **effect:** type todo mutation failures ([7abcef32](https://github.com/craft-ts/craft-ts/commit/7abcef32))

### ❤️ Thank You

- Claude Opus 5
- Romain

## 0.7.0-beta.19 (2026-08-28)

This was a version bump only, there were no code changes.

## 0.7.0-beta.18 (2026-08-27)

### 🩹 Fixes

- infer generator query params correctly ([5e064392](https://github.com/craft-ts/craft-ts/commit/5e064392))
- allow demo cache reset reload ([3a32ddab](https://github.com/craft-ts/craft-ts/commit/3a32ddab))
- make demo architecture release-safe ([ad8f063f](https://github.com/craft-ts/craft-ts/commit/ad8f063f))

### ❤️ Thank You

- Romain

## 0.7.0-beta.17 (2026-08-26)

### 🩹 Fixes

- sync standalone demo style dependencies ([7ed98948](https://github.com/craft-ts/craft-ts/commit/7ed98948))

### ❤️ Thank You

- Romain

## 0.7.0-beta.16 (2026-08-26)

This was a version bump only, there were no code changes.

## 0.7.0-beta.15 (2026-08-26)

### 🚀 Features

- render Craft nodes through a native DOM adapter ([316c7390](https://github.com/craft-ts/craft-ts/commit/316c7390))
- run craftHttpClient on fetch ([97cc30f6](https://github.com/craft-ts/craft-ts/commit/97cc30f6))
- run craft reactivity on alien-signals ([77d2023c](https://github.com/craft-ts/craft-ts/commit/77d2023c))
- replace Angular EnvironmentInjector with CraftInjector ([57ababc6](https://github.com/craft-ts/craft-ts/commit/57ababc6))
- replace Angular Router with a Craft history matcher ([de4b1b85](https://github.com/craft-ts/craft-ts/commit/de4b1b85))
- list reloading page clients so agents can see ghosts ([c1864131](https://github.com/craft-ts/craft-ts/commit/c1864131))
- drop Angular peers from core and ship @craft-ng/angular ([e508a56a](https://github.com/craft-ts/craft-ts/commit/e508a56a))
- delete the Angular island and run the core suite without Angular ([2820439c](https://github.com/craft-ts/craft-ts/commit/2820439c))
- boot, build and serve the demo without Angular ([de1808c8](https://github.com/craft-ts/craft-ts/commit/de1808c8))
- add Effect server function architecture demo ([ef34067e](https://github.com/craft-ts/craft-ts/commit/ef34067e))
- enforce Effect v4 diagnostics ([d4147d7d](https://github.com/craft-ts/craft-ts/commit/d4147d7d))
- detect server functions defined outside \*.fn-serveur.ts files ([454e6ef0](https://github.com/craft-ts/craft-ts/commit/454e6ef0))
- add SSR and hydration runtime ([803b66a0](https://github.com/craft-ts/craft-ts/commit/803b66a0))
- pass npm OTP during release ([10b7c4c6](https://github.com/craft-ts/craft-ts/commit/10b7c4c6))
- make craftMiddleware yieldable ([59c24215](https://github.com/craft-ts/craft-ts/commit/59c24215))
- seal level 2 and record the matrix of the design system ([e80bcffc](https://github.com/craft-ts/craft-ts/commit/e80bcffc))
- context obligations that stop the build — wave 3, tasks 23 to 26 ([721d90c0](https://github.com/craft-ts/craft-ts/commit/721d90c0))
- style queries from the CLI and from MCP — wave 4, task 29 ([9d98b496](https://github.com/craft-ts/craft-ts/commit/9d98b496))
- **component:** propagate contract channels through every node ([b489b88b](https://github.com/craft-ts/craft-ts/commit/b489b88b))
- **component:** add scheduled each rendering ([2d7833b5](https://github.com/craft-ts/craft-ts/commit/2d7833b5))
- **core:** carry opaque contract channels through the vnode ([1460885c](https://github.com/craft-ts/craft-ts/commit/1460885c))
- **core:** craftStateMachine ([d6b5a6f5](https://github.com/craft-ts/craft-ts/commit/d6b5a6f5))
- **core:** accept bare transitions without transitionSetup ([04410fcd](https://github.com/craft-ts/craft-ts/commit/04410fcd))
- **core:** addressable primitive registry ([cc4cab6f](https://github.com/craft-ts/craft-ts/commit/cc4cab6f))
- **core:** machine history and back navigation ([da6c755c](https://github.com/craft-ts/craft-ts/commit/da6c755c))
- **core:** persist a machine history across a reload ([58ade6b3](https://github.com/craft-ts/craft-ts/commit/58ade6b3))
- **core:** mark replay writes, and stop poisoning unsettled resources ([2ec0e604](https://github.com/craft-ts/craft-ts/commit/2ec0e604))
- **core:** freeze a resource's params while its value is being restored ([fdaf15f7](https://github.com/craft-ts/craft-ts/commit/fdaf15f7))
- **core:** restore a resource without detaching it from its loader ([6f326bc9](https://github.com/craft-ts/craft-ts/commit/6f326bc9))
- **core:** tell apart hosts that can exist several times ([cace8434](https://github.com/craft-ts/craft-ts/commit/cace8434))
- **core:** do not record a moment identical to the current one ([4b37a5fd](https://github.com/craft-ts/craft-ts/commit/4b37a5fd))
- **demo:** add the yield\* Effect example, with a live pump trace ([347aa2df](https://github.com/craft-ts/craft-ts/commit/347aa2df))
- **demo:** profile editor state machine example ([273333c9](https://github.com/craft-ts/craft-ts/commit/273333c9))
- **demo:** history and back navigation on the profile editor ([84e3af6d](https://github.com/craft-ts/craft-ts/commit/84e3af6d))
- **demo:** one state machine per row ([94f743ed](https://github.com/craft-ts/craft-ts/commit/94f743ed))
- **demo:** a mini design system built on @craft-ts/style ([a649c205](https://github.com/craft-ts/craft-ts/commit/a649c205))
- **demo-effect:** route the sync/async members example and unblock syncEffect ([8f134944](https://github.com/craft-ts/craft-ts/commit/8f134944))
- **dev-tools:** prevent colocated craft services and components ([f6ee5d32](https://github.com/craft-ts/craft-ts/commit/f6ee5d32))
- **dev-tools:** extend architecture graph backends ([cd59da6e](https://github.com/craft-ts/craft-ts/commit/cd59da6e))
- **dev-tools:** make craftStateMachine a host in the dependency graph ([8f62caae](https://github.com/craft-ts/craft-ts/commit/8f62caae))
- **dev-tools:** style nodes in the graph, and the predicates over them ([f1d99ed6](https://github.com/craft-ts/craft-ts/commit/f1d99ed6))
- **effect:** wave-0 throwaway prototype — yield\* Effect in the craft pump ([cfdbaa49](https://github.com/craft-ts/craft-ts/commit/cfdbaa49))
- **effect:** wave 2 — the @craft-ts/effect bridge, on Effect v4 ([d2697034](https://github.com/craft-ts/craft-ts/commit/d2697034))
- **effect:** wave 3, and close the 2.6 scope leak ([39a4e715](https://github.com/craft-ts/craft-ts/commit/39a4e715))
- **effect:** close finding 0.1-b — Effect errors checked at compile time ([407eb146](https://github.com/craft-ts/craft-ts/commit/407eb146))
- **effect:** task 3.3 — fine dependency-graph edges, completing wave 3 ([0b088eb9](https://github.com/craft-ts/craft-ts/commit/0b088eb9))
- ⚠️ **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))
- ⚠️ **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
- **effect:** add Effect-aware Craft adapters ([3a037252](https://github.com/craft-ts/craft-ts/commit/3a037252))
- **effect:** add Effect quickstart and adapter boundaries ([395b2880](https://github.com/craft-ts/craft-ts/commit/395b2880))
- **effect:** restrict Effect usage to loaders ([f5fe9d05](https://github.com/craft-ts/craft-ts/commit/f5fe9d05))
- **effect:** computedEffect becomes the Effect counterpart of craftComputed ([0aded2d3](https://github.com/craft-ts/craft-ts/commit/0aded2d3))
- **mcp:** treat architecture tests as the agent graph contract ([e48effa3](https://github.com/craft-ts/craft-ts/commit/e48effa3))
- **server-functions:** client boundary V2 — client middleware, client context, craftHandshake ([ec044d1a](https://github.com/craft-ts/craft-ts/commit/ec044d1a))
- **server-functions:** craftHandshakeMiddleware remplace requireClientDI ([83e1ddd9](https://github.com/craft-ts/craft-ts/commit/83e1ddd9))
- **style:** sketch the design system so the API problems surface now ([ae7e5901](https://github.com/craft-ts/craft-ts/commit/ae7e5901))
- **style:** turn the sketch into the package — wave 1 of the plan ([bf23cdae](https://github.com/craft-ts/craft-ts/commit/bf23cdae))
- **style:** seal level 1 with lint rules and migrate the witness component ([d5a422bd](https://github.com/craft-ts/craft-ts/commit/d5a422bd))
- **style:** the axis vocabulary — wave 2, tasks 12 to 14 ([cc1cb6bc](https://github.com/craft-ts/craft-ts/commit/cc1cb6bc))
- **style:** the axis budget and the branch sum — wave 2 complete ([fd112467](https://github.com/craft-ts/craft-ts/commit/fd112467))
- **style-testing:** the visual matrix — wave 2, tasks 17 to 20 ([92f23fc6](https://github.com/craft-ts/craft-ts/commit/92f23fc6))

### 🩹 Fixes

- stop leaking Angular types from craft public indexes ([1fcc0de6](https://github.com/craft-ts/craft-ts/commit/1fcc0de6))
- keep SignalSource yieldable and HostSignal readonly ([4568fc9a](https://github.com/craft-ts/craft-ts/commit/4568fc9a))
- keep defer interaction listening on non-element parents ([4009ed18](https://github.com/craft-ts/craft-ts/commit/4009ed18))
- preserve HTTP error status and repeated query params ([029955af](https://github.com/craft-ts/craft-ts/commit/029955af))
- connect Craft and Angular reactive graphs ([57a6dead](https://github.com/craft-ts/craft-ts/commit/57a6dead))
- preserve Angular signal consumers during Craft swap ([970da148](https://github.com/craft-ts/craft-ts/commit/970da148))
- retrace mixed Angular and Craft effect graphs ([b3e81262](https://github.com/craft-ts/craft-ts/commit/b3e81262))
- lazy Craft-to-Angular computed invalidation ([032b0a78](https://github.com/craft-ts/craft-ts/commit/032b0a78))
- evaluate craftComputed once per invalidation ([754254a3](https://github.com/craft-ts/craft-ts/commit/754254a3))
- recover thrown craftComputed and restore craftWatch options ([b88138a2](https://github.com/craft-ts/craft-ts/commit/b88138a2))
- restore Angular injection context in host injector run ([c34846c4](https://github.com/craft-ts/craft-ts/commit/c34846c4))
- keep interpreter queries and derived readers live ([7e3ca19c](https://github.com/craft-ts/craft-ts/commit/7e3ca19c))
- destroy linked Craft watches and finish TestBed migration ([d6566282](https://github.com/craft-ts/craft-ts/commit/d6566282))
- destroy linked Craft watches on resource and form eviction ([0e922b43](https://github.com/craft-ts/craft-ts/commit/0e922b43))
- destroy parallel form field state on eviction ([1e6d676f](https://github.com/craft-ts/craft-ts/commit/1e6d676f))
- bind parallel form item injectors to form DestroyRef ([e0cd77c8](https://github.com/craft-ts/craft-ts/commit/e0cd77c8))
- drop the page MCP client card on goodbye, not on every socket close ([8f204b85](https://github.com/craft-ts/craft-ts/commit/8f204b85))
- target the single ready page tab even when a reloading card remains ([c5c34c8b](https://github.com/craft-ts/craft-ts/commit/c5c34c8b))
- assign a new page clientId instead of evicting an already-open tab ([a432f387](https://github.com/craft-ts/craft-ts/commit/a432f387))
- treat a silent page WebSocket as reloading via protocol ping ([e5256f19](https://github.com/craft-ts/craft-ts/commit/e5256f19))
- load lazy route components and keep param signals live ([05d0672d](https://github.com/craft-ts/craft-ts/commit/05d0672d))
- wait for hello/ok, goodbye on tab close, and back off page MCP reconnects ([71ce4d27](https://github.com/craft-ts/craft-ts/commit/71ce4d27))
- resolve loadChildren and flush view transitions synchronously ([afed71f5](https://github.com/craft-ts/craft-ts/commit/afed71f5))
- keep page MCP navigate optional and destroy the badge on stop ([29947f59](https://github.com/craft-ts/craft-ts/commit/29947f59))
- stop stay loops and query remounts on Craft matches ([f64463a6](https://github.com/craft-ts/craft-ts/commit/f64463a6))
- say page targets one ready tab and wire demo navigate for goto ([5827e913](https://github.com/craft-ts/craft-ts/commit/5827e913))
- slice Craft matches per nested outlet depth ([61d43048](https://github.com/craft-ts/craft-ts/commit/61d43048))
- reuse parent outlets and honor Craft redirects ([52a4584b](https://github.com/craft-ts/craft-ts/commit/52a4584b))
- keep in-flight loadComponent across match reuse ([5c6eba9d](https://github.com/craft-ts/craft-ts/commit/5c6eba9d))
- close Craft router seam without Angular Router ([450f979c](https://github.com/craft-ts/craft-ts/commit/450f979c))
- isolate view-transition state and skipLocationChange url ([6ecb805c](https://github.com/craft-ts/craft-ts/commit/6ecb805c))
- clear view-transition state on skip and recover without Angular Router ([2caa38f7](https://github.com/craft-ts/craft-ts/commit/2caa38f7))
- subscribe Craft router trace to CRAFT_ROUTER events ([43726581](https://github.com/craft-ts/craft-ts/commit/43726581))
- move remaining Angular islands and restore TestBed tests ([b10e83e3](https://github.com/craft-ts/craft-ts/commit/b10e83e3))
- close Angular island cut without runtime require ([73df561d](https://github.com/craft-ts/craft-ts/commit/73df561d))
- restore DestroyRef on the Angular island ([d98612f9](https://github.com/craft-ts/craft-ts/commit/d98612f9))
- restore lib typecheck, CI coverage, and router contracts ([11b78e6e](https://github.com/craft-ts/craft-ts/commit/11b78e6e))
- keep TestBed remainder off CI until ngc is green ([8b581470](https://github.com/craft-ts/craft-ts/commit/8b581470))
- import CraftPendingComponentHost from @craft-ng/angular ([7fd880ee](https://github.com/craft-ts/craft-ts/commit/7fd880ee))
- treat Angular injection context as in-context for craftEffect ([c0fe4242](https://github.com/craft-ts/craft-ts/commit/c0fe4242))
- survive a destroyed Angular host injector and load templates as text ([7dba1804](https://github.com/craft-ts/craft-ts/commit/7dba1804))
- break the core<->angular build cycle and restore the interpreter suite ([56390ed6](https://github.com/craft-ts/craft-ts/commit/56390ed6))
- build both packages without Angular in the output ([c0fd44c7](https://github.com/craft-ts/craft-ts/commit/c0fd44c7))
- typecheck the demo cleanly ([820abcab](https://github.com/craft-ts/craft-ts/commit/820abcab))
- make a bound <select> show the value it is bound to ([ad110b12](https://github.com/craft-ts/craft-ts/commit/ad110b12))
- keep server function demo dependency free ([3e1b1b8b](https://github.com/craft-ts/craft-ts/commit/3e1b1b8b))
- support first publication after package rename ([aa8e9782](https://github.com/craft-ts/craft-ts/commit/aa8e9782))
- make demo release sync idempotent ([edcd82be](https://github.com/craft-ts/craft-ts/commit/edcd82be))
- push release commits before publishing ([a391b5ee](https://github.com/craft-ts/craft-ts/commit/a391b5ee))
- stabilize release validation ([caac4c93](https://github.com/craft-ts/craft-ts/commit/caac4c93))
- resume partial package releases ([72cf096b](https://github.com/craft-ts/craft-ts/commit/72cf096b))
- **component:** let a pendingBlock survive a synchronous suspension ([428603f0](https://github.com/craft-ts/craft-ts/commit/428603f0))
- **core:** keep the persister independent of effect timing ([aae62441](https://github.com/craft-ts/craft-ts/commit/aae62441))
- **core:** keep sibling dependency maps when a primitive has none ([7f30357c](https://github.com/craft-ts/craft-ts/commit/7f30357c))
- **correlation-id:** stop every binding from depending on the correlation id ([eda8dceb](https://github.com/craft-ts/craft-ts/commit/eda8dceb))
- **demo:** give the pagination demos the boundary they were missing ([d16e4d9c](https://github.com/craft-ts/craft-ts/commit/d16e4d9c))
- **demo:** restore the btn class on the pagination buttons ([b287029b](https://github.com/craft-ts/craft-ts/commit/b287029b))
- **demo:** pass direct yieldable callback lint ([b7784800](https://github.com/craft-ts/craft-ts/commit/b7784800))
- **effect:** route httpDeps were silently empty after the scope rename ([b8adf791](https://github.com/craft-ts/craft-ts/commit/b8adf791))
- **effect:** six more silently-broken type positions, found by sweeping ([1149e617](https://github.com/craft-ts/craft-ts/commit/1149e617))
- **effect:** merge main, and purge the old API the compiler could not see ([b1076de2](https://github.com/craft-ts/craft-ts/commit/b1076de2))
- **mutation:** run the loader once per call, on the right params ([e4f1075a](https://github.com/craft-ts/craft-ts/commit/e4f1075a))
- **pagination:** keep the previous rows while the next page loads ([d4b416c5](https://github.com/craft-ts/craft-ts/commit/d4b416c5))
- **pagination:** make `state` agree with the rows on screen ([7e26f84e](https://github.com/craft-ts/craft-ts/commit/7e26f84e))
- **router:** keep the route component alive across a param change ([6d993304](https://github.com/craft-ts/craft-ts/commit/6d993304))
- **signals:** stop alien-signals from overruling craft's own semantics ([5c95e956](https://github.com/craft-ts/craft-ts/commit/5c95e956))
- **signals:** let a self-referential read stay undefined, not throw ([d11dbe6a](https://github.com/craft-ts/craft-ts/commit/d11dbe6a))
- **style:** give the plugin's imports real specifiers ([f9e0d929](https://github.com/craft-ts/craft-ts/commit/f9e0d929))

### 🔥 Performance

- **insert-select:** stop a selected item from depending on the whole collection ([21471f16](https://github.com/craft-ts/craft-ts/commit/21471f16))

### ⚠️ Breaking Changes

- **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
  two public API renames.
  craftException({ code }) -> craftException({ \_tag })
  craftService({ scope }) -> craftService({ providedIn })
  Everything the Effect dossier needed is now on one branch: waves 0 through 3,
  finding 0.1-b closed, and the 2.6 scope leak fixed.
  Measured before merging (tools/effect-typecost/bench-wave1.mjs):
  type-check published build -0.00% instantiations; component specs -0.03%;
  effect specs -0.04% (marginally CHEAPER, because
  EffectExceptionOf collapsed from a transposition to the
  identity once craft adopted \_tag). Core specs read +0.89%, but
  that program carries 32 diagnostics more than its baseline and
  TypeScript explores further in error recovery — the figure is
  confounded, not a cost.
  runtime identical. Discrimination is 6.8 ns/op on both sides; the
  apparent +7.5% on isCraftException sits inside the reference
  branch's own noise band (11.9-13.3 ns over three runs).
  MIGRATION HAZARD, and it is not visible in those numbers. `scope ->
providedIn` fails loudly: the field is required, so every call site errors.
  `code -> _tag` can fail SILENTLY: exception plumbing written as
  `X extends { code: infer C }` or `Extract<X, { readonly code: string }>`
  resolves to `never` instead of erroring. That is how route exhaustiveness
  stayed switched off across several commits here while every library test
  passed. Anyone with generic types over craft exceptions should grep for those
  two shapes before trusting a green build.
  tools/craft-migrate-errors/ ships the codemod that did ~90% of this.
- **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))

### ❤️ Thank You

- Claude Opus 5
- Claude Sonnet 5
- Cursor @cursoragent
- Romain

## 0.7.0-beta.14 (2026-08-26)

### 🚀 Features

- render Craft nodes through a native DOM adapter ([316c7390](https://github.com/craft-ts/craft-ts/commit/316c7390))
- run craftHttpClient on fetch ([97cc30f6](https://github.com/craft-ts/craft-ts/commit/97cc30f6))
- run craft reactivity on alien-signals ([77d2023c](https://github.com/craft-ts/craft-ts/commit/77d2023c))
- replace Angular EnvironmentInjector with CraftInjector ([57ababc6](https://github.com/craft-ts/craft-ts/commit/57ababc6))
- replace Angular Router with a Craft history matcher ([de4b1b85](https://github.com/craft-ts/craft-ts/commit/de4b1b85))
- list reloading page clients so agents can see ghosts ([c1864131](https://github.com/craft-ts/craft-ts/commit/c1864131))
- drop Angular peers from core and ship @craft-ng/angular ([e508a56a](https://github.com/craft-ts/craft-ts/commit/e508a56a))
- delete the Angular island and run the core suite without Angular ([2820439c](https://github.com/craft-ts/craft-ts/commit/2820439c))
- boot, build and serve the demo without Angular ([de1808c8](https://github.com/craft-ts/craft-ts/commit/de1808c8))
- add Effect server function architecture demo ([ef34067e](https://github.com/craft-ts/craft-ts/commit/ef34067e))
- enforce Effect v4 diagnostics ([d4147d7d](https://github.com/craft-ts/craft-ts/commit/d4147d7d))
- detect server functions defined outside \*.fn-serveur.ts files ([454e6ef0](https://github.com/craft-ts/craft-ts/commit/454e6ef0))
- add SSR and hydration runtime ([803b66a0](https://github.com/craft-ts/craft-ts/commit/803b66a0))
- pass npm OTP during release ([10b7c4c6](https://github.com/craft-ts/craft-ts/commit/10b7c4c6))
- make craftMiddleware yieldable ([59c24215](https://github.com/craft-ts/craft-ts/commit/59c24215))
- seal level 2 and record the matrix of the design system ([e80bcffc](https://github.com/craft-ts/craft-ts/commit/e80bcffc))
- context obligations that stop the build — wave 3, tasks 23 to 26 ([721d90c0](https://github.com/craft-ts/craft-ts/commit/721d90c0))
- style queries from the CLI and from MCP — wave 4, task 29 ([9d98b496](https://github.com/craft-ts/craft-ts/commit/9d98b496))
- **component:** propagate contract channels through every node ([b489b88b](https://github.com/craft-ts/craft-ts/commit/b489b88b))
- **component:** add scheduled each rendering ([2d7833b5](https://github.com/craft-ts/craft-ts/commit/2d7833b5))
- **core:** carry opaque contract channels through the vnode ([1460885c](https://github.com/craft-ts/craft-ts/commit/1460885c))
- **core:** craftStateMachine ([d6b5a6f5](https://github.com/craft-ts/craft-ts/commit/d6b5a6f5))
- **core:** accept bare transitions without transitionSetup ([04410fcd](https://github.com/craft-ts/craft-ts/commit/04410fcd))
- **core:** addressable primitive registry ([cc4cab6f](https://github.com/craft-ts/craft-ts/commit/cc4cab6f))
- **core:** machine history and back navigation ([da6c755c](https://github.com/craft-ts/craft-ts/commit/da6c755c))
- **core:** persist a machine history across a reload ([58ade6b3](https://github.com/craft-ts/craft-ts/commit/58ade6b3))
- **core:** mark replay writes, and stop poisoning unsettled resources ([2ec0e604](https://github.com/craft-ts/craft-ts/commit/2ec0e604))
- **core:** freeze a resource's params while its value is being restored ([fdaf15f7](https://github.com/craft-ts/craft-ts/commit/fdaf15f7))
- **core:** restore a resource without detaching it from its loader ([6f326bc9](https://github.com/craft-ts/craft-ts/commit/6f326bc9))
- **core:** tell apart hosts that can exist several times ([cace8434](https://github.com/craft-ts/craft-ts/commit/cace8434))
- **core:** do not record a moment identical to the current one ([4b37a5fd](https://github.com/craft-ts/craft-ts/commit/4b37a5fd))
- **demo:** add the yield\* Effect example, with a live pump trace ([347aa2df](https://github.com/craft-ts/craft-ts/commit/347aa2df))
- **demo:** profile editor state machine example ([273333c9](https://github.com/craft-ts/craft-ts/commit/273333c9))
- **demo:** history and back navigation on the profile editor ([84e3af6d](https://github.com/craft-ts/craft-ts/commit/84e3af6d))
- **demo:** one state machine per row ([94f743ed](https://github.com/craft-ts/craft-ts/commit/94f743ed))
- **demo:** a mini design system built on @craft-ts/style ([a649c205](https://github.com/craft-ts/craft-ts/commit/a649c205))
- **demo-effect:** route the sync/async members example and unblock syncEffect ([8f134944](https://github.com/craft-ts/craft-ts/commit/8f134944))
- **dev-tools:** prevent colocated craft services and components ([f6ee5d32](https://github.com/craft-ts/craft-ts/commit/f6ee5d32))
- **dev-tools:** extend architecture graph backends ([cd59da6e](https://github.com/craft-ts/craft-ts/commit/cd59da6e))
- **dev-tools:** make craftStateMachine a host in the dependency graph ([8f62caae](https://github.com/craft-ts/craft-ts/commit/8f62caae))
- **dev-tools:** style nodes in the graph, and the predicates over them ([f1d99ed6](https://github.com/craft-ts/craft-ts/commit/f1d99ed6))
- **effect:** wave-0 throwaway prototype — yield\* Effect in the craft pump ([cfdbaa49](https://github.com/craft-ts/craft-ts/commit/cfdbaa49))
- **effect:** wave 2 — the @craft-ts/effect bridge, on Effect v4 ([d2697034](https://github.com/craft-ts/craft-ts/commit/d2697034))
- **effect:** wave 3, and close the 2.6 scope leak ([39a4e715](https://github.com/craft-ts/craft-ts/commit/39a4e715))
- **effect:** close finding 0.1-b — Effect errors checked at compile time ([407eb146](https://github.com/craft-ts/craft-ts/commit/407eb146))
- **effect:** task 3.3 — fine dependency-graph edges, completing wave 3 ([0b088eb9](https://github.com/craft-ts/craft-ts/commit/0b088eb9))
- ⚠️ **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))
- ⚠️ **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
- **effect:** add Effect-aware Craft adapters ([3a037252](https://github.com/craft-ts/craft-ts/commit/3a037252))
- **effect:** add Effect quickstart and adapter boundaries ([395b2880](https://github.com/craft-ts/craft-ts/commit/395b2880))
- **effect:** restrict Effect usage to loaders ([f5fe9d05](https://github.com/craft-ts/craft-ts/commit/f5fe9d05))
- **effect:** computedEffect becomes the Effect counterpart of craftComputed ([0aded2d3](https://github.com/craft-ts/craft-ts/commit/0aded2d3))
- **mcp:** treat architecture tests as the agent graph contract ([e48effa3](https://github.com/craft-ts/craft-ts/commit/e48effa3))
- **server-functions:** client boundary V2 — client middleware, client context, craftHandshake ([ec044d1a](https://github.com/craft-ts/craft-ts/commit/ec044d1a))
- **server-functions:** craftHandshakeMiddleware remplace requireClientDI ([83e1ddd9](https://github.com/craft-ts/craft-ts/commit/83e1ddd9))
- **style:** sketch the design system so the API problems surface now ([ae7e5901](https://github.com/craft-ts/craft-ts/commit/ae7e5901))
- **style:** turn the sketch into the package — wave 1 of the plan ([bf23cdae](https://github.com/craft-ts/craft-ts/commit/bf23cdae))
- **style:** seal level 1 with lint rules and migrate the witness component ([d5a422bd](https://github.com/craft-ts/craft-ts/commit/d5a422bd))
- **style:** the axis vocabulary — wave 2, tasks 12 to 14 ([cc1cb6bc](https://github.com/craft-ts/craft-ts/commit/cc1cb6bc))
- **style:** the axis budget and the branch sum — wave 2 complete ([fd112467](https://github.com/craft-ts/craft-ts/commit/fd112467))
- **style-testing:** the visual matrix — wave 2, tasks 17 to 20 ([92f23fc6](https://github.com/craft-ts/craft-ts/commit/92f23fc6))

### 🩹 Fixes

- stop leaking Angular types from craft public indexes ([1fcc0de6](https://github.com/craft-ts/craft-ts/commit/1fcc0de6))
- keep SignalSource yieldable and HostSignal readonly ([4568fc9a](https://github.com/craft-ts/craft-ts/commit/4568fc9a))
- keep defer interaction listening on non-element parents ([4009ed18](https://github.com/craft-ts/craft-ts/commit/4009ed18))
- preserve HTTP error status and repeated query params ([029955af](https://github.com/craft-ts/craft-ts/commit/029955af))
- connect Craft and Angular reactive graphs ([57a6dead](https://github.com/craft-ts/craft-ts/commit/57a6dead))
- preserve Angular signal consumers during Craft swap ([970da148](https://github.com/craft-ts/craft-ts/commit/970da148))
- retrace mixed Angular and Craft effect graphs ([b3e81262](https://github.com/craft-ts/craft-ts/commit/b3e81262))
- lazy Craft-to-Angular computed invalidation ([032b0a78](https://github.com/craft-ts/craft-ts/commit/032b0a78))
- evaluate craftComputed once per invalidation ([754254a3](https://github.com/craft-ts/craft-ts/commit/754254a3))
- recover thrown craftComputed and restore craftWatch options ([b88138a2](https://github.com/craft-ts/craft-ts/commit/b88138a2))
- restore Angular injection context in host injector run ([c34846c4](https://github.com/craft-ts/craft-ts/commit/c34846c4))
- keep interpreter queries and derived readers live ([7e3ca19c](https://github.com/craft-ts/craft-ts/commit/7e3ca19c))
- destroy linked Craft watches and finish TestBed migration ([d6566282](https://github.com/craft-ts/craft-ts/commit/d6566282))
- destroy linked Craft watches on resource and form eviction ([0e922b43](https://github.com/craft-ts/craft-ts/commit/0e922b43))
- destroy parallel form field state on eviction ([1e6d676f](https://github.com/craft-ts/craft-ts/commit/1e6d676f))
- bind parallel form item injectors to form DestroyRef ([e0cd77c8](https://github.com/craft-ts/craft-ts/commit/e0cd77c8))
- drop the page MCP client card on goodbye, not on every socket close ([8f204b85](https://github.com/craft-ts/craft-ts/commit/8f204b85))
- target the single ready page tab even when a reloading card remains ([c5c34c8b](https://github.com/craft-ts/craft-ts/commit/c5c34c8b))
- assign a new page clientId instead of evicting an already-open tab ([a432f387](https://github.com/craft-ts/craft-ts/commit/a432f387))
- treat a silent page WebSocket as reloading via protocol ping ([e5256f19](https://github.com/craft-ts/craft-ts/commit/e5256f19))
- load lazy route components and keep param signals live ([05d0672d](https://github.com/craft-ts/craft-ts/commit/05d0672d))
- wait for hello/ok, goodbye on tab close, and back off page MCP reconnects ([71ce4d27](https://github.com/craft-ts/craft-ts/commit/71ce4d27))
- resolve loadChildren and flush view transitions synchronously ([afed71f5](https://github.com/craft-ts/craft-ts/commit/afed71f5))
- keep page MCP navigate optional and destroy the badge on stop ([29947f59](https://github.com/craft-ts/craft-ts/commit/29947f59))
- stop stay loops and query remounts on Craft matches ([f64463a6](https://github.com/craft-ts/craft-ts/commit/f64463a6))
- say page targets one ready tab and wire demo navigate for goto ([5827e913](https://github.com/craft-ts/craft-ts/commit/5827e913))
- slice Craft matches per nested outlet depth ([61d43048](https://github.com/craft-ts/craft-ts/commit/61d43048))
- reuse parent outlets and honor Craft redirects ([52a4584b](https://github.com/craft-ts/craft-ts/commit/52a4584b))
- keep in-flight loadComponent across match reuse ([5c6eba9d](https://github.com/craft-ts/craft-ts/commit/5c6eba9d))
- close Craft router seam without Angular Router ([450f979c](https://github.com/craft-ts/craft-ts/commit/450f979c))
- isolate view-transition state and skipLocationChange url ([6ecb805c](https://github.com/craft-ts/craft-ts/commit/6ecb805c))
- clear view-transition state on skip and recover without Angular Router ([2caa38f7](https://github.com/craft-ts/craft-ts/commit/2caa38f7))
- subscribe Craft router trace to CRAFT_ROUTER events ([43726581](https://github.com/craft-ts/craft-ts/commit/43726581))
- move remaining Angular islands and restore TestBed tests ([b10e83e3](https://github.com/craft-ts/craft-ts/commit/b10e83e3))
- close Angular island cut without runtime require ([73df561d](https://github.com/craft-ts/craft-ts/commit/73df561d))
- restore DestroyRef on the Angular island ([d98612f9](https://github.com/craft-ts/craft-ts/commit/d98612f9))
- restore lib typecheck, CI coverage, and router contracts ([11b78e6e](https://github.com/craft-ts/craft-ts/commit/11b78e6e))
- keep TestBed remainder off CI until ngc is green ([8b581470](https://github.com/craft-ts/craft-ts/commit/8b581470))
- import CraftPendingComponentHost from @craft-ng/angular ([7fd880ee](https://github.com/craft-ts/craft-ts/commit/7fd880ee))
- treat Angular injection context as in-context for craftEffect ([c0fe4242](https://github.com/craft-ts/craft-ts/commit/c0fe4242))
- survive a destroyed Angular host injector and load templates as text ([7dba1804](https://github.com/craft-ts/craft-ts/commit/7dba1804))
- break the core<->angular build cycle and restore the interpreter suite ([56390ed6](https://github.com/craft-ts/craft-ts/commit/56390ed6))
- build both packages without Angular in the output ([c0fd44c7](https://github.com/craft-ts/craft-ts/commit/c0fd44c7))
- typecheck the demo cleanly ([820abcab](https://github.com/craft-ts/craft-ts/commit/820abcab))
- make a bound <select> show the value it is bound to ([ad110b12](https://github.com/craft-ts/craft-ts/commit/ad110b12))
- keep server function demo dependency free ([3e1b1b8b](https://github.com/craft-ts/craft-ts/commit/3e1b1b8b))
- support first publication after package rename ([aa8e9782](https://github.com/craft-ts/craft-ts/commit/aa8e9782))
- make demo release sync idempotent ([edcd82be](https://github.com/craft-ts/craft-ts/commit/edcd82be))
- push release commits before publishing ([a391b5ee](https://github.com/craft-ts/craft-ts/commit/a391b5ee))
- stabilize release validation ([caac4c93](https://github.com/craft-ts/craft-ts/commit/caac4c93))
- resume partial package releases ([72cf096b](https://github.com/craft-ts/craft-ts/commit/72cf096b))
- **component:** let a pendingBlock survive a synchronous suspension ([428603f0](https://github.com/craft-ts/craft-ts/commit/428603f0))
- **core:** keep the persister independent of effect timing ([aae62441](https://github.com/craft-ts/craft-ts/commit/aae62441))
- **core:** keep sibling dependency maps when a primitive has none ([7f30357c](https://github.com/craft-ts/craft-ts/commit/7f30357c))
- **correlation-id:** stop every binding from depending on the correlation id ([eda8dceb](https://github.com/craft-ts/craft-ts/commit/eda8dceb))
- **demo:** give the pagination demos the boundary they were missing ([d16e4d9c](https://github.com/craft-ts/craft-ts/commit/d16e4d9c))
- **demo:** restore the btn class on the pagination buttons ([b287029b](https://github.com/craft-ts/craft-ts/commit/b287029b))
- **effect:** route httpDeps were silently empty after the scope rename ([b8adf791](https://github.com/craft-ts/craft-ts/commit/b8adf791))
- **effect:** six more silently-broken type positions, found by sweeping ([1149e617](https://github.com/craft-ts/craft-ts/commit/1149e617))
- **effect:** merge main, and purge the old API the compiler could not see ([b1076de2](https://github.com/craft-ts/craft-ts/commit/b1076de2))
- **mutation:** run the loader once per call, on the right params ([e4f1075a](https://github.com/craft-ts/craft-ts/commit/e4f1075a))
- **pagination:** keep the previous rows while the next page loads ([d4b416c5](https://github.com/craft-ts/craft-ts/commit/d4b416c5))
- **pagination:** make `state` agree with the rows on screen ([7e26f84e](https://github.com/craft-ts/craft-ts/commit/7e26f84e))
- **router:** keep the route component alive across a param change ([6d993304](https://github.com/craft-ts/craft-ts/commit/6d993304))
- **signals:** stop alien-signals from overruling craft's own semantics ([5c95e956](https://github.com/craft-ts/craft-ts/commit/5c95e956))
- **signals:** let a self-referential read stay undefined, not throw ([d11dbe6a](https://github.com/craft-ts/craft-ts/commit/d11dbe6a))
- **style:** give the plugin's imports real specifiers ([f9e0d929](https://github.com/craft-ts/craft-ts/commit/f9e0d929))

### 🔥 Performance

- **insert-select:** stop a selected item from depending on the whole collection ([21471f16](https://github.com/craft-ts/craft-ts/commit/21471f16))

### ⚠️ Breaking Changes

- **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
  two public API renames.
  craftException({ code }) -> craftException({ \_tag })
  craftService({ scope }) -> craftService({ providedIn })
  Everything the Effect dossier needed is now on one branch: waves 0 through 3,
  finding 0.1-b closed, and the 2.6 scope leak fixed.
  Measured before merging (tools/effect-typecost/bench-wave1.mjs):
  type-check published build -0.00% instantiations; component specs -0.03%;
  effect specs -0.04% (marginally CHEAPER, because
  EffectExceptionOf collapsed from a transposition to the
  identity once craft adopted \_tag). Core specs read +0.89%, but
  that program carries 32 diagnostics more than its baseline and
  TypeScript explores further in error recovery — the figure is
  confounded, not a cost.
  runtime identical. Discrimination is 6.8 ns/op on both sides; the
  apparent +7.5% on isCraftException sits inside the reference
  branch's own noise band (11.9-13.3 ns over three runs).
  MIGRATION HAZARD, and it is not visible in those numbers. `scope ->
providedIn` fails loudly: the field is required, so every call site errors.
  `code -> _tag` can fail SILENTLY: exception plumbing written as
  `X extends { code: infer C }` or `Extract<X, { readonly code: string }>`
  resolves to `never` instead of erroring. That is how route exhaustiveness
  stayed switched off across several commits here while every library test
  passed. Anyone with generic types over craft exceptions should grep for those
  two shapes before trusting a green build.
  tools/craft-migrate-errors/ ships the codemod that did ~90% of this.
- **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))

### ❤️ Thank You

- Claude Opus 5
- Claude Sonnet 5
- Cursor @cursoragent
- Romain

## 0.7.0-beta.13 (2026-08-21)

### 🚀 Features

- render Craft nodes through a native DOM adapter ([316c7390](https://github.com/craft-ts/craft-ts/commit/316c7390))
- run craftHttpClient on fetch ([97cc30f6](https://github.com/craft-ts/craft-ts/commit/97cc30f6))
- run craft reactivity on alien-signals ([77d2023c](https://github.com/craft-ts/craft-ts/commit/77d2023c))
- replace Angular EnvironmentInjector with CraftInjector ([57ababc6](https://github.com/craft-ts/craft-ts/commit/57ababc6))
- replace Angular Router with a Craft history matcher ([de4b1b85](https://github.com/craft-ts/craft-ts/commit/de4b1b85))
- list reloading page clients so agents can see ghosts ([c1864131](https://github.com/craft-ts/craft-ts/commit/c1864131))
- drop Angular peers from core and ship @craft-ng/angular ([e508a56a](https://github.com/craft-ts/craft-ts/commit/e508a56a))
- delete the Angular island and run the core suite without Angular ([2820439c](https://github.com/craft-ts/craft-ts/commit/2820439c))
- boot, build and serve the demo without Angular ([de1808c8](https://github.com/craft-ts/craft-ts/commit/de1808c8))
- add Effect server function architecture demo ([ef34067e](https://github.com/craft-ts/craft-ts/commit/ef34067e))
- enforce Effect v4 diagnostics ([d4147d7d](https://github.com/craft-ts/craft-ts/commit/d4147d7d))
- detect server functions defined outside \*.fn-serveur.ts files ([454e6ef0](https://github.com/craft-ts/craft-ts/commit/454e6ef0))
- add SSR and hydration runtime ([803b66a0](https://github.com/craft-ts/craft-ts/commit/803b66a0))
- pass npm OTP during release ([10b7c4c6](https://github.com/craft-ts/craft-ts/commit/10b7c4c6))
- **component:** add scheduled each rendering ([2d7833b5](https://github.com/craft-ts/craft-ts/commit/2d7833b5))
- **core:** craftStateMachine ([d6b5a6f5](https://github.com/craft-ts/craft-ts/commit/d6b5a6f5))
- **core:** accept bare transitions without transitionSetup ([04410fcd](https://github.com/craft-ts/craft-ts/commit/04410fcd))
- **core:** addressable primitive registry ([cc4cab6f](https://github.com/craft-ts/craft-ts/commit/cc4cab6f))
- **core:** machine history and back navigation ([da6c755c](https://github.com/craft-ts/craft-ts/commit/da6c755c))
- **core:** persist a machine history across a reload ([58ade6b3](https://github.com/craft-ts/craft-ts/commit/58ade6b3))
- **core:** mark replay writes, and stop poisoning unsettled resources ([2ec0e604](https://github.com/craft-ts/craft-ts/commit/2ec0e604))
- **core:** freeze a resource's params while its value is being restored ([fdaf15f7](https://github.com/craft-ts/craft-ts/commit/fdaf15f7))
- **core:** restore a resource without detaching it from its loader ([6f326bc9](https://github.com/craft-ts/craft-ts/commit/6f326bc9))
- **core:** tell apart hosts that can exist several times ([cace8434](https://github.com/craft-ts/craft-ts/commit/cace8434))
- **core:** do not record a moment identical to the current one ([4b37a5fd](https://github.com/craft-ts/craft-ts/commit/4b37a5fd))
- **demo:** add the yield\* Effect example, with a live pump trace ([347aa2df](https://github.com/craft-ts/craft-ts/commit/347aa2df))
- **demo:** profile editor state machine example ([273333c9](https://github.com/craft-ts/craft-ts/commit/273333c9))
- **demo:** history and back navigation on the profile editor ([84e3af6d](https://github.com/craft-ts/craft-ts/commit/84e3af6d))
- **demo:** one state machine per row ([94f743ed](https://github.com/craft-ts/craft-ts/commit/94f743ed))
- **dev-tools:** extend architecture graph backends ([cd59da6e](https://github.com/craft-ts/craft-ts/commit/cd59da6e))
- **dev-tools:** make craftStateMachine a host in the dependency graph ([8f62caae](https://github.com/craft-ts/craft-ts/commit/8f62caae))
- **effect:** wave-0 throwaway prototype — yield\* Effect in the craft pump ([cfdbaa49](https://github.com/craft-ts/craft-ts/commit/cfdbaa49))
- **effect:** wave 2 — the @craft-ts/effect bridge, on Effect v4 ([d2697034](https://github.com/craft-ts/craft-ts/commit/d2697034))
- **effect:** wave 3, and close the 2.6 scope leak ([39a4e715](https://github.com/craft-ts/craft-ts/commit/39a4e715))
- **effect:** close finding 0.1-b — Effect errors checked at compile time ([407eb146](https://github.com/craft-ts/craft-ts/commit/407eb146))
- **effect:** task 3.3 — fine dependency-graph edges, completing wave 3 ([0b088eb9](https://github.com/craft-ts/craft-ts/commit/0b088eb9))
- ⚠️ **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))
- ⚠️ **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
- **effect:** add Effect-aware Craft adapters ([3a037252](https://github.com/craft-ts/craft-ts/commit/3a037252))
- **effect:** add Effect quickstart and adapter boundaries ([395b2880](https://github.com/craft-ts/craft-ts/commit/395b2880))
- **effect:** restrict Effect usage to loaders ([f5fe9d05](https://github.com/craft-ts/craft-ts/commit/f5fe9d05))
- **mcp:** treat architecture tests as the agent graph contract ([e48effa3](https://github.com/craft-ts/craft-ts/commit/e48effa3))
- **server-functions:** client boundary V2 — client middleware, client context, craftHandshake ([ec044d1a](https://github.com/craft-ts/craft-ts/commit/ec044d1a))
- **server-functions:** craftHandshakeMiddleware remplace requireClientDI ([83e1ddd9](https://github.com/craft-ts/craft-ts/commit/83e1ddd9))

### 🩹 Fixes

- stop leaking Angular types from craft public indexes ([1fcc0de6](https://github.com/craft-ts/craft-ts/commit/1fcc0de6))
- keep SignalSource yieldable and HostSignal readonly ([4568fc9a](https://github.com/craft-ts/craft-ts/commit/4568fc9a))
- keep defer interaction listening on non-element parents ([4009ed18](https://github.com/craft-ts/craft-ts/commit/4009ed18))
- preserve HTTP error status and repeated query params ([029955af](https://github.com/craft-ts/craft-ts/commit/029955af))
- connect Craft and Angular reactive graphs ([57a6dead](https://github.com/craft-ts/craft-ts/commit/57a6dead))
- preserve Angular signal consumers during Craft swap ([970da148](https://github.com/craft-ts/craft-ts/commit/970da148))
- retrace mixed Angular and Craft effect graphs ([b3e81262](https://github.com/craft-ts/craft-ts/commit/b3e81262))
- lazy Craft-to-Angular computed invalidation ([032b0a78](https://github.com/craft-ts/craft-ts/commit/032b0a78))
- evaluate craftComputed once per invalidation ([754254a3](https://github.com/craft-ts/craft-ts/commit/754254a3))
- recover thrown craftComputed and restore craftWatch options ([b88138a2](https://github.com/craft-ts/craft-ts/commit/b88138a2))
- restore Angular injection context in host injector run ([c34846c4](https://github.com/craft-ts/craft-ts/commit/c34846c4))
- keep interpreter queries and derived readers live ([7e3ca19c](https://github.com/craft-ts/craft-ts/commit/7e3ca19c))
- destroy linked Craft watches and finish TestBed migration ([d6566282](https://github.com/craft-ts/craft-ts/commit/d6566282))
- destroy linked Craft watches on resource and form eviction ([0e922b43](https://github.com/craft-ts/craft-ts/commit/0e922b43))
- destroy parallel form field state on eviction ([1e6d676f](https://github.com/craft-ts/craft-ts/commit/1e6d676f))
- bind parallel form item injectors to form DestroyRef ([e0cd77c8](https://github.com/craft-ts/craft-ts/commit/e0cd77c8))
- drop the page MCP client card on goodbye, not on every socket close ([8f204b85](https://github.com/craft-ts/craft-ts/commit/8f204b85))
- target the single ready page tab even when a reloading card remains ([c5c34c8b](https://github.com/craft-ts/craft-ts/commit/c5c34c8b))
- assign a new page clientId instead of evicting an already-open tab ([a432f387](https://github.com/craft-ts/craft-ts/commit/a432f387))
- treat a silent page WebSocket as reloading via protocol ping ([e5256f19](https://github.com/craft-ts/craft-ts/commit/e5256f19))
- load lazy route components and keep param signals live ([05d0672d](https://github.com/craft-ts/craft-ts/commit/05d0672d))
- wait for hello/ok, goodbye on tab close, and back off page MCP reconnects ([71ce4d27](https://github.com/craft-ts/craft-ts/commit/71ce4d27))
- resolve loadChildren and flush view transitions synchronously ([afed71f5](https://github.com/craft-ts/craft-ts/commit/afed71f5))
- keep page MCP navigate optional and destroy the badge on stop ([29947f59](https://github.com/craft-ts/craft-ts/commit/29947f59))
- stop stay loops and query remounts on Craft matches ([f64463a6](https://github.com/craft-ts/craft-ts/commit/f64463a6))
- say page targets one ready tab and wire demo navigate for goto ([5827e913](https://github.com/craft-ts/craft-ts/commit/5827e913))
- slice Craft matches per nested outlet depth ([61d43048](https://github.com/craft-ts/craft-ts/commit/61d43048))
- reuse parent outlets and honor Craft redirects ([52a4584b](https://github.com/craft-ts/craft-ts/commit/52a4584b))
- keep in-flight loadComponent across match reuse ([5c6eba9d](https://github.com/craft-ts/craft-ts/commit/5c6eba9d))
- close Craft router seam without Angular Router ([450f979c](https://github.com/craft-ts/craft-ts/commit/450f979c))
- isolate view-transition state and skipLocationChange url ([6ecb805c](https://github.com/craft-ts/craft-ts/commit/6ecb805c))
- clear view-transition state on skip and recover without Angular Router ([2caa38f7](https://github.com/craft-ts/craft-ts/commit/2caa38f7))
- subscribe Craft router trace to CRAFT_ROUTER events ([43726581](https://github.com/craft-ts/craft-ts/commit/43726581))
- move remaining Angular islands and restore TestBed tests ([b10e83e3](https://github.com/craft-ts/craft-ts/commit/b10e83e3))
- close Angular island cut without runtime require ([73df561d](https://github.com/craft-ts/craft-ts/commit/73df561d))
- restore DestroyRef on the Angular island ([d98612f9](https://github.com/craft-ts/craft-ts/commit/d98612f9))
- restore lib typecheck, CI coverage, and router contracts ([11b78e6e](https://github.com/craft-ts/craft-ts/commit/11b78e6e))
- keep TestBed remainder off CI until ngc is green ([8b581470](https://github.com/craft-ts/craft-ts/commit/8b581470))
- import CraftPendingComponentHost from @craft-ng/angular ([7fd880ee](https://github.com/craft-ts/craft-ts/commit/7fd880ee))
- treat Angular injection context as in-context for craftEffect ([c0fe4242](https://github.com/craft-ts/craft-ts/commit/c0fe4242))
- survive a destroyed Angular host injector and load templates as text ([7dba1804](https://github.com/craft-ts/craft-ts/commit/7dba1804))
- break the core<->angular build cycle and restore the interpreter suite ([56390ed6](https://github.com/craft-ts/craft-ts/commit/56390ed6))
- build both packages without Angular in the output ([c0fd44c7](https://github.com/craft-ts/craft-ts/commit/c0fd44c7))
- typecheck the demo cleanly ([820abcab](https://github.com/craft-ts/craft-ts/commit/820abcab))
- make a bound <select> show the value it is bound to ([ad110b12](https://github.com/craft-ts/craft-ts/commit/ad110b12))
- keep server function demo dependency free ([3e1b1b8b](https://github.com/craft-ts/craft-ts/commit/3e1b1b8b))
- support first publication after package rename ([aa8e9782](https://github.com/craft-ts/craft-ts/commit/aa8e9782))
- make demo release sync idempotent ([edcd82be](https://github.com/craft-ts/craft-ts/commit/edcd82be))
- push release commits before publishing ([a391b5ee](https://github.com/craft-ts/craft-ts/commit/a391b5ee))
- **component:** let a pendingNode survive a synchronous suspension ([428603f0](https://github.com/craft-ts/craft-ts/commit/428603f0))
- **core:** keep the persister independent of effect timing ([aae62441](https://github.com/craft-ts/craft-ts/commit/aae62441))
- **core:** keep sibling dependency maps when a primitive has none ([7f30357c](https://github.com/craft-ts/craft-ts/commit/7f30357c))
- **correlation-id:** stop every binding from depending on the correlation id ([eda8dceb](https://github.com/craft-ts/craft-ts/commit/eda8dceb))
- **demo:** give the pagination demos the boundary they were missing ([d16e4d9c](https://github.com/craft-ts/craft-ts/commit/d16e4d9c))
- **demo:** restore the btn class on the pagination buttons ([b287029b](https://github.com/craft-ts/craft-ts/commit/b287029b))
- **effect:** route httpDeps were silently empty after the scope rename ([b8adf791](https://github.com/craft-ts/craft-ts/commit/b8adf791))
- **effect:** six more silently-broken type positions, found by sweeping ([1149e617](https://github.com/craft-ts/craft-ts/commit/1149e617))
- **effect:** merge main, and purge the old API the compiler could not see ([b1076de2](https://github.com/craft-ts/craft-ts/commit/b1076de2))
- **mutation:** run the loader once per call, on the right params ([e4f1075a](https://github.com/craft-ts/craft-ts/commit/e4f1075a))
- **pagination:** keep the previous rows while the next page loads ([d4b416c5](https://github.com/craft-ts/craft-ts/commit/d4b416c5))
- **pagination:** make `state` agree with the rows on screen ([7e26f84e](https://github.com/craft-ts/craft-ts/commit/7e26f84e))
- **router:** keep the route component alive across a param change ([6d993304](https://github.com/craft-ts/craft-ts/commit/6d993304))
- **signals:** stop alien-signals from overruling craft's own semantics ([5c95e956](https://github.com/craft-ts/craft-ts/commit/5c95e956))
- **signals:** let a self-referential read stay undefined, not throw ([d11dbe6a](https://github.com/craft-ts/craft-ts/commit/d11dbe6a))

### 🔥 Performance

- **insert-select:** stop a selected item from depending on the whole collection ([21471f16](https://github.com/craft-ts/craft-ts/commit/21471f16))

### ⚠️ Breaking Changes

- **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
  two public API renames.
  craftException({ code }) -> craftException({ \_tag })
  craftService({ scope }) -> craftService({ providedIn })
  Everything the Effect dossier needed is now on one branch: waves 0 through 3,
  finding 0.1-b closed, and the 2.6 scope leak fixed.
  Measured before merging (tools/effect-typecost/bench-wave1.mjs):
  type-check published build -0.00% instantiations; component specs -0.03%;
  effect specs -0.04% (marginally CHEAPER, because
  EffectExceptionOf collapsed from a transposition to the
  identity once craft adopted \_tag). Core specs read +0.89%, but
  that program carries 32 diagnostics more than its baseline and
  TypeScript explores further in error recovery — the figure is
  confounded, not a cost.
  runtime identical. Discrimination is 6.8 ns/op on both sides; the
  apparent +7.5% on isCraftException sits inside the reference
  branch's own noise band (11.9-13.3 ns over three runs).
  MIGRATION HAZARD, and it is not visible in those numbers. `scope ->
providedIn` fails loudly: the field is required, so every call site errors.
  `code -> _tag` can fail SILENTLY: exception plumbing written as
  `X extends { code: infer C }` or `Extract<X, { readonly code: string }>`
  resolves to `never` instead of erroring. That is how route exhaustiveness
  stayed switched off across several commits here while every library test
  passed. Anyone with generic types over craft exceptions should grep for those
  two shapes before trusting a green build.
  tools/craft-migrate-errors/ ships the codemod that did ~90% of this.
- **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))

### ❤️ Thank You

- Claude Opus 5
- Claude Sonnet 5
- Cursor @cursoragent
- Romain

## 0.7.0-beta.12 (2026-08-21)

### 🚀 Features

- render Craft nodes through a native DOM adapter ([316c7390](https://github.com/craft-ts/craft-ts/commit/316c7390))
- run craftHttpClient on fetch ([97cc30f6](https://github.com/craft-ts/craft-ts/commit/97cc30f6))
- run craft reactivity on alien-signals ([77d2023c](https://github.com/craft-ts/craft-ts/commit/77d2023c))
- replace Angular EnvironmentInjector with CraftInjector ([57ababc6](https://github.com/craft-ts/craft-ts/commit/57ababc6))
- replace Angular Router with a Craft history matcher ([de4b1b85](https://github.com/craft-ts/craft-ts/commit/de4b1b85))
- list reloading page clients so agents can see ghosts ([c1864131](https://github.com/craft-ts/craft-ts/commit/c1864131))
- drop Angular peers from core and ship @craft-ng/angular ([e508a56a](https://github.com/craft-ts/craft-ts/commit/e508a56a))
- delete the Angular island and run the core suite without Angular ([2820439c](https://github.com/craft-ts/craft-ts/commit/2820439c))
- boot, build and serve the demo without Angular ([de1808c8](https://github.com/craft-ts/craft-ts/commit/de1808c8))
- add Effect server function architecture demo ([ef34067e](https://github.com/craft-ts/craft-ts/commit/ef34067e))
- enforce Effect v4 diagnostics ([d4147d7d](https://github.com/craft-ts/craft-ts/commit/d4147d7d))
- detect server functions defined outside \*.fn-serveur.ts files ([454e6ef0](https://github.com/craft-ts/craft-ts/commit/454e6ef0))
- add SSR and hydration runtime ([803b66a0](https://github.com/craft-ts/craft-ts/commit/803b66a0))
- pass npm OTP during release ([10b7c4c6](https://github.com/craft-ts/craft-ts/commit/10b7c4c6))
- **component:** add scheduled each rendering ([2d7833b5](https://github.com/craft-ts/craft-ts/commit/2d7833b5))
- **core:** craftStateMachine ([d6b5a6f5](https://github.com/craft-ts/craft-ts/commit/d6b5a6f5))
- **core:** accept bare transitions without transitionSetup ([04410fcd](https://github.com/craft-ts/craft-ts/commit/04410fcd))
- **core:** addressable primitive registry ([cc4cab6f](https://github.com/craft-ts/craft-ts/commit/cc4cab6f))
- **core:** machine history and back navigation ([da6c755c](https://github.com/craft-ts/craft-ts/commit/da6c755c))
- **core:** persist a machine history across a reload ([58ade6b3](https://github.com/craft-ts/craft-ts/commit/58ade6b3))
- **core:** mark replay writes, and stop poisoning unsettled resources ([2ec0e604](https://github.com/craft-ts/craft-ts/commit/2ec0e604))
- **core:** freeze a resource's params while its value is being restored ([fdaf15f7](https://github.com/craft-ts/craft-ts/commit/fdaf15f7))
- **core:** restore a resource without detaching it from its loader ([6f326bc9](https://github.com/craft-ts/craft-ts/commit/6f326bc9))
- **core:** tell apart hosts that can exist several times ([cace8434](https://github.com/craft-ts/craft-ts/commit/cace8434))
- **core:** do not record a moment identical to the current one ([4b37a5fd](https://github.com/craft-ts/craft-ts/commit/4b37a5fd))
- **demo:** add the yield\* Effect example, with a live pump trace ([347aa2df](https://github.com/craft-ts/craft-ts/commit/347aa2df))
- **demo:** profile editor state machine example ([273333c9](https://github.com/craft-ts/craft-ts/commit/273333c9))
- **demo:** history and back navigation on the profile editor ([84e3af6d](https://github.com/craft-ts/craft-ts/commit/84e3af6d))
- **demo:** one state machine per row ([94f743ed](https://github.com/craft-ts/craft-ts/commit/94f743ed))
- **dev-tools:** extend architecture graph backends ([cd59da6e](https://github.com/craft-ts/craft-ts/commit/cd59da6e))
- **dev-tools:** make craftStateMachine a host in the dependency graph ([8f62caae](https://github.com/craft-ts/craft-ts/commit/8f62caae))
- **effect:** wave-0 throwaway prototype — yield\* Effect in the craft pump ([cfdbaa49](https://github.com/craft-ts/craft-ts/commit/cfdbaa49))
- **effect:** wave 2 — the @craft-ts/effect bridge, on Effect v4 ([d2697034](https://github.com/craft-ts/craft-ts/commit/d2697034))
- **effect:** wave 3, and close the 2.6 scope leak ([39a4e715](https://github.com/craft-ts/craft-ts/commit/39a4e715))
- **effect:** close finding 0.1-b — Effect errors checked at compile time ([407eb146](https://github.com/craft-ts/craft-ts/commit/407eb146))
- **effect:** task 3.3 — fine dependency-graph edges, completing wave 3 ([0b088eb9](https://github.com/craft-ts/craft-ts/commit/0b088eb9))
- ⚠️ **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))
- ⚠️ **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
- **effect:** add Effect-aware Craft adapters ([3a037252](https://github.com/craft-ts/craft-ts/commit/3a037252))
- **effect:** add Effect quickstart and adapter boundaries ([395b2880](https://github.com/craft-ts/craft-ts/commit/395b2880))
- **effect:** restrict Effect usage to loaders ([f5fe9d05](https://github.com/craft-ts/craft-ts/commit/f5fe9d05))
- **mcp:** treat architecture tests as the agent graph contract ([e48effa3](https://github.com/craft-ts/craft-ts/commit/e48effa3))
- **server-functions:** client boundary V2 — client middleware, client context, craftHandshake ([ec044d1a](https://github.com/craft-ts/craft-ts/commit/ec044d1a))
- **server-functions:** craftHandshakeMiddleware remplace requireClientDI ([83e1ddd9](https://github.com/craft-ts/craft-ts/commit/83e1ddd9))

### 🩹 Fixes

- stop leaking Angular types from craft public indexes ([1fcc0de6](https://github.com/craft-ts/craft-ts/commit/1fcc0de6))
- keep SignalSource yieldable and HostSignal readonly ([4568fc9a](https://github.com/craft-ts/craft-ts/commit/4568fc9a))
- keep defer interaction listening on non-element parents ([4009ed18](https://github.com/craft-ts/craft-ts/commit/4009ed18))
- preserve HTTP error status and repeated query params ([029955af](https://github.com/craft-ts/craft-ts/commit/029955af))
- connect Craft and Angular reactive graphs ([57a6dead](https://github.com/craft-ts/craft-ts/commit/57a6dead))
- preserve Angular signal consumers during Craft swap ([970da148](https://github.com/craft-ts/craft-ts/commit/970da148))
- retrace mixed Angular and Craft effect graphs ([b3e81262](https://github.com/craft-ts/craft-ts/commit/b3e81262))
- lazy Craft-to-Angular computed invalidation ([032b0a78](https://github.com/craft-ts/craft-ts/commit/032b0a78))
- evaluate craftComputed once per invalidation ([754254a3](https://github.com/craft-ts/craft-ts/commit/754254a3))
- recover thrown craftComputed and restore craftWatch options ([b88138a2](https://github.com/craft-ts/craft-ts/commit/b88138a2))
- restore Angular injection context in host injector run ([c34846c4](https://github.com/craft-ts/craft-ts/commit/c34846c4))
- keep interpreter queries and derived readers live ([7e3ca19c](https://github.com/craft-ts/craft-ts/commit/7e3ca19c))
- destroy linked Craft watches and finish TestBed migration ([d6566282](https://github.com/craft-ts/craft-ts/commit/d6566282))
- destroy linked Craft watches on resource and form eviction ([0e922b43](https://github.com/craft-ts/craft-ts/commit/0e922b43))
- destroy parallel form field state on eviction ([1e6d676f](https://github.com/craft-ts/craft-ts/commit/1e6d676f))
- bind parallel form item injectors to form DestroyRef ([e0cd77c8](https://github.com/craft-ts/craft-ts/commit/e0cd77c8))
- drop the page MCP client card on goodbye, not on every socket close ([8f204b85](https://github.com/craft-ts/craft-ts/commit/8f204b85))
- target the single ready page tab even when a reloading card remains ([c5c34c8b](https://github.com/craft-ts/craft-ts/commit/c5c34c8b))
- assign a new page clientId instead of evicting an already-open tab ([a432f387](https://github.com/craft-ts/craft-ts/commit/a432f387))
- treat a silent page WebSocket as reloading via protocol ping ([e5256f19](https://github.com/craft-ts/craft-ts/commit/e5256f19))
- load lazy route components and keep param signals live ([05d0672d](https://github.com/craft-ts/craft-ts/commit/05d0672d))
- wait for hello/ok, goodbye on tab close, and back off page MCP reconnects ([71ce4d27](https://github.com/craft-ts/craft-ts/commit/71ce4d27))
- resolve loadChildren and flush view transitions synchronously ([afed71f5](https://github.com/craft-ts/craft-ts/commit/afed71f5))
- keep page MCP navigate optional and destroy the badge on stop ([29947f59](https://github.com/craft-ts/craft-ts/commit/29947f59))
- stop stay loops and query remounts on Craft matches ([f64463a6](https://github.com/craft-ts/craft-ts/commit/f64463a6))
- say page targets one ready tab and wire demo navigate for goto ([5827e913](https://github.com/craft-ts/craft-ts/commit/5827e913))
- slice Craft matches per nested outlet depth ([61d43048](https://github.com/craft-ts/craft-ts/commit/61d43048))
- reuse parent outlets and honor Craft redirects ([52a4584b](https://github.com/craft-ts/craft-ts/commit/52a4584b))
- keep in-flight loadComponent across match reuse ([5c6eba9d](https://github.com/craft-ts/craft-ts/commit/5c6eba9d))
- close Craft router seam without Angular Router ([450f979c](https://github.com/craft-ts/craft-ts/commit/450f979c))
- isolate view-transition state and skipLocationChange url ([6ecb805c](https://github.com/craft-ts/craft-ts/commit/6ecb805c))
- clear view-transition state on skip and recover without Angular Router ([2caa38f7](https://github.com/craft-ts/craft-ts/commit/2caa38f7))
- subscribe Craft router trace to CRAFT_ROUTER events ([43726581](https://github.com/craft-ts/craft-ts/commit/43726581))
- move remaining Angular islands and restore TestBed tests ([b10e83e3](https://github.com/craft-ts/craft-ts/commit/b10e83e3))
- close Angular island cut without runtime require ([73df561d](https://github.com/craft-ts/craft-ts/commit/73df561d))
- restore DestroyRef on the Angular island ([d98612f9](https://github.com/craft-ts/craft-ts/commit/d98612f9))
- restore lib typecheck, CI coverage, and router contracts ([11b78e6e](https://github.com/craft-ts/craft-ts/commit/11b78e6e))
- keep TestBed remainder off CI until ngc is green ([8b581470](https://github.com/craft-ts/craft-ts/commit/8b581470))
- import CraftPendingComponentHost from @craft-ng/angular ([7fd880ee](https://github.com/craft-ts/craft-ts/commit/7fd880ee))
- treat Angular injection context as in-context for craftEffect ([c0fe4242](https://github.com/craft-ts/craft-ts/commit/c0fe4242))
- survive a destroyed Angular host injector and load templates as text ([7dba1804](https://github.com/craft-ts/craft-ts/commit/7dba1804))
- break the core<->angular build cycle and restore the interpreter suite ([56390ed6](https://github.com/craft-ts/craft-ts/commit/56390ed6))
- build both packages without Angular in the output ([c0fd44c7](https://github.com/craft-ts/craft-ts/commit/c0fd44c7))
- typecheck the demo cleanly ([820abcab](https://github.com/craft-ts/craft-ts/commit/820abcab))
- make a bound <select> show the value it is bound to ([ad110b12](https://github.com/craft-ts/craft-ts/commit/ad110b12))
- keep server function demo dependency free ([3e1b1b8b](https://github.com/craft-ts/craft-ts/commit/3e1b1b8b))
- support first publication after package rename ([aa8e9782](https://github.com/craft-ts/craft-ts/commit/aa8e9782))
- make demo release sync idempotent ([edcd82be](https://github.com/craft-ts/craft-ts/commit/edcd82be))
- **component:** let a pendingNode survive a synchronous suspension ([428603f0](https://github.com/craft-ts/craft-ts/commit/428603f0))
- **core:** keep the persister independent of effect timing ([aae62441](https://github.com/craft-ts/craft-ts/commit/aae62441))
- **core:** keep sibling dependency maps when a primitive has none ([7f30357c](https://github.com/craft-ts/craft-ts/commit/7f30357c))
- **correlation-id:** stop every binding from depending on the correlation id ([eda8dceb](https://github.com/craft-ts/craft-ts/commit/eda8dceb))
- **demo:** give the pagination demos the boundary they were missing ([d16e4d9c](https://github.com/craft-ts/craft-ts/commit/d16e4d9c))
- **demo:** restore the btn class on the pagination buttons ([b287029b](https://github.com/craft-ts/craft-ts/commit/b287029b))
- **effect:** route httpDeps were silently empty after the scope rename ([b8adf791](https://github.com/craft-ts/craft-ts/commit/b8adf791))
- **effect:** six more silently-broken type positions, found by sweeping ([1149e617](https://github.com/craft-ts/craft-ts/commit/1149e617))
- **effect:** merge main, and purge the old API the compiler could not see ([b1076de2](https://github.com/craft-ts/craft-ts/commit/b1076de2))
- **mutation:** run the loader once per call, on the right params ([e4f1075a](https://github.com/craft-ts/craft-ts/commit/e4f1075a))
- **pagination:** keep the previous rows while the next page loads ([d4b416c5](https://github.com/craft-ts/craft-ts/commit/d4b416c5))
- **pagination:** make `state` agree with the rows on screen ([7e26f84e](https://github.com/craft-ts/craft-ts/commit/7e26f84e))
- **router:** keep the route component alive across a param change ([6d993304](https://github.com/craft-ts/craft-ts/commit/6d993304))
- **signals:** stop alien-signals from overruling craft's own semantics ([5c95e956](https://github.com/craft-ts/craft-ts/commit/5c95e956))
- **signals:** let a self-referential read stay undefined, not throw ([d11dbe6a](https://github.com/craft-ts/craft-ts/commit/d11dbe6a))

### 🔥 Performance

- **insert-select:** stop a selected item from depending on the whole collection ([21471f16](https://github.com/craft-ts/craft-ts/commit/21471f16))

### ⚠️ Breaking Changes

- **effect:** land wave 1 — \_tag discriminant and providedIn scope ([d81618e4](https://github.com/craft-ts/craft-ts/commit/d81618e4))
  two public API renames.
  craftException({ code }) -> craftException({ \_tag })
  craftService({ scope }) -> craftService({ providedIn })
  Everything the Effect dossier needed is now on one branch: waves 0 through 3,
  finding 0.1-b closed, and the 2.6 scope leak fixed.
  Measured before merging (tools/effect-typecost/bench-wave1.mjs):
  type-check published build -0.00% instantiations; component specs -0.03%;
  effect specs -0.04% (marginally CHEAPER, because
  EffectExceptionOf collapsed from a transposition to the
  identity once craft adopted \_tag). Core specs read +0.89%, but
  that program carries 32 diagnostics more than its baseline and
  TypeScript explores further in error recovery — the figure is
  confounded, not a cost.
  runtime identical. Discrimination is 6.8 ns/op on both sides; the
  apparent +7.5% on isCraftException sits inside the reference
  branch's own noise band (11.9-13.3 ns over three runs).
  MIGRATION HAZARD, and it is not visible in those numbers. `scope ->
providedIn` fails loudly: the field is required, so every call site errors.
  `code -> _tag` can fail SILENTLY: exception plumbing written as
  `X extends { code: infer C }` or `Extract<X, { readonly code: string }>`
  resolves to `never` instead of erroring. That is how route exhaustiveness
  stayed switched off across several commits here while every library test
  passed. Anyone with generic types over craft exceptions should grep for those
  two shapes before trusting a green build.
  tools/craft-migrate-errors/ ships the codemod that did ~90% of this.
- **effect:** task 1.4 — service scope becomes providedIn ([f5b19d14](https://github.com/craft-ts/craft-ts/commit/f5b19d14))

### ❤️ Thank You

- Claude Opus 5
- Claude Sonnet 5
- Cursor @cursoragent
- Romain

## 0.7.0-beta.11 (2026-08-15)

### 🚀 Features

- **mcp:** ship a consumer MCP server, Agent Skills, and llms.txt ([690579d](https://github.com/craft-ts/craft-ts/commit/690579d))

### 🩹 Fixes

- **release:** version @craft-ts/mcp from its package.json ([f56c276](https://github.com/craft-ts/craft-ts/commit/f56c276))
- **release:** allow package-lock.json in the version bump ([bde68e9](https://github.com/craft-ts/craft-ts/commit/bde68e9))
- **release:** pack @craft-ts/mcp from an absolute path ([f112973](https://github.com/craft-ts/craft-ts/commit/f112973))

### ❤️ Thank You

- Cursor @cursoragent
- Romain

## 0.7.0-beta.10 (2026-08-15)

### 🩹 Fixes

- **component:** keep DOM listeners across patches and inherit parent route props ([51d1ae7](https://github.com/craft-ts/craft-ts/commit/51d1ae7))

### ❤️ Thank You

- Cursor @cursoragent
- Romain

## 0.7.0-beta.9 (2026-08-15)

### 🚀 Features

- **component:** add fieldControl a11y prop bundles ([0b24c02](https://github.com/craft-ts/craft-ts/commit/0b24c02))
- **component:** add disclosureControl ARIA linking ([c775e33](https://github.com/craft-ts/craft-ts/commit/c775e33))
- **component:** add buttonControl with opt-in keepFocusable ([27f80e6](https://github.com/craft-ts/craft-ts/commit/27f80e6))
- **component:** keep liveRegion mounted as an optional landmark ([db7403e](https://github.com/craft-ts/craft-ts/commit/db7403e))
- **component:** add getByRole and getByLabel template queries ([d0aacf4](https://github.com/craft-ts/craft-ts/commit/d0aacf4))
- **component:** add clickFocus for gesture-sync focusing ([410cf00](https://github.com/craft-ts/craft-ts/commit/410cf00))
- **core:** sync document lang and dir through BrowserDocument ([b65847b](https://github.com/craft-ts/craft-ts/commit/b65847b))

### 🩹 Fixes

- **component:** serialize htmlFor and boolean aria attributes ([2ddc6c2](https://github.com/craft-ts/craft-ts/commit/2ddc6c2))
- **component:** serialize boolean false on aria attributes ([594fc43](https://github.com/craft-ts/craft-ts/commit/594fc43))
- **component:** treat an explicit empty liveRegion label as provided ([1b6d4c1](https://github.com/craft-ts/craft-ts/commit/1b6d4c1))
- **component:** tighten getByRole errors and accessible names ([450eb2d](https://github.com/craft-ts/craft-ts/commit/450eb2d))
- **component:** restore RegExp lastIndex after getByRole name match ([85df08f](https://github.com/craft-ts/craft-ts/commit/85df08f))
- **component:** hide closed disclosure panels and clear label htmlFor ([5f04420](https://github.com/craft-ts/craft-ts/commit/5f04420))
- **core:** yield insertion state reads and writes ([83c9a18](https://github.com/craft-ts/craft-ts/commit/83c9a18))
- **core:** attach runtime meta to abstract inject helpers ([aeb0dc2](https://github.com/craft-ts/craft-ts/commit/aeb0dc2))

### ❤️ Thank You

- Cursor @cursoragent
- Romain

## 0.7.0-beta.8 (2026-08-13)

This was a version bump only, there were no code changes.

## 0.7.0-beta.7 (2026-08-13)

### 🚀 Features

- **component:** CSS variables contract for craft components ([dc6d2e8](https://github.com/craft-ts/craft-ts/commit/dc6d2e8))
- **component:** settledValue + pendingNode, type-safe suspension ([15a77ab](https://github.com/craft-ts/craft-ts/commit/15a77ab))
- **component:** pendingNode reloading slot, and reliable boundary recovery ([7dbf767](https://github.com/craft-ts/craft-ts/commit/7dbf767))

### ❤️ Thank You

- Claude Opus 5
- Romain

## 0.7.0-beta.6 (2026-08-12)

### 🚀 Features

- **forms:** support composed field insertions ([9dff8d8](https://github.com/craft-ts/craft-ts/commit/9dff8d8))
- **forms:** enforce grouped exception handling ([d807b88](https://github.com/craft-ts/craft-ts/commit/d807b88))

### ❤️ Thank You

- Romain

## 0.7.0-beta.5 (2026-08-11)

This was a version bump only, there were no code changes.

## 0.7.0-beta.4 (2026-08-11)

### 🩹 Fixes

- **release:** disable target log forwarding ([d34036b](https://github.com/craft-ts/craft-ts/commit/d34036b))

### ❤️ Thank You

- Romain

## 0.7.0-beta.3 (2026-08-11)

### 🩹 Fixes

- **release:** keep correlation tracking disabled in target ([72c35d8](https://github.com/craft-ts/craft-ts/commit/72c35d8))

### ❤️ Thank You

- Romain

## 0.7.0-beta.2 (2026-08-11)

### 🚀 Features

- add yieldable template contracts ([da8ebf1](https://github.com/craft-ts/craft-ts/commit/da8ebf1))
- add fine-grained component reactivity ([31c1a78](https://github.com/craft-ts/craft-ts/commit/31c1a78))
- **component:** merge component host properties ([099883b](https://github.com/craft-ts/craft-ts/commit/099883b))
- **component:** infer Angular directive inputs from node props ([50546af](https://github.com/craft-ts/craft-ts/commit/50546af))
- **component:** support configured Angular directive pipes ([e1076eb](https://github.com/craft-ts/craft-ts/commit/e1076eb))
- **component:** add scoped style registry and customization docs ([55f6432](https://github.com/craft-ts/craft-ts/commit/55f6432))
- **core:** add craftLazy for lazy service imports; rename untilSettled → craftUntilSettled ([c23c616](https://github.com/craft-ts/craft-ts/commit/c23c616))
- **core:** add craftMatch for exhaustive literal-union pattern matching ([1b2197c](https://github.com/craft-ts/craft-ts/commit/1b2197c))
- **core:** add Craft runtime registry ([02181ea](https://github.com/craft-ts/craft-ts/commit/02181ea))
- **core:** add Standard Schema validation primitives ([dfe47a4](https://github.com/craft-ts/craft-ts/commit/dfe47a4))
- **core:** add typed insertion pipes ([79d0ec9](https://github.com/craft-ts/craft-ts/commit/79d0ec9))
- **dev-tools:** add template migration tooling ([5e2ae2e](https://github.com/craft-ts/craft-ts/commit/5e2ae2e))
- **dev-tools:** enforce Craft HTTP transports ([a75157c](https://github.com/craft-ts/craft-ts/commit/a75157c))
- **dev-tools:** forbid Angular input output APIs ([4a37fd9](https://github.com/craft-ts/craft-ts/commit/4a37fd9))
- **dev-tools:** enforce yielded resource triggers ([2c240a8](https://github.com/craft-ts/craft-ts/commit/2c240a8))
- **graph:** polish dependency graph visualization ([fa25d06](https://github.com/craft-ts/craft-ts/commit/fa25d06))
- **release:** actionable git sync errors with fix commands ([e5892e6](https://github.com/craft-ts/craft-ts/commit/e5892e6))
- **routes:** make guarded data yieldable ([dddcd43](https://github.com/craft-ts/craft-ts/commit/dddcd43))
- **tooling:** add local log server and logs MCP server ([70849b6](https://github.com/craft-ts/craft-ts/commit/70849b6))

### 🩹 Fixes

- preserve demo template input state ([29efc15](https://github.com/craft-ts/craft-ts/commit/29efc15))
- **component:** accept literal element nodes ([28c7520](https://github.com/craft-ts/craft-ts/commit/28c7520))
- **demo:** use craft query status type ([c79a51d](https://github.com/craft-ts/craft-ts/commit/c79a51d))
- **demo:** keep app start callback synchronous ([c2939da](https://github.com/craft-ts/craft-ts/commit/c2939da))
- **release:** sync internal dependencies and demo tooling ([812fd0e](https://github.com/craft-ts/craft-ts/commit/812fd0e))

### ❤️ Thank You

- Claude
- Claude Opus 4.8
- Romain

## 0.7.0-beta.1 (2026-08-11)

### 🚀 Features

- add yieldable template contracts ([da8ebf1](https://github.com/craft-ts/craft-ts/commit/da8ebf1))
- add fine-grained component reactivity ([31c1a78](https://github.com/craft-ts/craft-ts/commit/31c1a78))
- **component:** merge component host properties ([099883b](https://github.com/craft-ts/craft-ts/commit/099883b))
- **component:** infer Angular directive inputs from node props ([50546af](https://github.com/craft-ts/craft-ts/commit/50546af))
- **component:** support configured Angular directive pipes ([e1076eb](https://github.com/craft-ts/craft-ts/commit/e1076eb))
- **component:** add scoped style registry and customization docs ([55f6432](https://github.com/craft-ts/craft-ts/commit/55f6432))
- **core:** add craftLazy for lazy service imports; rename untilSettled → craftUntilSettled ([c23c616](https://github.com/craft-ts/craft-ts/commit/c23c616))
- **core:** add craftMatch for exhaustive literal-union pattern matching ([1b2197c](https://github.com/craft-ts/craft-ts/commit/1b2197c))
- **core:** add Craft runtime registry ([02181ea](https://github.com/craft-ts/craft-ts/commit/02181ea))
- **core:** add Standard Schema validation primitives ([dfe47a4](https://github.com/craft-ts/craft-ts/commit/dfe47a4))
- **core:** add typed insertion pipes ([79d0ec9](https://github.com/craft-ts/craft-ts/commit/79d0ec9))
- **dev-tools:** add template migration tooling ([5e2ae2e](https://github.com/craft-ts/craft-ts/commit/5e2ae2e))
- **dev-tools:** enforce Craft HTTP transports ([a75157c](https://github.com/craft-ts/craft-ts/commit/a75157c))
- **dev-tools:** forbid Angular input output APIs ([4a37fd9](https://github.com/craft-ts/craft-ts/commit/4a37fd9))
- **dev-tools:** enforce yielded resource triggers ([2c240a8](https://github.com/craft-ts/craft-ts/commit/2c240a8))
- **graph:** polish dependency graph visualization ([fa25d06](https://github.com/craft-ts/craft-ts/commit/fa25d06))
- **release:** actionable git sync errors with fix commands ([e5892e6](https://github.com/craft-ts/craft-ts/commit/e5892e6))
- **routes:** make guarded data yieldable ([dddcd43](https://github.com/craft-ts/craft-ts/commit/dddcd43))
- **tooling:** add local log server and logs MCP server ([70849b6](https://github.com/craft-ts/craft-ts/commit/70849b6))

### 🩹 Fixes

- preserve demo template input state ([29efc15](https://github.com/craft-ts/craft-ts/commit/29efc15))
- **component:** accept literal element nodes ([28c7520](https://github.com/craft-ts/craft-ts/commit/28c7520))
- **demo:** use craft query status type ([c79a51d](https://github.com/craft-ts/craft-ts/commit/c79a51d))
- **release:** sync internal dependencies and demo tooling ([812fd0e](https://github.com/craft-ts/craft-ts/commit/812fd0e))

### ❤️ Thank You

- Claude
- Claude Opus 4.8
- Romain

## 0.6.0-beta.5 (2026-07-27)

### 🚀 Features

- add yieldable template contracts ([da8ebf1](https://github.com/craft-ts/craft-ts/commit/da8ebf1))
- **component:** merge component host properties ([099883b](https://github.com/craft-ts/craft-ts/commit/099883b))
- **component:** infer Angular directive inputs from node props ([50546af](https://github.com/craft-ts/craft-ts/commit/50546af))
- **component:** support configured Angular directive pipes ([e1076eb](https://github.com/craft-ts/craft-ts/commit/e1076eb))
- **component:** add scoped style registry and customization docs ([55f6432](https://github.com/craft-ts/craft-ts/commit/55f6432))
- **core:** add craftLazy for lazy service imports; rename untilSettled → craftUntilSettled ([c23c616](https://github.com/craft-ts/craft-ts/commit/c23c616))
- **core:** add craftMatch for exhaustive literal-union pattern matching ([1b2197c](https://github.com/craft-ts/craft-ts/commit/1b2197c))
- **release:** actionable git sync errors with fix commands ([e5892e6](https://github.com/craft-ts/craft-ts/commit/e5892e6))
- **tooling:** add local log server and logs MCP server ([70849b6](https://github.com/craft-ts/craft-ts/commit/70849b6))

### 🩹 Fixes

- **component:** accept literal element nodes ([28c7520](https://github.com/craft-ts/craft-ts/commit/28c7520))

### ❤️ Thank You

- Claude
- Claude Opus 4.8
- Romain

## 0.6.0-beta.4 (2026-07-23)

### 🚀 Features

- **core:** add craftLazy for lazy service imports; rename untilSettled → craftUntilSettled ([c23c616](https://github.com/craft-ts/craft-ts/commit/c23c616))
- **release:** actionable git sync errors with fix commands ([e5892e6](https://github.com/craft-ts/craft-ts/commit/e5892e6))

### ❤️ Thank You

- Claude Opus 4.8
- Romain

## 0.6.0-beta.2 (2026-07-20)

This was a version bump only, there were no code changes.

## 0.6.0-beta.1 (2026-07-20)

### 🚀 Features

- Enhance craft-service with provided input handling and branded service providers ([e3507f8](https://github.com/craft-ts/craft-ts/commit/e3507f8))
- add demo component for sending context to AI ([296c10e](https://github.com/craft-ts/craft-ts/commit/296c10e))
- add track functionality for dependency management in craftService ([56009ea](https://github.com/craft-ts/craft-ts/commit/56009ea))
- enhance route and service handling with typed providers and yield support ([c36489c](https://github.com/craft-ts/craft-ts/commit/c36489c))
- add route providers documentation and enhance abstract service functionality ([8c3a4db](https://github.com/craft-ts/craft-ts/commit/8c3a4db))
- implement generator-based redirectTo for type-safe dependency tracking in routes ([8223b4e](https://github.com/craft-ts/craft-ts/commit/8223b4e))
- introduce craftGen for reusable generator factories and enhance routing guards ([45e8f39](https://github.com/craft-ts/craft-ts/commit/45e8f39))
- enhance routing guards to support observables and async results ([6b2a770](https://github.com/craft-ts/craft-ts/commit/6b2a770))
- update version to 0.5.1-beta.0 in package.json ([5b2cace](https://github.com/craft-ts/craft-ts/commit/5b2cace))
- add per-file DI checks and ESLint workflow documentation ([f097662](https://github.com/craft-ts/craft-ts/commit/f097662))
- **core:** infrastructure CraftPrimitiveGen + craftUse ([03e2fc6](https://github.com/craft-ts/craft-ts/commit/03e2fc6))
- ⚠️ **core:** state/query/mutation/asyncProcess/queryParam retournent un générateur ([847ae73](https://github.com/craft-ts/craft-ts/commit/847ae73))
- ⚠️ **core:** suppression de track() ([f8780ce](https://github.com/craft-ts/craft-ts/commit/f8780ce))
- **core:** re-run loader on every imperative method call ([d72118d](https://github.com/craft-ts/craft-ts/commit/d72118d))
- **dev-tools:** codemod migrate-primitive-generators ([25c08b7](https://github.com/craft-ts/craft-ts/commit/25c08b7))
- **dev-tools:** règle require-primitive-generator-unwrap + maj des codemods ([3655a7e](https://github.com/craft-ts/craft-ts/commit/3655a7e))
- **forms:** type submit exception rules ([608753c](https://github.com/craft-ts/craft-ts/commit/608753c))
- **release:** add local multi-repo release command ([1ba0436](https://github.com/craft-ts/craft-ts/commit/1ba0436))
- **routes:** implement exhaustive route exception handling and child route mounting checks ([9bb55e5](https://github.com/craft-ts/craft-ts/commit/9bb55e5))

### 🩹 Fixes

- using afterRecomputation with readonly source ([ae220a7](https://github.com/craft-ts/craft-ts/commit/ae220a7))
- improve documentation clarity and correct typos across multiple files ([52859fb](https://github.com/craft-ts/craft-ts/commit/52859fb))
- **release:** install dependencies before local builds ([cd65e34](https://github.com/craft-ts/craft-ts/commit/cd65e34))

### ⚠️ Breaking Changes

- **core:** suppression de track() ([f8780ce](https://github.com/craft-ts/craft-ts/commit/f8780ce))
- **core:** state/query/mutation/asyncProcess/queryParam retournent un générateur ([847ae73](https://github.com/craft-ts/craft-ts/commit/847ae73))

### ❤️ Thank You

- Claude Fable 5
- Claude Opus 4.8
- Romain

## 0.1.0 (2026-03-29)

### 🚀 Features

- **core:** extract insert select changes ([6dcca39](https://github.com/craft-ts/craft-ts/commit/6dcca39))
- **exceptions:** add exceptions component and routing ([c3f12df](https://github.com/craft-ts/craft-ts/commit/c3f12df))

### 🩹 Fixes

- **core:** add missing insert-select implementation ([ae8dc4a](https://github.com/craft-ts/craft-ts/commit/ae8dc4a))

### ❤️ Thank You

- Romain

## 0.0.2 (2026-02-13)

### 🚀 Features

- enhance craft state management with detailed documentation and examples ([3125de5](https://github.com/craft-ts/craft-ts/commit/3125de5))
- enhance async methods tests and add detailed documentation for craft store functionality ([63bafe8](https://github.com/craft-ts/craft-ts/commit/63bafe8))
- add entities utilities and backlog documentation ([aff8650](https://github.com/craft-ts/craft-ts/commit/aff8650))
- enhance pagination placeholder data and add utility functions for entity management ([b589378](https://github.com/craft-ts/craft-ts/commit/b589378))
- enhance resource tracking and management in resourceById implementation ([6760d2a](https://github.com/craft-ts/craft-ts/commit/6760d2a))
- add comprehensive planning for 40 LinkedIn posts promoting craft-ts ([f3f0877](https://github.com/craft-ts/craft-ts/commit/f3f0877))

### 🩹 Fixes

- enable scoped store provider in test setup ([b1ecd7b](https://github.com/craft-ts/craft-ts/commit/b1ecd7b))

### ❤️ Thank You

- Romain
