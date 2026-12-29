---
description: "Test which parts of an application may depend on each other, from its static graph, without starting it."
---

# Architecture rules

Architecture tests answer one question:

> **Is the dependency shape of the app still allowed?**

They read the static Craft graph — routes, services, components, primitives and
their edges — without starting the application. That makes them useful for
rules that are about relationships, ownership or declarations rather than
runtime behaviour.

## Choose the right kind of test

| If you want to verify…                                   | Use…                                         | Example                               |
| -------------------------------------------------------- | -------------------------------------------- | ------------------------------------- |
| one unit computes the right result                       | [service tests](/guide/testing/services)     | a service exposes the expected value  |
| one component renders and reacts correctly               | [component tests](/guide/testing/components) | a button disables after a click       |
| two parts of the app are allowed to depend on each other | architecture tests                           | `checkout` must not depend on `admin` |
| a complete user journey works in a browser               | `e2e/` tests                                 | a user can create and then see a task |

Use an architecture rule when the requirement sounds like one of these:

- **must not depend on** — a feature must not reach into another feature;
- **must be owned once** — an HTTP endpoint or persisted identity has one owner;
- **must declare a relationship** — a mutation must refresh a query;
- **must model input-driven work as a form** — a button must not send input state directly into a mutation or async process;
- **must remain pure** — reading a computed value must not perform work.

A green architecture suite does not prove that a button works. It proves that
the app still respects the boundaries that make that button maintainable.

## Local style axis bindings

`assertDeclarativeArchitecture` reports `style-local-axis-bound` when an emitted
class has a local `data-*` variant and none of its resolved, statically known
bindings supplies that attribute on the styled element itself.

```ts
// The title class declares when(todoState.completed, […]), where todoState
// was defined with defineStateAxis('todo-state', …).
// Rejected: the title's selector will not match a marker on its parent.
li({ 'data-todo-state': completion }, [span({ class: sheet.title }, title)]);

// Preferred: the element with the class also receives the axis.
li({}, [span({ class: sheet.title, 'data-todo-state': completion }, title)]);
```

The check joins the style dump to template bindings; it does not guess about
ancestor or media axes, dynamic property spreads, or directive-wrapped nodes.
It checks that there is a known binding for the attribute, not that every
value can be reached. There is no autofix: move the attribute if it belongs to
that element, or use a selector designed for an axis owned by an ancestor.

## Server-function scenario catalogs

The `serverFunctionScenarioCatalogViolations` graph check joins client-exposed
server-function ids to an application-owned operation list. It reports a
boundary without an operation, a catalog operation without a boundary, repeated
operation or scenario ids, unknown codecs, orphan scenarios, and a scenario
whose codec differs from its operation. Oxlint checks the local input/output
schema declaration; the graph checks that the separate catalog describes the
same boundary across files.

```typescript
expect(serverFunctionScenarioCatalogViolations(graph, {
  operations,
  scenarios,
  codecNames: Object.keys(codecs),
})).toEqual([]);
```

This remains a static relationship check. It does not prove that a builder
obeys domain invariants or that a UI journey works; those require codec and
recipe execution checks.

::: tip Start with the graph-wide baseline
Add `assertDeclarativeArchitecture(graph.graph)` first. It checks the core
invariants that are easiest to break during a refactor: unique identities,
unique HTTP ownership, pure `craftComputed` values, no dependency cycles and
declared mutation reactions. Add focused rules when your application has an
additional boundary, such as route DI, folder ownership or URL-backed resource
params.
:::

