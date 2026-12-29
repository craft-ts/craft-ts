---
name: craft-ts
description: Write and review framework-independent @craft-ts/core applications, including CSR and SSR. Use when creating or evolving a CraftTS project, adding state, query, mutation, queryParams, asyncProcess, craftService, craftComponent, craftRoutes, forms, SSR rendering or hydration, API boundaries, or coding-agent setup, and when TypeScript reports TS2589, TS2321 or TS7056 on Craft components or routes.
---

# CraftTS

You are working in a framework-independent application that depends on
`@craft-ts/core`. The default renderer is `@craft-ts/component`; Angular is not
required and must not be introduced just to solve a Craft problem.

## First steps

1. Call the CraftTS MCP tool `get_best_practices` when it is available.
2. Search docs with `search_documentation` before inventing an API.
3. Load a workflow skill with `get_skill` when the task matches:
   - `craft-ts-architecture-tests` — scaffold or run `architecture/`, or freeze a graph smell. Not before every feature.
   - `translate-spec-to-craft-ts` — map a spec onto primitives
   - `craft-ts-routes` — type-safe routes, checked at the start call
   - `craft-ts-service-migration` — Angular services → `craftService`
   - `migrate-to-craft-ts` — run `craft-migrate`, then finish diagnostics
   - `craft-ts-style` — the typed design system: sheets, axes, static text
     contrast, the visual matrix, context obligations
   - `craft-ts-i18n` — typed catalogues, locale parity, semantic tokens

For a project created by `craft create`, keep the generated development
surface enabled. Run `npm run logs:server` for the local JSONL ingestion
server and `npm run registry:mcp` for the browser page MCP bridge; the
generated `.mcp.json` also registers the Craft guidance and log-reader MCP
servers. Use Craft `Console.*` for entries that must be searchable through
`npm run logs:mcp`; raw `console.*` calls stay in the browser or server
process console. These facilities are development-only and must not be added
to a production provider graph.

If MCP is not configured, read https://craft-ts.github.io/craft/llms.txt and the `AGENTS.md` snippet in this package (`content/agents.md`).

## Hard rules

- `yield*` every Craft reader. Use `craftUse` only at synchronous boundaries.
- `state` / `query` / `mutation` / `queryParams` / `asyncProcess` — not `signal()`.
- Read replayable randomness and clocks where the action needs them, with
  `yield* CraftRandomRuntime.uuid()`, `yield* CraftRandomRuntime.next()`,
  `yield* CraftTemporalRuntime.dateNow()` or `yield* CraftTemporalRuntime.now()`.
  For a synchronous helper that needs several draws, resolve the instance once
  inside the generator action (`const random = yield* CraftRandomRuntime()`)
  and pass it to the helper. At a synchronous entry point, resolve it with
  `craftUse` once instead. Do not draw values on paths that do not use them.
- An insertion is a `function* (context) { … }` that yields what it exposes (`yield* craftMethod('name', …)`, `yield* craftComputed('name', …)`); it never returns an object.
- One insertion per primitive. Compose two or more with `craftPipe`:
  `function* (context) { yield* craftPipe(context, a, b); }`. Pass a single one directly. The typed pipes
  (`insertStatePipe`, `insertQueryPipe`, …) still work, but on a `query` with an
  `identifier` they can reject valid code.
- `craftService` + generated `X()` helpers. No new `inject()` / `@Injectable`.
- `craftRoutes` + `loadCraftComponent(...)` ; the start call checks them, write no DI proof. Split on `TS2589`.
- Component outputs: `yield* emitOutput(inputs.pick, value)`, never a direct call.
  Pass readers to a child component, not values read in the factory. A component
  with type parameters uses `craftGenericComponent(name, template, callProps)`.
- Persistence: `insertPersisted` on `state`, `mutation` and `asyncProcess`;
  `insertQueryCache` on `query` only.
- Lazy components: `deferNode(({ withRetry }) => withRetry(import('./x'))).pick('X', options)`.
  Never select the export inside the loader with `.then((m) => m.X)`: in a
  template the component loses its DI contract (`craft-ts/prefer-defer-node-pick`
  fixes it).
