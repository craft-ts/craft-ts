# Lexical Map

## Read This First

Use this file to translate product wording into concrete public APIs.
Prefer the documented APIs first. Use the advanced exports only when the request is explicitly about plumbing, source wiring, or custom infrastructure.

## Primary Primitives

### `query`

Match: `afficher`, `liste`, `tableau`, `detail`, `charger`, `recuperer`, `fetch`, `read`, `dashboard`, `feed`, `resultats`, `historique`, `stats`, `donnees serveur`, `recharger`, `rafraichir`.
Pair with: `queryParams`, `insertReactOnMutation`, `insertPaginationPlaceholderData`, `insertQueryCache`.
Default: Use `params` for reactive inputs, `method` for explicit trigger flows, `identifier` for pagination or parallel instances, and `preservePreviousValue` or placeholder strategies when flicker matters.

### `mutation`

Match: `creer`, `ajouter`, `enregistrer`, `modifier`, `mettre a jour`, `editer`, `patcher`, `supprimer`, `archiver`, `activer`, `desactiver`, `publier`, `bulk action`, `submit`, `confirmer`.
Pair with: `insertReactOnMutation`, `insertFormSubmit`, `query`.
Default: Create one mutation per server intent. Add `identifier` when row-level actions need independent loading states or cancellation semantics.

### `asyncProcess`

Match: `debounce`, `temporiser`, `retarder`, `valider en asynchrone`, `autosave`, `partager`, `clipboard`, `native API`, `background task`, `processus asynchrone`, `polling`.
Pair with: `source$`, `toChanges`.
Default: Choose this when the flow is asynchronous but is not the canonical server read cache and is not a write that should drive query synchronization.

### `state`

Match: `etat local`, `selection`, `toggle`, `ouvert`, `ferme`, `modal`, `onglet actif`, `draft`, `brouillon`, `checkbox`, `expanded`, `wizard step`, `current tab`, `UI state`.
Pair with: `insertSelect`, `insertEntities`, `insertForm`.
Default: Keep the state granular. Use it for client-only state and view state that should not live in the URL.

### `queryParams`

Match: `URL`, `query string`, `search params`, `filtre URL`, `pagination URL`, `tri dans l'URL`, `onglet partageable`, `deep link`, `etat partageable`, `back-forward`.
Pair with: `query`.
Default: Split URL concerns by group when useful. Put `page`, `pageSize`, `sort`, `search`, `filters`, `tab`, and similar shareable state here.

### `source$`

Match: `trigger`, `refresh`, `reset`, `bus evenementiel`, `broadcast`, `declencher`, `signal d'action`, `event stream`, `cross feature trigger`.
Pair with: `on$`.
Default: Choose this when the spec describes an event, not a persistent state.

### `on$`

Match: `quand X arrive alors`, `react to`, `reset on`, `sync on`, `internal reaction`, `hidden binding`, `do not expose this method`.
Pair with: `source$`, `state`, `mutation`, `asyncProcess`, `craftService`.
Default: Use this for hidden reactive wiring that should run from a source but should not become part of the public API.

### `craftService` facade

Match: `facade`, `wrapper de service`, `exposer une petite API`, `renommer des methodes`, `derive from service signals`, `hide imperative router/service API`.
Pair with: `on$`, `craftComputed`, and generated service dependencies.
Default: Choose this outside store composition when the user wants a smaller typed service-facing API.

## Feature composition

### `craftService`

Match: `feature`, `page logic`, `reusable state module`, `providedIn`, `scope`,
`dependency injection`, or a domain facade shared by several components.
Pair with: `state`, `query`, `mutation`, `asyncProcess`, `queryParams`,
and `source$`.
Default: use `craftService` as the named boundary and return the primitives or
facade methods that the feature actually exposes. Do not invent a separate
store wrapper around each primitive.

### `CraftServiceInput`

