---
name: migrate-to-craft-ts
description: Migrate an Angular application to @craft-ts/core with the craft-migrate codemod, then resolve its manual diagnostics and verify the result. Use when the user asks to migrate an Angular project, services, signals, Signal Forms, dependency injection, HTTP resources, or routes to CraftTS; asks to run craft-migrate; or needs help finishing work left by the migration scripts.
---

# Migrate To NG Craft

Run the deterministic codemods first, then complete semantic migrations that
cannot be inferred safely. Preserve unrelated user changes.

## Workflow

1. Inspect the repository before modifying it:
   - Read `AGENTS.md`, `CONTEXT.md`, and relevant ADRs when present.
   - Check `git status --short`; do not overwrite existing changes.
   - Locate the application `tsconfig.app.json`, source root, Oxlint config,
     tests, and build commands.
   - Read the installed `@craft-ts/core` version and avoid generating APIs that
     version does not expose.

2. Install or build `@craft-ts/dev-tools` only when needed.

3. Preview the complete migration:

   ```shell
   npx craft-migrate \
     --project path/to/tsconfig.app.json \
     --root path/to/src \
     --dry-run \
     --json craft-migration-report.json
   ```

4. Review diagnostics before writing. Classify them by primitives/forms,
   services/DI, and routes.

5. Apply deterministic changes:

   ```shell
   npx craft-migrate \
     --project path/to/tsconfig.app.json \
     --root path/to/src \
     --write \
     --json craft-migration-report.json
   ```

6. Complete the manual work described below.

7. Re-run in enforcement mode:

   ```shell
   npx craft-migrate \
     --project path/to/tsconfig.app.json \
     --root path/to/src \
     --check \
     --fail-on-manual
   ```

8. `craft-migrate --write` scaffolds the baseline architecture suite as its last
   step. If `architecture/` is still missing, load `craft-ts-architecture-tests`
   and offer `craft-migrate-architecture --write`. Do not add an architecture
   rule for each migrated feature.

