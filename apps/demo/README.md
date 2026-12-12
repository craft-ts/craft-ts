# Demo app

Craft application that exercises `@craft-ts/core` examples and integration
checks. Architecture rules live next to `e2e/`, in `architecture/`.

## Serve

From the repository root:

```bash
npx nx serve demo
```

The development server starts every demo route. The TypeScript type-check runs
in parallel with Vite, with a small `Type checking in progress…` indicator in
the top-right corner of the page until it completes. If it fails, a large
overlay reports the failure while the development server remains available.

## Architecture tests

The suite in `architecture/` analyzes the demo TypeScript with
`@craft-ts/dev-tools`. All lookups and rules live in the single
`architecture/architecture.spec.ts` file so the graph is analyzed only once
per Vitest run. The file contains:

- unique `craftUnique` and HTTP endpoint ownership;
- pure computeds, dependency cycles, route DI proofs and mutation reactions;
- persistence, `insertSelect`, Effect and interactive-element constraints;
- declarative architecture and exclusive feature-link checks.

Run them with Nx, from the repository root:

```bash
npx nx architecture demo
```

This command reuses the static graph across worktrees when its TypeScript inputs
and collectors match. After a source edit, the navigation collector reuses the
call locations from unchanged files and resolves symbols and route ownership
against the current graph. The rules still run with the current waivers, styles,
Git base and behavior proofs.

The command prints the graph cache status and, when rebuilding, how many
navigation files were reused or scanned. Run
`npx nx architecture demo --skipNxCache` to rebuild both layers and rerun the
test dependency. If a cold build reaches the Node heap limit, give it more
space with `NODE_OPTIONS=--max-old-space-size=8192 npx nx architecture demo`.

### Validate an edit

```bash
npx nx affected-check demo
node tools/demo-affected.mjs --plan --json
npx nx affected-check demo --scoped-only --file=apps/demo/src/app/examples/i18n/type-safe-i18n-demo.ts
```

The check compares the working tree with HEAD, including staged and untracked
files. Use `--base=<commit>` to cover a branch's accumulated changes or repeat
`--file` for an explicitly selected set. The plan includes the affected Craft
nodes and their source locations. Vitest selects related unit tests from the
changed and impacted files.

The first selective run validates the rule groups in the current graph. Later
runs can reuse passing checks for HTTP endpoint identities, `craftUnique`
identities, persisted primitives, and the complete dependency-cycle input.
By default, other architecture rules still inspect the whole graph. With
`--scoped-only`, the architecture phase runs the rules with reusable inputs.
For a single feature file with identifiable route owners, the same option
also selects their scenarios in the shared route test file.

The selective unit run leaves the full behavior-proof index alone. Run
`npx nx architecture demo` for the complete behavior gate.

Deletions, configuration and library changes fall back to the full architecture
command. The unit test phase also runs in full if computed imports prevent
reliable static selection. A source change can still require rebuilding the
main TypeScript graph.

Typecheck the suite (catalog lookups, Vitest types) with:

```bash
npx nx typecheck-architecture demo
```

The target is defined in `project.json` and runs Vitest against
`vitest.architecture.config.ts`. It does not boot the application runtime.

Full reference: [Architecture rules](https://craft-ts.github.io/craft/guide/testing/architecture).