Match: `parent provides id`, `route provides id`, `component input`, `external
signal`, `context value`, or `page receives userId`.
Pair with: `craftService` and the primitive that consumes the value.
Default: declare changing service inputs as `CraftServiceInput<T>` and yield
`inputs.value()` inside the service factory. Use `queryParams` only when the
value belongs in the URL.

### Derived and injected service logic

Match: `derived data`, `count`, `filtered count`, `UI flags`, or a service
dependency. Use `craftComputed` for derived values, and yield the generated
service dependency from a `craftService` generator. Use `on$` and `source$` for
internal event wiring rather than store-specific source helpers.

## Insertions

An insertion is a generator function of the primitive's context that exposes
what it yields (`yield* craftMethod('name', …)`, `yield* craftComputed('name', …)`,
`yield* craftExpose('name', value)`, `yield* source$<T, 'name$'>('name$')`);
`yield* on$(source, callback)` listeners are never exposed. It never returns an
object.

Every primitive accepts **one** insertion. To attach several insertions,
compose them with `craftPipe` and an explicit context:
`query(name, config, function* (context) { yield* craftPipe(context, insertion1, insertion2); })`.
Members run left to right, previous members' exposures are visible on
`context.insertions`. Generated code MUST compose this way or with a typed pipe:
the variadic `primitive(config, insertion1, insertion2, ...)` signature no
longer exists. The nested insertions of `insertSelect` take the same form.
`insertForm` is the exception: it takes the field generator and
`insertFormSubmit` as separate arguments.

### `craftPipe` and typed pipes

Match: `plusieurs insertions`, `combine insertions`, `persister + optimistic update`, `several reactions on one query`.
Pair with: every insertion below.
Default: `function* (context) { yield* craftPipe(context, a, b); }` for 2+ insertions; a single insertion is passed directly. The typed pipes (`insertQueryPipe(...)`, `insertStatePipe(...)`, …) still work, but on a `query` with an `identifier` they can reject valid code. The arrow `(context) => craftPipe(context, a, b)` is also accepted; any other arrow insertion is refused.

### `insertReactOnMutation`

Match: `optimistic update`, `keep list in sync`, `instant UI update`, `cache invalidation`, `reload on failure`, `patch visible data after mutation`, `remove row immediately`, `sync query with mutation`.
Pair with: `query`, `mutation`, `removeOne`, `removeMany`, `updateOne`, `setOne`.
Default: Put this on the `query`, not on the mutation. Use `optimisticPatch` for shallow fields, `optimisticUpdate` for arrays and structural changes, and `reload.onMutationException: true` by default when optimistic behavior is enabled.

### `insertPaginationPlaceholderData`

Match: `pagination without flicker`, `keep previous page visible`, `placeholder data`, `smooth page transition`.
Pair with: `query`, `queryParams`.
Default: Prefer this when pagination is user-visible and loading empty states would degrade the UX.

### `insertQueryCache`

Match: `remember last data`, `persist cache`, `client cache`, `fresh for`, on data loaded by a `query`.
Pair with: `query`.
Default: In memory, `insertQueryCache({ staleTime, gcTime })`; to survive a refresh, pass an identity first: `insertQueryCache(craftUnique({ storeName, key }), { keepStoredFor })`. With a `staleTime` it also publishes `isFresh()`.

### `insertPersisted`

Match: `remember filters`, `keep my draft`, `survive refresh`, `restore session`, on local state or the result of a write.
Pair with: `state`, `mutation`, `asyncProcess`.
Default: `insertPersisted(craftUnique({ storeName, key }), { keepStoredFor })`.

### `insertEntities`

Match: `entity collection`, `array of entities`, `manage list items by id`, `adapter-like methods`, `bulk array operations`, `collection helper methods`.
Pair with: `state`, `query`, `queryParams`, entity helpers such as `removeOne`, `updateMany`, and `upsertOne`.
Default: Use this when the spec repeatedly talks about item-level collection operations and the collection should expose reusable typed methods.

### `insertSelect`

