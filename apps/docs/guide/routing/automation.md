# CLI automation

Writing a typed route by hand means the route, its lazy component loader and the
parent mount must agree. Use `loadCraftComponent(...)` for Craft components;
the helper carries their dependency contract into the route. The CLI writes
ordinary editable TypeScript for Craft components.

**Use it for** day-to-day route authoring and for migrating an existing app.
**Then edit the result** — nothing here is generated code you must not touch.

`@craft-ts/dev-tools` provides codemods to migrate an existing application to
Craft primitives, services, type-safe routes, and selectorless Craft Components.

## Install the migration tool

```shell
npm install @craft-ts/core
npm install --save-dev @craft-ts/dev-tools
```

The migration binaries, such as `craft-migrate`, ship with
`@craft-ts/dev-tools`. If the package was installed long ago, update it and
verify the resolved version:

```shell
npm ls @craft-ts/dev-tools
```

Commit or stash the current application changes before running a migration in
write mode.

## Run the complete migration

Preview all migrations first:

```shell
npx craft-migrate \
  --project tsconfig.app.json \
  --root src \
  --dry-run
```

Then apply them:

```shell
npx craft-migrate \
  --project tsconfig.app.json \
  --root src \
  --write
```

`craft-migrate` runs the migrations in the required order:

1. `craft-migrate-primitives`
2. `craft-migrate-services`
3. `craft-migrate-routes`
4. `craft-migrate-components`
5. `craft-migrate-architecture`

The `--write` command also runs Oxlint fixes on the touched files. Use
`--no-oxlint` only when your project runs this step separately.

## Run a targeted migration

Use an individual codemod when the earlier stages have already been migrated:

```shell
npx craft-migrate-routes \
  --project tsconfig.app.json \
  --root src \
  --dry-run

npx craft-migrate-routes \
  --project tsconfig.app.json \
  --root src \
  --write
npx craft-migrate-components \
  --project tsconfig.app.json \
  --root src \
  --write
npx craft-migrate-architecture \
  --project tsconfig.app.json \
  --root src \
  --write
```

The route migration converts supported route collections to
`craftRoutes(...)`, adds type-safe route metadata, and reports transformations
that require a manual decision.

For a nested route collection, provide its mount context when it cannot be
inferred safely:

```shell
npx craft-migrate-routes src/app/admin/admin.routes.ts \
  --project tsconfig.app.json \
  --parent-mount admin \
  --parent-names CurrentUser,Permissions \
  --write
```

## Review diagnostics

`craft-migrate` does not convert Angular classes. Each `@Component`,
`@Directive` and `@Pipe` it finds is reported as a manual diagnostic
(`ANGULAR_DECORATOR_MANUAL`) with its file and line, so `--fail-on-manual` fails
while some remain.

Write the complete report to a JSON file:

```shell
npx craft-migrate \
  --project tsconfig.app.json \
  --root src \
  --dry-run \
  --json migration-report.json
```

Resolve every manual diagnostic before considering the migration complete.
In particular, verify Craft component loaders, inherited route providers, lazy
child collections, and that the app still type-checks at its start call.

## Add a CI check

After applying and reviewing the migration, prevent supported legacy patterns
and unresolved manual diagnostics from returning:

```shell
npx craft-migrate \
  --project tsconfig.app.json \
  --root src \
  --check \
  --fail-on-manual
```

Finish with the application's normal lint, type-check, test, and build commands.
See the [complete migration guide](/resources/migration) for the post-codemod checklist.

## Where the routes are checked

The CLI writes the route loader and no check. Craft component routes use
`loadCraftComponent(...)` to carry their dependency contract, and
[the start call](/guide/routing/setup#_1-start-the-app-the-routes-are-checked-there)
reads it. A route added by the CLI is checked by your usual type check.

Old hand-written proofs keep compiling, and the commands leave them as they are.

## Compiler fixture suite (optional)

`craft route verify` is a separate, heavier check: it type-checks the project,
then writes temporary valid and invalid fixtures covering route DI, `toProvide`
providers, lazy child checks, route params and inputs, Craft templates,
templates, pending/error components, lazy loading, guard/resolve/component
exceptions, local recovery and exhaustive handlers. Invalid fixtures are
expected to fail, and their diagnostics are matched with the expected `path`,
`pending component` or `exception component` context.

Use it when you need to regression-test the type machinery itself. Your own
routes are already checked by the type check of your start call.

```json
{
  "scripts": {
    "craft:verify-routes": "craft route verify --project tsconfig.app.json"
  }
}
```

```shell
npm run craft:verify-routes
```

Fixtures are removed in a `finally` block. Use `--json` for a machine-readable
report, `--root` when the application source root is not detected
automatically, and `--keep-fixtures` only while diagnosing a failed
verification. `--project` and `--tsconfig` are aliases for selecting the app
tsconfig.

This validates compile-time and Oxlint bookkeeping guarantees. Runtime
chunk-loading scenarios remain covered by the browser tests.

## See Also

- [Routing setup](/guide/routing/setup) — what the CLI generates for you
- [Architecture rules](/guide/testing/architecture) — `assertRouteDiProofs` keeps exception handling complete
- [Scaling routes](/guide/routing/scaling) — `craft route split`
