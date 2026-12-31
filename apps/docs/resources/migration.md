---
description: "Upgrade an application to a newer CraftTS version, or convert an existing one with the craft-migrate codemods."
---

# Migrating an existing application

Already using CraftTS? Go to the entry for the version after yours:
[0.22](#upgrading-to-0-22), [0.21](#upgrading-to-0-21),
[0.18](#upgrading-to-0-18), [0.17](#upgrading-to-0-17),
[0.16](#upgrading-to-0-16), [0.15](#upgrading-to-0-15) or
[0.14](#upgrading-to-0-14).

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
npm install --save-dev @craft-ts/dev-tools
```

Verify the resolved version before starting:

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

`--write` runs Oxlint fixes on files touched by the primitive and service
migrations. Use `--no-oxlint` only when linting is managed separately.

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
  names, and that the app type-checks at its start call. Convert Angular
  components to Craft components before migrating their routes so dependency
  contracts can be derived directly.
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

Apply the [shared declarative review](/guide/routing/oxlint-rules#let-the-framework-do-the-step-declarative-preset)
to the full migrated scope. Check each proposed simplification against the
original app's behavior. For example, moving a debounce can change when a
query enters pending state. Check formatting separately from lint.

Then run the normal project verification:

```shell
npx oxlint --max-warnings 0 src
npx tsc --noEmit -p tsconfig.app.json
npx vitest run --config vitest.architecture.config.ts
```

Use the workspace-specific lint, test, and build commands when they differ.
If the architecture target only runs the graph CLI, run the project's Vitest
architecture suite as well. Finally, exercise forms, navigation, pending/error UI, and write operations in
the browser: those lifecycle behaviours cannot be fully established by a
structural codemod.

## Coming from Angular

### Prerequisites

- Node `>= 24.11.0`.
- Vite `^8.2.2`, for `@craft-ts/style`.
- `@craft-ts/style` is a peer dependency of `@craft-ts/component`: install it
  even if the application does not style with it.
- TypeScript `>= 6.0.0 < 7` for `@craft-ts/dev-tools`.

An application on an older Node or Vite needs its own dependencies, or an
upgrade first.

### Conditional and repeated content

A conditional child written as a plain expression is often refused by the type
checker. Use `ifNode` and `forNode`, which also update only what changed:

```typescript
ifNode(
  'emptyTodos',
  function* () {
    return (yield* todos()).length === 0;
  },
  () => p('Nothing to do'),
);

ul([
  forNode(deepYieldable(todos), { track: (todo) => todo.id }, (todo) =>
    li(todo.title),
  ),
]);
```

If a query over a large model declared inside a component reports TS2590
(union too complex), move the query into a service.

### Events of custom elements

On an element, a key is a listener only when it is a known DOM event name, or
when it is written `on` followed by a capital letter. `onAdvance` listens to the
`advance` event, and `onStepChange` to `stepChange`:

```typescript
customElement('wizard-steps', {
  onAdvance: () => step.advance(),
});
```

A bare unknown key (`advance: ...`) is not a listener: it is read as a reactive
property, so the function runs during rendering, with no event.

### Host tags and `:host` styles

An Angular component owns a tag that global rules, `:host` and `::ng-deep` can
target. A Craft component renders no tag of its own: when a stylesheet needs
one, make it the root of the template with `customElement`. It accepts its own
properties, receives the ones the caller passes (`class`, `data-*`, events…),
and is reused by hydration like any element:

```typescript
const ProductCard = craftComponent(
  'ProductCard',
  (inputs: { name: Input<string> }) =>
    customElement('app-product-card', { class: 'block' }, [span(inputs.name)]),
);
```

A stylesheet you own needs nothing more: import it, and nest its rules in
`app-product-card { … }`. A stylesheet still shared with the Angular
application cannot change, and `:host` matches nothing outside a shadow root.
This PostCSS rule scopes the compiled CSS to the tag named by the import:

```javascript
// postcss.config.cjs
/**
 * `import '…/x.component.scss?app-x&host'`: scopes the compiled CSS to the
 * `app-x` tag, the way Angular scopes it to the component's host element.
 */
const args = String.raw`\(((?:[^()]|\([^()]*\))*)\)`;

const scopeToHost = {
  postcssPlugin: 'scope-to-host',
  Once(root) {
    const from = root.source?.input.from ?? '';
    const host = /\?([\w-]+)&host\b/.exec(from)?.[1];
    if (!host) return;
    root.walkRules((rule) => {
      if (/keyframes$/i.test(rule.parent?.name ?? '')) return;
      rule.selectors = rule.selectors.map((selector) => {
        const scoped = selector
          .replace(
            new RegExp(`:host-context${args}`, 'g'),
            `:is(${host}:is($1), :is($1) ${host})`,
          )
          .replace(new RegExp(`:host${args}`, 'g'), `${host}:is($1)`)
          .replace(/:host\b/g, host);
        const inHost = scoped !== selector || /^::ng-deep\b/.test(selector);
        return (inHost ? scoped : `${host} ${selector}`)
          .replace(/::ng-deep\b/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      });
    });
  },
};
module.exports = {
  plugins: [scopeToHost /*, then Tailwind, autoprefixer… */],
};
```

```typescript
import './product-card.component.scss?app-product-card&host';
```

TypeScript needs one declaration, in any `.d.ts` file of the project:
`declare module '*&host';`. As with Angular's own scoping, keyframes and
`::ng-deep` rules without `:host` stay global. Unlike it, a rule also reaches
the components rendered inside the tag, so keep class names distinct.

### Routes known only at run time

`loadChildren` accepts a generator. It reads the services of the application,
and `craftUntilSettled` waits for a query. This is how to build the routes from
an answer of the server, such as the pages of a site:

```typescript
export const { appRoutes } = craftRoutes('app', [
  {
    path: ':locale',
    loadChildren: function* () {
      const { site } = yield* Boot();
      const { pages } = yield* craftUntilSettled(site);
      const { pageRoutes } = craftRoutes(
        'page',
        pages.map(({ path, blocks }) => craftRoute(path, { data: { blocks } })),
      );
      return craftRoutes('site', [
        craftRoute('', { component: SitePage, children: pageRoutes.toRoutes() }),
      ]).siteRoutes.toRoutes();
    },
  },
  { path: '**', component: NotFound },
]);
```

- The router waits for these routes before it matches the address, and builds
  them once per application. On a server, each request builds its own.
- The first route that matches wins: put `shops/new` before `shops/:slug`.
- `SitePage` stays in place from one page to the next. It reads the current page
  with `(yield* CraftMatch())()?.data['blocks']`.
- A page can have its own guard, even if it only has `data`: see
  [Guards on several routes](/guide/routing/guards#guards-on-several-routes).
- Return `.toRoutes()`, not the collection. Its paths have the type `string`,
  and typed links would then accept any address. Reach these pages with
  `navigateByUrl('/fr/shops/12')`.
- When the query fails, the browser keeps the outlet as it was: show the failure
  from the query. On a server, `renderCraft` rejects with its exception.
- The type check does not see the services read here: provide them in the
  application config.
- Do not await a navigation here, or in a service read here:
  [the outlet would stay empty](/guide/routing/scaling#do-not-await-a-navigation-in-loadchildren).
- Write the `craftRoute(...)` calls inside `craftRoutes(...)`, as above: the
  dependency graph then shows them as one route, `page:<dynamic>`.

### Names are unique across the application

Services and primitives are identified by their runtime name, so two views cannot
both declare a state called `filters`: prefix the name with its feature
(`ordersFilters`). The architecture suite checks it with
[`assertRuntimeEntityNamesUnique`](/guide/testing/architecture/runtime-entity-names).
Since 0.21, a primitive name only has to be [unique in its
owner](#architecture-tests-and-css-values).

## Upgrading to 0.23

Upgrade every `@craft-ts/*` package together.

**Routes are checked when the app starts.** `bootstrapCraft`, `hydrateCraft`,
`renderCraft` and `startCraft` now refuse a config where a route, a screen or the
root component misses a service or an input. This can reveal real holes: the
message says where, and how to fix it. See
[Routing setup](/guide/routing/setup).

1. Pass `routes.toRoutes()` to `provideCraftRouter(...)` directly. Remove
   `CraftCompiledRoute[]` annotations on route lists: they are now refused.
2. Where a provider depends on a condition, choose between two implementations
   instead of providing nothing.
3. Delete the route proofs (`CanRun` over `RouteCheckedDI`,
   `ValidateCascadeRoutesFile` and the screen variants). They still compile, so
   this can wait. Keep the `CanRun` checks of child components
   (`ChildMountCheckedDI`).
4. Remove `require-cascade-route-di-check`, `require-pending-component-di-check`
   and `require-exception-component-di-check` from your Oxlint config if it names
   them: these rules no longer exist.
5. A test that starts an incomplete app wraps its config in
   `uncheckedAppConfig`, from `@craft-ts/component/testing`.

`assertRouteDiProofs` keeps its name and now only requires
`assertExhaustiveRouteExceptions`. `craft-migrate-routes --parent-names` is
accepted and ignored.

## Upgrading to 0.22

Upgrade every `@craft-ts/*` package together. Coming from an older version,
apply the earlier entries first.

### Text and calculations leave the template bindings

**Breaking for lint.** `craft-ts/require-reactive-template-bindings`, an error in
the `recommended` config, now also reports text composed with `yield*` and
arithmetic on a reactive value: `Do not compose text in a reactive Craft template
binding.` or `Do not calculate in a reactive Craft template binding.` The
application still compiles and runs. There is no automatic fix: move the
expression to a computed of the service.

```ts
// before
p(function* () {
  return `${yield* Cart.count()} items`;
});

// after: in the Cart service
yield* craftComputed('countLabel', function* () {
  return `${yield* count()} items`;
});
// in the template
p(Cart.countLabel);
```

Identifiers, `href`, `class`, `style`, `data-*` and the position of a `forNode`
row are still accepted. The handlers of `fieldErrorNode.exhaustive` are now
checked as templates. See
[Composed text and calculations](/guide/routing/oxlint-rules#composed-text-and-calculations).

### A form field read without a selector is not a `CraftField`

**Breaking.** The members of `form.price` return generators: they are read with
`yield*`. The types still accepted that field as a `CraftField<number>`, so a
component that called `field.value()` showed `NaN` or an empty text, without any
error. It now does not compile, as a component input, a service input or an
assignment. The message contains
`Types of property 'ɵreads' are incompatible`.

```ts
// before: compiles, shows NaN
PriceBox({ field: Order.draft.form.price });
```

If the branch is declared with `selectFormTree`, give the selected field:

```ts
// after
PriceBox({ field: Order.draft.form.selectPrice });
```

Otherwise type the input as the view it receives, and read it with `yield*`:

```ts
// before
(inputs: { readonly field: Input<CraftField<number>> }) =>
  p(function* () {
    return (yield* inputs.field()).value();
  });

// after
(inputs: {
  readonly field: Input<YieldableReactiveProperties<CraftFieldTree<number>>>;
}) =>
  p(function* () {
    const field = yield* inputs.field();
    return yield* field.value();
  });
```

A component that only handed the field to `CraftFieldDirective` worked and no
longer compiles: apply one of the same two changes. See
[Give a field to a component](/guide/forms/#give-a-field-to-a-component).

### A component called in a list of children or a callback requires its inputs

**Breaking.** A missing input was accepted when the call was in an array of
children, the direct result of a `forNode` callback, or the first branch of an
`ifNode` that has a second one. The component rendered without it. It is now the
same error as elsewhere: `Property 'task' is missing in type '{}'`.

```ts
// before: both compile, `task` is missing
ul([TaskRow({})]);
forNode(tasks, { track }, () => TaskRow({}));

// after
ul([TaskRow({ task })]);
forNode(tasks, { track }, (task) => TaskRow({ task }));
```

### `I18n.translate(...)` checks its parameters and its services

**Breaking.** This concerns a translator exposed by a service with `craftExpose`
and called through the service. Most wrong calls compiled:

```ts
I18n.translate('items'); // Expected 2 arguments, but got 1.
I18n.translate('items', {}); // Property 'count' is missing in type '{}'
I18n.translate('items', { count: 'one' }); // Type 'string' is not assignable to type 'number | …'
I18n.translate('items', { count: 1, extra: 1 }); // Type 'number' is not assignable to type 'never'.
```

- Give exactly the parameters of the message. A parameter can now be a
  [reader](/guide/i18n/runtime#a-reader-as-a-parameter), such as
  `{ count: Cart.count }`. The template must then handle the loading states and
  exceptions of that reader:
  `ERROR_async_source_loading_without_a_handler` or
  `ERROR_settled_read_exception_not_caught_by_a_catchNode`.
- `I18n.translate({})` no longer compiles. Read the service in a generator
  instead: `const { translate } = yield* I18n();`.

The route check now also sees the services read by a token of the message, and
those of any service member that returns a reader, in a child or in a component
input. The application failed at run time without them; it now fails to compile
with `Missing provider for the Currency service in …`. Provide the service:

```ts
// before: compiles, `Currency` has no provider
const Total = craftComponent('Total', () =>
  p(I18n.translate('total', { amount: 1 })),
);

// after
const ProvidedTotal = Total.pipe(withProviders(() => [provideCurrency()]));
```

### The missing-provider message has a new text

**Breaking for type tests.** Only a test that expects the exact text, or a script
that searches for it, is concerned. On a route, the message also names the
correction when a component can provide the service without an argument:

```ts
// before
'The Cart service is not provided in path: "cart"';

// after
'Missing provider for the Cart service in path: "cart". Fix: withProviders(() => [provideCart()])';
```

The application-level check uses the new text without `Fix`. The message about a
missing input (`Input "userId" is not provided in …`) is unchanged.

### A state with a schema and an insertion uses the schema's output type

**Breaking** when the schema changes the type of the value. The insertion was
typed with the input of the schema, while the state holds its output. A schema
that reads a `number` and gives a `string` now reports `Argument of type 'number'
is not assignable to parameter of type 'string'`. The error is right: `set`,
`update` and the reads work on the output.

```ts
// label: StandardSchemaV1<number, string>
// before
state('value', { $self: 1, schema: label }, function* ({ set }) {
  yield* craftMethod('reset', () => set(0));
});

// after
state('value', { $self: 1, schema: label }, function* ({ set }) {
  yield* craftMethod('reset', () => set(''));
});
```

Such a state also keeps `hasException` and `exceptions` in its type.

### Other lint rules

- `craft-ts/require-i18n-text` (`i18n` config) now reads the body of an imported
  helper instead of trusting its return type. A helper that returns a price or a
  date is no longer reported. One that returns written text now is, even when
  called without arguments: move its text to the catalogue.
- `craft-ts/no-invalid-insertion-pipe` reports a second insertion given to
  `query`, `mutation` or `asyncProcess`, and names the pipe to use, such as
  `insertQueryPipe(first, second)`.
- `craft-ts/no-imperative-storage-in-async-process` accepts
  `yield* LocalStorage.setItem(...)` in a loader of a service. Remove the disable
  comments that this made necessary.
- `craft-ts/no-redundant-craft-await`, new in the `recommended` config, reports
  `craftAwait` around an HTTP request that a loader returns at once. Return
  `yield* request` itself, and remove any reaction to `CRAFT_PROMISE_REJECTED`
  that only covered it.

### The head and the language of the page

- After a server render, the browser writes the `head` of the routes only once
  hydration is over. It already waited when the server had written `headHtml`;
  it now also does when it had not. A test that reads `document.title` right
  after `hydrateCraft` must wait.
- A route can give the `lang` of its document, and `renderCraft` returns it as
  `htmlLang`. Nothing changes for an application that gives none, but a
  handwritten `RenderCraftResult` needs the property. See
  [Head per route](/guide/routing/head#the-language-of-the-page).

### The loop guard ignores ordinary lists

In development, a slow list, or a query in each row, is no longer reported as a
loop or a leak.

## Upgrading to 0.21

Upgrade every `@craft-ts/*` package together. Coming from an older version,
apply the earlier entries first.

### A cancelled mutation takes its optimistic change back

`insertReactOnMutation` used to leave the optimistic value on screen when the
mutation was cancelled (`cancelLoading()`, destroyed mutation, aborted
request). It now [restores the previous
value](/guide/state/react-on-mutation#when-the-mutation-is-cancelled). Remove
any code that put the old value back by hand. If the write may have reached the
server before the cancellation, reload the query.

### `window.history.state` carries the position of the entry

To undo a Back or Forward refused by `router.block` without rewriting the
history, the router now adds a `ɵcraftIndex` key to the entries it writes (a
state that is not a plain object is wrapped). `getCurrentNavigation()` and the
router's own state are unchanged. Code that compares `window.history.state` as a
whole must compare its own keys only.

### Path parameters are decoded by the router

**Breaking.** A path parameter used to reach the application as written in the
address (`a%20b`), and `navigate` wrote it without encoding it. The router now
[encodes on write and decodes once on read](/guide/state/url-state#path-encoding).

- Remove `decodeURIComponent` applied to a path parameter, in a codec or in the
  page: decoding twice turns `100%25` into an error or another value.
- Remove `encodeURIComponent` applied to a value given to `navigate`,
  `createUrlTree`, `redirectTo`, a router link or `pathParams.set`: it would be
  encoded twice.
- A `/` in a value is now written `%2F` and stays in its parameter.
- Server functions and query parameters are unchanged.

### A production build runs in production mode

**Breaking.** A built app used to run with the development checks in the
browser, because `isCraftDevMode()` read a missing `process` as development. It
now follows `process.env.NODE_ENV`, which the bundler replaces. Your own
`isCraftDevMode()` branches take the production side in a build. See
[which mode you get](/guide/migration/production-mode).

### A server in production refuses what a schema refuses

**Breaking.** With `NODE_ENV=production`, a server used to accept a value its
schema refuses. It now refuses it, as the browser and development already did.
To accept such values again, provide a
[policy](/guide/state/schema-validation#policy-and-exceptions):

```typescript
import { provideCraftSchemaValidationPolicy } from '@craft-ts/core';

provideCraftSchemaValidationPolicy(() => ({ action: 'accept' }));
```

### Send and Copy prompt mask the page

**Breaking.** In the AI context panel, **Send** and **Copy prompt** now replace
the private texts and field values of the page with `[REDACTED]`. Button,
heading and label texts are [kept](/guide/ai/send-context-webhook#what-is-masked).
To send the texts and values as before, set `captureTextContent: true` in
`provideSendContextToAi`. Sensitive areas, email addresses and recognised
secrets stay masked.

### A method called through `(yield* Service())` counts as a call

**Breaking**, architecture tests only.
[`assertPrimitiveMethodsUsedOnce`](/guide/testing/architecture/primitive-method-usage)
missed calls such as `(yield* Toasts()).queue.push('Saved')`. It now counts
them, so a method called from two places that way fails the test. Give each
place its own method, named after what happens there:

```typescript
const queue = yield* state('queue', [] as string[], ({ update }) => ({
  pushSaved: () => update((items) => [...items, 'Saved']),
  pushDeleted: () => update((items) => [...items, 'Deleted']),
}));
```

The application runs as before.

### `insertPersisted` replaces `insertQueryCache` outside queries

**Breaking.** `state`, `mutation` and `asyncProcess` now persist with
[`insertPersisted`](/guide/state/persistence#the-forms). A `query` keeps
`insertQueryCache`. Each insertion refuses the primitives of the other with a
type error that names the right one.

```typescript
// Before
yield* state('draft', '', insertQueryCache(craftUnique({ storeName: 'app', key: 'draft' })));

// After
yield* state('draft', '', insertPersisted(craftUnique({ storeName: 'app', key: 'draft' })));
```

`craft-migrate` rewrites the calls and the imports; to run this step alone:

```shell
npx craft-migrate-persisted --project tsconfig.app.json --root src --write
```

It reports, without changing them, the calls whose primitive it cannot see (an
exported or shared insertion, a re-export) and the options that no longer exist.

- Stored data needs no migration: same keys, same format.
- An identity is required. Without one, `insertQueryCache` persisted nothing on
  a `state` or a `mutation`: remove it. On an `asyncProcess` with `params`, the
  in-memory freshness of `insertQueryCache({ staleTime })` has no equivalent.
- `gcTime` is gone, and `staleTime` is accepted only by an `asyncProcess` with
  `params`, the only one of the three that reloads.
- A `state` no longer expires by default. Pass `keepStoredFor: 300_000` to keep
  the former five minutes.
- A `mutation`, or an `asyncProcess` with a `method` or a `source`, restores its
  last successful result when it is created and runs nothing. An interrupted run
  is no longer restarted by itself. See [what a reopening
  restores](/guide/state/persistence#what-a-reopening-restores).

### `state` follows the reader it is created from

**Breaking.** A `state` created from another state or a `craftComputed` used to
keep the first value. It now [takes the new value when its source
changes](/guide/state/local-state#deriving-from-another-reader), in place of a
value written with `set` or `update`. For a one-time copy, such as a form draft,
use a factory:

```typescript
// Before
yield* state('draft', saved);

// After
yield* state('draft', function* () {
  return yield* saved();
});
```

### A failed reload keeps the previous value

**Breaking.** When a `query` reloads with unchanged params and fails, `value()`
keeps the last value and `hasValue()` stays `true`, with `status()` at
`'error'`. Code that read a missing value as a failure must read `status()` or
`error()`. A failed load for new params still has no value. See
[Exceptions](/guide/state/server-state#exceptions).

### `exceptions().params` and `.loader` are `undefined` when nothing failed

**Breaking.** `query`, `mutation` and `asyncProcess` returned `{}`, so
`if (exceptions().loader)` was always true. Replace `toEqual({})` and
`Object.keys(...)` with an `undefined` check. With an `identifier`, `loader`
stays a record.

### A retriggered `asyncProcess` stops at `craftSleep`

**Breaking.** When a new run replaces the current one, the sleep of the old run
is cancelled and the code after it does not run, as in a `query`: a debounce
runs once. Work that every call must complete after a delay belongs in a
`mutation`. See [Triggering from an
event](/guide/state/async-process#triggering-from-an-event).

### A file in a JSON payload no longer compiles

**Breaking.** A `FormData`, `File`, `Blob`, `ArrayBuffer`, `URLSearchParams` or
stream given as a JSON payload, or nested in one, was sent empty. Send it as the
[whole body](/guide/state/server-state#uploading-a-raw-binary-body) with
`CraftBinaryHttpClient`:

```typescript
// Before
yield* CraftHttpClient.post(({ response }) => ({
  url: '/api/files',
  payload: file,
  success: response<void>(),
}));

// After
yield* CraftBinaryHttpClient.post(({ response }) => ({
  url: '/api/files',
  payload: file,
  success: response<void>(),
}));
```

A client made with `craftHttpClient(...)` has `postBinary`, `putBinary` and
`patchBinary`. To read a binary response, declare
[`success: responseBlob()`](/guide/state/server-state#downloading-a-file) or
`success: responseArrayBuffer()`.

A call on a union of two HTTP clients no longer compiles for `post`,
`put` and `patch`: type the variable as one client.

### Guards and blockers

**Breaking.** See [Route guards](/guide/routing/guards) and [Block a
navigation](/guide/routing/navigation-behaviour#block-a-navigation-router-block).

- A guard that redirects or answers `stay()` replaces the history entry: Back no
  longer returns to the refused address. A test that expects
  `navigateByUrl(url)` must also accept
  `expect.objectContaining({ replaceUrl: true })`.
- A guard with `reactiveGuards` that waited for a shared resource is now
  followed, and can redirect while the user is on the page. If it then makes a
  request of its own, each change sends that request again.
- With several `router.block`, every blocker whose `when()` is `true` must call
  `proceed()`. A redirect from a guard is no longer held by a blocker.
- `when` given a reader is now read. `when: form.dirty` used to block even when
  the form was clean.
- `craftUntilDefined` given a reader waits for its value and returns it, where it
  used to return the reader. Remove a second read of the result.

`craftUntilSettled` now also returns for a resource whose value was set by hand or
restored from storage. The guard used to wait forever.

### Component inputs and props

**Breaking.** See [Inputs and outputs](/guide/components/#inputs-and-outputs).

- An optional output (`pick?: Output<(id: number) => void>`) is now checked: a
  handler of the wrong type no longer compiles.
- `directives` on a component call no longer compiles: it did nothing. Pass the
  value as an input and apply the directive to the element inside the component.
- An input given `undefined` is absent. Write
  `inputs.hint ? yield* inputs.hint() : ''` instead of an unguarded read.
- An input that appears at a later render now reaches the component. If the
  component had looked for it while it was absent, it is mounted again and its
  local state starts over.
- `Input<T>` also takes a plain value when `T` is a primitive, and a text input
  takes a translated text. Code that calls an input obtained from `PropsOf`
  must narrow it first.

In development, a prop that the component neither reads while it renders nor
names in its template is reported in the console. To set an
attribute on the root element, use
[`attrs`](/guide/components/#attributes-and-unread-props).

### Generic components use `craftGenericComponent`

**Breaking**, for lint with the `recommended` preset. `craftComponent` fixed the type
parameters of its template to their constraint without saying so.
`craft-ts/no-generic-craft-component` now reports it. See [Generic
components](/guide/components/generic-components).

```typescript
// Before
const List = craftComponent('List', <T>(inputs: { readonly items: Input<readonly T[]> }) => /* … */);

// After
const List = craftGenericComponent(
  'List',
  <T>(inputs: { readonly items: Input<readonly T[]> }) => /* … */,
  callProps,
);
```

`oxlint --fix` rewrites a local component that is only called. By hand,
`.pipe(withProviders(...))` becomes the `providers` option.

### Bound controls and drag

**Breaking.** See [Bind a field to the DOM](/guide/forms/#bind-a-field-to-the-dom)
and [Drag and swipe](/guide/components/directives#drag-and-swipe).

- `disabled`, `readOnly` and `required` written on a bound control apply when the
  template or the field says so. For `min`, `max`, `pattern`, `minLength` and
  `maxLength`, the field wins over the template. They were ignored before.
- `indeterminate` is a property. Replace the CSS selector `[indeterminate]` with
  `:indeterminate`.
- `drag` and `swipe` also start from the children of their element.

### `craftMethod` refuses a body that waits

**Breaking.** A [`craftMethod`](/guide/reactivity/craft-method) that uses
`craftAwait` or `craftSleep` already failed when called; it no longer compiles. Use
[`craftGen`](/guide/concepts/generators#craftgen-—-a-tracked-generator-outside-a-service)
for the waiting steps.

### A service member named `reload` or `refresh` keeps its own type

**Breaking for types.** Such a member was typed as the lazy action of a
resource although it runs at once. Remove the `yield*` in front of
`location.reload()` on `BrowserLocationService`. A `reload` that comes from a
resource is unchanged.

### An unhandled exception is reported in more places

**Breaking for types.** An insertion of your own that is generic on the
exceptions of its context received `unknown` from a `mutation` and an
`asyncProcess`. It now receives their codes, so a template may have to handle an
exception it could ignore.

### New lint errors

Each rule is described in [Oxlint rules](/guide/routing/oxlint-rules).

- `craft-ts/require-reactive-template-bindings` also reports text composed with
  `yield*` and calculations in a template: move them to a `craftComputed`.
- `craft-ts/require-emit-output`: call an output with `yield* emitOutput(output)`.
  A direct call dropped a handler written as a generator. `oxlint --fix` rewrites
  calls made in a generator.
- `craft-ts/no-early-read-in-component-inputs`: pass the reader to a child
  component, not a value read once.
- `craft-ts/require-craft-resource-trigger-yield` also reports a dropped
  `reload()` or `refresh()`.
- `prefer-named-html-helpers` knows `canvas`, `video`, `source`, `kbd`,
  `linearGradient`, `stop`, `tspan` and `svgText`.
- `craft-ts/no-imperative-storage-in-async-process` warns when a loader writes
  browser storage: persist with `insertPersisted`.

Aliased element helpers are now checked too, and helpers imported from elsewhere
no longer are. Some `craft-ts/...` disable comments may have become unused.

### Architecture tests and CSS values

- Two components or services may each declare a primitive with [the same
  name](/guide/testing/architecture/runtime-entity-names).
  Remove the `runtime-entity-names-unique` waivers reported as stale, regenerate
  the catalog, and look such a name up as `Owner.name`.
- `craft-migrate --fail-on-manual` fails while an Angular `@Component`,
  `@Directive` or `@Pipe` remains.
- `font.cursive`, `font.medium` and similar, and `gridTemplate` with a lone size,
  are gone: browsers dropped them. Use `fontFamily`, `fontSize`,
  `gridTemplateColumns` or `gridTemplateRows`.

### The default CSP requires Trusted Types

**Breaking.** `contentSecurityPolicy` and `createSecurityMiddleware` now send
`require-trusted-types-for 'script'` and `trusted-types craft-ts
craft-ts#json-ld`. A browser that supports them refuses any plain string written
as HTML, or as the text or address of a script. `sanitizedHtml` keeps working.

Add the policies your application needs:

```typescript
createSecurityMiddleware({
  directives: {
    // `craft-ts#unsafe` for `unsafeHtml`, then the policies of your libraries.
    'trusted-types': ['craft-ts#unsafe', 'dompurify'],
  },
});
```

See [Trusted Types](/guide/app/content-security-policy#trusted-types) to find
what is refused, or to turn it off. A CSP you write yourself does not change.

### A node always comes from a factory

**Breaking.** An object shaped like a node, `{ kind: 'element', tag: 'p', props: {} }`, no
longer compiles, and is displayed as text at run time. Such an object could come
from a JSON response and write any element. Use `p(...)`, or `h('p', ...)` for a
tag known only at run time.

### Refused elements and attributes

**Breaking.** These could redirect the page or run a script:

- `<base>` throws `CRAFT_DOM_BASE_BLOCKED`. Write it in `index.html`.
- `http-equiv` throws `CRAFT_DOM_HTTP_EQUIV_BLOCKED`. Send the response header.
- An SVG `animate` or `set` whose `attributeName` is a URL attribute or an `on*`
  attribute throws `CRAFT_DOM_ANIMATED_URL_BLOCKED`. Bind the attribute itself.

## Upgrading to 0.20

Upgrade every `@craft-ts/*` package together. Coming from an older version,
apply the earlier entries first.

### `createServer` serves only functions declared `exposure: 'client'`

`createServer({ functions })` used to serve over HTTP every function it
received, including those left to the default `exposure: 'server'`. It now
throws at start-up and names them. Check each one before changing it, since it
was callable from the web until now.

```typescript
// Before: both functions were served over HTTP
serverFunction('orders.list', inputSchema, { output: ordersSchema });
createServer({ functions: [listOrders, purgeOrders] });
```

For a function a browser calls, declare it:

```typescript
serverFunction('orders.list', inputSchema, {
  exposure: 'client',
  output: ordersSchema,
});
```

A client-exposed function also needs its `output` schema, or the
`craft-ts/require-server-function-codec` rule reports it.

Move a function that only the server calls to `internalFunctions`, which
`invoke` runs and `handle` never does:

```typescript
createServer({
  functions: [listOrders],
  internalFunctions: [purgeOrders],
});
```

See [What HTTP serves](/guide/app/server-functions#what-http-serves).

### A route `title` is a string

A function `title` no longer compiles, and is refused when the routes are
declared. A computed title is now the `title` of the route `head`.

```typescript
// Before
craftRoute('account', {
  component: AccountPage,
  title: () => accountTitle(),
});
```

```typescript
// After
craftRoute('account', {
  component: AccountPage,
  head: craftRouteHead(function* () {
    return { title: accountTitle() };
  }),
});
```

`head` is synchronous. An `async` title becomes a query of the route, which
`head` reads: see [Head per route](/guide/routing/head). A server render writes
what `head` declares in `headHtml`, to insert in the `<head>` of the document.

### An abandoned `query` load aborts its requests

When a `query` load is superseded, cancelled or destroyed, its server function
call and its `GET` and `HEAD` requests made with `CraftHttpClient` are now
aborted, and the load publishes nothing. A server function that writes must be
called from a `mutation` or an `asyncProcess`, which do not abort it:

```typescript
// Before: a write inside a query
query({
  params: () => orderId(),
  loader: function* ({ params }) {
    return yield* markOrderAsRead({ id: params });
  },
});
```

```typescript
// After
mutation({
  method: (id: string) => id,
  loader: function* ({ params }) {
    return yield* markOrderAsRead({ id: params });
  },
});
```

A load you abort no longer leaves an exception on the query, even when the
request has `signal: abortSignal`. A custom server function transport receives
the signal as a second argument and has to pass it on:

```typescript
// Before
provideServerFunctionTransport((request) => send(request));

// After
provideServerFunctionTransport((request, signal) => send(request, signal));
```

See [Cancelling a load](/guide/state/server-state#cancelling-a-load).

### Smaller changes

- The `graphHash` of an architecture catalogue no longer depends on the
  directory of the checkout. Run your architecture tests once and commit the
  regenerated `catalog.ts`. A folder layout approved with `craft attest` has to
  be approved again.
- HTTP traces, recordings and replay reduce a file or binary value to its size
  and declared type, mask its name and omit `FormData` values. Record again the
  traces that hold such values.
- `createHttpServer` logs a client that left as `http.request.aborted`, at the
  `info` level, instead of `http.request.failed`. Update the alerts that count
  on the second one.
- The `maxHtmlBytes` limit of `renderCraft` now also counts `headHtml`.

## Upgrading to 0.19

Upgrade every `@craft-ts/*` package together. Coming from an older version,
apply the earlier entries first. This release aligns the public types with what
runs, so code that compiled by mistake can now be refused.

### Members of a public form are read with `yield*`

`form.value()`, `form.valid()`, `form.errors()` and the other members of a form
exposed by a `state` or a service now return a reader, as their types already
said. Inside a Craft generator, write:

```typescript
const value = yield* loginForm.form.value();
const valid = yield* loginForm.form.valid();
```

A binding takes the member itself, uncalled: `disabled: loginForm.form.invalid`.
A field returned by `selectEmail()` (or any `selectXxx()`) is still read
directly: `email.errors()`.

Check conditions that JavaScript or `any` hides from the compiler:
`if (form.valid())` now tests a generator, which is always truthy.

### `byValidator` uses the validator names

`exceptions().byValidator.required` and `.email` become `.cRequired` and
`.cEmail`. The old keys compiled but were always `undefined`. The `_tag` of the
exceptions does not change.

### An unknown key in `patch` or `optimisticPatch` is refused

Each key given to `insertReactOnMutation` must be a property of the value.
Correct the key, or add it to the type of the value.

### A mocked route also asks for the requests of its children

`mockHttpRequestForRoute` now knows the HTTP requests made by the components a
route renders. Add an answer for each request the compiler names.

### Models declared with `interface` are typed field by field

A form model, or a state read by `insertSelect`, declared with `interface` is
now typed like one declared with `type`: `selectEmail()` returns the field
instead of `never`. This also applies to class instances held in a model.
Remove the casts that worked around it.

### Sources with a schema must handle `SCHEMA_VALIDATION_ERROR`

A `query`, `mutation` or `asyncProcess` that declares `methodSchema`,
`paramsSchema` or `loaderSchema` now lists this code among its exceptions, and
`asyncStateNode` requires a handler for it. Until now a refused value could
leave the screen with nothing to show. Sources without a schema do not change.

```typescript
// Before
asyncStateNode(search, { loading, exception: {} });

// After
asyncStateNode(search, {
  loading,
  exception: {
    SCHEMA_VALIDATION_ERROR: () => p('This search term is not valid.'),
  },
});
```

The default policy accepts invalid values in production, so there the handler is
rendered only if you choose to reject them. A `paramsSchema` also validates
`undefined` params: make the schema optional if `undefined` means "idle". See
[policy and exceptions](/guide/state/schema-validation#policy-and-exceptions).

### Links take the decoded path parameter

When a `pathParams` definition has a codec, `CraftRouterLink`, `navigate`,
`createUrlTree` and `redirectTo` take the value it decodes, on that route and its
children. Do not encode it yourself:

```typescript
// Before
CraftRouterLink({ to: 'users/:userId', params: { userId: String(user.id) } });

// After
CraftRouterLink({ to: 'users/:userId', params: { userId: user.id } });
```

If your route registry is written by hand, add the definition to it; see
[path parameters](/guide/state/url-state#path-parameters).

### `pathParams` refuses `fallbackValue` without a codec

The value was never used, because only decoding can fail. Remove it, or add the
`codec` that decodes the segment.

### `craftService` no longer accepts `collection`

Remove the option. A `global` service ignored it, and a provided service that
used it already failed when it was read.

### `require-route-heading-outline` follows more components

The rule now follows components and factories named in the same file, so it can
report pages it used to skip. Add the missing `heading()` to the page.

## Upgrading to 0.18

Upgrade every `@craft-ts/*` package together. Coming from an older version,
apply the earlier entries first.

### `queryParams` replaces the history entry by default

A `queryParams` write used to push a new history entry, so typing into a filter
filled the back button with one entry per keystroke. It now replaces the current
entry. To keep one entry per write, say so on the declaration, on one call, or
for the whole app:

```typescript
yield* queryParams('filters', { state, history: 'push' });
filters.set(next, { history: 'push' }); // replaceUrl: false is an alias
provideCraftRouter(routes, withQueryParamsDefaults({ history: 'push' }));
```

`pathParams` and the router's own `navigate` are unchanged: they still push.

### Repeated query keys are arrays

`?tag=a&tag=b` used to keep only the last value. `CraftQueryParams` is now
`Record<string, string | string[]>`: a repeated key is a `string[]`, and a
`string[]` is written back as a repeated key. A custom codec's `decode` may
receive a `string[]` when its key appears more than once; handle it, or use
`queryParamCodec.nativeArrayOf(...)`. Code that reads raw search params
(search middleware, `parseSearchParams`) must accept both shapes.

### `craftUse` refuses a global service outside an injection context

`craftUse(MyService.method())` called with no injection context, typically after an `await` or in a timer in the browser, used to build a second instance of a global service. It now throws `CRAFT_DI_NO_INJECTION_CONTEXT` and names the service. Resolve the service once with `yield*` in the owning generator, or wrap the call in `runInCraftContext(injector, ...)`. Readers and methods already handed out by a service still work.

### A write that keeps re-running its own effect is stopped

An effect or a component body that writes a state and re-runs more than 100 times for one update is now stopped, in production too, with a `CraftReactiveCycleError` (`CRAFT_REACTIVE_CYCLE`) that names it. Write from an event handler, a method or a mutation instead, or derive the value with `craftComputed`.

## Upgrading to 0.17

Upgrade every `@craft-ts/*` package together. Coming from an older version,
apply the earlier entries first. Most of this release is a change of types:
templates that compiled in 0.16 can now be refused.

### Node.js 24.11 or later

`engines.node` moves from `>=20.19.0` to `>=24.11.0`. Upgrade Node on developer
machines, in CI and on the server. Projects generated by `craft create` declare
the same engine.

### A rerun with data on screen is `'reloading'`

A run that starts while the previous value is kept now reports
`status() === 'reloading'` instead of `'loading'`, whether it comes from new
`params`, a new `method` call or `reload()`. Code that tests
`status() === 'loading'` to detect such a rerun must also test `'reloading'`, or
read `isLoading()`, which is `true` in both cases.

### Every loading and reload must be answered

A template that no longer compiles gets
`ERROR_async_source_loading_without_a_handler` or
`ERROR_async_source_reloaded_without_a_reloading_handler`, with the name of the
source. Answer it with
`asyncStateNode(source, { busy | loading | reloading })`, or say that showing
nothing is intended:

```typescript
asyncStateNode(price, {
  loading: () => span('Loading the price'),
  reloading: noFeedback('The previous price stays valid while recalculating.'),
});
```

The new cases to look for:

- a binding or a generator `craftComputed` that reads `value`, `status` or
  `isLoading` of a resource now carries the same obligation as `settled()`;
  showing `isLoading` or `status` (in text, `disabled`, `aria-busy`, `class` or a
  `data-*` attribute) answers it;
- a `query` with a non-generator `params` function, or with a `method` that takes
  an argument, now owes `reloading`. A constant must be typed as one:
  `() => true as const`;
- an `asyncProcess` that declares `preservePreviousValue` owes it too.

### Loading feedback needs a slot

`asyncStateNode` with a `loading`, `reloading`, `busy` or `observe` handler
needs an ancestor whose style declares what the feedback takes from the layout:
`asyncSlot.overlay`, `asyncSlot.stack`, `asyncSlot.reserved({ block, inline })`
or `asyncSlot.shift('reason')`. Otherwise the component reports
`ERROR_async_feedback_without_a_slot`.

```typescript
// Before
const before = { status: [minBlockSize(unit.rem(1.5))] };
// After
const after = { status: [asyncSlot.reserved({ block: unit.rem(1.5) })] };
```

The `asyncPhase` style axis now accepts paint properties only (`opacity`,
colour, `filter`, `transform`…). For a layout change you intend, use
`shiftsLayout('reason', ...declarations)`.

See [async state node](/guide/components/async-state-node).

## Upgrading to 0.16

### `routeQueryParams` is now `queryParams`

Replace `routeQueryParams(` with `queryParams(`. A declaration can live in the
`queryParams` array of its route; read it in the page or its services with the
helper that `craftRoutes` returns, named after it:

```typescript
export const appRoutes = craftRoutes('app', [
  craftRoute('contacts', {
    loadCraftComponent: async () => ContactsPage,
    queryParams: [
      queryParams('pagination', {
        state: { page: { fallbackValue: 1, codec: pageCodec } },
      }),
    ],
  }),
]);

export const PaginationQueryParams = appRoutes.PaginationQueryParams;
```

See [route providers](/guide/routing/route-providers).

### `@craft-ts/core` no longer depends on Effect

Server middleware uses Craft generators, and a handler returns a value, a
Promise or a Craft generator. Ask the server DI resolver for what an Effect
service requirement used to provide.
`resolve` takes the token your server runtime registers, and you type what it
returns:

```typescript
// Before
.handler(({ input }) => Effect.gen(function* () {
  const repository = yield* Repository;
  return yield* repository.find(input.id);
}))

// After
.handler(({ input, resolve }) =>
  (resolve(repositoryToken) as Repository).find(input.id),
)
```

`.server()` changes the same way. `exposeErrors(...)` now describes the Craft
exceptions returned by a handler or a middleware: create typed failures with
`craftException(...)`.

## Upgrading to 0.15

### The Effect packages are removed

`@craft-ts/effect`, `@craft-ts/stream-effect` and `@craft-ts/i18n-effect` are no
longer published, and the Effect-specific Oxlint configuration and rules are gone.
Uninstall the packages and replace their adapters with plain promises or
generators. `craft create` no longer generates an Effect project: the `--effect`
and `--frontend-runtime` options no longer exist.

### `afterRecomputation` is removed

React to a source with `on$`, or turn a reactive value into a stream with
`toChanges(reader)` or `toStream` from `@craft-ts/stream`.

### Route query params are definitions

The `queryParams` of a route is now an array of definitions, no longer a
generator function, and a page reads them with `yield*`. Coming from 0.14,
write the [0.16 form](#upgrading-to-0-16) directly.

### The deployment manifest has no `functions` field

A manifest that still declares it is refused with
`CRAFT_DEPLOY_MANIFEST_INVALID_FIELD`. Remove the field.

### `idle` and reload must be answered

A source that may never start needs an `idle` answer, or the template reports
`ERROR_async_source_idle_without_a_handler`. Only `asyncStateNode` answers it
(`pendingNode` does not):

```typescript
asyncStateNode(user, {
  idle: () => span('Enter an id'),
  loading: () => span('Loading'),
  reloading: () => span('Refreshing'),
});
```

A source whose insertions declare a reload trigger also needs a `reloading`
answer.

## Upgrading to 0.14

Upgrade every `@craft-ts/*` package together, then work through the entries
that apply to your application. Coming from 0.12, apply
[Upgrading to 0.13](#upgrading-to-0-13) first.

If your server transfers state to the browser, start with the next entry: you
may have secrets to rotate.

### Security: rotate the secrets that 0.13 wrote into the HTML {#rotate-transferred-secrets}

In 0.13 and earlier, the built-in filter on sensitive names never matched a
primitive by its own name: a primitive named `token` or `password` was written
into the HTML in clear. It never recognised camelCase names either:
`accessToken`, `refreshToken`, `authToken`, `passwordHash`, `clientSecret`,
`userPassword`, `jwt` and `credentials` were sent, as primitive names and as
object keys.

This concerns applications whose `transfer.mode` is `'allowlist'` (with a listed
primitive that has such a name, or holds such a key) or `'legacy'`, and direct
calls of `captureCraftTransferSnapshot` without a policy. The default, `'deny'`,
transfers nothing.

1. Find out what **0.13** wrote. In the pages it rendered, look in the snapshot
   script (`<script id="__CRAFT_TRANSFER__">`) for the values of your listed
   primitives (of every primitive in `'legacy'` mode), including the fields
   inside them. A page rendered by 0.14 does not show this: it no longer sends
   the names it recognises.
2. If a secret was rendered by 0.13 or earlier, **rotate it** and purge the
   caches that may hold those pages.
3. Do not rely on the filter. Use `mode: 'allowlist'`, list only what may be
   public, and give every listed primitive that can hold a secret a
   [`transfer.redact`](#transfer-redactors-are-keyed-by-address) entry that
   removes it (returning `undefined` sends nothing for that primitive).
4. Check your allowlist again. `transfer.allow` entries are now matched without
   their `#n` ordinals: an entry that had silently stopped matching in 0.13
   matches again, so check that every listed primitive may be written into the
   HTML.
5. After the upgrade, look at the HTML your server renders, in the same script,
   for the values of your listed primitives: a secret under a name the filter
   does not recognise is still sent.

The filter remains a safety net on names, not a protection. It does not look for
secrets inside values: a secret held under `value`, `data`, `userPass`,
`accesstoken`, `otp` or inside a text is sent.

#### Fewer primitives are transferred

A primitive whose own name, or one of whose object keys, at any depth, is
treated as sensitive (`token`, `accessToken`, `password`, `session`, …) now
stays on the server as a whole. It starts from its initializer or loads again.
0.13 removed a key such as `token` and sent the rest of the object.
`CRAFT_TRANSFER_SENSITIVE_WITHHELD` names the primitive and the key, in
`'legacy'` mode too. If the field is not a secret, rename it: there is no
exception by name, and `transfer.redact` does not bring a withheld primitive
back. `tokenExpiresAt`, `passwordPolicy`, `sessionId`, `userSession`, `tokens`,
`designTokens`, `nextPageToken` and `cookies` still travel.

### Session recordings, guided resume and `page` withhold more

Values whose name says secret are now withheld, including names that 0.13 let
through (`credentials`, `jwt`, `pwd`, `signingKey`, a bare `session`). A
primitive, a source and the arguments of a method are judged on their own name,
not only object keys, and a JSON Web Token is masked whatever its name. So what
0.13 recorded may now read `[REDACTED]` or `craft-ref:…`, and `page` refuses to
fill more fields.

- Run your replays, resumes and recipes again. One that relied on such a value
  can now fail until the live app or a person supplies it.
- Check the scenarios that compare HTTP bodies exactly: they may no longer
  match.
- `CRAFT_RECORDING_SENSITIVE_WITHHELD` names what was left out of a recording.
  Rename it if it holds nothing secret.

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

An origin missing from the policy is never written to the DOM, wherever the
helper is called. A passive resource (image, source, video, audio, track,
input, background, `url()` of a style) loses its attribute and a `console.warn`
names the origin; an active element (`script`, `iframe`, `embed`, `object`, an
unknown tag) fails at render time with `CRAFT_DOM_RESOURCE_ORIGIN_BLOCKED`.
An entry may be a subdomain pattern, `https://*.example.com[:port]`, for
passive resources only; it trusts every subdomain, including those rented to
third parties. `safeUrl`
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
dependencies. The Oxlint rule `craft-ts/prefer-inline-route-providers` is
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

On a component, what `withProviders` builds changes too:

- Wherever it sits in `.pipe(...)`, `withProviders` builds one stable scope per
  rendered instance: the list and its order are fixed, and the services stay
  alive when an input, the template or a host prop changes. Several
  `withProviders` in a pipe keep their declaration order.
- A provider that reads a signal in its factory no longer makes the scope
  reactive: pass a reader (`Input<T>`) in the service's `$provided`, or choose
  providers with `withDynamicProviders`.
- An abstract service implemented with an exception raises it as soon as the
  scope is built; the template no longer has to read the service for the
  handlers to run.
- The Oxlint rule `craft-ts/require-fixed-component-provider-list` now targets
  `withProviders`.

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

`query` silently ignored `equalParams` without `identifier`, and 0.14 refused
it. Since 0.18, a comparison function on a query driven by
`params` is applied there: equal params do not reload. A `method` query and the
text modes still throw at creation without `identifier`.

### Equal `params` do not reload a query

Since 0.18, a `query` without `identifier` driven by `params`
compares them by content. It used to compare the reference, so an object literal
rebuilt by any state it read loaded again, and a loader writing one of these
states never stopped. Look for `params` that read a counter only to force a
reload: call `reload()`, return the counter, or restore the former comparison
with `equalParams: Object.is`. Queries driven by `method` or a source,
`mutation` and `asyncProcess` still run at each call, emission or new params.

### A component body releases what its previous run created

When a component body runs again, the effects, queries and `onDestroy`
callbacks of its previous run are released. They used to stay alive until the
component was removed. State that must outlive a run belongs to a service
provided with `withProviders`.

An `onDestroy` registered in a component body therefore runs at every new run of
that body, not only when the component is removed. Check the ones that write a
state the body reads:

- If only this body reads the state, the write does not run it again: the screen
  shows the new value at the next run only.
- If the body of a parent component reads it too and passes inputs to this one,
  the write runs the parent again, which runs the child again, which writes
  again. The loop is stopped after 100 runs with a `Reactive cycle` error.

Keep `onDestroy` in a body for releasing resources, and write state from an
event handler, a method or a mutation.

### Call-driven loaders declare no initialization exceptions

A `mutation`, a `query` or `asyncProcess` driven by `method`, and an
`asyncProcess` driven by a source run only on a call. Their loader exceptions are
no longer initialization exceptions, so routes and components stop asking for
handlers that could not run. A handler for a code nothing can produce is a type
error: delete those handlers, and handle the exception where the outcome is read
(`exceptions()`, `settled(...)`). See [Exceptions](/guide/concepts/exceptions).

### Behaviour that changes with no compile error

Nothing reports these: check the code that relied on the former behaviour.

- **Primitives are created when `yield*` runs them.** `state`, `query`,
  `mutation`, `asyncProcess` and `craftMethod` used to be created by the call
  itself. A call that is never driven by `yield*` or `craftUse(...)` now creates
  nothing: no loader runs and nothing is registered.
- **Query reactions follow mutation attempts, not statuses.**
  `insertReactOnMutation` now runs once per attempt. A query created after a
  mutation has resolved no longer applies that past result, a `set` or `update`
  written directly on the mutation no longer runs the reaction, and a streaming
  mutation runs `update` and `patch` for its first item only.
- **Bound `value` and `checked` are controlled.** On an element that handles
  `input` or `change`, the field is put back to the state's value as soon as the
  handler returns. A handler that writes the bound state later (debounced, or
  after an `await`) sees the field revert until the write lands: bind the field
  to a state written at once, and debounce what reads it.
- **One DOM handler, one publication.** The writes of a handler are batched, and
  the DOM is updated once it returns, not between two writes. Inside any batch,
  a value written back to what it was is no longer published.
- **`insertFormSubmit` ignores a second `submit()`** while the previous one is
  in flight. `concurrency: 'switch'` keeps the former behaviour.
- **Nested routes load in parallel.** A child's `canActivate` and `holdUntil`
  start as soon as the guards of its parent have passed, without waiting for the
  data of the parent. A route whose guard or data needs what only exists once
  the parent is displayed sets `resolveAfterParent: true`.
- **`insertReloadOnFocus` listens through `BrowserWindow.eventTarget()`.** A
  test that faked `BrowserWindow.onFocus` must fake that instead.

### Stricter types and runtime checks

- **DOM events.** `currentTarget` is typed from the element that carries the
  handler, and `event.target` is no longer narrowed to that element. Remove
  `(event: Event)` annotations, which widen `currentTarget` again.
- **Dependency proofs.** A provided value left open no longer discharges a
  requirement, a provider whose name widened to `string` proves nothing, and the
  requirements of a query's generator `params` or `loader` now reach its owner.
  An application that compiled can now report a missing provider it did miss.
- **Validators and machines.** `cValidate` must return `CraftException` values
  or `undefined`; any other value used to be ignored and now throws. In
  `craftStateMachine`, a step without a context factory no longer exposes
  `context: unknown`.
- **Reaction types.** `mutationParams` is no longer wrapped in `NonNullable`,
  and a literal returned by a state reaction no longer narrows the state it
  targets.
- **Component tests check their providers.**
  `renderCraftComponent(Component, { providers })` refuses at compile time a
  test that leaves a service of the component unprovided, and names it. Only a
  fixed list proves a service; a component typed by hand or cast to `never` is
  not checked.

### New lint and architecture errors

A project that upgrades can fail a check that passed.

- **A primitive read in the component factory that declares it** is refused by
  `craft-ts/no-component-primitive-read`: the read runs the factory again, which
  declares a new primitive. Pass the reader to a binding, or declare the
  primitive in the component's `craftService`. See
  [Read a component's primitive where it is used](/guide/routing/oxlint-rules#no-component-primitive-read).
- **Abort checks in `query` loaders** are refused by
  `craft-ts/no-dead-abort-check-in-query-loader`: `abortSignal.aborted`,
  `reason`, `throwIfAborted()`, and a `finally` around a `yield`, never run once
  the attempt is aborted. Release from
  `abortSignal.addEventListener('abort', …)`, with
  `request.then(release, release)`, or with `Effect.ensuring`.
- **Other new errors in the `recommended` preset:** `no-attempt-params-replay`,
  `no-external-state-mutator`, `no-multiple-source-emissions`,
  `no-positional-form-binding-in-keyed-row`, `no-yield-star-nullish-fallback`,
  `prefer-boundary-shortcut` (autofix),
  `require-craft-fields-in-submitted-forms` and `server-function-client-match`.
  `prefer-insert-state-react-on-mutation` and `require-child-route-mount-check`
  (autofix) become errors.
- **Wider rules.** `require-primitive-context` refuses a primitive other than
  `state` declared inside an insertion, and `no-mirrored-resource-value` also
  reports a state that copies a mutation or query value through a reaction.
- **New warnings.** `require-listener-cleanup`, `no-mutation-bound-to-state`
  and `no-event-started-timer`.
- **Architecture graph.** The new rule `style-local-axis-bound` is an error and
  `client-storage-write-ownership` a warning. The graph now reads the exception
  handlers passed as third argument of `craftRoute`, so findings that were
  hidden can appear.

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