Match: `nested state`, `row-level behavior`, `cell`, `grid`, `sub-tree`, `select nested object`, `per-item nested methods`.
Pair with: `state`, `craftPipe`.
Default: Use this for object or array sub-state behavior. It accepts ONE nested insertion; for several, use `insertSelect('name', function* (selectedContext) { yield* craftPipe(selectedContext, ...); })`.

### `insertNoopTypingAnchor`

Match: `form tree typing issue`.
Pair with: `insertSelectFormTree`.
Default: Not needed in new code: `selectFormTree` and `craftPipe` keep the nested contextual typing. It only serves the older `insertSelectFormTree` style.

## Entity Helpers

| Helper          | Match                                                                        |
| --------------- | ---------------------------------------------------------------------------- |
| `addOne`        | `add one`, `append`, `insert item`, `push row`, `create local row`           |
| `addMany`       | `add several`, `append many`, `bulk insert local items`                      |
| `setOne`        | `replace one by id`, `sync one entity`, `override row`                       |
| `setMany`       | `replace several by id`, `merge incoming entities`                           |
| `setAll`        | `replace whole list`, `reset collection from server`                         |
| `updateOne`     | `partial update one`, `patch one row`, `edit one entity`                     |
| `updateMany`    | `partial update several`, `bulk patch`                                       |
| `upsertOne`     | `create or update one`, `insert if missing`                                  |
| `upsertMany`    | `create or update several`, `merge or append`                                |
| `removeOne`     | `delete one`, `remove one`, `remove row`, `optimistic single delete`         |
| `removeMany`    | `delete several`, `bulk delete`, `remove selected`, `optimistic bulk delete` |
| `removeAll`     | `clear list`, `empty collection`, `reset all`                                |
| `map`           | `transform all`, `recompute whole list`, `toggle all`, `mark all`            |
| `mapOne`        | `transform one by id`, `toggle one`, `edit one with custom mapper`           |
| `computedTotal` | `count`, `total`, `number of items`                                          |
| `computedIds`   | `all ids`, `selected ids`, `row ids`                                         |

## Forms

### `insertForm`

Match: `form`, `inline edit`, `edition`, `create form`, `submit form`, `field state`.
Pair with: `selectFormTree`, `formAttributes`, `insertFormSubmit`.
Default: Use this when the spec explicitly talks about a form experience. The form API is currently early-stage, so keep implementations close to the documented examples.

### `selectFormTree`

Match: `field`, `field subtree`, `name input`, `email input`, `nested form field`, `array of rows`.
Pair with: `insertForm`, `formAttributes`.
Default: `insertForm(function* (form) { yield* selectFormTree(form, 'name', function* (name) { yield* formAttributes(name, { validators: [cRequired()] }); }); }, insertFormSubmit(save))`. For an array, `yield* selectFormTree(lines, 'line', { identifier: ({ item }) => item.sku }, insertion)`. The older `insertSelectFormTree(...)` insertion still works.

### `formAttributes`

Match: `validation rules`, `disabled field`, `hidden field`, `field attributes`, `visible exceptions`.
Pair with: `selectFormTree`, validators such as `cRequired` and `cEmail`.
Default: Put synchronous validators and field presentation rules here, inside the field generator. The older `insertFormAttributes(...)` insertion still works. Read public form members with `yield*` (`yield* form.valid()`) and give a binding the member uncalled.

### `insertFormSubmit`

Match: `submit form`, `save form`, `form -> mutation`, `validated submit`, `submitting state`.
Pair with: `mutation`, `insertForm`.
Default: Connect form submission to the mutation that owns the server write intent.

### Validators