The default baseline also rejects event-only `craftMethod` wrappers through
`assertNoEventOnlyCraftMethods`. It scans every TypeScript source file in the
application's graph project, so moving the wrapper to another file does not
avoid the rule. Use [`eventAction(...)`](/guide/components/directives#event-actions-and-dom-modifiers)
on the element to apply DOM event modifiers and invoke the action directly.

It also enforces `source-trigger-ownership`: a `source$` write must have a
visible template event owner. Emit from the template's `click` handler, or
through a `craftMethod` that the template binds to that event. A source write
from a service body or from an action no template uses is reported. This keeps
event sources tied to user intent instead of letting setup or background code
start work imperatively.

Before — setup triggers a source without a template action:

```ts
const refresh$ = yield* source$('refresh$');
refresh$.emit();
```

After — bind the source trigger to an action, and let the source's subscribers
react declaratively:

```ts
const refresh$ = yield* source$('refresh$');
yield* craftMethod('refresh', function* () {
  refresh$.emit();
});

// In the component template:
button({ click: View.refresh }, 'Refresh');
```

The graph checks the relationship across service and component files, so a
method only satisfies the rule when the template actually binds it to a click
handler. There is no automatic fix: choosing which user action should own a
source emission is application behavior.

A component's branded `Output<Handler>` also declares an event binding. The
graph follows actions passed to those outputs, aliases made with `craftExpose`,
and calls between `craftMethod` actions. An ordinary callback such as
`render: View.refresh` does not establish event ownership; declare an `Output`
for a user action, or bind the action directly to a DOM event.

A native event bridge outside the template tree, such as pointer picking inside
a frozen iframe, can use a reasoned waiver targeted to
`primitive:ServiceName.methodName`. Other writers remain checked, and the
waiver fails as stale when that writer no longer needs it.

## What a rule looks like

A rule is an ordinary Vitest assertion. Look up a node, inspect its graph
relationships or call a built-in assertion, then let CI protect the invariant:

```typescript
it('keeps checkout away from admin internals', () => {
  noExclusiveLink(graph.route('/checkout'), graph.route('/admin'));
});
```

The rest of this page explains the graph, the setup and the built-in rules.

## Route-owned path parameter updates

`prefer-path-param-navigation` reports a `CraftRouter.navigate(...)` call when
the call rebuilds the URL of the route that owns its service just to update a
path parameter from that parameter's current value. This update belongs to the
route's `pathParams` insertion: it already owns the parameter value and can
expose the operation to route-provided services.

The rule reports when all of these facts are visible in the source and
dependency graph:

- the destination is the same route that provides the calling service;
- `to` names that route with a static path;
- `params` updates at least one dynamic segment in the path;
- the new value reads the current value of that same parameter.

For example, incrementing the current `userId` by changing the route URL is a
path-param update:

**Before — the service rebuilds its own route URL:**

```typescript
yield* craftMethod('navigate', function* (offset: number) {
  const currentUserId = yield* userId();
  void router.navigate({
    to: 'query/:userId',
    params: {
      userId: String(Number(currentUserId ?? '0') + offset),
    },
  });
});
```

**After — the route owns the parameter update, and the service calls its helper:**

```typescript
// In the route declaration:
pathParams: { userId: userIdPathParam },

// userIdPathParam is declared with the update operation:
const userIdPathParam = pathParams('userId', {}, function* ({ value, set }) {
  yield* craftMethod('shiftUser', function* (offset: number) {
    return yield* set(String(Number(value() || '0') + offset));
  });
});

// The route lists `userIdPathParam`: the service reads the definition.
const userIdPathParams = yield* userIdPathParam();
yield* craftMethod('navigate', function* (offset: number) {
  return yield* userIdPathParams.shiftUser(offset);
});
```

The rule deliberately does not report every navigation. App-level services
cannot inject a route's helper, so they can keep using `CraftRouter.navigate`.
It also leaves calls alone when the service is shared across routes, provided
to components outside the route, or otherwise has ambiguous route ownership.
In those cases it is not safe to assume which route's `pathParams` insertion
should own the update; keep the existing navigation API.

The source check covers calls with a literal `to` path and an object-literal
`params` value. It skips navigation inputs with other options beyond
`replaceUrl`, `skipLocationChange`, `state`, and `viewTransition`, since those
may express navigation behavior beyond updating the current route parameter.
The rule is part of `assertDeclarativeArchitecture` and fails by default. It
has no automatic fix: move the update to the owning route's `pathParams`
insertion, then read the definition the route lists: see
[route params](/guide/routing/route-providers#route-params) for how a route
provides it through DI.

In the demo, the primitive and Craft query/mutation examples now use the shared
`UserIdPathParams` helper (`nextUser`, `previousUser`, `shiftUser`). The demo
architecture test asserts that `routePathParamNavigationFindings(graph.graph)`
is empty, so a future same-route `navigate` regression is caught there.

## Import

```typescript
import {
  analyzeDependencyGraph,
  architectureCatalogToTypeScript,
  assertCraftComputedPure,
  assertCraftEffectNoImperativeSync,
  assertCraftEffectNoNetwork,
  assertCraftUnique,
  assertDeclarativeArchitecture,
  assertHttpEndpointUnique,
  assertInputActionForms,
  assertInsertSelectUnique,
  assertInteractiveElementNamed,
  assertMutationHasReactOn,
  assertNoDependencyCycles,
  assertNoEventOnlyCraftMethods,
  assertPathBoundaries,
  assertPrimitiveLoaderRequirements,
  assertQueryMutationHasServerState,
  assertQueryParamsRouteOwnership,
  assertResourceParamsPreferQueryParams,
  assertPersistedPrimitiveHasUnique,
  assertRouteComponentsInSeparateFiles,
  assertRouteDiProofs,
  assertLazyRouteTargetsStayLazy,
  assertRuntimeEntityNamesUnique,
  buildArchitectureCatalog,
  createArchitectureGraph,
  noExclusiveLink,
} from '@craft-ts/dev-tools';
```

## Mental model

`analyzeDependencyGraph` reads the application sources with the TypeScript
program — routes, services, components, HTTP calls, `craftUnique` identities,
route DI proofs (`CanRun`, `RouteCheckedDI`) —
and builds a graph of nodes and edges.

`createArchitectureGraph` wraps that graph with typed lookups. Names come from
a generated **catalog** (`as const`): autocomplete, and a type error when a
renamed symbol disappears.

A rule is then a Vitest assertion on those lookups. The suite lives next to
`e2e/`, in an `architecture/` folder, and runs in Node — no `TestBed`, no
browser.

Oxlint already forbids local slips (`inject`, raw `HttpClient`) and can generate
the route proof blocks. Architecture tests catch **graph-wide** slips those
rules cannot see: a feature leaking into another, an endpoint called from two
APIs, a duplicate storage key, a route or `app.config` error screen whose DI
proof was never armed. See [Oxlint rules](/guide/routing/oxlint-rules).

## The graph vocabulary

Think of the graph as a typed inventory of architectural facts, not as a
second runtime. A **node** is a thing the architecture can name; an **edge** is
an observed relationship between two nodes. The graph is intentionally more
fine-grained than a project graph: one app can contain many services,
components, primitives and HTTP endpoints.

### Node families

Not every application produces every kind of node. The built-in vocabulary is
grouped below by the questions it helps answer:

| Family                    | Node kinds                                                                                                                                                                                                                                                                     | What they represent                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application structure     | `route`, `route-hook`, `route-check`, `app-config`, `component`, `service`                                                                                                                                                                                                     | Navigation, route-level checks, application configuration, UI entry points and injectable units.                                                                                                            |
| Reactive structure        | `primitive`, `property`, `source`, `template-element`                                                                                                                                                                                                                          | A `state`, `query`, `mutation`, `craftComputed`, `craftEffect`, `craftMethod`, `queryParams`, or an exposed member/source/template element. A primitive's `details.name` keeps its concrete primitive name. |
| Boundaries and identities | `http-endpoint`, `unique`                                                                                                                                                                                                                                                      | A verb + URL boundary and a canonical `craftUnique` identity, such as a persisted query key.                                                                                                                |
| Server functions          | `server-function-family`, `server-function-contract`, `server-function-client`, `server-function-server`, `server-function-misnamed`, `server-function-middleware`, `server-function-middleware-misnamed`, `client-function-middleware`, `client-function-middleware-misnamed` | The client/server contract, implementation, middleware and naming checks around server functions.                                                                                                           |
| Protocol and extensions   | `handshake`, plus contributed kinds such as `data-classification` and `external-output`                                                                                                                                                                                        | Protocol facts or backend concepts. Data-flow extensions are still queried through the same graph API.                                                                                                      |

For example, a page can be represented as these facts: a `route` **loads** a
`component`; the component **contains** a `query`; a `service` **calls** the
`GET users` `http-endpoint`; a consumer service **depends-on** a browser
boundary; and a `mutation` **triggers** a query. These are independent,
typed relations that a rule can inspect directly.

The labels are deliberately semantic. A rule can ask “which service calls this
endpoint?” or “which mutation triggers this query?” without matching file text
or reconstructing the dependency tree itself.

### Edge families

The built-in edge kinds describe different types of fact; they should not all
be treated as interchangeable dependency arrows:

| Edge kinds                                  | Meaning                                                          | Typical architecture question                                                         |
| ------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `loads`, `renders`, `contains`, `provides`  | Structural ownership or composition                              | Which component does a route load? Which service is provided by a route or component? |
| `depends-on`, `calls`                       | A unit reaches another unit or invokes a boundary/method         | Can this feature depend on that feature? Who calls HTTP or a mutation?                |
| `reads`, `writes`, `subscribes`, `triggers` | Data-flow and reactive behaviour                                 | Is a computed pure? Does a mutation refresh a query?                                  |
| `checks`, `uses-property`                   | Proof and member-level usage                                     | Is a route DI proof armed? Which service member is actually selected?                 |
| Extension relations                         | Backend-specific facts, for example `exposes-data`, `flows-data` | Can a classified value reach an external output?                                      |

The direction matters: `from --kind--> to` is the fact asserted by the
analyzer. A `depends-on` edge is therefore different from a `provides` edge,
and a structural `contains` edge should not be mistaken for a runtime cycle.
This is why `assertNoDependencyCycles` follows `depends-on` rather than every
edge in the graph.

### What the graph is based on

The analyzer works from the TypeScript program selected by the analysis
`tsconfig`:

- **AST evidence** records syntax that is visible in the source: a route
  loading a component, a component rendering an element, or a service calling
  an HTTP client.
- **Type evidence** records relationships resolved through TypeScript: an
  injected/yielded service, a provider, or a route proof connected to its
  target.
- **Source proofs** keep the file, line, symbol and pattern that explain an
  edge when the analyzer has one. `graph.proofs(edge)` exposes them, so a
  failing rule can point back to the declaration that created the fact.

The result is static and deterministic: architecture tests do not boot the
application, instantiate services, make HTTP requests or observe user
behaviour. They prove that the source still has an allowed shape. Runtime
behaviour belongs in [service tests](/guide/testing/services), [component
tests](/guide/testing/components) and e2e tests.

### Choosing the granularity of a rule

Start at the smallest graph level that expresses the invariant, then widen only
when the invariant is genuinely architectural:

| Granularity      | Example assertion                                                     | Best for                                   |
| ---------------- | --------------------------------------------------------------------- | ------------------------------------------ |
| Node property    | every `unique` is static; every interactive element has a name        | Presence, identity and declaration rules   |
| Direct edge      | a `mutation` has a `triggers` edge to a query                         | Required relationships and ownership       |
| Neighbourhood    | a service calling HTTP is a `browserBoundary`                         | Local boundary policies                    |
| Path or subgraph | no exclusive path links `admin` and `checkout`; no `depends-on` cycle | Feature isolation, reachability and cycles |
| Whole graph      | every endpoint is unique; every route has its DI proof                | Global invariants and completeness         |

The public API mirrors those levels: use `graph.nodes(kind)` and
`graph.edges(kind)` for typed collections, `node.incoming()` / `node.outgoing()`
for neighbourhoods, and `graph.pathsBetween()` when the rule is about
reachability. Built-in `assert*` helpers package recurring whole-graph checks;
custom rules should state the product or team invariant before describing the
traversal.

## Setting it up

The demo app is the working reference: `apps/demo/architecture/`, run with
`npx nx architecture demo`. Commands are listed in `apps/demo/README.md`.
Copy that layout, or scaffold it with the migrator (Vitest, Node):

```shell
npx craft-migrate-architecture \
  --project tsconfig.app.json \
  --root src \
  --write
```

That writes `tsconfig.graph.json`, `tsconfig.architecture.json`,
`vitest.architecture.config.ts`, the `architecture/` suite (loader, catalog,
the `rules/` specs, and an `architecture.spec.ts` calling
`assertArchitecture`), an
Nx `architecture` target or a `package.json` script, and ignores the generated
catalog in the nearest Oxlint config. `--write` overwrites the scaffold.
`--check` fails when the suite is missing or the generated tooling files
drifted. `craft-migrate --write` runs this as its last step.

Analysing the graph is the expensive part of the suite, so the generated files
pay for it as rarely as they can. The Vitest config runs every spec file in one
process that keeps its modules (`isolate: false`, `maxWorkers: 1`), so
`loadArchitectureGraph()` loads the graph once per run. Across runs, the graph
is read back from `~/.cache/craft-ts` (under `XDG_CACHE_HOME` when set) as long
as neither the TypeScript program nor the analyser changed. A CI job that starts
from an empty home builds it once unless that directory is kept. Set
`NX_SKIP_NX_CACHE=true` to build it again.

Spec files that share a process also share module state: keep mutable state
inside the tests.

### Spec files you can remove

Earlier versions of the migrator also wrote a spec file for seven rules that
`assertArchitecture` already runs, with the same `error` severity. Those files
ignore `waivers.ts`, so a waiver that satisfied `architecture.spec.ts` still
failed there. They are no longer generated, and the migrator never deletes a
file of yours. In `architecture/rules/`, you can remove:

| File                                 | Rule name for a waiver        |
| ------------------------------------ | ----------------------------- |
| `craft-unique.spec.ts`               | `craft-unique`                |
| `http-endpoint-unique.spec.ts`       | `http-endpoint-unique`        |
| `craft-computed-pure.spec.ts`        | `craft-computed-pure`         |
| `primitive-method-usage.spec.ts`     | `primitive-methods-used-once` |
| `no-unused-primitive-method.spec.ts` | `no-unused-primitive-methods` |
| `no-dependency-cycles.spec.ts`       | `no-dependency-cycles`        |
| `mutation-react-on.spec.ts`          | `mutation-react-on`           |

Before removing them, check that `architecture.spec.ts` calls
`assertArchitecture` without switching any of these rules off. If you edited one
of the files, for example with an `allow` list for `mutation-react-on`, move
that exception to [a waiver](#waivers) first. The helpers themselves are still
exported.

### 1. Analysis tsconfig

Point analysis at **every application source file**. `tsconfig.app.json` often
lists only `main.ts`; the graph would then miss routes, services and components.

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "skipLibCheck": true
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.spec.ts", "src/**/*.test.ts"]
}
```

### 2. Suite tsconfig

A second project compiles only the architecture folder, with Node and Vitest
types:

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "types": ["node", "vitest/globals"],
    "module": "esnext",
    "moduleResolution": "bundler"
  },
  "include": ["architecture/**/*.ts"]
}
```

Reference it from the app `tsconfig.json` `references` array so the IDE
typechecks the suite.

### 3. Vitest, at the app root

Keep the config next to `project.json` — **not** inside `architecture/`. A nested
`vitest.config.ts` is picked up by the Nx Vitest plugin and breaks the app's
unit-test target.

```typescript
/// <reference types="vitest" />
import { defineConfig } from 'vite';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/demo-architecture',
  plugins: [],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'demo-architecture',
    watch: false,
    globals: true,
    environment: 'node',
    testTimeout: 180_000,
    hookTimeout: 180_000,
    include: ['architecture/**/*.spec.ts'],
    // Every spec file reads the same graph: one process that keeps its modules
    // loads it once for the whole run.
    isolate: false,
    maxWorkers: 1,
  },
}));
```

Analysis of a real app takes seconds, not milliseconds. Size the timeouts
accordingly; `beforeAll` uses `hookTimeout`.

### 4. Load the graph, rewrite the catalog

```typescript
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { env } from 'node:process';
import {
  architectureCatalogToTypeScript,
  buildArchitectureCatalog,
  createArchitectureGraph,
  loadCachedDependencyGraph,
  mergeStyleDump,
} from '@craft-ts/dev-tools';
import { loadStyleDump } from '@craft-ts/style/vite';
import { architectureCatalog } from './catalog';

const workspaceRoot = resolve(import.meta.dirname, '../../..');
const catalogPath = join(import.meta.dirname, 'catalog.ts');

let cached: ReturnType<typeof createArchitectureGraph> | undefined;

export async function loadArchitectureGraph() {
  if (cached) return cached;
  const { graph } = await loadCachedDependencyGraph(
    {
      rootDir: workspaceRoot,
      tsConfigFilePath: 'apps/your-app/tsconfig.graph.json',
    },
    { enabled: env['NX_SKIP_NX_CACHE'] !== 'true' },
  );
  writeFileSync(
    catalogPath,
    `// Generated. Do not edit.\n${architectureCatalogToTypeScript(buildArchitectureCatalog(graph))}`,
  );
  // The style half: every *.style.ts, evaluated by the same code the build
  // runs. The catalog stays built from the code graph alone.
  const styleDump = await loadStyleDump(join(workspaceRoot, 'apps/your-app/src'));
  cached = createArchitectureGraph(
    mergeStyleDump(graph, styleDump),
    architectureCatalog,
  );
  return cached;
}
```

Load it once in a `beforeAll(async () => { graph = await loadArchitectureGraph(); })`.

The imported catalog is what TypeScript autocompletes against. The rewrite
keeps it in sync with the sources: after a rename, the next typecheck of the
suite fails until the lookups are updated.

Ignore the generated catalog in Oxlint. Commit it so the first clone
typechecks.

Bootstrap with `npx craft-graph --project apps/your-app/tsconfig.graph.json --root . --out apps/your-app/architecture/catalog --format json`.
Rename the generated `catalog.architecture.ts` to `catalog.ts`. After that,
loading the graph keeps it current.

### 5. Nx target

```json
{
  "architecture": {
    "executor": "nx:run-commands",
    "options": {
      "command": "npx vitest run --config vitest.architecture.config.ts",
      "cwd": "apps/your-app"
    },
    "inputs": [
      "{projectRoot}/src/**/*.ts",
      "{projectRoot}/architecture/**/*.ts",
      "{projectRoot}/tsconfig.graph.json"
    ],
    "cache": true
  }
}
```

```shell
npx nx architecture your-app
```

## Looking up nodes

Pass the catalog into `createArchitectureGraph` and names become unions.
A missing name throws `Unknown service '…'`. Two nodes sharing a name throw
until you pass a relative file path.

```typescript
graph.route('query/:userId');
graph.service('UsersApiOnError');
graph.service('ApiService', 'users/api.service.ts'); // homonym
graph.component('ListWithPagination');
graph.providedOn('UserList');
graph.httpEndpoint('GET', 'users');
graph.unique('{"key":"user-query","storeName":"demo-app"}');
graph.services({ browserBoundary: true, scope: 'global' });
graph.usingHttp();
graph.dependingOnBrowserBoundary();
graph.craftMethods();
```

| Lookup                                             | Returns                                          |
| -------------------------------------------------- | ------------------------------------------------ |
| `route(path, file?)`                               | one route node                                   |
| `service(name, file?)`                             | one service node                                 |
| `component(name, file?)`                           | one component node                               |
| `providedOn(name)`                                 | every node that `provides` that service          |
| `httpEndpoint(method, url)`                        | one HTTP endpoint                                |
| `unique(canonicalJson)`                            | one `craftUnique` identity                       |
| `services({ browserBoundary, scope })`             | filtered services                                |
| `usingHttp()`                                      | nodes that call an HTTP client                   |
| `dependingOnBrowserBoundary()`                     | nodes that depend on a `browserBoundary` service |
| `uniques()` / `httpEndpoints()` / `craftMethods()` | all nodes of that kind                           |

Each node exposes `providers()`, `provider(name)`, `outgoing(kind?)`,
`incoming(kind?)` and `httpEndpoints()`. Edge kinds include `depends-on`,
`provides`, `calls`, `loads`, `renders`, `reads`, `writes`, `checks`,
`triggers`.

`unique(...)` takes the **canonical JSON** of the identity object: keys sorted
in depth. `{ storeName, key }` and `{ key, storeName }` index as the same
string.

For adding a TypeScript backend with its own typed nodes and relations, see
[Extensible architecture graph](/guide/testing/extensible-architecture-graph).
To propose project-specific source folders, see the
[folder layout organizer guide](/guide/testing/folder-layout).

## Built-in helpers

The declarative baseline is the aggregate set of graph-wide checks below.
Import them all, then either call each one or
`assertDeclarativeArchitecture` for the aggregate checks together.
The demo suite keeps all checks in `apps/demo/architecture/architecture.spec.ts`
so the graph is loaded once. Run it with `npx nx architecture demo`.

Each rule has a focused page with the invariant it protects, the failure it
prevents and the smallest useful test. Start with the [declarative
baseline](/guide/testing/architecture/declarative-baseline), then add the
rules that express your application's boundaries.

| Helper                                                                                             | Fails when                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`assertCraftUnique`](/guide/testing/architecture/unique-identities)                               | the same `craftUnique` identity appears twice, or the argument is not a static literal                                                                                                                                                                 |
| [`assertRuntimeEntityNamesUnique`](/guide/testing/architecture/runtime-entity-names)               | two Craft services share a name, or two primitives of one service or component do                                                                                                                                                                      |
| [`assertHttpEndpointUnique`](/guide/testing/architecture/http-endpoint-ownership)                  | the same HTTP verb+URL is called from more than one site                                                                                                                                                                                               |
| `assertVisualHappyPathArchitecture`                                                                | a routed page, mobile/desktop viewport, or Craft HTTP endpoint has no successful visual happy-path fixture                                                                                                                                             |
| [`assertCraftComputedPure`](/guide/testing/architecture/computed-purity)                           | a `craftComputed` `calls` a method or `writes` a `source$`                                                                                                                                                                                             |
| [`assertPrimitiveMethodsUsedOnce`](/guide/testing/architecture/primitive-method-usage)             | an exposed primitive insertion method is used from more than one call site                                                                                                                                                                             |
| [`assertNoUnusedPrimitiveMethods`](/guide/testing/architecture/unused-primitive-method)            | an exposed primitive insertion method has no call site anywhere in the project                                                                                                                                                                         |
| [`assertNoDependencyCycles`](/guide/testing/architecture/dependency-cycles)                        | a directed cycle exists on `depends-on` (services, components, computeds)                                                                                                                                                                              |
| [`assertMutationHasReactOn`](/guide/testing/architecture/mutation-reactions)                       | a `mutation` has no query `insertReactOnMutation` edge (`allow` skips named fire-and-forget mutations)                                                                                                                                                 |
| [`assertInputActionForms`](/guide/testing/architecture/declarative-baseline)                       | a button directly triggers an input-dependent mutation or async process instead of using the form submission boundary, including when the primitive is declared in a service                                                                           |
| [`assertDeclarativeArchitecture`](/guide/testing/architecture/declarative-baseline)                | any of the baseline checks fail                                                                                                                                                                                                                        |
| [`assertRouteDiProofs`](/guide/testing/architecture/route-di-proofs)                               | a routed component, pending UI or error screen has no armed `CanRun` mapper, a collection is missing `assertExhaustiveRouteExceptions`, or `app.config.ts` registers a global / route-load error screen without its `RouteExceptionComponentCheckedDI` |
| [`assertRouteComponentsInSeparateFiles`](/guide/testing/architecture/route-component-files)        | a route loads its page component from the routing file, or multiple routed page components share one component file                                                                                                                                    |
| `assertLazyRouteTargetsStayLazy`                                                                   | a route's dynamic import target is statically reachable from an application entry point or another lazy route target                                                                                                                                   |
| [`assertPathBoundaries`](/guide/testing/architecture/path-boundaries)                              | a `depends-on` (or opted-in `calls`) crosses a folder allowlist / denylist                                                                                                                                                                             |
| [`noExclusiveLink(a, b)`](/guide/testing/architecture/exclusive-links)                             | the only path between two branches is a leak, not a shared kernel                                                                                                                                                                                      |
| [`assertPersistedPrimitiveHasUnique`](/guide/testing/architecture/persisted-identities)            | a persisted `insertQueryCache` or `insertPersisted` is used without wrapping the identity in `craftUnique`                                                                                                                                             |
| [`assertInsertSelectUnique`](/guide/testing/architecture/insert-select-keys)                       | the same `insertSelect` key appears twice on one host primitive                                                                                                                                                                                        |
| [`assertCraftEffectNoNetwork`](/guide/testing/architecture/craft-effect-network)                   | a `craftEffect` `calls` HTTP or a `mutation`                                                                                                                                                                                                           |
| [`assertCraftEffectNoImperativeSync`](/guide/testing/architecture/craft-effect-imperative-sync)    | a `craftEffect` writes a `state` / `source$` or triggers a `query` / `mutation` / `asyncProcess`                                                                                                                                                       |
| [`assertInteractiveElementNamed`](/guide/testing/architecture/interactive-element-names)           | an interactive element lacks a literal name or duplicates a `data-craft-name`                                                                                                                                                                          |
| [`assertMetricThresholds`](/guide/testing/architecture/metric-thresholds)                          | **opt-in:** a selected node exceeds a team-defined complexity, size or coupling threshold                                                                                                                                                              |
| [`assertQueryMutationHasServerState`](/guide/testing/architecture/server-state-loader)             | a `query` or `mutation` does not reach an allowed server-state boundary                                                                                                                                                                                |
| [`assertPrimitiveLoaderRequirements`](/guide/testing/architecture/primitive-loader-requirements)   | a selected primitive does not declare an allowed dependency boundary                                                                                                                                                                                   |
| [`assertResourceParamsPreferQueryParams`](/guide/testing/architecture/resource-params-query-state) | a `query` or `asyncProcess` params graph depends on a `state` instead of URL-backed `queryParams`                                                                                                                                                      |
| [`assertQueryParamsRouteOwnership`](/guide/testing/architecture/query-params-route-ownership)      | a `queryParams` primitive is outside its route, or its service is not provided by that route                                                                                                                                                           |

### `noExclusiveLink`

Forbids edges that exist only because two branches touch each other. A shared
kernel — auth, HTTP client, browser boundaries — is allowed. Membership stops
at other `provides` sites, so a leak into a third feature is not reclassified
as shared.

```typescript
it('keeps exclusive feature branches from linking', () => {
  const [userList] = graph.providedOn('UserList');
  const [userMutation] = graph.providedOn('UserMutation');
  expect(userList).toBeDefined();
  expect(userMutation).toBeDefined();
  noExclusiveLink(userList, userMutation);
});
```

The same helper works on routes: `noExclusiveLink(graph.route('/admin'), graph.route('/checkout'))`.

### `assertPathBoundaries`

Nx `depConstraints` tag **projects** and forbid TypeScript imports. This helper
tags **folders** on the Craft graph and forbids `depends-on` (optionally
`calls`) between them — including inside one app, where module-boundary Oxlint
does not run. Same intention, different altitude: [Craft graph vs
Nx](/guide/testing/craft-graph-vs-nx).

Paths are relative to `graph.rootDir`. `*` is one segment, `**` is any depth,
`:name` captures a segment. The same capture in `source` and `onlyDependOn` /
`forbidTarget` must match, so a feature can depend on itself but not on
siblings.

`onlyDependOn` is an allowlist; `forbidTarget` is a denylist. When both are
set, the target must match the allowlist **and** miss the denylist. Nodes whose
path matches no `source` are unconstrained. Edges without a `filePath` on
either end, and structural edges (`provides`, `loads`, `renders`, `contains`),
are ignored.

```typescript
it('keeps features and UI in their folders', () => {
  assertPathBoundaries(graph.graph, {
    constraints: [
      {
        source: 'src/app/features/:feature/**',
        onlyDependOn: [
          'src/app/features/:feature/**',
          'src/app/shared/**',
          'src/app/ui/**',
        ],
      },
      {
        source: 'src/app/ui/**',
        onlyDependOn: ['src/app/ui/**', 'src/app/shared/**'],
        forbidTarget: ['src/app/data/**'],
      },
    ],
  });
});
```

Sibling features are an allowlist job (`onlyDependOn` includes
`features/:feature/**`). A denylist `features/**` would also forbid self.

### `assertCraftUnique`

Each `craftUnique(...)` identity must appear once, and the argument must be a
static literal — otherwise the graph cannot tell two call sites apart. Used
with [persistence](/guide/state/persistence) so two queries cannot silently
share a storage key.

```typescript
it('requires craftUnique identities to appear once', () => {
  assertCraftUnique(graph.graph);
});
```

A duplicate or a non-literal argument fails the test with the file:line of
each call site.

### `assertHttpEndpointUnique`

A `GET users` node is one verb + one URL. Two call sites — two services, or
the same service twice — fail the test. Distinct pairs (`GET users` and
`POST users`, or `GET orders`) are allowed.

```typescript
it('owns each HTTP endpoint once', () => {
  assertHttpEndpointUnique(graph.graph);
});
```

This is the graph-wide counterpart of `craftUnique`. Wrapping `CraftHttpClient`
in `craftUnique` is not required: the identity is the verb+URL.

### `assertVisualHappyPathArchitecture`

The visual overview contract connects routed pages, the default mobile and
desktop viewports, and deterministic API datasets. It consumes the config
created with `defineVisualAppConfig` and fails if a routed page is absent, a
configured component is unknown, or any `CraftHttpClient` /
`CraftBinaryHttpClient` endpoint lacks a successful mock in a dedicated
`*.happy-path.ts` file.

```typescript
import { assertVisualHappyPathArchitecture } from '@craft-ts/dev-tools';
import { visualTestConfig } from '../../e2e/visual-test.config';

it('covers every page and HTTP endpoint in the visual happy path', () => {
  assertVisualHappyPathArchitecture(graph.graph, visualTestConfig);
});
```

The assertion is separate from `assertDeclarativeArchitecture` because it
needs the application's visual config. Dynamic URL segments are represented by
`*`, so a template URL such as `` `/api/users/${id}` `` is indexed as
`/api/users/*` and uses the same key in its fixture.

### `assertCraftComputedPure`

A `craftComputed` may only **read**. Outgoing `calls` (a `craftMethod`,
`increment`, `mutate`, …) and `writes` (`source$.emit` / `.set`) fail.

Local slips are also caught by Oxlint
`craft-ts/no-craft-computed-side-effects`. The graph catches a computed that
calls a method declared in another binding.

```typescript
it('keeps craftComputed free of methods and source$ writes', () => {
  assertCraftComputedPure(graph.graph);
});
```

### `assertNoDependencyCycles`

Directed cycles on `depends-on` only: service A → B → A, two `craftComputed`
that yield each other, a self-`yield*`. `provides`, `contains`, `loads` and
`renders` are structure, not a cycle of use. A shared kernel (Left → Auth,
Right → Auth) is not a cycle.

```typescript
it('forbids depends-on cycles', () => {
  assertNoDependencyCycles(graph.graph);
});
```

### `assertDeclarativeArchitecture`

Runs the aggregate checks above and joins their messages. Pass `{ allow }`
through to `assertMutationHasReactOn` for fire-and-forget mutations, or — the
form `craft-architecture-check` also reads — waive each one in
`architecture/waivers.ts` with `target: 'primitive:<owner>.<name>'`.

```typescript
import { architectureWaiverList } from './waivers';

it('keeps the app declarative', () => {
  assertDeclarativeArchitecture(graph.graph, {
    allow: ['logout'],
    waivers: architectureWaiverList,
  });
});
```

The aggregate includes four **style rules**. They make `@craft-ts/style` the
only way to style a component, and they need the style dump merged into the
graph (step 4):

| rule                           | fails when                                                                                                                                                                                                  |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `style-only-design-system`     | an element's class does not reach a sheet of a `*.style.ts` (a string, a computed class, a sheet declared elsewhere), or a component imports a `.css`                                                       |
| `style-obligations-discharged` | a sheet `requires(...)` an obligation nothing `provides(...)`                                                                                                                                               |
| `no-dangling-css-vars`         | a variable is read and never declared, or declared and never read (a read from `craftGlobalStyles` counts); a host page's variable is read through its [style contract](/guide/style/tokens#host-variables) |
| `no-global-stylesheet`         | an entry file imports a `.css`, or `index.html` links a stylesheet — the only one is `virtual:craft-style.css`                                                                                              |

A component of pure composition, with no class at all, is not at fault. A class
passed through an input typed `CraftClass` is accepted.

### `no-unused-service`: a warning

A service may be provided and carry state, but if nothing ever reads one of its
members or fires one of its actions it does nothing a reader can see. The rule
reports it:

```
[craft architecture] warning no-unused-service: Service toolbarActionView
(src/content-projection-actions.ts:43) is provided but never used: nothing
reads its members or triggers its actions.
```

It is counted from the references to the service's own binding (`View`, not
`provideView`), so every way of reading counts: `yield* View()`, `View.member`
in a template, a deep shortcut. Three things are never reported: a service with
`appStart` (the app starting reads it), a service declared outside the
project's directory (a library's readers are in other applications), and a
reference from a spec file does not count as a read.

It **warns** instead of failing: it flags what is probably dead, not what is
wrong. `assertDeclarativeArchitecture` prints the warnings and still passes, and
`architectureReport(...).warnings` returns them. Three ways to settle one:

- **use or remove the service**, which is the point of the rule;
- **waive one service** with a reason, `target: 'service:toolbarActionView'`,
  see [Waivers](#waivers);
- **change the rule's severity** for the whole app:

```typescript
assertDeclarativeArchitecture(graph.graph, {
  waivers: architectureWaiverList,
  severity: { 'no-unused-service': 'off' }, // or 'error' to make it fail
});
```

`'off'` does not run the rule, and the waivers written for it are then not
read, so they are not reported as stale.

### `no-event-only-craft-method`: off by default

The Oxlint rule `craft-ts/no-event-only-craft-method` reports these wrappers in
the editor, so `assertArchitecture` no longer checks them a second time. Turn the
graph check on in a project that does not run that lint:

```typescript
assertArchitecture(graph.graph, {
  severity: { 'no-event-only-craft-method': 'error' },
  waivers: architectureWaiverList,
});
```

While it is off, a waiver written for it has no effect: you can remove it.

### `client-storage-write-ownership`: review overlapping writes

The architecture report warns when two independent operations derive a new
value from a read of the same client-storage entry and write it back. See
[Client storage write ownership](/guide/testing/architecture/client-storage-write-ownership)
for the supported backends, examples, and ways to give the entry one owner.

### `state-axis-schema-bound`: opt-in data coverage of axes

A `data-*` axis that no `schemaCases` binding feeds has variants no derived data
case covers. The rule is **off by default** and needs the
`collectSchemaAxisBindings` collector. See
[State axes fed by schema data](/guide/testing/architecture/state-axis-schema-bound)
for what makes a binding count and what the rule does not prove.

### `fn-wrapper-di`: opt-in review of wrapper dependencies

`provideFnWrapper` runs in the injection context of each Craft factory it
wraps. A service with `providedIn: 'global'`, or a service provided by the
application's `craftAppConfig`, is available from the root injector and is
skipped. Dependencies with narrower scopes (`toProvide`, `function`, or
`abstract`) need review because the wrapper may run outside the injector that
provides them.

The graph records direct service helper calls in inline wrapper callbacks and
local function declarations or values. It also reports raw `inject(...)`,
`injector.get(...)`, and `inject*` helper calls that it cannot resolve to a
Craft service. Enable the rule as a warning while reviewing an application:

```typescript
const report = architectureReport(graph, {
  severity: { 'fn-wrapper-di': 'warn' },
});
```

The report is deliberately advisory and **off by default**. It does not prove
that a scoped dependency will fail: an application may only execute the wrapper
where that service is provided. It also cannot yet follow arbitrary callbacks
passed across modules. An unresolved callback is reported for manual review.
After reviewing the findings, raise the rule to `'error'` or waive an individual
wrapper with a reason (`target: 'fn-wrapper:provideFnWrapper@file.ts:12'`).

The rule's tests cover global and app-config root providers (no finding), a
`toProvide` dependency (review finding), an unresolved injection helper, and
severity/waiver behavior. Before treating a clean report as a guarantee, also
exercise runtime cases involving nested wrappers, recursive service
resolution, lazy-route providers, and callbacks invoked after the original
factory context has ended; the static rule does not establish those execution
paths.

### `route-needs-stability-test` and `looping-async-process-needs-budget`: warnings

A page that loops fails nothing, so a test has to mount it and count. These two
rules require that test: every routed page is named by an `expectRouteToSettle`
call, and an `asyncProcess` that loops is named in its `budget.perKey`. They
warn by default; raise them with `severity`, or waive one route
(`target: 'route:app:sessions'`) or primitive
(`target: 'primitive:asyncProcess:follow'`). See
[page stability](/guide/testing/page-stability).

### `layout-stable`: a loading feedback owes a measured proof

A feedback that appears and disappears must not move the page. The behaviour
catalog (`buildBehaviorCatalog(graph, { layoutFeedback: true })`) lists one
obligation per site, `layout-stable:<component>.<sources>#<phase>`, and the
architecture suite fails a site that has no proof written by a browser test
(`expectStableLayout`, which sums the page's `layout-shift` entries and requires
none). The scanner reads each `asyncStateNode` that answers `loading`,
`reloading` or `busy`: a slot that is stable by construction (`asyncSlot.overlay`,
`reserved`, `shift(reason)`), `noFeedback(reason)`, and the paint-only
`asyncPhase` / `observePhase` owe nothing; `asyncSlot.stack` and a class the
scanner cannot read do. Excuse a site with a reasoned `behavior-unproven`
waiver, which fails once the site is proven or gone. See
[page stability](/guide/testing/page-stability#a-loading-feedback-must-not-move-the-page)
for the proof, the `layout-proofs` Nx target and the CI step.

### `folder-layout-placement` and `folder-layout-layers`: warnings

Every file has one folder its imports give it: the shell's own files in
`app/`, a feature's own files in `features/<feature>/`, and what several zones
use in the `shared/<layer>/` of their closest common zone. Imports point down
the layers `ui` → `state` → `data-access` → `util`. The first rule reports a
file outside its folder, the second an import that points up. Both warn by
default; raise them with `severity` once the app is reorganized with
`craft organize`, and waive one file with `target: 'file:<path>'`. See
[folder layout](/guide/testing/folder-layout).

### Waivers

A deliberate bypass — a third-party widget, HTML rendered from markdown — is a
**waiver**: a rule, a target, and the reason. Declare them in
`architecture/waivers.ts`, typed against the catalog, so a target that does not
exist does not compile:

```typescript
import { defineArchitectureWaivers } from '@craft-ts/dev-tools';
import { architectureCatalog } from './catalog';

export const architectureWaiverList = defineArchitectureWaivers(
  architectureCatalog,
  [
    {
      rule: 'style-only-design-system',
      target: 'MarkdownArticle',
      reason: 'The HTML rendered from markdown carries its own classes.',
    },
  ],
);
```

The target is a component name, `file:<path>`, `obligation:<id>`,
`css-var:<name>`, `service:<name>`, `primitive:<owner>.<name>` (for example
`primitive:Session.logout` for a fire-and-forget mutation under
`mutation-react-on`, see [mutation reactions](/guide/testing/architecture/mutation-reactions#waive-one-mutation-in-architecture-waivers-ts)),
or `'*'` for the whole rule — the only form a rule that
checks the whole graph (`no-dependency-cycles`, …) accepts, and the one a
project uses while it migrates. Prefer a target whenever the rule reports one:
a `'*'` waiver also excuses every finding the rule will report later. Two things keep the list honest: an **empty
reason** is refused, and a waiver that no longer waives anything is **stale**
and fails the check. Review Attest lists every waiver for a decision.

The waivers are read by `assertArchitecture`, `assertDeclarativeArchitecture`
and `architectureReport`. A single-rule helper such as `assertCraftUnique(graph)`
takes only the graph and **ignores `waivers.ts`**. To check one rule with its
waivers, filter the report:

```typescript
import { architectureReport } from '@craft-ts/dev-tools';

const { violations } = architectureReport(graph.graph, {
  waivers: architectureWaiverList,
});

expect(
  violations.filter(({ rule }) => rule === 'craft-unique'),
).toEqual([]);
```

Stale or invalid waivers are reported under the rule `architecture-waivers`.

`craft-architecture-check` reads the same file (statically, without running the
app) and takes the dump the build wrote with `--style-dump <path>`. When a
TypeScript project resolves workspace libraries, restrict collection to the
application-owned source with the repeatable `--include <path>` option:

```bash
npx craft-architecture-check \
  --project apps/example/tsconfig.graph.json \
  --include apps/example/src \
  --style-dump tmp/example-style-graph.json
```

`--include` accepts files or directory trees relative to `--root` (the current
working directory by default). Each specified path must match at least one
non-declaration source file in the TypeScript project. It scopes graph collection,
not which rules run. Omit it to scan the full project. Keep a library's own
architecture checks in that library rather than waiving its findings in an app.

The CLI runs the built-in graph assertions; it does not execute the project's
Vitest architecture suite. When wiring a quality gate, run the suite as well
if it adds project-specific assertions.

### `assertRouteDiProofs`

The routing DI contract is type-level by design. `CanRun`, `RouteCheckedDI` and
`RouteExceptionComponentCheckedDI` are unused aliases unless they stay in the
file: comment one out and TypeScript still compiles. That is the one fragile
step in an otherwise compile-time guarantee.

This helper makes that step a test failure. It walks the static graph and
requires every routed component — including lazy `loadChildren` collections,
which a parent proof never covers — every pending or error screen, and every
`craftAppConfig` error surface to be hooked to an armed mapper. A mapper
without `CanRun` is dead: the graph indexes it, then this rule fails.
TypeScript still judges whether a dependency is provided; the architecture
suite judges whether that judgement was invoked.

```typescript
it('requires a DI proof on every routed component and app-config error screen', () => {
  assertRouteDiProofs(graph.graph);
});
```

A missing proof, an unarmed mapper, a pending/error screen without its own
`RouteCheckedDI`, a collection without `assertExhaustiveRouteExceptions`, or an
`app.config.ts` that registers `provideCraftGlobalErrorComponent` /
`provideCraftRouteLoadErrorComponent` (or `withErrorComponent` /
`withRouteLoadError`) without an armed `RouteExceptionComponentCheckedDI` fails
with the file:line of the hole.

### `assertRouteComponentsInSeparateFiles`

Route definitions describe navigation and loading; page components live in
their own files. This assertion compares the route file with every component
target discovered through `component`, `loadComponent` or a lazy `import()`,
then rejects multiple routed page components that share one component file.

```typescript
it('keeps route definitions separate from page components', () => {
  assertRouteComponentsInSeparateFiles(graph.graph);
});
```

The rule checks the page file boundary only. It does not restrict components
rendered inside a page, and it does not require one route collection per file.

### `assertLazyRouteTargetsStayLazy`

The route analyzer already sees literal dynamic imports in route definitions.
This assertion follows ordinary static imports, side-effect imports,
re-exports and literal `require()` calls from the application's entry points,
then checks that none of those paths reaches a module loaded dynamically by a
route. It also checks imports starting at each lazy route target, so one lazy
feature cannot silently pull a different lazy feature into its own static
dependency tree.

The check works at **module/file granularity**. If an eager file imports one
export from a page file, that page file is now statically reachable even when
the import names only a service declared beside the page component.

Before — `UserPage` is a lazy route target, but `App` imports `UserService`
from the same file:

```ts
// user-page.ts
import { craftComponent, div } from '@craft-ts/component';
import { craftService, state } from '@craft-ts/core';

export const { UserService } = craftService(
  { name: 'UserService', providedIn: 'global' },
  function* () {
    yield* state('userId', '');
  },
);

export const UserPage = craftComponent(
  'UserPage',
  function* () {
    const { userId } = yield* UserService();
    return div(userId);
  },
);
```

```ts
// app.ts — statically loaded by the application
import { UserService } from './user-page';
```

```ts
// app.routes.ts
craftRoute(
  'users',
  loadCraftComponent(({ withRetry }) =>
    withRetry(import('./user-page')).then((module) => module.UserPage),
  ),
);
```

The assertion reports the eager path to `user-page.ts`, such as
`src/main.ts -> src/app.ts -> src/user-page.ts`. The same applies if a barrel
statically re-exports `UserPage` from the eager path.

After — move the shared service into its own module and import it from both
places:

```ts
// user.service.ts
import { craftService, state } from '@craft-ts/core';

export const { UserService } = craftService(
  { name: 'UserService', providedIn: 'global' },
  function* () {
    yield* state('userId', '');
  },
);
```

```ts
// user-page.ts
import { craftComponent, div } from '@craft-ts/component';
import { UserService } from './user.service';

export const UserPage = craftComponent(
  'UserPage',
  function* () {
    const { userId } = yield* UserService();
    return div(userId);
  },
);
```

```ts
// app.ts
import { UserService } from './user.service';
```

Now `App` can make `user.service.ts` eager while `user-page.ts` stays behind
the route's dynamic import. A type-only import of the page from `App` is also
safe because it does not create a runtime module edge.

```typescript
it('keeps lazy route modules outside the eager application import graph', () => {
  assertLazyRouteTargetsStayLazy(graph.graph, {
    entryPoints: ['src/main.ts'],
  });
});
```

List every actual application entry point, including a separate server
bootstrap when it is part of the same architecture project. The check resolves
TypeScript path aliases and reports the full source path, for example
`src/main.ts -> src/app/app.config.ts -> src/app.routes.ts -> src/admin.routes.ts`.
Type-only imports are ignored because they do not create runtime imports.
Static imports within a lazy target's own feature are allowed unless they
reach another route's dynamic-import target. There is no autofix: replace the
eager value import/re-export with the existing route `import()` boundary, or
move genuinely shared code into a module that does not re-export the lazy
feature.

This proves a property of the TypeScript source import graph. It does not
inspect final bundler chunks, whose contents can also be affected by bundler
configuration, manual chunking or build plugins.

### `assertMutationHasReactOn`

A mutation that no query or state reacts to is the graph-wide form of
[the button that knows which lists to refresh](/guide/state/react-on-mutation).
The analyzer records `insertReactOnMutation` (on a query, including when nested
in `insertQueryPipe`) and `insertStateReactOnMutation` (on a state) as a
`triggers` edge from the mutation to the primitive hosting the insertion. This
helper fails on every `mutation` primitive that has no such edge.

The boundary is local versus remote: a state reacting to a mutation is
legitimate when it **owns purely local data**; **duplicating a remote value in a
local state** stays forbidden (see
[mutation reactions](/guide/testing/architecture/mutation-reactions#local-data-versus-remote-data)).

Fire-and-forget writes (logout, a form submit with no cache, a demo that
refreshes by incrementing local state) pass an `allow` list of mutation names:

```typescript
it('requires a query to react to each mutation', () => {
  assertMutationHasReactOn(graph.graph, { allow: ['logout'] });
});
```

### `assertPersistedPrimitiveHasUnique`

`assertCraftUnique` says an identity appears once. This helper says a persisted
primitive _has_ an identity: the persisted form
`insertQueryCache(identity, options)` or `insertPersisted(identity, options)`
must take `craftUnique(...)`. A raw
`{ key, storeName }` indexes the primitive as persisted and fails here. The
memory form, `insertQueryCache({ staleTime, gcTime })`, has no identity and
persists nothing, so it is not checked.

```typescript
it('requires craftUnique on every persisted primitive', () => {
  assertPersistedPrimitiveHasUnique(graph.graph);
});
```

See [Persistence](/guide/state/persistence).

### `assertInsertSelectUnique`

`insertSelect('cell')` names a slice on its host `state` / `query`. Two
siblings with the same key on the same host stomp each other. The same key on
two different hosts is allowed — each list can have a `cell`.

```typescript
it('keeps insertSelect keys unique on each host', () => {
  assertInsertSelectUnique(graph.graph);
});
```

See [Selecting](/guide/state/select).

### `assertCraftEffectNoNetwork`

A `craftEffect` that `calls` `CraftHttpClient` or a `mutation` is a `query` or
`mutation` in disguise. Reads of local `state` stay valid.

```typescript
it('keeps craftEffect off HTTP and mutations', () => {
  assertCraftEffectNoNetwork(graph.graph);
});
```

### `assertCraftEffectNoImperativeSync`

A `craftEffect` that writes another `state` or `source$`, or that calls
`query.call` / `mutation.mutate` / `asyncProcess.method`, is glue that should
be a sourced `state` or reactive `params` instead. Logging, focus, and other
I/O that does not push into a Craft primitive stay valid. Oxlint
`craft-ts/no-imperative-craft-resource-trigger` catches the resource-trigger
half in the editor; this helper is the graph-wide counterpart, including
state writes.

```typescript
it('keeps craftEffect from pushing into other primitives', () => {
  assertCraftEffectNoImperativeSync(graph.graph);
});
```

### `assertInteractiveElementNamed`

`button('increment', {}, '+')` stamps `data-craft-name="increment"`. Type-level
proofs and DOM tests already key off that name. This helper makes the first
string **mandatory** on clickable and fillable elements, and **unique in the
app**: two `button('save')` in two components fail, and so does
`button({ click() {} }, 'Save')`. Oxlint `craft-ts/require-interactive-local-name`
is the editor counterpart for the missing / non-static cases.

```typescript
it('requires a unique literal data-craft-name on every interactive element', () => {
  assertInteractiveElementNamed(graph.graph);
});
```

## Metric thresholds

Every node of the graph carries `metrics`: cyclomatic complexity (its own and
with everything it contains), line count, fan-in and fan-out. No threshold
applies by default; put the ones your team agrees on in the suite. See the
[focused rule guide](/guide/testing/architecture/metric-thresholds) for
before-and-after examples:

```typescript
import { assertMetricThresholds } from '@craft-ts/dev-tools/architecture-graph';

it('keeps services and primitives small', () => {
  assertMetricThresholds(graph.graph, {
    kinds: ['service', 'primitive'],
    max: { cyclomaticOwn: 15, fanOut: 12 },
    allow: ['src/legacy/**', 'ReportingService'],
  });
});
```

`allow` takes node ids, labels, or path globs. A metric the graph could not
compute — a node without a source range — is skipped, never treated as `0`;
`graph.diagnostics` lists the unmeasured kinds. The assertion refuses a graph
that carries no metrics at all, such as a JSON file written by an older
version. `metricThresholdViolations` returns the same findings as data.

See [Graph insights](/guide/testing/graph-insights) for how the metrics are
computed, the hotspot ranking and the report.

## Documentation rules

The graph reads the JSDoc of each declaration and, with the opt-in Markdown
collector, the pages that cite a node. `assertNodesDocumented` turns that into
a rule:

```typescript
import { assertNodesDocumented } from '@craft-ts/dev-tools/architecture-graph';
import {
  analyzeDependencyGraph,
  createMarkdownDocsCollector,
} from '@craft-ts/dev-tools/dependency-graph';

const documented = analyzeDependencyGraph({
  rootDir: workspaceRoot,
  tsConfigFilePath: 'apps/shop/tsconfig.graph.json',
  collectors: [createMarkdownDocsCollector({ include: ['docs/**/*.md'] })],
});

