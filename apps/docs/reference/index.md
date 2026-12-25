# API index

Every documented export, with the page that covers it. Use <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>F</kbd>.

For an explanation rather than a lookup, start from the [Guide](/guide/).
Coding agents: [llms.txt](https://craft-ts.github.io/craft/llms.txt) and
[coding agents](/resources/ai-agents).

## Entry points

| Import                    | What it holds                                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `@craft-ts/core`          | The application API: primitives, services, DI, routing, forms, the client of server functions                          |
| `@craft-ts/core/server`   | Server functions, their middlewares, layers and HTTP, Lambda and Worker adapters                                       |
| `@craft-ts/core/testing`  | The test harness: `CraftTestBed`, the service test helpers, `mockHttpRequestForRoute`                                  |
| `@craft-ts/core/devtools` | `provideCraftDevTools`, the MCP bridge methods, the page actor and the browser DevTools hook — development builds only |
| `@craft-ts/core/internal` | `ɵ`-prefixed hooks the other `@craft-ts/*` packages build on — not for application code                                |
| `@craft-ts/ai`            | The AI overlay, debug-session recording, replay and guided resume — never loaded by core                               |
| `@craft-ts/ai/style`      | The AI launcher's style tokens, importable from a `*.style.ts`                                                         |

## Primitives

| Symbol              | What it does                                             | Page                                                               |
| ------------------- | -------------------------------------------------------- | ------------------------------------------------------------------ |
| `state`             | Signal-based state you own                               | [Local state](/guide/state/local-state)                            |
| `craftStateMachine` | Declarative finite-state workflow                        | [State machines](/guide/state/state-machines)                      |
| `query`             | Server data, re-fetched from reactive `params`           | [query](/guide/state/server-state)                                 |
| `mutation`          | Server write, triggered explicitly                       | [Mutations](/guide/state/mutations)                                |
| `queryParams`       | State that lives in the URL query string                 | [queryParams](/guide/state/url-state)                              |
| `pathParams`        | A typed, route-scoped dynamic path segment               | [Path parameters](/guide/state/url-state#path-parameters)          |
| `asyncProcess`      | One-off async operation with lifecycle state             | [asyncProcess](/guide/state/async-process)                         |
| `craftAwait`        | Await a third-party Promise in a generator loader        | [Promise-based SDKs](/guide/state/server-state#promise-based-sdks) |
| `craftUse`          | Drives a primitive outside a generator (component field) | [Learn 1](/learn/01-first-state)                                   |

Not sure which one: [Which primitive should I use?](/guide/concepts/choose-primitive)

## Runtime context

Typed helpers that recover `get` / `set` / `update` / `patch` from DI, for
wrappers, WebMCP tools, and other advanced patterns. Everyday insertions
already receive those methods as arguments — see
[Anatomy of a primitive](/guide/concepts/primitive-anatomy#injectable-runtime-context).

| Symbol                                    | What it does                                                          | Page                                                                    |
| ----------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `injectStateMethodRuntimeContext`         | `state` writes inside an insertion method                             | [Anatomy](/guide/concepts/primitive-anatomy#injectable-runtime-context) |
| `injectQueryMethodRuntimeContext`         | `query` writes inside an insertion method                             | [Anatomy](/guide/concepts/primitive-anatomy#injectable-runtime-context) |
| `injectMutationMethodRuntimeContext`      | `mutation` writes inside an insertion method                          | [Anatomy](/guide/concepts/primitive-anatomy#injectable-runtime-context) |
| `injectQueryParamsMethodRuntimeContext`   | `queryParams` writes inside an insertion method                       | [Anatomy](/guide/concepts/primitive-anatomy#injectable-runtime-context) |
| `injectAsyncProcessMethodRuntimeContext`  | `asyncProcess` writes inside an insertion method                      | [Anatomy](/guide/concepts/primitive-anatomy#injectable-runtime-context) |
| `injectPrimitiveMethodRuntimeContext`     | Same context, untyped `kind`                                          | [Anatomy](/guide/concepts/primitive-anatomy#injectable-runtime-context) |
| `providePrimitiveResourceRuntimeObserver` | Observes `query` / `mutation` / `asyncProcess` / `queryParams` values | [Anatomy](/guide/concepts/primitive-anatomy#injectable-runtime-context) |

## Composition

| Symbol                                                      | What it does                                               | Page                                                       |
| ----------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------- |
| `craftPipe`                                                 | Composes several insertions into one                       | [Composing insertions](/guide/concepts/insertion-pipes)    |
| `craftPrivate`                                              | Keeps a primitive internal to a craftService or insertion  | [craftService](/guide/app/craft-service)                   |
| `craftExpose`                                               | Exposes any value on a craftService or insertion           | [Insertions](/guide/concepts/insertions)                   |
| `insertStatePipe`                                           | Composes several `state` insertions                        | [Composing insertions](/guide/concepts/insertion-pipes)    |
| `insertQueryPipe`                                           | Composes several `query` insertions                        | [Composing insertions](/guide/concepts/insertion-pipes)    |
| `insertMutationPipe`                                        | Composes several `mutation` insertions                     | [Composing insertions](/guide/concepts/insertion-pipes)    |
| `insertQueryParamsPipe`                                     | Composes several `queryParams` insertions                  | [Composing insertions](/guide/concepts/insertion-pipes)    |
| `insertAsyncProcessPipe`                                    | Composes several `asyncProcess` insertions                 | [Composing insertions](/guide/concepts/insertion-pipes)    |
| `insertStateMachinePipe`                                    | Composes several `craftStateMachine` insertions            | [Composing insertions](/guide/concepts/insertion-pipes)    |
| `craftGen`                                                  | A standalone tracked generator                             | [Generators](/guide/concepts/generators)                   |
| `craftMatch`                                                | Exhaustive pattern matching                                | [Pattern matching](/guide/advanced/pattern-matching)       |
| `.pipe(...)`                                                | Program operators on a craft generator                     | [Program operators](/guide/advanced/program-operators)     |
| `catchTag`, `retry`                                         | Operators for `.pipe(...)`                                 | [Program operators](/guide/advanced/program-operators)     |
| `withProviders`, `withDynamicProviders`, `DynamicProviders` | Providers of a component, stable or chosen from its inputs | [Customization](/guide/components/customization)           |
| `ProvidedServiceNames` (`@craft-ts/core`)                   | Service names guaranteed by a fixed provider list          | [Service providers](/guide/app/craft-service)              |
| `CraftComponentMissingProviders` (`@craft-ts/component`)    | Services a test still needs to provide for a component     | [Customization](/guide/components/customization)           |
| `renderContent`, `KeyedComponentNode`                       | Renders keyed content passed to a component                | [Content projection](/guide/components/content-projection) |

## Insertions

| Symbol                                                                                                                                         | What it does                                                                                                                                                                                  | Page                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `insertSelect`                                                                                                                                 | Derives a slice of a primitive                                                                                                                                                                | [Selecting](/guide/state/select)                                                                         |
| `insertEntities`                                                                                                                               | Entity collection storage and updates                                                                                                                                                         | [Collections](/guide/state/collections)                                                                  |
| `insertQueryCache`                                                                                                                             | Freshness and cache policy, in memory or persisted through the configured storage backend                                                                                                     | [Persistence](/guide/state/persistence)                                                                  |
| `QueryCacheOptions`, `QueryCachePersistOptions`, `QueryCacheIdentity`, `QueryCacheInsertion`, `QueryCacheIsFresh`, `QueryCacheJudgesFreshness` | The shapes around `insertQueryCache`: its in-memory options (`staleTime`, `gcTime`), the persisted ones, the `{ storeName, key }` identity, the insertion it returns and its `isFresh` reader | [Persistence](/guide/state/persistence#options)                                                          |
| `insertReloadOnReconnect`, `insertReloadOnVisible`, `insertReloadOn`, `insertReloadInterval`                                                   | Reload policies: connection back, tab visible, a `source$` emits, every N ms                                                                                                                  | [Reloading when the user comes back](/guide/state/server-state#reloading-when-the-user-comes-back)       |
| `insertDeferWhenOffline`, `DeferredIntent`                                                                                                     | Keeps a mutation made offline, shows it, sends it when the connection is back                                                                                                                 | [Not losing an intention while offline](/guide/state/server-state#not-losing-an-intention-while-offline) |
| `insertCumulativePages`, `CumulativePagesOptions`, `CumulativePagesOutputs`                                                                    | « Load more »: pages kept alive, flattened `items`, `extend()`                                                                                                                                | [Load more](/guide/state/pagination-placeholder#load-more-cumulative-pages)                              |
| `insertCancelOnLeave`                                                                                                                          | Cancel the key a query leaves and load it again when it comes back (a `switchMap` per key)                                                                                                    | [Drop the page you leave](/guide/state/pagination-placeholder#drop-the-page-you-leave)                   |
| `ResourceAttemptCancellation`                                                                                                                  | The `reason` of a `cancelled` attempt event on `events$`                                                                                                                                      | [Reacting to an attempt](/guide/state/server-state#reacting-to-an-attempt)                               |
| `ResourceAttemptStartCause`                                                                                                                    | The `cause` of a `started` attempt event: `'mutation'` for a reload a mutation asked for                                                                                                      | [Reacting to an attempt](/guide/state/server-state#reacting-to-an-attempt)                               |
| `insertReactOnMutation`                                                                                                                        | Reloads / optimistically patches on a mutation                                                                                                                                                | [React on mutation](/guide/state/react-on-mutation)                                                      |
| `insertPaginationPlaceholderData`                                                                                                              | Placeholder rows while a page loads                                                                                                                                                           | [Pagination placeholder](/guide/state/pagination-placeholder)                                            |
| `craftEntityCache`, `CraftEntityCache`, `CraftEntityCacheOptions`, `EntityCacheId`, `EntityCacheMerge`                                         | Declares, in a service, the entity cache that the queries below it share                                                                                                                      | [Sharing entities between queries](/guide/state/server-state#sharing-entities-between-queries)           |
| `insertEntityCache`                                                                                                                            | Feeds and reads the entity cache from a query: `entities` for a list, `entity` for a detail                                                                                                   | [Sharing entities between queries](/guide/state/server-state#sharing-entities-between-queries)           |
| `insertEntityCacheStorage`, `EntityCacheStorageOptions`, `EntityCacheInsertion`, `EntityCacheInsertionContext`, `EntityCacheStorageRequest`    | Keeps an entity cache in the application's `StoragePersister`; a restored entity only seeds                                                                                                   | [Keeping the cache between visits](/guide/state/server-state#keeping-the-cache-between-visits)           |

## Forms

| Symbol                                                                      | What it does                               | Page                                  |
| --------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------- |
| `insertForm`                                                                | Derives a form from a `state`              | [Forms](/guide/forms/)                |
| `insertFormAttributes`                                                      | Validators, `disable`, `hidden`            | [Forms](/guide/forms/)                |
| `selectFormTree`                                                            | Targets a field sub-tree                   | [Nested forms](/guide/forms/nested)   |
| `formAttributes`                                                            | `insertFormAttributes` inside a generator  | [Forms](/guide/forms/)                |
| `insertSelectFormTree`                                                      | Older insertion form of `selectFormTree`   | [Nested forms](/guide/forms/nested)   |
| `insertSubFormField`                                                        | A nested sub-form                          | [Nested forms](/guide/forms/nested)   |
| `insertFormSubmit`                                                          | Wires submission to a mutation             | [Submitting](/guide/forms/submit)     |
| `insertNoopTypingAnchor`                                                    | Type anchor for the older form style       | [Forms](/guide/forms/)                |
| `CraftFieldDirective`                                                       | Binds a typed field to a Craft DOM node    | [Forms](/guide/forms/)                |
| `fieldErrorNode.exhaustive` / `.partial`                                    | Exhaustive or partial validation rendering | [Forms](/guide/forms/)                |
| `cRequired`, `cEmail`, `cMin`/`cMax`, `cMinLength`/`cMaxLength`, `cPattern` | Built-in validators                        | [Validators](/guide/forms/validation) |
| `cValidate`, `cAsyncValidate`                                               | Custom and async validators                | [Validators](/guide/forms/validation) |

## Services and DI

| Symbol                                                                                                       | What it does                                                                                      | Page                                                                        |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `craftService`                                                                                               | Declares a named, scoped service                                                                  | [craftService](/guide/app/craft-service)                                    |
| `abstract`                                                                                                   | Declares a contract with no implementation                                                        | [Abstract services](/guide/app/abstract-services)                           |
| `X.OmitInputs`                                                                                               | Opts out of a service's input bindings                                                            | [Public API](/guide/app/expose-api)                                         |
| `onAppStart`                                                                                                 | Startup callback owned by a service                                                               | [App start](/guide/app/app-start)                                           |
| `provideAppStart`                                                                                            | Startup function outside any service                                                              | [App start](/guide/app/app-start)                                           |
| `CraftInjector`                                                                                              | The injector type, and its token                                                                  | [Service scopes](/guide/app/service-scopes)                                 |
| `CRAFT_DI_DIAGNOSTIC_CODES`, `CRAFT_DI_DIAGNOSTICS`, `CraftDiDiagnosticCode`, `CraftDiDiagnosticDescription` | The codes the injector puts on its errors, and their causes and fixes (dependency injection only) | [Dependency-injection diagnostics](/guide/diagnostics/dependency-injection) |
| `runInCraftContext`                                                                                          | Runs a function in an injector's context                                                          | [Service scopes](/guide/app/service-scopes)                                 |
| `CraftProviders`                                                                                             | Providers grouped by a `provide…` helper                                                          | [Service scopes](/guide/app/service-scopes)                                 |
| `isCraftDevMode`                                                                                             | Whether the app runs in development mode                                                          | [Schema validation](/guide/state/schema-validation)                         |
| `craftLazy`                                                                                                  | Defers a service's instantiation                                                                  | [Lazy services](/guide/app/lazy-services)                                   |
| `craftRegisterFor`                                                                                           | Registry-driven service resolution                                                                | [Register](/guide/app/register)                                             |
| `provideCraftTargetWrapper`                                                                                  | Wraps craft targets at a provider boundary                                                        | [Target wrapper](/guide/app/target-wrapper)                                 |
| `provideTemplateTrace`                                                                                       | Wraps effective template renders                                                                  | [Observability](/guide/advanced/observability)                              |
| `provideCraftRouterTrace`                                                                                    | Wraps Router events and Craft route stages                                                        | [Observability](/guide/advanced/observability)                              |
| `provideCraftHttpTrace`                                                                                      | Wraps CraftHttpClient requests                                                                    | [Observability](/guide/advanced/observability)                              |
| `craftAppConfig`                                                                                             | Application config with the routing graph                                                         | [Routing setup](/guide/routing/setup)                                       |

## Routing

| Symbol                                                                                                                                   | What it does                                                                       | Page                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `craftRoute`, `craftRoutes`                                                                                                              | Declares typed routes and collections                                              | [Setup](/guide/routing/setup)                                                                                                 |
| `CraftRouteRegistry`, `CraftRouteRegistryMismatch`, `AssertCraftRouteRegistry`                                                           | A path registry written out, checked against the routes                            | [Learn step 9](/learn/09-routing#the-check-that-pays-for-all-of-this)                                                         |
| `queryParams`, `QueryParamsDefinition`                                                                                                   | Creates local query state or a lazy route definition read with `yield*`            | [Route parameters](/guide/routing/route-providers)                                                                            |
| `RouteProvidedNamesOf`, `AnyQueryParamsConfig`, `QueryParamsTrackedDependencies`                                                         | Types supporting route provided services and query parameter definitions           | [Route parameters](/guide/routing/route-providers)                                                                            |
| `queryParamCodec`, `QueryParamsCodec`, `queryParamsDebounce`, `queryParamsThrottle`, `withQueryParamsDefaults`, `QueryParamsDefaults`    | Built-in URL codecs, URL write rate limits and app-wide `queryParams` defaults     | [queryParams](/guide/state/url-state#built-in-codecs)                                                                         |
| `RouteCheckedDI`, `CanRun`                                                                                                               | Compile-time DI check for a routed component                                       | [Setup](/guide/routing/setup)                                                                                                 |
| `.withParent`, `ParentRoutes`, `assertChildRouteMounts`                                                                                  | Pins a child collection to its mount                                               | [Scaling routes](/guide/routing/scaling)                                                                                      |
| `CraftRouteLazyLoadHelpers.withRetry`                                                                                                    | Retryable lazy `loadComponent` / `loadChildren`                                    | [Setup](/guide/routing/setup)                                                                                                 |
| `provideCraftRouter`, `provideCraftLoading`                                                                                              | Router with craft loading features                                                 | [Pending UI](/guide/routing/pending-ui)                                                                                       |
| `withHashLocation`                                                                                                                       | Keep client routes after `#` for fixed-path static hosting                         | [Hash location](/guide/routing/hash-location)                                                                                 |
| `withA11yNavigationFocus`, `CraftTitleStrategy`                                                                                          | Focus after nav; route `title` → document                                          | [Accessibility](/guide/components/accessibility)                                                                              |
| `heading`, `headingSection`, `headingRoot`, `skipLink`, `liveRegion`, `fieldControl`, `disclosureControl`, `buttonControl`, `clickFocus` | Relative outline, skip link, live regions, accessible control props, focus         | [Accessibility](/guide/components/accessibility)                                                                              |
| `withErrorComponent`, `withRouteLoadError`, `withTransitionTimings`                                                                      | Router features                                                                    | [Route load errors](/guide/routing/route-load-errors)                                                                         |
| `CraftRouterOutlet`                                                                                                                      | Non-blocking outlet                                                                | [Pending UI](/guide/routing/pending-ui)                                                                                       |
| `CraftRouterLink`                                                                                                                        | Type-safe navigation target                                                        | [Setup](/guide/routing/setup)                                                                                                 |
| `withScrollRestoration`, `CraftScrollRestorationFeature`                                                                                 | Router feature: scroll back on Back/Forward                                        | [Navigation behaviour](/guide/routing/navigation-behaviour#restore-the-scroll-on-back-forward-withscrollrestoration)          |
| `CraftNavigationBlocker`, `CraftNavigationBlockerOptions`                                                                                | Handle and options of `router.block`, which holds back a navigation                | [Navigation behaviour](/guide/routing/navigation-behaviour#block-a-navigation-router-block)                                   |
| `CraftSearchMiddleware`, `applyCraftSearchMiddleware`                                                                                    | Retain / strip rules for search params (`retainSearchParams`, `stripSearchParams`) | [Navigation behaviour](/guide/routing/navigation-behaviour#search-params-a-link-carries-retainsearchparams-stripsearchparams) |
| `assertExhaustiveRouteExceptions`                                                                                                        | Exhaustiveness proof for route exceptions                                          | [Exceptions](/guide/concepts/exceptions)                                                                                      |

## Server functions

Imported from `@craft-ts/core/server`; the client side stays in `@craft-ts/core`.

| Symbol                                                                                                                          | What it does                                                         | Page                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `serverFunction`, `portableServerFunction`                                                                                      | Declares a server function and its transport contract                | [Server functions](/guide/app/server-functions)                          |
| `craftMiddleware`, `craftRequestContext`, `clientContext`                                                                       | Server middlewares and the request context they verify               | [Server functions](/guide/app/server-functions)                          |
| `serverLayer`, `createServer`, `createHttpServer`                                                                               | Assembles the functions and serves them over HTTP, Lambda or Workers | [Server functions](/guide/app/server-functions)                          |
| `createServerFunctionClient` (`@craft-ts/core`)                                                                                 | Calls server functions from the browser with typed failures          | [Server functions](/guide/app/server-functions)                          |
| `ServerFunctionUploadOptions`                                                                                                   | Bounds the large request bodies a registry reads at once             | [Large request bodies](/guide/app/server-functions#large-request-bodies) |
| `fileField`, `FileField`, `FileFieldOptions`, `ServerFunctionFile`, `ServerFunctionFiles`                                       | Declares the files a server function takes, and what it receives     | [File uploads](/guide/app/file-uploads)                                  |
| `ServerFunctionFileError`, `ServerFunctionFileErrorCode`                                                                        | The refusal of a file, with its code, status and declared field      | [File uploads](/guide/app/file-uploads#what-is-checked-and-when)         |
| `ServerFunctionFileInputs`, `ServerFunctionContractFileInputs`, `ServerFunctionDistinctFileKeys`, `ServerFunctionReceivedFiles` | Types of the files on the caller and handler sides                   | [File uploads](/guide/app/file-uploads#call-it)                          |

## Server rendering

| Symbol                                                     | What it does                                                            | Page                                               |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------- |
| `renderCraft`, `renderToString`                            | Renders an isolated request to HTML, CSS, and a transfer snapshot       | [SSR and hydration](/guide/advanced/ssr-hydration) |
| `startCraft`                                               | Hydrates an SSR host or mounts a fresh client application automatically | [SSR and hydration](/guide/advanced/ssr-hydration) |
| `hydrateCraft`                                             | Restores transferred state and claims the existing browser DOM          | [SSR and hydration](/guide/advanced/ssr-hydration) |
| `pendingNode({ ssr })`                                     | Suspension boundary: declares `block`, `fallback`, or `client` behavior | [SSR and hydration](/guide/advanced/ssr-hydration) |
| `CraftSsrPolicy`, `provideCraftSsrPolicy`                  | Route-level default SSR policy                                          | [SSR and hydration](/guide/advanced/ssr-hydration) |
| `CraftUnhandledSsrResolutionError`, `CraftSsrTimeoutError` | Reports missing policies and timed-out blocking sources                 | [SSR and hydration](/guide/advanced/ssr-hydration) |
| `CraftTransferRedactor`                                    | Rewrites one value before SSR writes it into the HTML                   | [SSR and hydration](/guide/advanced/ssr-hydration) |

## Contracts

Type-only readers: what a program, service, resource, stream, component or
route gives, fails with, needs and waits for.

| Symbol                                                                                | What it does                                                  | Page                                   |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------- |
| `ContractOf`                                                                          | The four answers of one thing, exceptions by code             | [Contracts](/guide/concepts/contracts) |
| `SuccessOf`, `ExceptionsOf`, `ExceptionCodesOf`, `RequirementsOf`, `PendingSourcesOf` | One answer at a time                                          | [Contracts](/guide/concepts/contracts) |
| `CraftRouteOf`                                                                        | Picks one route of a `craftRoutes` collection for the readers | [Contracts](/guide/concepts/contracts) |

### Background refresh types

| Symbol                                           | What it does                                                                                                                                  | Page                                                                   |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `CraftSettledReloadSourcesOf` (`@craft-ts/core`) | Reads the source names requiring refresh UI from a settled reader or computed, e.g. `CraftSettledReloadSourcesOf<typeof users.settledValue>`. | [asyncStateNode](/guide/components/async-state-node#a-state-a-handler) |
| `ExtractCraftReloadSources` (`@craft-ts/core`)   | Extracts those names from the yielded type of a generator. Returns `never` when no reload source is declared.                                 | [asyncStateNode](/guide/components/async-state-node#a-state-a-handler) |

### Async state types

| Symbol                                                                    | What it does                                                                                                                                                                                           | Page                                                                                                      |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `asyncStateNode` (`@craft-ts/component`)                                  | Answers async states for one or more sources, including writes linked to displayed queries. `.observe` is informational only.                                                                          | [asyncStateNode](/guide/components/async-state-node)                                                      |
| `AsyncStateSource`, `AsyncStateTimingOptions` (`@craft-ts/component`)     | Anything exposing a `settledValue`: a `query`, a `mutation` or an `asyncProcess`.                                                                                                                      | [asyncStateNode](/guide/components/async-state-node#forms)                                                |
| `noFeedback`, `NoFeedback` (`@craft-ts/component`)                        | Answers a phase with nothing, on purpose: `noFeedback('reason')`, the reason is mandatory.                                                                                                             | [asyncStateNode](/guide/components/async-state-node#nofeedback-reason-no-feedback-on-purpose)             |
| `provideAsyncTimings`, `AsyncTimings` (`@craft-ts/core`)                  | Smart loading for the app: `{ after: 300, minimum: 400, slow: 3000 }` ms. `AsyncTiming` (`'smart' \| 'immediate'`) is the site option.                                                                 | [asyncStateNode](/guide/components/async-state-node#smart-loading-when-the-indicator-shows)               |
| `asyncSlot` (`@craft-ts/style`)                                           | Where a loading feedback goes: `overlay`, `stack` (+ `cell`), `reserved({ block })`, `shift(reason)`. Also tells the renderer whether it lies over the data or replaces it.                            | [asyncStateNode](/guide/components/async-state-node#a-feedback-needs-a-slot-asyncslot)                    |
| `asyncPhase` (`@craft-ts/style`)                                          | Paint-only style axis following a source (`idle`, `loading`, `reloading`, `resolved`, `local`, `exception`, `slow`) and the `asyncPhase`, `observePhase` and `asyncTiming` element props that bind it. | [asyncStateNode](/guide/components/async-state-node#asyncphase-animate-an-existing-element-in-css)        |
| `AsyncStateHandlers`, `AsyncStateObserveHandlers` (`@craft-ts/component`) | The handler set of `asyncStateNode`, and the one of `.observe` where exception codes are optional.                                                                                                     | [asyncStateNode](/guide/components/async-state-node#a-state-a-handler)                                    |
| `CraftSettledIdleSourcesOf` (`@craft-ts/core`)                            | Reads the source names that can be idle from a settled reader or computed.                                                                                                                             | [asyncStateNode](/guide/components/async-state-node#idle-is-an-obligation)                                |
| `CraftSettledReplacedSourcesOf` (`@craft-ts/core`)                        | Reads the source names that keep showing replacement data while they load.                                                                                                                             | [Replacement data answers `loading`](/guide/components/async-state-node#replacement-data-answers-loading) |
| `CraftSettledLoadingSourcesOf` (`@craft-ts/core`)                         | Reads the source names that still demand a `loading` answer: the replaced ones are left out.                                                                                                           | [Replacement data answers `loading`](/guide/components/async-state-node#replacement-data-answers-loading) |
| `ExtractCraftIdleSources` (`@craft-ts/core`)                              | Extracts those names from the yielded type of a generator. Returns `never` when no source can be idle.                                                                                                 | [asyncStateNode](/guide/components/async-state-node#idle-is-an-obligation)                                |

## Exceptions

| Symbol                             | What it does                             | Page                                                            |
| ---------------------------------- | ---------------------------------------- | --------------------------------------------------------------- |
| `craftException`                   | Creates a declared, typed exception      | [Exceptions](/guide/concepts/exceptions)                        |
| `craftExceptionHandler`            | Handles route exceptions                 | [Exceptions](/guide/concepts/exceptions)                        |
| `.exceptions()`, `.hasException()` | Reads a primitive's exceptions by origin | [query](/guide/state/server-state)                              |
| `.globalError()`                   | Delegates to the global error component  | [Global error component](/guide/routing/global-error-component) |

## Reactivity

| Symbol                           | What it does                                                     | Page                                                                               |
| -------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `craftComputed`                  | Tracked `computed`                                               | [craftComputed](/guide/reactivity/craft-computed)                                  |
| `craftLiteral`                   | Marks a technical string value                                   | [craftComputed](/guide/reactivity/craft-computed#technical-values-craftliteral)    |
| `craftEffect`                    | Tracked `effect`                                                 | [craftEffect](/guide/reactivity/craft-effect)                                      |
| `craftMethod`                    | A tracked method on a primitive                                  | [craftMethod](/guide/reactivity/craft-method)                                      |
| `emitOutput`                     | Calls a component output from a generator, even if it is missing | [Components](/guide/components/)                                                   |
| `source$`                        | An imperative event source                                       | [source$](/guide/reactivity/source)                                                |
| `sourceGroup$`, `SourceGroup$`   | A source whose emissions are named by cause                      | [sourceGroup$](/guide/reactivity/source#one-emission-site-per-source-sourcegroup)  |
| `on$`                            | Binds a method to a source                                       | [on$](/guide/reactivity/on)                                                        |
| `fromEventToSource$`             | DOM event → source                                               | [fromEventToSource$](/guide/reactivity/from-event-to-source)                       |
| `sourceFromEvent`                | Event-driven source helper                                       | [sourceFromEvent](/guide/reactivity/source-from-event)                             |
| `toChanges` (`@craft-ts/stream`) | Each change of a reactive value, not the value it starts with    | [Reactive values as streams](/guide/reactivity/streams#reactive-values-as-streams) |
| `toStream` (`@craft-ts/stream`)  | A reactive value's current value, then each change               | [Reactive values as streams](/guide/reactivity/streams#reactive-values-as-streams) |

## HTTP and boundaries

| Symbol                                                                 | What it does                                                                            | Page                                                                                        |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `CraftHttpClient`                                                      | Tracked HTTP client with typed exceptions                                               | [query](/guide/state/server-state)                                                          |
| `CraftBinaryHttpClient`                                                | Tracked raw-body HTTP PUT for binary uploads                                            | [query](/guide/state/server-state)                                                          |
| `craftHttpClient`                                                      | Named HTTP client of one API: its base URL and the headers its requests carry           | [query](/guide/state/server-state#one-client-per-api)                                       |
| `CraftNamedHttpClient`, `CraftHttpClientDsl`                           | The type of a client made by `craftHttpClient`; the methods every HTTP client has       | [query](/guide/state/server-state#one-client-per-api)                                       |
| `CraftHttpHeaders`, `CraftHttpHeadersError`                            | What the headers of a client return; the failure that kept a request from leaving       | [query](/guide/state/server-state#one-client-per-api)                                       |
| `parseLinkHeader`, `CraftHttpDecodeContext`                            | RFC 8288 `Link` reader that never throws; the `{ headers, status }` a `decode` receives | [Validating the loader result](/guide/state/schema-validation#validating-the-loader-result) |
| `craftService({ browserBoundary: true })`                              | Marks a service as a browser boundary                                                   | [Browser boundaries](/guide/testing/browser-boundaries)                                     |
| `BrowserDocument`, `BrowserDocument.setLang`, `BrowserDocument.setDir` | Reads and updates document title, language, and direction                               | [Browser boundaries](/guide/testing/browser-boundaries)                                     |
| `Console`                                                              | Yieldable console, overridable for tracing                                              | [Observability](/guide/advanced/observability)                                              |

## Testing

`CraftTestBed`, `setupCraftServiceTestingByRegister` and `mockHttpRequestForRoute`
are imported from `@craft-ts/core/testing`.

| Symbol                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | What it does                                                            | Page                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------- |
| `setupCraftServiceTestingByRegister`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Sets up a service from a full register                                  | [Testing services](/guide/testing/services)             |
| `setupCraftServiceTestingByRegister.boundaryOnly`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Keeps the graph real, mocks boundaries                                  | [Browser boundaries](/guide/testing/browser-boundaries) |
| `mockHttpRequestForRoute`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Mocks endpoints for a route                                             | [Browser boundaries](/guide/testing/browser-boundaries) |
| `ComponentTemplateOf`, `TemplateChildren`, `SetupTestComponentTemplate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Resolves a component's nodes and validates its template at compile time | [Type-level tests](/guide/testing/type-level)           |
| `TemplateHasElement`, `TemplateRendersNamedElementWhen`, `TemplateNamedElementRendersStateWhen`, `TemplateNamedElementDelegatesToContext`, `TemplateRenderAvailableActionWhen`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Proves what a template renders and uses                                 | [Type-level tests](/guide/testing/type-level)           |
| `Expect`, `Equal`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Turns a type-level result into a compile-time assertion                 | [Type-level tests](/guide/testing/type-level)           |
| `createArchitectureGraph`, `noExclusiveLink`, `assertCraftUnique`, `assertHttpEndpointUnique`, `assertCraftComputedPure`, `assertNoDependencyCycles`, `assertDeclarativeArchitecture`, `assertInputActionForms`, `assertRouteDiProofs`, `assertPathBoundaries`, `assertMutationHasReactOn`, `assertPrimitiveLoaderRequirements`, `assertQueryMutationHasServerState`, `assertResourceParamsPreferQueryParams`, `assertQueryParamsRouteOwnership`, `assertPersistedPrimitiveHasUnique`, `assertInsertSelectUnique`, `assertCraftEffectNoNetwork`, `assertCraftEffectNoImperativeSync`, `assertInteractiveElementNamed`, `assertMetricThresholds` | Typed lookups and declarative architecture helpers                      | [Architecture rules](/guide/testing/architecture)       |

## Typed styles

`@craft-ts/style` is a **build step**: none of these symbols emit anything
without `craftStyle` from `@craft-ts/style/vite` in the Vite config. See
[Activating the style system](/guide/style/setup).

| Symbol                                                                                                                               | What it does                                                        | Page                                              |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------- |
| `craftStyle`, `emitStyles`, `renderCss`, `styleDump`, `findStyleModules`                                                             | The build-time emitter and its artefacts (`@craft-ts/style/vite`)   | [Activating the style system](/guide/style/setup) |
| `definePalette`, `darkOf`, `palette`                                                                                                 | Colour tokens carrying both of their values, plus the default set   | [Defining a design system](/guide/style/define)   |
| `defineBreakpoints`, `at`, `above`, `below`                                                                                          | The viewport axis, as an ordered one                                | [Defining a design system](/guide/style/define)   |
| `defineStateAxis`, `defineAxis`, `onlyVarsOfKind`, `axisPoint`                                                                       | Attribute-driven axes, with an optional write constraint            | [Defining a design system](/guide/style/define)   |
| `defineContainer`                                                                                                                    | A container axis, closed at the element that declares the container | [Defining a design system](/guide/style/define)   |
| `scheme`, `motion`, `forcedColors`, `contrast`, `scrollState`, `descendant`                                                          | The standard axes, driven by the user agent or by element state     | [Axes and the matrix](/guide/style/variants)      |
| `cssVars`, `kind`, `assign`, `set`                                                                                                   | Typed custom properties, registered through `@property`             | [Tokens and variables](/guide/style/tokens)       |
| `space`, `unit`, `radii`, `radius`, `lineWidth`, `num`, `text`, `font`                                                               | The closed value scales — no value is a string                      | [Tokens and variables](/guide/style/tokens)       |
| `unsafeLength`, `unsafeAssume`                                                                                                       | The marked escape hatches; both propagate `unproven`                | [Tokens and variables](/guide/style/tokens)       |
| `craftStyles`, `when`                                                                                                                | A sheet, and conjunction by nesting                                 | [Axes and the matrix](/guide/style/variants)      |
| `requires`, `provides`, `declares`, `assertContextSatisfied`, `scrollPort`, `noClipping`, `containerType`, `clipOverflow`            | Context obligations, and where they become an error                 | [Context obligations](/guide/style/obligations)   |
| `visualMatrix`, `applyScenario`, `branch`, `contentCases`, `assertExhaustiveVisualMatrix`, `baselinesIn`                             | The scenario matrix (`@craft-ts/style-testing`)                     | [Testing visual states](/guide/style/testing)     |
| `matrixSizeByComponent`, `impactedClasses`, `varsWrittenBy`, `danglingVars`, `unproven`, `extractionGaps`, `undischargedObligations` | Graph queries over the style dump (`@craft-ts/dev-tools`)           | [Testing visual states](/guide/style/testing)     |

The same questions are MCP tools — `style_impact`, `style_matrix`,
`style_debt` — see [the same questions from an agent](/guide/style/testing#the-same-questions-from-an-agent).

## Internationalisation

`@craft-ts/i18n` is the CraftTS i18n integration: the catalogue stays a plain
TypeScript value, and a token may resolve a Craft service or parse its
parameter with a Standard Schema. The package imports core for types only.

| Symbol                                                                                                        | What it does                                                                         | Page                                                                  |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `defineCatalog`, `msg`, `plural`                                                                              | The catalogue, its messages, and per-locale plural categories                        | [The catalogue](/guide/i18n/catalog)                                  |
| `defineLocale`, `defineLocaleLike`                                                                            | The reference locale, and every other one checked against it                         | [The catalogue](/guide/i18n/catalog)                                  |
| `number`, `integer`, `percent`, `compactNumber`, `money`, `dateShort`, `dateLong`, `dateTime`, `relativeTime` | The shipped semantic tokens, formatted through `Intl`                                | [Tokens](/guide/i18n/tokens)                                          |
| `defineToken`, `defineTokenFactory`, `formatters`, `TokenFormatter`, `FormatterContext`                       | Project tokens, and the factory the shipped ones are built from                      | [Tokens](/guide/i18n/tokens)                                          |
| `createI18nRuntime`, `I18nRuntime.translate` / `I18nRuntime.t`, `I18nRuntime.setLocale`, `I18nRuntime.locale` | The runtime and its one active locale                                                | [The runtime](/guide/i18n/runtime)                                    |
| `TranslationDependencies`, `StaticTranslationKey`                                                             | The services a message resolves, and the keys `t` can render alone                   | [The runtime](/guide/i18n/runtime#di-inside-a-translation)            |
| `TokenSchema`, `TokenSchemaInput`, `TokenSchemaOutput`, `TokenFactory`                                        | Declaring a parameter with a Standard Schema                                         | [Tokens](/guide/i18n/tokens)                                          |
| `I18nRuntime.bind`, `createReactiveTranslator`                                                                | A translator that re-reads when the locale state changes                             | [The runtime](/guide/i18n/runtime#reactive-translation)               |
| `CRAFT_I18N_TRANSLATION`, `TranslationProofCarrier`                                                           | Type-only proof of the bound dependency, read by `no-craft-computed-side-effects`    | [The runtime](/guide/i18n/runtime#reactive-translation)               |
| `createI18nLoader`, `I18nRuntime.loadLocale`                                                                  | Lazy locales, cached by id, evicted on failure                                       | [The runtime](/guide/i18n/runtime#loading-catalogues)                 |
| `validateCatalog`, `assertValidCatalog`, `validateLocaleParity`, `assertLocaleParity`                         | The checks behind `npm run i18n:check` (also `@craft-ts/i18n/testing`)               | [The catalogue](/guide/i18n/catalog#checking-outside-the-typechecker) |
| `serializeCatalog`, `serializeToken`                                                                          | JSON-safe delivery shape; refuses a token that resolves a service                    | [The catalogue](/guide/i18n/catalog)                                  |
| `I18nRuntimeError`                                                                                            | `LOCALE_NOT_LOADED`, `MISSING_PARAM`, `INVALID_PARAM`, `CRAFT_INJECTION_REQUIRED`, … | [The runtime](/guide/i18n/runtime)                                    |

## Tooling

| Command / rule                                         | What it does                                           | Page                                                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `npx craft route add`                                  | Scaffolds a typed route                                | [Automation](/guide/routing/automation)                                                                   |
| `npx craft route split`                                | Splits a flat collection                               | [Scaling routes](/guide/routing/scaling)                                                                  |
| `npx craft route verify`                               | Optional compiler-fixture suite for the type machinery | [Automation](/guide/routing/automation#compiler-fixture-suite-optional)                                   |
| `provideCraftDevTools` (`@craft-ts/core/devtools`)     | Connects the running app to the Craft dev tools        | [Live page MCP](/guide/ai/dev-page)                                                                       |
| `provideCraftDevToolsHook` (`@craft-ts/core/devtools`) | Installs the hook the browser DevTools extension reads | [Browser DevTools](/guide/advanced/devtools-extension)                                                    |
| `npx nx build devtools-extension`                      | Builds the CraftTS DevTools browser extension          | [Browser DevTools](/guide/advanced/devtools-extension)                                                    |
| `@craft-ts/dev-tools/oxlint-rules`                     | The Oxlint rule set                                    | [Oxlint rules](/guide/routing/oxlint-rules) · [Accessibility](/guide/components/accessibility)            |
| `npx craft-graph`                                      | Writes the static Craft graph                          | [Architecture rules](/guide/testing/architecture) · [Craft graph vs Nx](/guide/testing/craft-graph-vs-nx) |
| `npx nx architecture <app>`                            | Runs the app's architecture Vitest suite               | [Architecture rules](/guide/testing/architecture) · [Craft graph vs Nx](/guide/testing/craft-graph-vs-nx) |
| Live page MCP `page`                                   | Drive the open dev tab (dev only)                      | [Live page MCP](/guide/ai/dev-page)                                                                       |
| Template migrator                                      | Migrates templates to craft components                 | [Template migrator](/guide/components/template-migrator)                                                  |

## AI tooling

| Symbol                                                                      | What it does                                                   | Page                                                 |
| --------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------- |
| `provideSendContextToAi` (`@craft-ts/ai`)                                   | Adds the context overlay that copies or sends context to an AI | [Send context to AI](/guide/ai/send-context-webhook) |
| `provideSendContextLauncherComponent` (`@craft-ts/ai`)                      | Replaces the overlay's floating launcher                       | [Send context to AI](/guide/ai/send-context-webhook) |
| `provideSendContextEventEnricher` (`@craft-ts/ai`)                          | Adds application data to every recorded event                  | [Send context to AI](/guide/ai/send-context-webhook) |
| `provideCraftDebugSessionCapture` (`@craft-ts/ai`)                          | Records a portable debug session without the overlay           | [Send context to AI](/guide/ai/send-context-webhook) |
| `provideCraftGuidedResume`, `provideCraftGuidedResumeChat` (`@craft-ts/ai`) | Resumes a recorded session in the live app with an agent       | [Guided resume](/guide/ai/guided-resume)             |

## Deployment

::: warning Experimental
The deployment tooling is not settled: these symbols and commands can still
change between minor versions. See the
[deployment guide](/guide/deployment/) for what exists today.
:::

| Symbol / command                                                                                     | What it does                                                   | Page                                             |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------ |
| `defineCraftDeployment`                                                                              | Declares the deployment of an application in `craft.deploy.ts` | [Manifest reference](/guide/deployment/manifest) |
| `checkCraftDeployment`, `checkCraftDeploymentArtifact`                                               | Runs the manifest, module graph and artefact checks            | [Diagnostics](/guide/deployment/diagnostics)     |
| `resolveCraftDeploymentManifest`, `serializeCraftDeploymentManifest`, `parseCraftDeploymentManifest` | Resolves, writes and reads the provider-neutral artefact form  | [Manifest reference](/guide/deployment/manifest) |
| `CraftDeploymentProvider`, `CRAFT_DEPLOYMENT_PROVIDERS`                                              | The provider contract and the capability matrix                | [Providers](/guide/deployment/providers)         |
| `npx craft-ts check`                                                                                 | Validates a deployment before building                         | [Deployment overview](/guide/deployment/)        |
| `npx craft-ts manifest`                                                                              | Writes `dist/<app>/craft-deployment-manifest.json`             | [Deployment overview](/guide/deployment/)        |
| `npx craft-ts deploy preview`                                                                        | Shows what a provider would change, without changing it        | [Alchemy provider](/guide/deployment/alchemy)    |
| `npx craft-ts deploy`                                                                                | Applies that plan once `--yes` approves it                     | [Alchemy provider](/guide/deployment/alchemy)    |
| `createCraftDeploymentProvider`                                                                      | The single factory a provider package exports                  | [Providers](/guide/deployment/providers)         |
| `createAlchemyDeploymentProvider`, `planAlchemyDeployment`                                           | The Alchemy provider and its Cloudflare/AWS planning           | [Alchemy provider](/guide/deployment/alchemy)    |
| `npx craft-ts providers`                                                                             | Prints the provider capability matrix                          | [Providers](/guide/deployment/providers)         |