| Validator        | Match                                                             |
| ---------------- | ----------------------------------------------------------------- |
| `cRequired`      | `required`, `mandatory`, `must not be empty`                      |
| `cEmail`         | `email`, `must be a valid email`                                  |
| `cMin`           | `minimum numeric value`, `at least N`, `lower bound`              |
| `cMax`           | `maximum numeric value`, `at most N`, `upper bound`               |
| `cMinLength`     | `minimum length`, `at least N characters`                         |
| `cMaxLength`     | `maximum length`, `no more than N characters`                     |
| `cPattern`       | `regex`, `format`, `must match pattern`                           |
| `cValidate`      | `custom validator`, `domain rule`, `business validation`          |
| `cAsyncValidate` | `async validator`, `server-side validation`, `check availability` |

## Event And Source Bridges

### `toChanges`

Import from `@craft-ts/stream`.

Match: `auto-trigger from a reactive value`, `react to a change`, `when X becomes`, `hidden transformed trigger`, `source-based execution`.
Pair with: `on$`, `state`, `query`, `mutation`, `asyncProcess`.
Default: Use this when the spec reacts to each change of a reader (a state, a status, a URL param) and the value it holds at the start is not an event. Give it to `on$`, or to the `method` of a resource.

### `toStream`

Import from `@craft-ts/stream`.

Match: `react to the value it opens with`, `initial value triggers`, `run once at start then on each change`.
Pair with: `on$`, `state`, `asyncProcess`.
Default: Use this when the value a reader holds at the start counts as one of the events (the search a page opens on, the term a process starts with).

### `fromEventToSource$`

Match: `DOM event to source`, `click stream`, `input stream`, `scroll source`, `window resize source`.
Pair with: `on$`, `state`, `asyncProcess`.
Default: Prefer this when the event must become a readonly source with signal access to the last emitted value.

### `sourceFromEvent`

Match: `DOM event to state reducer`, `event mapper`, `legacy event bridge`.
Pair with: `state`.
Default: Choose this only if the reducer-style event mapping fits better than `fromEventToSource$`.

### `toSource`

Match: `signal to source`, `route signal to event pipeline`, `form signal to auto query`, `debounced signal bridge`.
Pair with: `computedSource`, `query`, `mutation`, `asyncProcess`.
Default: Use only when the starting point is already a signal and the next stage expects a source.

### `computedSource`

Match: `source to source transformation`, `extract field from source`, `format source payload`, `compose source pipeline`.
Pair with: `toSource`, `signalSource`.
Default: Use when the spec is explicit about source transformation pipelines.

### `signalSource`

Match: `source with signal shape`, `event source with set`, `lazy event signal`, `source semantics with preserveLastValue`.
Pair with: `source$`, `computedSource`, `linkedSource`.
Default: Choose this only when the implementation specifically wants signal-like source behavior rather than `source$`.

### `linkedSource`

Match: `derived signalSource`, `preserve last computed source value`, `source derivation with writable source semantics`.
Pair with: `signalSource`.
Default: Keep this for advanced source composition.

### `stackedSource`

Match: `collect several source payloads`, `stack events in same cycle`, `aggregate source emissions`.
Pair with: advanced source composition only.
Default: Treat this as infrastructure-level. Do not infer it from ordinary product wording.

## Persistence And Infra

### `GlobalPersisterHandlerService`

Match: `logout clears cache`, `switch account`, `privacy wipe`, `force full cache reset`, `clear persisted data`.
Pair with: `insertQueryCache`, `insertPersisted`.
Default: Use this when the requirement explicitly asks to clear all craft-ts persisted cache.

### `LocalStoragePersister`

Match: `localStorage backend`, `storage backend`, `manual persistence infrastructure`.
Pair with: `insertQueryCache`, `insertPersisted`.
Default: Prefer the insertion for product specs. Provide this localStorage implementation of the storage persister with `provideLocalStoragePersister()` only for custom persistence infrastructure.

### `resourceById`

Match: `low-level resource registry`, `resources keyed by identifier`, `manual per-id cache infrastructure`, `bind one resource-by-id to another`.
Pair with: `query.identifier`, `mutation.identifier`.
Default: Prefer ordinary `query` and `mutation` with `identifier` until the request explicitly asks for custom resource infrastructure.
