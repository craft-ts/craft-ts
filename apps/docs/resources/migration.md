# Migrating an existing application

Already using CraftTS 0.13? Go to [Upgrading to 0.14](#upgrading-to-0-14).

`craft-migrate` runs the CraftTS codemods in a safe, explicit order:

1. primitive migration points
2. service composition
3. `craftService` exposure
4. [primitive insertions](/guide/migration/insertions-yield)
5. typed route collections and dependency checks
6. legacy `component(...)` factories to `craftComponent(name, template)`,
   folding a logic factory into the template generator
7. baseline architecture tests

The migration is intentionally conservative. Deterministic transformations are
written automatically; code requiring a business or lifecycle decision is
reported as a manual diagnostic.

## Install the migration tool

```shell
npm install @craft-ts/core
npm install --save-dev @craft-ts/dev-tools@beta
```

The migration binaries are available from the `beta` tag. Verify the resolved
version before starting:

```shell
npm ls @craft-ts/dev-tools
```

Point the coding agent at [coding agents](/resources/ai-agents) so it uses
`craft-migrate` through the `migrate-to-craft-ts` skill. The final step
scaffolds the [architecture suite](/guide/testing/architecture) as the graph
contract. Do not add one architecture rule per migrated feature.

Commit or stash the current application changes before writing a migration.
The codemod does not revert unrelated local changes.

## Preview the migration

Run the command from the application workspace:

```shell
npx craft-migrate \
  --project tsconfig.app.json \
  --root src \
  --dry-run
```

Use a JSON report when diagnostics need to be reviewed or archived:

```shell
npx craft-migrate \
  --project tsconfig.app.json \
  --root src \
  --dry-run \
  --json migration-report.json
```

## Apply the migration

```shell
npx craft-migrate \
  --project tsconfig.app.json \
  --root src \
  --write
```

`--write` runs ESLint fixes on files touched by the primitive and service
migrations. Use `--no-eslint` only when linting is managed separately.

The specialized commands remain available when a migration must be applied or
debugged one stage at a time:

```shell
npx craft-migrate-primitives --project tsconfig.app.json --root src --write
npx craft-migrate-services --project tsconfig.app.json --root src --write
npx craft-migrate-streams --project tsconfig.app.json --root src --write
npx craft-migrate-insertions --project tsconfig.app.json --root src --write
npx craft-migrate-routes --project tsconfig.app.json --root src --write
npx craft-migrate-components --project tsconfig.app.json --root src --write
npx craft-migrate-architecture --project tsconfig.app.json --root src --write
```

`craft-migrate-streams` rewrites RxJS pipelines to [`@craft-ts/stream`](/guide/reactivity/streams#migrating-from-rxjs).
It is not part of the aggregate `craft-migrate` run: it is all-or-nothing per file and leaves
any file it cannot fully migrate untouched, with a diagnostic.

For a pasted HTML or Web Component snippet, use the standalone template
converter:

```shell
printf '<section><h2>Hello</h2></section>' | npx craft-migrate-template
```

The generated callback can be pasted as the second argument of
`craftComponent(name, template)`. The interactive [template converter](/guide/components/template-migrator)
uses the same converter.

## Work remaining after the codemod

Search the generated report and source code for migration diagnostics. Complete
the following before considering the migration done:

- Consume every primitive invocation inside a generator with `yield*`, or use
  `craftUse(...)` at a synchronous boundary.
- Map synchronous validators to `cRequired`, `cMaxLength`, and the other Craft
  validators.
- Replace asynchronous validation with `query` and `cAsyncValidate`.
- Replace form submission workflows with `mutation` and `insertFormSubmit`.
- Resolve every `CRAFT_IMPLEMENTATION_REQUIRED` companion service.
- Review service scopes and move `provideX(...)` close to the route or feature
  that owns the instance.
- Resolve imperative workflow diagnostics instead of only removing comments.
- Migrate guards, dynamic redirects, nested route collections, inherited route
  providers, and other route diagnostics that could not be inferred safely.
- Confirm `loadCraftComponent(...)` on Craft component routes, route provider
  names, and file-level DI checks. Convert Angular components to Craft components
  before migrating their routes so dependency contracts can be derived directly.
- Review HTTP mutations and subscriptions whose lifecycle semantics could not be
  moved automatically.
- Add app-specific graph lookups in `architecture.spec.ts`.

## Verify the result

First make remaining migration work fail CI:

```shell
npx craft-migrate \
  --project tsconfig.app.json \
  --root src \
  --check \
  --fail-on-manual
```

Apply the [shared declarative review](/guide/routing/eslint-rules#let-the-framework-do-the-step-declarative-preset)
to the full migrated scope. Check each proposed simplification against the
original app's behavior. For example, moving a debounce can change when a
query enters pending state. Check formatting separately from lint.

Then run the normal project verification:

```shell
npx eslint --max-warnings 0 "src/**/*.ts"
npx tsc --noEmit -p tsconfig.app.json
npx vitest run --config vitest.architecture.config.ts
```

Use the workspace-specific lint, test, and build commands when they differ.
If the architecture target only runs the graph CLI, run the project's Vitest
architecture suite as well. Finally, exercise forms, navigation, pending/error UI, and write operations in
the browser: those lifecycle behaviours cannot be fully established by a
structural codemod.

## Upgrading to 0.14

Upgrade every `@craft-ts/*` package together, then work through the entries
that apply to your application. Coming from 0.12, apply
[Upgrading to 0.13](#upgrading-to-0-13) first.

### `queryParams` only writes its own keys

A `queryParams` used to replace the **whole** query string on every write, so
two `queryParams` on the same route erased each other, silently. The default is
now `queryParamsHandling: 'merge'`: a `queryParams` writes only the keys it
declares, drops one that is back to its fallback value, and leaves every other
parameter of the URL alone.

Nothing to change unless you relied on the wipe. To keep it, say so:

```typescript
yield* queryParams('filters', {
  state: { text: { fallbackValue: '', codec: textCodec } },
  queryParamsHandling: '', // replace the whole query string
});
```

`''` also works per call: `filters.set({ text: 'a' }, { queryParamsHandling: '' })`.
`'preserve'` still leaves the query string untouched. The router's own
`navigate` is unchanged: it builds a URL from the query you give it.

### Resource origins live in the security policy

`safeResourceUrl` and `safeUrlList(…, true)` no longer take `allowedOrigins`.
The renderer already holds every resource attribute to
`provideCraftSecurityPolicy({ dom: { allowedResourceOrigins } })`, so the list
in the template was a second copy of it. Delete it, and make sure the policy
lists the origin:

```typescript
// Before
img({ src: safeResourceUrl(avatar, { allowedOrigins: [AVATARS] }) });
// After
img({ src: safeResourceUrl(avatar) });
provideCraftSecurityPolicy({ dom: { allowedResourceOrigins: [AVATARS] } });
```

An origin missing from the policy now fails at render time with
`CRAFT_DOM_RESOURCE_ORIGIN_BLOCKED`, wherever the helper is called. `safeUrl`
and its `allowedSchemes` are unchanged, and so is `sanitizedHtml`, whose output
the renderer does not read back.

### Transfer redactors are keyed by address

This comes after 0.13.0, which still takes the function form.

`transfer.redact` is no longer one `(address, value)` function but a map from
address to redactor. The function received addresses carrying `#n` creation
ordinals, so a comparison with an exact address stopped matching as soon as one
ordinal changed, and the data it protected was written into the HTML without a
word.

```typescript
// Before
provideCraftSecurityPolicy({
  transfer: {
    mode: 'allowlist',
    allow: ['component:App / state:user'],
    redact: (address, value) =>
      address === 'component:App#0 / state:user#0'
        ? { ...(value as User), email: undefined }
        : value,
  },
});
// After
provideCraftSecurityPolicy({
  transfer: {
    mode: 'allowlist',
    allow: ['component:App / state:user'],
    redact: {
      'component:App / state:user': (value) => ({
        ...(value as User),
        email: undefined,
      }),
    },
  },
});
```

The `#n` ordinals of a key are ignored: a redactor applies to every instance
with that host chain and name, and receives the full address of the instance as
its second argument. The function form now fails the render with
`CRAFT_SECURITY_POLICY_INVALID`; there is no codemod. A key that matches nothing
while a primitive of the same name leaves unredacted is reported as
`CRAFT_TRANSFER_REDACT_UNMATCHED`.

### List rows are no longer restored from the server

The `#n` number of a primitive address only counts creations, so it does not say
which row an instance belongs to. A list that the browser rendered with other
items than the server could show one row the data of another.

The browser now takes a transferred value only when all three hold:

- the server had a single instance of the primitive's declaration (its host
  chain and name);
- the browser creates a single one (their `#n` numbers may differ);
- neither is in a `forNode` row: a lone row counts, and so does content
  projected into a row.

Otherwise nothing is restored: a `state` starts from its initializer, a query or
another resource loads again, and `CRAFT_TRANSFER_PRIMING_UNMATCHED` is logged,
even when both sides render the same list. Outside lists, two instances of one
declaration are not restored either.

The server no longer writes the value of a row into the HTML. The snapshot has a
new optional `untransferred` list of addresses: each row the policy would have
sent, and the other unsent instances of a transferred declaration. The browser
uses it to count the instances of the server.

To keep the transfer, hold that data in one primitive above the repeated part.
There is no codemod and no API to change.

One limit remains, as in 0.13: the rule counts instances and does not compare
their inputs. Outside `forNode`, two `ifNode` branches that render the same
component with different inputs give one instance on each side. If the server
and the browser do not take the same branch, the browser receives the value of
the other one. Do not transfer such a primitive.

### Providers via pipe

Providers are attached with one operator, `.pipe(withProviders(() => [...]))`
(import it from `@craft-ts/core`), on components, primitives and the app, and
with the route builder's `.withProviders(...)` on routes. The
`providers` config key is gone from `state`, `query`, `mutation`,
`asyncProcess`, `craftMethod`, `craftAppConfig` and route definitions;
`loadCraftComponent(loader)` no longer takes a providers list. The `providers`
key of `craftService` is gone too: pipe what `craftService(...)` returns.

```ts
// Primitive — Before
query('userQuery', {
  providers: [provideUserApiService()],
  params: () => true,
  loader: function* () {
    return yield* UserApiService.get();
  },
});

// Primitive — After (created lazily when `yield*` runs it)
query('userQuery', {
  params: () => true,
  loader: function* () {
    return yield* UserApiService.get();
  },
}).pipe(withProviders(() => [provideUserApiService()]));

// craftMethod — Before / After
craftMethod({ name: 'save', providers: [provideLogger()] }, fn);
craftMethod('save', fn).pipe(withProviders(() => [provideLogger()]));

// App — Before
export const appConfig = craftAppConfig({
  appStart: { Log },
  providers: [provideX()],
});

// App — After
export const appConfig = craftAppConfig({ appStart: { Log } }).pipe(
  withProviders(() => [provideX()]),
);

// Route — Before
{
  path: 'admin',
  ...loadCraftComponent(() => import('./admin'), [provideAdmin()] as const),
  handleExceptions,
}

// Route — After
craftRoute(
  'admin',
  { ...loadCraftComponent(() => import('./admin')) },
  handleExceptions,
).withProviders(() => [provideAdmin()]);
```

The services that piped providers satisfy are removed from the host service's
dependencies. The ESLint rule `craft-ts/prefer-inline-route-providers` is
removed. Run the codemod to rewrite all three forms:

```shell
npx craft-migrate-providers --write
```

It accepts `--root`, `--check`, `--fail-on-manual` and `--core-module`. It reports
as manual diagnostics a spread in `craftAppConfig`, a route with providers in
several places, a `withProviders` imported from another module, and a
`loadCraftComponent` outside a route list.

#### `withProviders` is one operator, imported from `@craft-ts/core`

`withProviders` now lives in `@craft-ts/core` and is shared by components,
primitives and applications. What changes for code written against the former
component operator:

- **Import.** `import { withProviders } from '@craft-ts/core'`.
  `@craft-ts/component` no longer exports it. `craft-migrate-components` rewrites
  `withComponentProviders` to the core import; a `withProviders` that is already
  imported from `@craft-ts/component` is not moved by any codemod, so change
  those imports with a search and replace.
- **No function form.** `withProviders(cb)` no longer returns a function
  applied to a component, so `withProviders(cb)(Component)` is a type error.
  Write `Component.pipe(withProviders(cb))`; the result is accepted by
  `.pipe(...)` on a component, a primitive or an application config only.
- **Generic arity.** The type parameters were `<Factory, Providers>`; they are
  now `<Providers, Input = unknown>`, both usually inferred. The list type can
  still be given alone, `withProviders<readonly [X]>(() => [x()])`; an explicit
  input goes second, `withProviders<readonly [X], { id: Input<string> }>(...)`.
  Code that passed a component factory as the first argument must drop it: the
  callback parameter is typed from the component it is piped on.
- **Stricter proof.** A service counts as provided only by a fixed list, a
  literal, a tuple or an `as const` constant. A conditional list
  (`flag ? [provideX()] : []`), a widened array, `.filter(...)` or a
  conditional spread proves nothing, on components, applications and routes
  alike: the service stays in `missingProvider`, and the route or app check
  reports it. Use `withDynamicProviders` to choose providers per component.

`withComponentProviders(cb)` is now `withProviders(cb)`, and `withProviders([...])` is `withProviders(() => [...])`; `craft-migrate-components --write` rewrites both.

### Route `resolve` is replaced by `holdUntil`

A route no longer awaits a value: it names the query it waits for, and the
component reads that query.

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

The `resolve` route field, the generated `injectXxxResolvedData()` helpers,
`craftResolve`, `CraftResolveFn` and `CraftResolveResultFn` are removed. No
codemod rewrites them:

- Replace `resolve` with a `holdUntil` that returns the query, and read it in the
  component with `settledValue()`.
- Move a rule such as "an empty report is an error" into the loader of the
  query: a route can no longer swap an exception for a fallback value.
- Declare the handlers the compiler asks for: the exceptions of the held query
  feed `handleExceptions`. A `noop()` handler mounts the target while the query
  is still in exception.

The target mounts once the query has settled, and pending phases, `stay`,
redirects and preloading work as before. See
[Hold a route until a query is settled](/guide/routing/guards#hold-a-route-until-a-query-is-settled-holduntil).

### Inline route children are refused

`children: [craftRoute(...)]` compiled, but the guards, providers and other
metadata of the child never ran. It is now a type error, and compiling such
routes throws. Declare the child in its own collection and write
`children: childRoutes.toRoutes()`. What that child declares now runs, so check
that it does what you expect. See
[A route level is a collection](/guide/routing/scaling#a-route-level-is-a-collection-no-inline-children).

### One cache insertion: `insertQueryCache`

`insertStoragePersister` is merged into the new `insertQueryCache`: in memory
with `insertQueryCache(options?)`, persisted with
`insertQueryCache(craftUnique({ storeName, key }), options?)`. Rename the
insertion, and rename `cacheTime` to `keepStoredFor` (default 300000 ms).
`StoragePersisterIdentity` and `StoragePersisterOptions` are removed.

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

The storage format is unchanged: keep the same `storeName` and `key` and stored
values are read back.

Check every `staleTime` you carry over, because it does more: it used to judge
the restored value only. It now also judges the value in memory, and the reload
policies (`insertReloadOnFocus`, …) declared after the cache skip reloading
while the data is fresh. A cache with a `staleTime` declared after a reload
policy is a type error. See
[Migrating from `insertStoragePersister`](/guide/state/persistence#migrating-from-insertstoragepersister).

### `equalParams` needs `identifier`

`query` silently ignored `equalParams` without `identifier`. It is now a type
error and throws at creation. Use `equal` instead.

### Call-driven loaders declare no initialization exceptions

A `mutation`, a `query` or `asyncProcess` driven by `method`, and an
`asyncProcess` driven by a source run only on a call. Their loader exceptions are
no longer initialization exceptions, so routes and components stop asking for
handlers that could not run. A handler for a code nothing can produce is a type
error: delete those handlers, and handle the exception where the outcome is read
(`exceptions()`, `settled(...)`). See [Exceptions](/guide/concepts/exceptions).

## Upgrading to 0.13

Upgrade every `@craft-ts/*` package together, then work through the entries
that apply to your application.

### Insertions yield what they expose

An insertion is now a generator function that yields what it exposes. One that
returns an object is a type error and throws when the primitive is created.

```shell
npx craft-migrate-insertions --project tsconfig.app.json --write
```

[Migrating insertions to yields](/guide/migration/insertions-yield) lists what
the codemod leaves to you.

### Components

`craftComponent(name, template)` takes no configuration.

| Before                                         | After                                                                                          |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `craftComponent(name, {}, template)`           | `craftComponent(name, template)`                                                               |
| `craftComponent(name, { providers: list }, t)` | `craftComponent(name, t).pipe(withProviders(list))`                                            |
| `seals`, `seal()`                              | [`assertContextSatisfied(node)`](/guide/style/obligations) around the subtree, in the template |
| `projection<Contract>()` and its types         | [`RequiredContent` or `KeyedComponentNode`](/guide/components/content-projection)              |

`craft-migrate-components` rewrites the first row, and the second when
`providers` is the only option, written as `providers: ...` rather than as a
shorthand. It reports any other configuration object as
`COMPONENT_CONFIG_MANUAL`. The last two rows are manual.

Context requirements are also directional: only an ancestor element satisfies a
`requires(...)`. A provider on a sibling or in another branch that used to
answer it must move up to a common ancestor.

### AI tooling lives in `@craft-ts/ai`

`@craft-ts/core` and `@craft-ts/component` no longer export any AI symbol.
Install `@craft-ts/ai` and import `provideSendContextToAi`,
`provideCraftDebugSessionCapture`, `provideCraftDebugReplayBridge`,
`provideCraftGuidedResume` and `provideCraftGuidedResumeChat` from it, and
`craftAiLauncherPosition` from `@craft-ts/ai/style`. The package exports only
part of the former surface: the chat, renderer and replay-controller
customization APIs are gone.

`@craft-ts/ai` is also an optional peer of `@craft-ts/style-testing`: add it to
a project that runs `craft-ts attest review`.

### Core entry points

| What                                                                                                                               | Import from                                  |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `CraftTestBed`, `setupCraftServiceTest`, `setupCraftServiceTestingByRegister`, `mock`, `flushCraftTest`, `mockHttpRequestForRoute` | `@craft-ts/core/testing`                     |
| `provideCraftDevTools` and the page actor                                                                                          | `@craft-ts/core/devtools` (was `/dev-tools`) |
| Server functions, middlewares, request contexts, server layers, HTTP, Lambda and Worker adapters                                   | `@craft-ts/core/server`                      |
| `ɵ` hooks, for libraries built on CraftTS only; no stability guarantee                                                             | `@craft-ts/core/internal`                    |

Augment `CraftRouteHttpDepsRegistry` in `@craft-ts/core/testing` too. `effect`
is now an optional peer of `@craft-ts/core`: install it if you use
`@craft-ts/core/server` or an Effect integration.

### Renamed and removed APIs

| Before                                         | After                                          |
| ---------------------------------------------- | ---------------------------------------------- |
| `provideAppInitializer`, `APP_INITIALIZER`     | `provideAppStart`                              |
| `EnvironmentProviders`                         | `CraftProviders`                               |
| `ɵInjector`, `ɵEnvironmentInjector`            | `CraftInjector`                                |
| `ɵrunInInjectionContext`                       | `runInCraftContext`                            |
| `ɵisCraftDevMode`                              | `isCraftDevMode`                               |
| `ɵcreateEnvironmentInjector`                   | `ɵcreateCraftChildInjector` (`/internal`)      |
| `ɵElementRef`                                  | `ɵHostElementRef` (`/internal`)                |
| `collectActivatedRouteProps`                   | `collectMatchProps`                            |
| `source$().preserveLastValue()`                | `source$(name, { replay: 1 })`                 |
| `CRAFT_REPLAY_HOVER_ATTRIBUTE`                 | `CRAFT_REPLAY_STATE_ATTRIBUTES.hover`          |
| `componentDeps` on routes and exception views  | delete it: components carry their dependencies |
| `setupTestingService`                          | removed                                        |
| `scrollAxisLock`, `windowDrag` (style helpers) | removed with the regenerated CSS property list |

### `source$` and `on$`

The names are unchanged; the behaviour is not.

- `emit` updates `value()` before it notifies subscribers.
- A subscriber that throws no longer stops the next ones. The error is rethrown
  once all of them ran (an `AggregateError` when several threw).
- Destroying the owner of a source completes its subscribers, and later calls to
  `emit` do nothing.
- An `on$` callback on a source runs in the host's Craft context, and a
  generator it returns is driven.
- A stream failure inside `on$` goes to Craft's error handler instead of being
  thrown into the producer.

### Style

- `@craft-ts/style` no longer has a peer dependency on `@craft-ts/core`.
- `CRAFT_CHANNELS` and `CRAFT_REQUIREMENT` are string keys instead of unique
  symbols.
- In `defineVisualAppConfig`, every page declares `scenarios`: the page-level
  `mocks` and `visualAppScenarios` are gone. The captures of a page that used
  `mocks` get new identifiers, so review them again.
- The `template` flag of the `review-attest` configuration is gone: delete it.

### Server-side rendering

- `registerCraftSyncTemplateFlush` registers into one application. Call it
  inside an injection context, or pass the injector as second argument.
- Boundary and field-exception identifiers restart at 0 for every application.

### Libraries and tooling

- Several public types are now named interfaces or aliases, so that libraries
  can emit their declarations. Code that relied on their exact shape may need an
  update; the `ɵ` type names are not a public API.
- `@craft-ts/dev-tools` has no Angular peer dependency and no longer brings
  `ts-node`. It expects `typescript` 6 or later as a peer.

### Registry MCP tools

The 16 `registry.<kind>.<op>` tools are replaced by
[`registry.resource`](/guide/ai/mcp-tools#registry-surface):
`registry.query.update { key, source }` becomes
`registry.resource { kind: 'query', op: 'update', key, source }`. For an older
client, set `CRAFT_REGISTRY_LEGACY_TOOLS=1` on the registry server to keep the
old names as deprecated aliases.