9. Run the **Declarative review** in the general `craft-ts` skill over the
   whole migrated scope, including manual rewrites, before calling the migration
   complete. Load it with `get_skill` when available. In the CraftTS repository,
   the source is `packages/mcp/skills/craft-ts/SKILL.md`; otherwise use the
   [Oxlint guide](https://craft-ts.github.io/craft/guide/routing/oxlint-rules.html#let-the-framework-do-the-step-declarative-preset).
   Compare proposed simplifications against the original app's behavior.
10. Format the migrated files with the project's formatter and run its format
    check separately from lint. Run targeted tests, the app's normal lint with
    zero warnings, application type-check, the architecture suite, full tests,
    and production build. If the Nx architecture target only runs a graph CLI,
    run the Vitest architecture suite separately. Report command exit codes
    separately; filtered output is not proof that the complete command succeeded.

## Manual Migration Rules

### Signals and forms

- Convert Angular `signal` usage to `state`; preserve broad explicit types with
  `value as T satisfies T` when inference would narrow the state incorrectly.
- Convert Signal Forms to:

  ```ts
  const myForm = yield* state(
    'myForm',
    initialValue,
    insertForm(/* field trees and submit */),
  );
  ```

- Use `insertSelectFormTree` and `insertFormAttributes` for nested fields.
- Map validators to `cRequired`, `cMaxLength`, and other Craft validators.
- Capture a parent sub-form state when a child validator depends on a sibling.
- Convert `validateAsync`/`rxResource` to a tracked `query` plus
  `cAsyncValidate`.
- Convert `submission.action` to a tracked `mutation` plus `insertFormSubmit`.
- Represent validation and submit failures with `craftException`.
- Do not generate `makeFormTreeInsert` solely to migrate a form.

### Services and dependency injection

- Author application/domain services with `craftService`.
- Adapt Angular, framework, and third-party tokens once with `toCraftService`.
- Use the generated `X()` helper in components and `yield* X(...)` in generators.
- Use `CraftRouter` directly instead of wrapping Angular Router.
- Use `providedIn: 'toProvide'` for state or context owned by a component,
  feature, or route—even if only one component uses it. Pass component inputs
  once through `withProviders(inputs => [...])`; consumers call `X()` without them.
- Use `providedIn: 'function'` for reusable logic composed by other services
  when each invocation needs its own inputs and service context. Every helper
  call creates a fresh context; do not use it as a cached component store.
  Pass all of its values as ordinary call-site inputs; `$provided` is only for
  services with a provider scope.
- Use `providedIn: 'global'` only for app-wide singleton services; global
  factories have no inputs. Use `abstract` for contracts selected downstream.
- Place `provideX(...)` near the component, route, or feature that owns a
  `toProvide` instance. Providers are lazy: registration does not run the
  factory until the service token is first resolved (`appStart: true` is eager).
- Resolve every generated `CRAFT_IMPLEMENTATION_REQUIRED` companion.
- Wrap dependent primitives in `yield* track(...)`.
- Use `query` for reads and `mutation` for writes. Keep mutations with the
  lifecycle owner when moving subscription callbacks would alter semantics.

Component providers, before and after (`withComponentProviders` is removed;
`withProviders` takes a callback and builds one stable scope per instance):

```ts
// Before
craftComponent('Profile', t).pipe(withProviders([provideStore()]));
craftComponent('Profile', t).pipe(withComponentProviders(({ id }) => [provideCard({ id })]));
// After
craftComponent('Profile', t).pipe(withProviders(() => [provideStore()]));
craftComponent('Profile', t).pipe(withProviders(({ id }) => [provideCard({ id })]));
```

Primitive, app and route providers, before and after (the `providers` key is gone
from `state`, `query`, `mutation`, `asyncProcess`, `craftMethod`, `craftAppConfig`
and route definitions; `craftService({ providers })` is unchanged). Run
`craft-migrate-providers [files] --write` to rewrite them; it reports uncertain
cases (spread in `craftAppConfig`, route with providers in several places,
`withProviders` from another module, `loadCraftComponent` outside a route list)
as manual diagnostics:

```ts
// Primitive — Before
query('userQuery', { providers: [provideUserApi()], params: () => true, loader });
craftMethod({ name: 'save', providers: [provideLogger()] }, fn);
// Primitive — After (created lazily when `yield*` runs it)
query('userQuery', { params: () => true, loader }).pipe(withProviders(() => [provideUserApi()]));
craftMethod('save', fn).pipe(withProviders(() => [provideLogger()]));

// App — Before
craftAppConfig({ appStart: { Log }, providers: [provideX()] });
// App — After
craftAppConfig({ appStart: { Log } }).pipe(withProviders(() => [provideX()]));

// Route — Before
{ path: 'admin', ...loadCraftComponent(loader, [provideAdmin()] as const), handleExceptions }
// Route — After
craftRoute('admin', { ...loadCraftComponent(loader) }, handleExceptions).withProviders(() => [provideAdmin()]);
```

### Routes

- Complete unresolved guards, redirects, lazy collections, inherited
  providers, and dynamic route diagnostics manually.
- Mount Craft components with the unary `loadCraftComponent(loader)`; route providers go only through `craftRoute(...).withProviders(...)`. Write no DI proof: the start call checks the routes.
- Prefer provider names and `ProvidedValues = never` after direct Angular DI is
  removed.
- Use `ComponentDepsOf` and `loadCraftComponent` so route checks derive their contract from the component.

## Verification Checklist

- No unreviewed migration diagnostics, declarative findings or migration marker
  comments remain. Format check and the app's zero-warning lint pass.
- No new direct Angular `inject(...)` or application `@Injectable` service was
  introduced.
- Signal Forms validate conditional and asynchronous fields correctly.
- Submit success, submit errors, navigation, and store cleanup work.
- HTTP mutations retain their intended callback and lifecycle behavior.
- Route pending/error UI and exception exhaustiveness compile.
- Targeted regression tests cover semantic rewrites.
- Lint, type-check, architecture tests, tests, and production build all pass.

If a diagnostic requires a business decision, stop before guessing and present
the exact file, diagnostic, available options, and behavioral tradeoff.
