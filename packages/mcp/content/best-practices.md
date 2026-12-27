# CraftTS best practices for coding agents

This guide is the contract for generating `@craft-ts/core` code in an
application that already imported the library. Prefer Craft's functional and
generator-based model throughout.

Public docs: https://craft-ts.github.io/craft
LLM index: https://craft-ts.github.io/craft/llms.txt
Full dump: https://craft-ts.github.io/craft/llms-full.txt

For a new framework-independent app, start by asking the user only:

> What kind of application are you building, and what are its main features?
> Keep the answer high-level for now; we will refine the details afterwards.

From the application type and the main features, infer whether a backend is
needed. If it is, propose Promise server functions explicitly and ask for
confirmation:

> I suggest CraftTS for the frontend and Promise server functions for the
> backend. Is that stack OK?

When the user confirms the proposal, use Promise server functions. If the user
rejects it or names another backend, honour the requested choice, or leave the
backend out when no alternative is specified.

Once the stack is confirmed, create an empty, domain-ready starter with the
quality surfaces enabled from the beginning:

```bash
npx --yes --package @craft-ts/dev-tools craft create <directory> \
  --yes --no-demos --domain app \
  --backend-runtime=promise \
  --i18n=strict --design-system=basic --typed-css \
  --references=craft-ts --agents=codex
```

Use `--backend-runtime=none` when the user declines a backend. Keep
`--no-demos`, `--i18n=strict`, `--design-system=basic` and `--typed-css` by
default for agent-created projects. The starter contains the CraftTS
architecture and tooling contract, but no prefilled product pages or demo
content. CraftTS source references are always enabled; there is no final reference
confirmation question.

When MCP tools are available, call `get_best_practices` once, then `search_documentation` / `get_skill` instead of inventing APIs.

## Mental model

- Declare with a name, `yield*` what you do not own, derive the rest.
- One API shape for every kind of state: `state`, `query`, `mutation`, `queryParams`, `asyncProcess`.
- Insertions compose behaviour (`insertForm`, `insertReactOnMutation`, `insertEntities`, persistence). An insertion is a `function* (context) { … }` that yields what it exposes (`yield* craftMethod('name', …)`, `yield* craftComputed('name', …)`, `yield* craftExpose('name', value)`); it never returns an object, and `yield* on$(…)` listeners are never exposed. A primitive takes **one** insertion. Compose two or more with `function* (context) { yield* craftPipe(context, a, b); }`, also for nested compositions. The typed pipes (`insertStatePipe`, …) still work, but on a `query` with an `identifier` they can reject valid code.
- Services are factories (`craftService`), not classes.
- Components are selectorless functions (`craftComponent`) with typed hyperscript, not `@Component` + HTML templates.

## Which primitive

| Need                                      | Primitive      |
| ----------------------------------------- | -------------- |
| Local UI state you own                    | `state`        |
| Server read, refetch from reactive params | `query`        |
| Server write, triggered explicitly        | `mutation`     |
| Shareable URL query-string state          | `queryParams`  |
| One-off async job with lifecycle          | `asyncProcess` |

Decision page: `/guide/concepts/choose-primitive`.

## Rules you must not break

1. **`yield*` every Craft reader.** Primitive roots, insertions, `query.value()`, `query.status()`, service helpers. Do not call a reader as a function to unwrap it. In tests and other synchronous boundaries use `craftUse(reader())`.
2. **Keep reactive state inside Craft primitives.** Use `state`, `craftComputed`,
   `craftEffect`, and the other documented helpers rather than ad hoc runtime
   state.
3. **Do not use `async` / `await` / `for await`.** Generators, `craftSleep`, and `CraftHttpClient` replace them.
4. **HTTP:** `query` for reads, `mutation` for writes, both backed by `CraftHttpClient`. An API that wants a base URL or common headers (token, locale) gets a named client, `craftHttpClient({ name, baseUrl }, function* () { … })`; keep one without the token for sign-in. No raw `fetch` / `HttpClient`.
5. **Forms** derive from `state` + `insertForm`. Validators are `cRequired`, `cEmail`, `cMinLength`, … Submit through `insertFormSubmit` + a `mutation`. Failures are `craftException` values. Search terms `form`, `formulaire`, `validation`, `submit`, `field`, and `FormData` map to these APIs; native `FormData` is an interoperability boundary, not the form state model.
6. **Services:** `craftService({ name, providedIn }, function* () { ... })`. Consume
   the generated `X()` helper, typically `yield* X(...)`.
