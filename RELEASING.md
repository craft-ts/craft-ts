# Releasing CraftTS

Twenty packages share one version and one Git tag. `releasePackages` in
[`tools/release.mjs`](tools/release.mjs) is the source of truth for that list —
`nx.json` (`release.projects`) is aligned on it, and every step below is derived
from it rather than from a hand-kept enumeration.

| npm package                       | nx project                | built from                       |
| --------------------------------- | ------------------------- | -------------------------------- |
| `@craft-ts/core`                  | `craft-ts-core`           | `libs/core`                      |
| `@craft-ts/component`             | `craft-ts-component`      | `libs/component`                 |
| `@craft-ts/ai`                    | `craft-ts-ai`             | `libs/ai`                        |
| `@craft-ts/stream`                | `craft-ts-stream`         | `libs/stream`                    |
| `@craft-ts/browser`               | `craft-ts-browser`        | `libs/browser`                   |
| `@craft-ts/dev-tools`             | `dev-tools`               | `libs/dev-tools`                 |
| `@craft-ts/deploy`                | `craft-ts-deploy`         | `libs/deploy`                    |
| `@craft-ts/attest`                | `craft-ts-attest`         | `libs/attest`                    |
| `@craft-ts/cli`                   | `craft-ts-cli`            | `libs/cli`                       |
| `@craft-ts/deploy-alchemy`        | `craft-ts-deploy-alchemy` | `libs/deploy-alchemy`            |
| `@craft-ts/style`                 | `craft-ts-style`          | `libs/style`                     |
| `@craft-ts/style-testing`         | `craft-ts-style-testing`  | `libs/style-testing`             |
| `@craft-ts/ui`                    | `craft-ts-ui`             | `libs/ui`                        |
| `@craft-ts/i18n`                  | `craft-ts-i18n`           | `libs/i18n`                      |
| `@craft-ts/mcp`                   | `mcp`                     | `packages/mcp`                   |
| `@craft-ts/session-trace`         | `session-trace`           | `packages/session-trace`         |
| `@craft-ts/log-server`            | `log-server`              | `apps/log-server`                |
| `@craft-ts/log-mcp`               | `log-mcp`                 | `packages/log-mcp`               |
| `@craft-ts/function-registry-mcp` | `function-registry-mcp`   | `packages/function-registry-mcp` |
| `@craft-ts/graph-mcp`             | `graph-mcp`               | `packages/graph-mcp`             |

For now, releases are run locally from the three Git workspaces: this repository,
the documentation repository, and the main demo repository.

## One local command

Use an automatic stable bump:

```bash
npm run release:local -- patch
npm run release:local -- minor
npm run release:local -- major
```

Or choose an exact version, including a prerelease:

```bash
npm run release:local -- 0.6.0-beta.3
```

## Beta releases

Beta versions must currently be specified explicitly. Start a new minor beta
series with:

```bash
npm run release:local -- 0.6.0-beta.0
```

Then increment the beta number for each subsequent release:

```bash
npm run release:local -- 0.6.0-beta.1
npm run release:local -- 0.6.0-beta.2
```

The `-beta.N` suffix automatically selects the npm `beta` dist-tag, creates the
Git tag `v0.6.0-beta.N`, and marks the GitHub Release as a prerelease. The
automatic `patch`, `minor`, and `major` arguments produce stable versions; they
do not start or increment a beta series.

Automatic bumps use the highest supported version published across the existing
npm packages as their baseline. A newly added package does not need a previous
version; it is published as part of the release group:

| Highest npm version | Bump    | Resolved version |
| ------------------- | ------- | ---------------- |
| `0.5.8`             | `patch` | `0.5.9`          |
| `0.5.8`             | `minor` | `0.6.0`          |
| `0.5.8`             | `major` | `1.0.0`          |
| `0.5.8-beta.1`      | `patch` | `0.5.8`          |
| `0.5.8-beta.1`      | `minor` | `0.6.0`          |

Exact versions accept `x.y.z`, `x.y.z-beta.N`, and `x.y.z-rc.N`. Their npm
dist-tags are respectively `latest`, `beta`, and `next`.

## What the command does

Before changing files, the command checks that all three workspaces are clean,
on `main`, and synchronized with `origin/main`. It then re-resolves
`package-lock.json` (`npm install --package-lock-only`, so a workspace package
pinned to the previous version does not leave a stale nested copy that
makes `npm ci` fail; the result goes into the release commit, and a dry run
restores it), runs `npm ci`, validates
the release tooling, runs the unit tests for projects affected since the latest
release tag, and completes the other release gates. E2E tests are temporarily
disabled in local releases. The release
package and documentation artifacts are built once, after confirmation, so the
preview does not build the same artifacts twice. The production preflight keeps
the application build as its validation build.

The affected comparison base is the latest reachable `v*` Git tag. To override
it deliberately, set `CRAFT_RELEASE_AFFECTED_BASE` to another commit or tag.

The generated-starter gate keeps all 8 runtime/template combinations in its
matrix. It remains available as `npm run generated-starters:release`, but is
currently skipped automatically by `release:local` to keep local releases
shorter. The full gate runs the install/typecheck/test/build/E2E suite for 5
representative cells: the two backend runtimes with the complete feature
profile, plus the remaining three feature combinations on the minimal
starter. The full 8-cell executable matrix runs locally with
`npm run generated-starters:full`; no CI workflow runs it.