it('documents every service', () => {
  assertNodesDocumented(documented, {
    kinds: ['service'],
    requireDocPage: true,
    allow: ['src/legacy/**'],
  });
});
```

A node fails without a JSDoc summary, and with `requireDocPage` when no page
cites it in inline code. A node without a source range is skipped: its
documentation is unknown, not missing. `requireDocPage` refuses a graph built
without the collector. `undocumentedNodeViolations` returns the findings as
data.

## Writing your own rules

Start from a node you care about and assert what should be true of its
neighbourhood. The demo suite does this for routes and HTTP; the same pattern
covers any invariant you can see on the graph.

### Looking up a route by path

```typescript
it('indexes demo routes', () => {
  expect(graph.route('query/:userId').kind).toBe('route');
});
```

### An HTTP endpoint has a single owner

```typescript
it('indexes the users HTTP endpoint', () => {
  expect(graph.httpEndpoint('GET', 'users').label).toBe('GET users');
  expect(graph.usingHttp().map((node) => node.label)).toEqual(
    expect.arrayContaining(['UsersApiOnError']),
  );
});
```

### HTTP only from a browser boundary

[Browser boundaries](/guide/testing/browser-boundaries) are the line to the
network. A rule can require that `CraftHttpClient` is only yielded from a
service marked `browserBoundary: true`:

```typescript
it('only browser-boundary services call HTTP', () => {
  const boundaryIds = new Set(
    graph.services({ browserBoundary: true }).map((node) => node.id),
  );
  const leaked = graph
    .usingHttp()
    .filter((node) => node.kind === 'service' && !boundaryIds.has(node.id));
  expect(leaked.map((node) => node.label)).toEqual([]);
});
```

### A persisted identity exists

```typescript
it('looks up a persisted unique identity', () => {
  expect(graph.unique('{"key":"user-query","storeName":"demo-app"}').kind).toBe(
    'unique',
  );
});
```

If the lookup throws, the identity left the graph — the key changed, or
`craftUnique` was removed.

Anything you can express with `outgoing` / `incoming` is a rule: “this
`craftMethod` is either called or writes a `source$`, never both”, “this
component does not `depends-on` that service”, “only `providedIn: 'global'` services
appear under `usingTemporal()`”. Keep the assertion next to a comment that
states the product invariant, not the graph traversal.

## Inspecting the graph

`npx craft-graph` (also `npx craft graph`) writes the same analysis to disk
without running tests:

```shell
npx craft-graph \
  --project apps/your-app/tsconfig.graph.json \
  --root . \
  --out craft-dependency-graph \
  --format all