- Type-depth errors (see [Type-depth errors](#type-depth-errors)): never
  silence them with `any`, `@ts-ignore` or a `CraftComponent<…>` annotation.
- Use `startCraft` and `provideCraftRouter` for a browser app that may receive
  SSR HTML. It hydrates a host marked by Craft SSR and mounts a fresh client
  tree otherwise. Use `bootstrapCraft` when a fresh client mount is explicitly
  required, and `hydrateCraft` when hydration must be forced or customized.
- Use `renderCraft` for one isolated SSR request. Create a new render per
  request; never reuse its injector, platform, primitive registry, or history.
- Keep SSR data behavior explicit with `pendingNode({ ssr: 'block' | 'fallback' | 'client' })`
  or a route-level `ssr` policy. Do not let a suspended source reach SSR
  without a policy.
- Visual rules live in a `*.style.ts` sheet. Static variation becomes a class
  the emitter wrote; dynamic variation goes through a typed custom property.
  Never assemble a class string at render time — the template sets one constant
  class and a `data-*` attribute. `@craft-ts/style` is a **build step**: without
  `craftStyle()` from `@craft-ts/style/vite` in the Vite config, the sheets
  typecheck and emit nothing. Load `craft-ts-style` before touching one. When
  the project exposes `npm run style:check`, run it after changing colours,
  typography, template classes, themes, hover or another visual axis.
- Translations live in a `@craft-ts/i18n` catalogue: `defineCatalog` + `msg` for
  the reference locale, `defineLocaleLike` for every other one, so a missing key
  is a compile error. A token may validate or parse its parameter with a
  Standard Schema, and resolve its formatter from a Craft service; a project
  generated with i18n also forbids visible literals in templates. No Effect
  import. Load
  `craft-ts-i18n` before adding a key, a locale or a token.
- Keep the current view recoverable from the URL: use route `queryParams` or a
  path parameter for the selected item, filters and pagination. Keep drafts and
  transient suggestions local. Read the URL-owned value directly in both the
  view and its loader.
- A live input that writes its final value need not be a form. For a draft
  committed on submit, use `state` + `insertForm` and `CraftFieldDirective`.
  Keep one native `submit` handler; a local commit uses a `craftMethod`, not a
  synthetic mutation. Declare fields context first:
  `insertForm(function* (form) { yield* selectFormTree(form, 'name', function* (name) { yield* formAttributes(name, { validators: [cRequired()] }); }); }, insertFormSubmit(save))`.
  Use `formAttributes` for validators/visibility, `insertFormSchema` for
  whole-form validation and `insertFormSubmit` for a mutation. Bind the selected
  field with `CraftFieldDirective`; expose `field.exceptions` through
  `fieldErrorNode`. Read the members of `form` and
  `form.name` with `yield*` (`yield* form.valid()`), and give a binding the
  member itself, uncalled (`disabled: form.submitting`). A field returned by
  `selectName()` and `forms()` are raw reads. Do not reach for native `FormData` as the
  primary form model.
- Use the same stable ID for `forNode` tracking and form writes. Use
  `insertForm({ identifier })` for a flat array and
  `yield* selectFormTree(lines, 'line', { identifier: ({ item }) => item.sku })`
  for a nested array; bind each
  selected leaf with `CraftFieldDirective`. For a known non-array branch, use
  `insertSubFormField` with a `FieldLens`. Removing an earlier row must not
  change which entity an existing form handle edits. The lint rule
  `no-positional-form-binding-in-keyed-row` catches direct positional bindings,
  without an autofix; test custom helpers separately.
- For a local style variant with `when(...)`, bind its `data-*` attribute to
  the element carrying the styled class, not its parent. The style architecture
  check joins emitted local variants to their template bindings.
- Run existing architecture tests. Do not add an architecture rule for the feature.
- Keep `npm run typecheck` in the project CI; for generated projects this is
  already wired into `.github/workflows/ci.yml` alongside the architecture
  and build checks.
- Confirm symbols against the installed `node_modules/@craft-ts/core`.

## Declarative review

Use this pass when writing or reviewing reactive CraftTS code, including in a
new project. Check the changed application source; on a migration, cover the
whole migrated scope. A clean normal lint run is not a substitute.

- Run the app's normal Oxlint config (`recommended`) for invariants.
  Run `craftRules.configs.declarative` alongside it as a separate review when it
  is not already enabled. Use the actual app config as the base of a temporary
  overlay config, run Oxlint without `--fix`, then remove the overlay. See
  [the Oxlint guide](https://craft-ts.github.io/craft/guide/routing/oxlint-rules.html#let-the-framework-do-the-step-declarative-preset)
  for the overlay example. If the installed version lacks the preset, review
  these patterns manually and say so.
- Fix each advisory finding whose replacement preserves behavior, or record
  why the existing form is needed. Warnings are suggestions, not invariants to
  promote to errors. Do not waive rules to clear the report.
- Prefer existing resource flags/defaults and the original reader over mirrored
  state or a computed relay. Keep a named façade if its public contract,
  reactive identity, tracking or cache is intentional.
- Keep state mutators private to their insertion. Make affected primitives own
  reactions (`on$`, `insertStateReactOnMutation`, `insertReactOnMutation`)
  instead of chaining writes. Check cancellation, pending state and route
  behavior before moving timers or navigation.
- For a nullish fallback, write `(yield* resource.value()) ?? fallback`;
  `yield* resource.value() ?? fallback` falls back on the invocation, not the
  result. When a derived view needs actual data, prefer `settled(resource)`
  with an `asyncStateNode` answering its states (`pendingNode` only hides the subtree) and use `catchNode` where it owns failures. Keep `value()`
  for views that explicitly handle loading or intentionally show partial data.
- For a remote form, use the same native `submit` for Enter and click. Keep
  the draft until success; let the draft's insertion react with
  `insertStateReactOnMutation`. Verify that a refusal leaves the draft intact
  and can be retried. Do not remove the native form to get past lint.
- In `insertReactOnMutation`, use `mutationValue` in `update`, `patch` or
  `onMutationResolved` for the published result; don't reconstruct it from
  `mutationResource.value()`. Use `mutationParams` for the request (also available
  optimistically), and `mutationError` in `onMutationException`.
- Use `on$(resource.events$, …)` for an IO attempt's outcome and reactive
  readers for current state. Two identical failures are still two attempts.
  For a page-owned failure, preserve its typed code through the view and handle
  it with `matchNode.exhaustive`; keep route handlers for guards and resolvers
  that can fail before the page exists.
- If several template bindings need the fields of a derived collection, expose
  a deep read-only rendering view from the model. Don't store a second copy of
  the collection or repeat `deepYieldable(item)` in the template.
- Simplify a pipe that adds no composition, or colocate yielded members, only
  when insertion scope, ordering and cleanup are unchanged. Resolve a single-use
  target in `fromEventToSource$` at the listener when DI, teardown and SSR remain
  the same; keep a named binding when it explains shared ownership or setup.

Use Oxlint errors for provable local invariants, architecture assertions for
cross-file relationships, and advisory review for choices that depend on intent.
Check mechanical formatting separately with the project's formatter.

When reviewing a domain model, failure handling or rationale comments, read
[Modeling and review](references/modeling-and-review.md) (MCP: `get_skill` for
`craft-ts`, reference `modeling-and-review.md`). It shows when to use tagged
phases, tag failures by recovery, and explain decisions rather than statements.

### Dirty checks on saved data

Start with a pure projection of the saved fields and an immutable baseline from
initialization or the last successful save. Derive `dirty` by comparing the
projection with the baseline; never store the flag or compare unsaved form
input when it is outside the domain contract. Add a baseline map keyed by ID
only when rows can revert independently. In the collection transition, keep
existing baselines, initialize entering IDs and drop leaving ones in the same
write. Pick a comparator that reflects domain equality.

## Type-depth errors

These errors mean a type grew too deep, not that the code is wrong:

- `TS2589: Type instantiation is excessively deep and possibly infinite`;
- `TS2321: Excessive stack depth comparing types …`;
- `TS7056: The inferred type of this node exceeds the maximum length the compiler will serialize`.

First find where it comes from: the line of the error, and
`tsc --extendedDiagnostics` (instantiation count) when it is slow rather than
failing. Then pick the remedy that matches:

| Where it fires                                                                                                                          | Remedy                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| A route file, on a large `craftRoutes(...)` collection                                                                                  | split it into checked child collections with `loadChildren` (`craft-ts-routes`)   |
| A component tree: a deep page, `cond ? A() : B()` between components, a slot, a `forNode` row, a component passed to a generic boundary | seal the component where it crosses that boundary with `sealComponent(Component)` |
| The declaration (`.d.ts`) of an exported component (TS7056)                                                                             | export a sealed component: `sealComponent(Component)`                             |
| One huge template                                                                                                                       | split it into child components (each computes its contracts once)                 |

Sealing is one of these tools, not a default. `sealComponent` (from
`@craft-ts/component`) returns the component itself; only its type changes. It
keeps everything a parent checks — props and required inputs, the DI contract
(`ComponentDepsOf`), initialization and field exceptions,
the `headingSection` need, style channels, `.pipe(...)` — and drops the shape
of the rendered tree.

- Seal at the use site, keep the definition plain:
  `export const Status = craftComponent('Status', …)` in its file, and
  `const StatusRow = sealComponent(Status)` where a list, slot or condition
  needs it. A library publishing `.d.ts` re-exports the sealed component from
  its public index.
- Test the unsealed component: typed content locators
  (`result.locator('span', { content: … })`) and template contracts
  (`TemplateRendersNamedElementWhen`) stop at a sealed boundary. The test
  register (what must be mocked) is the same either way.
- Never type a component by hand (`const X: CraftComponent<Props> = Impl`, or
  `as CraftComponent<…>`): it drops the DI contract, so the start check and template
  test registers then fail with an "unknown component dependency contract"
  message. `craft-ts/no-craft-component-return-type` reports it. Replace it
  with `sealComponent(Impl)`, or use `SealedComponent<typeof Impl>` when a
  declaration must name the type.

Docs: `/guide/components/composition-boundaries`.
