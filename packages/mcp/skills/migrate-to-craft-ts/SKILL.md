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

- Use `selectFormTree` and `formAttributes` inside the `insertForm` generator for
  nested fields.
- Map validators to `cRequired`, `cMaxLength`, and other Craft validators.
- Capture a parent sub-form state when a child validator depends on a sibling.
- Convert `validateAsync`/`rxResource` to a tracked `query` plus
  `cAsyncValidate`.
- Convert `submission.action` to a tracked `mutation` plus `insertFormSubmit`.
- Represent validation and submit failures with `craftException`.
- Do not generate `makeFormTreeInsert` solely to migrate a form.

### Services and dependency injection

- Author application/domain services with `craftService`.
- Replace framework and third-party dependencies with Craft-native APIs or migrate their required behavior into Craft services. Leave unsupported cases for manual migration; do not generate runtime interop adapters.
- Use the generated `X()` helper in components and `yield* X(...)` in generators.
- Use `CraftRouter` directly instead of wrapping Angular Router.
- Prefer `providedIn: 'function'` for per-invocation logic and
  `providedIn: 'toProvide'` for component- or feature-owned services.
- Place `provideX(...)` near the route or feature owning the instance.
- Resolve every manual migration diagnostic before treating the migration as complete.
- Yield dependent primitives directly (`yield* X`). There is no `track(...)` wrapper; `craft-migrate` removes the old `yield* track(X)` form.
- Use `query` for reads and `mutation` for writes. Keep mutations with the
  lifecycle owner when moving subscription callbacks would alter semantics.

### Routes

- Complete unresolved guards, redirects, lazy collections, inherited
  providers, and dynamic route diagnostics manually.
- Mount Craft components with `loadCraftComponent(...)` and write no DI proof: the start call checks the routes.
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