```

| `--format` | Writes                                        |
| ---------- | --------------------------------------------- |
| `json`     | the raw graph + a `.architecture.ts` catalog  |
| `mermaid`  | a `.mmd` diagram                              |
| `html`     | a standalone explorer (no server, no runtime) |
| `both`     | JSON + catalog + Mermaid                      |
| `all`      | JSON + catalog + Mermaid + HTML + report      |
| `report`   | `.report.md` and `.report.json`               |

`--include <text>` restricts analysis to matching source paths.
`--feature-glob`, `--churn-since` and `--coverage` shape the
[report](/guide/testing/graph-insights#report). Use the HTML
explorer to see a route expand into components and services before you write
the assertion.

## Pitfalls

**The analysis tsconfig must include the app, not just `main.ts`.** An empty
graph with a passing `usingHttp()` is the usual symptom.

**Do not nest `vitest.config.ts` under `architecture/`.** Put
`vitest.architecture.config.ts` at the app root.

**The catalog lags by one run.** Lookups are typed against the committed file.
After adding a route or service, run the suite once so the rewrite lands, then
the new name typechecks.

**Homonyms need a file path.** `graph.service('ApiService')` throws
`Ambiguous service 'ApiService'` when two files export that name. Pass
`'users/api.service.ts'`.

**`craftUnique` must be a literal.** A computed `{ storeName, key }` indexes as
`static: false` and `assertCraftUnique` fails — the graph cannot prove
uniqueness.

**A commented `CanRun` still type-checks.** Unused aliases are not errors.
`assertRouteDiProofs` is the CI counterpart — that is the whole point of the
helper.

**These tests are not e2e.** They never boot the app. Pair them with
[service](/guide/testing/services) and [component](/guide/testing/components)
tests for behaviour, and with Oxlint for local architecture.

## See Also

- [Craft graph vs Nx](/guide/testing/craft-graph-vs-nx) — what each graph can
  and cannot see
- [Testing services](/guide/testing/services) — the runtime graph of one service
- [Browser boundaries](/guide/testing/browser-boundaries) — the nodes
  `browserBoundary: true` refers to
- [Persistence](/guide/state/persistence) — why `craftUnique` identities must be
  unique
- [Oxlint rules](/guide/routing/oxlint-rules) — local architecture, autofixed
- [Routing setup](/guide/routing/setup) — the proofs this helper keeps armed
- [Learn: test what you wrote](/learn/10-testing)