Use `npm run generated-starters:check` for the 5-cell executable smoke,
`npm run generated-starters:static` for template-surface validation only, and
`npm run generated-starters:full` for all 8 cells. Set
`CRAFT_GENERATED_STARTER_CELL` to a one-based cell number to isolate one cell.

Successful Nx test tasks are cached. If a later test fails and the code is
corrected, rerunning the release reuses cached tasks whose inputs did not
change; only affected projects and invalidated tasks run again. Do not use
`--skip-nx-cache` or `npx nx reset` when you want this behavior.

After showing the resolved version, it asks for confirmation and:

1. updates the twenty package manifests and `CHANGELOG.md`: the hand-written
   `## Unreleased` section found right under the new version is merged into it,
   above the generated commits (`### Liste des commits`), so the GitHub release
   notes include it;
2. rebuilds the twenty npm packages and the documentation (`docs-herbier`, the
   site drawn with `@craft-ts/docs-ui`);
3. mirrors `apps/demo/src` and `apps/demo/public` into `craft-ts-demo`; the
   design system the examples are written with is installed from npm
   (`@craft-ts/ui`, pinned to the release version, its `*.style.js` sheets read
   through `craftStyle({ include: ['@craft-ts/ui'] })` in the standalone Vite
   config), and a `libs/ui` copy left by an earlier export is removed. The
   release test `keeps @craft-ts/ui installable` fails if `libs/ui` imports
   anything but its peers (`@craft-ts/core`, `@craft-ts/component`,
   `@craft-ts/style`) and its own files;
4. pins the CraftTS packages used by the demo (`core`, `component`,
   `dev-tools`, `i18n`, `style`, `ui` and, as a development dependency,
   `style-testing`) to the exact release version;
5. removes and ignores the `package-lock.json` file in the demo;
6. replaces the published documentation with the `docs-herbier` build
   (`dist/apps/docs-herbier`: the pages, `llms.txt`, `llms-full.txt` and the
   Markdown of each page);
7. commits the three workspaces;
8. pushes the three commits;
9. publishes all twenty packages to npm and, for a stable release, moves the
   `beta` and `next` dist-tags;
10. refreshes `package-lock.json` and commits it as
    `chore(release): refresh lockfile for <version>` (no commit when nothing
    changes);
11. creates `v<version>` on that last commit, pushes it with `main`, and creates
    the GitHub Release.

## Why a second commit

`@craft-ts/dev-tools` is not an npm workspace: the lockfile takes it from the
registry, and its integrity hash only exists once it is published. **CI is
therefore expected to be red on the `chore(release): publish <version>` commit**
(`npm ci` refuses the stale lockfile) until the lockfile commit is pushed. The
tag points at the lockfile commit, so the tagged repository installs.

Run the release with the Node.js version of `.nvmrc`: another npm rewrites many
unrelated lines of the lockfile.

## Resuming after a failure

Rerun with the exact version, for example `npm run release:local -- 0.19.0`.
Packages already on npm are not published again, and the lockfile commit and the
tag are completed. A rerun with `patch`, `minor` or `major` also finishes a
release that is committed but not tagged on `origin`, instead of starting the
next version.

A lockfile commit that was not pushed does not block the rerun. Any other
unpushed commit does: push it first, as the error message says. If the tag
reached `origin` but the GitHub Release is missing, create it by hand: a rerun
reuses the tag and skips the release.

The demo does not run `npm install` or `npm run build`; StackBlitz performs those
steps when the project opens.

## Required local setup

By default, the workspaces must be siblings:

```text
craft-ts/
craft/
craft-ts-demo/
```

Custom paths can be supplied with `CRAFT_DOCS_REPO` and `CRAFT_DEMO_REPO`.
Before the first release, authenticate once:

```bash
npm login
gh auth login
```

The npm account must be allowed to publish every package in the table above —
in practice, the whole `@craft-ts` scope. The GitHub account must be allowed to
push all three repositories and create releases.

## Safe preview

Run all preflight checks without modifying, publishing, committing, or pushing
anything. Artifact builds happen only after confirmation, so `--dry-run` does
not build packages or documentation. For the first `@craft-ts/*` publication, use the exact
version because the new packages do not have npm history yet:

```bash
npm run release:local -- 0.7.0-beta.11 --dry-run
```

For a non-interactive real release, add `--yes` to skip the confirmation prompt.

## Verification

```bash
node -e "import('./tools/release.mjs').then(({releasePackages})=>{for(const{name}of releasePackages)console.log(name)})" \
  | xargs -n1 -I{} npm view {} dist-tags --json
gh release view v0.6.0 --repo craft-ts/craft-ts
```

Reading the names from `releasePackages` keeps this check correct when a package
is added; a hand-written list is how the previous five-package version of this
file went stale.

Then open the published documentation and the StackBlitz example. If a failure
happens after local commits were created, inspect the three workspaces before
retrying; do not calculate another bump until every push and npm publication for
the resolved version has completed.