7. **Routes:** `craftRoutes(name, [...])`, load Craft components with `loadCraftComponent`, and derive per-route contracts with `ComponentDepsOf`. Every routed component has a `RouteCheckedDI` / `CanRun` check. Checks do not cross a `loadChildren` boundary.
8. **Templates:** `ifNode` / `matchNode` / `forNode` / `deferNode`, not `@if` / `@for`. Interactive helpers take a unique literal local name: `button('save', { type: 'button', ... }, 'Save')`. The name is `data-craft-name` and must be unique in the app (`assertInteractiveElementNamed`).
9. **Keep DI checks derived.** Use `ComponentDepsOf` instead of maintaining a separate component dependency alias. Keep `_Check*` / `_CanRun*` blocks in sync with route collections.
10. **Keep component factories declarative.** Do not declare `craftComputed(...)` in `craftComponent(...)`; put reactive derivations in a `craftService(...)` view model and let the component render its exposed readers.
11. **Call a component output with `yield* emitOutput(inputs.pick, value)`.** A direct call drops a handler written as a generator.
12. **Pass a reader to a child component, not a value read in the factory.** The factory runs once, so that value never changes.
13. **Declare a component with type parameters with `craftGenericComponent(name, template, callProps)`.** `craftComponent` turns them into `unknown`.
14. **Persist a `state`, `mutation` or `asyncProcess` with `insertPersisted`, a `query` with `insertQueryCache`.**

Install `@craft-ts/dev-tools` and enable the `craft-ts/*` Oxlint rules. They are the compiler's partner: a missing route check or a raw `inject()` should fail CI, not production. The generated README documents `npm run lint`, `typecheck`, `test`, `architecture`, and `e2e`.

The `architecture/` suite is the graph contract: unique HTTP, unique identities, armed route DI proofs, folder lanes. Scaffold it at app start (`craft-ts-architecture-tests`, `craft-migrate-architecture`). During a feature, run it. Do not add an architecture rule for the feature. Add a new `it()` only to freeze a spotted smell so it cannot recur.

## Default compositions

- Mutation that changes a visible list: `insertReactOnMutation` on the `query`. Prefer `optimisticPatch` for shallow fields, `optimisticUpdate` for arrays. Enable `reload: { onMutationException: true }` unless the spec forbids refetch.
- Pagination / no-flicker page changes: `queryParams` + `query` + `insertPaginationPlaceholderData`.
- Collections (add/remove/update/upsert): `insertEntities` and `removeOne` / `removeMany` / `updateOne` / `upsertMany`.
- Remembered filters, drafts or action results (`state`, `mutation`, `asyncProcess`): `insertPersisted(craftUnique({ storeName, key }), { keepStoredFor })`. Remembered query results: `insertQueryCache(craftUnique({ storeName, key }), { keepStoredFor })`. In-memory freshness of a query only: `insertQueryCache({ staleTime, gcTime })`. One `staleTime`, one meaning.
- Nested sub-state: `insertSelect`. Nested forms: `selectFormTree` + `formAttributes` inside `insertForm`, `insertSubFormField` for a `FieldLens`.

## Agent workflow

1. If this is app setup or `craft-migrate`, and `architecture/` is missing, load `craft-ts-architecture-tests` and scaffold the baseline. Mid-feature, offer the scaffold; do not impose it.
2. Map the request to primitives (`translate-spec-to-craft-ts` skill). Name the baseline helper that already covers the mapping; do not invent a rule per feature.
3. Search docs for the exact export (`search_documentation`, then `get_documentation_page`).
4. For routes, follow `craft-ts-routes`. When replacing legacy code, use
   `migrate-to-craft-ts` then `craft-migrate`. Load
   `craft-ts-architecture-tests` when a graph smell must not recur.
5. For new or changed reactive code, follow the **Declarative review** in the
   `craft-ts` skill. Run advisory `declarative` checks alongside normal lint,
   including in a new project.
6. Run the app's lint, typecheck, existing architecture tests, and tests. Do not claim success from filtered output.

Confirm symbol names against the installed `@craft-ts/core` (and `@craft-ts/component`) in `node_modules`. If they disagree with this guide, the installed package wins.

In local development, drive the tab already open on the dev server with the function-registry MCP tool `page` (see `/guide/ai/dev-page`). `@craft-ts/mcp` does not expose `page`; it is docs and skills for writing Craft.
