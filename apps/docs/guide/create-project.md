---
description: "Create a CraftTS application with craft create: routing, a typed API example, linting, tests and architecture checks."
---

# Create a CraftTS project

Use `craft create` to generate a framework-independent CraftTS application
with routing, a typed API example, linting, tests, and the architecture
contract already wired up.

## Prerequisites

The toolchain requires Node.js 24.11 (current LTS) or newer. The `craft` executable is
published by `@craft-ts/dev-tools`; it is not provided by the unrelated npm
package named `craft`.

For a new project, invoke the executable explicitly through `npx`:

```bash
npx --yes --package @craft-ts/dev-tools craft create my-app
```

The first `--yes` belongs to `npx`: it accepts the temporary package
installation. The command remains interactive because `craft create` itself
was not given `--yes`.

A checkout of CraftTS can contain a newer creation flow than the version
currently published on npm; check the published version with
`npm view @craft-ts/dev-tools version` if the prompts shown by your terminal do
not match this page.

## Interactive creation

Run the command in a real terminal without `craft create --yes`:

```bash
npx --yes --package @craft-ts/dev-tools craft create my-app
```

The generator asks, in this order:

1. the project directory, if you did not pass one;
2. the application type: frontend-only or full-stack (skipped with
   `--backend-runtime`);
3. type-safe i18n: `strict` (the default), `loose` or `none`;
4. unless i18n is `none`, the locales (`en-US` and `fr-FR` by default), then the
   default locale;
5. the design system: `basic` or `none`;
6. the workspace: standalone or Nx;
7. whether to generate an attestation workflow (yes by default), then, if so, the
   reviewer (`manual` or `ai`), the viewports of the happy paths and whether to
   include visual hotspot tests;
8. the integrations for Codex, Cursor or Claude Code.

There is no question about styling or about the reference sources.

A full-stack app gets Promise server functions. CraftTS has no Effect adapter:
loaders, methods and server functions are plain Craft primitives and Promises.
Effect Schema stays available as a plain schema library to describe contracts.

Use `↑`/`↓` to move and `Enter` to confirm a single choice. For locales and
agent integrations, use `Space` to select or deselect several items, then
`Enter` to confirm. The project directory is a text field because it is a
free-form path. To be asked for it, omit it:

```bash
npx --yes --package @craft-ts/dev-tools craft create
```

The agent question is a multi-selection list. Use `↑`/`↓` to move, `Space` to
select or deselect an integration, and `Enter` to confirm. Codex starts
selected, preserving the default used by scripted creation. Every starter
receives an `AGENTS.md` project guide describing its selected runtimes and
features; selected integrations additionally receive their editor-specific
project instructions and skills. Claude Code receives `CLAUDE.md` and skills
under `.claude/skills/`.

## Agent-assisted creation

When an agent starts a new project, it should first ask what kind of
application is being built and what its main features are, without collecting
detailed requirements yet. If those features imply a backend, it should
propose Promise server functions; the user can confirm that stack, reject it, or
name another backend.

The agent should create a domain-ready but empty starter with the design
system and strict i18n enabled, and without the explanatory demo pages:

```bash
npx --yes --package @craft-ts/dev-tools craft create my-app \
  --yes --no-demos --domain app \
  --backend-runtime=promise \
  --i18n=strict --design-system=basic \
  --references=craft-ts --agents=codex
```

Use `--backend-runtime=none` when the user declines a backend. The `--no-demos`
starter still
contains the architecture/tooling baseline and a domain boundary, but no
prefilled product pages or demo content.

### Creating inside an existing Git repository

An existing `.git` directory makes the destination non-empty. Generate into
the current repository with `--force`:

```bash
cd pet-foster-family
npx --yes --package @craft-ts/dev-tools craft create . --force
```

`--force` permits writing into a non-empty destination. It does not turn off the
configuration prompts.

Files that the generator also writes, such as `README.md`, are **overwritten**,
and the command lists them. It writes nothing at all when that would lose work:
if a file to overwrite has content Git does not hold, or if the reference sources
are to be vendored into a repository with uncommitted changes. Commit or stash
first; `--references=none` skips the vendored sources. Review the diff before
committing.

During the interactive flow, reference sources are vendored automatically with
`git subtree`:

- CraftTS sources go into `.references/craft-ts`;
- the sources are committed in the project repository for agents without
  replacing the installed npm packages.

There is no reference confirmation prompt. The same defaults apply in
non-interactive mode: CraftTS is vendored. Use `--references=none` to opt out,
or `--references=craft-ts` to choose explicitly.

The vendored repository is read-only reference material for coding agents
only. The generated application always imports the published CraftTS npm
packages from `package.json`; it does not use `file:` dependencies
or TypeScript/Vite aliases to the references. Use `npm run update:references`
to run `git subtree pull` and refresh the recorded source SHA.

## Non-interactive creation

Pass `--yes` after `create` to use defaults and disable all prompts. Combine it
with explicit options when the generated configuration must be reproducible:

```bash
npx --yes --package @craft-ts/dev-tools craft create my-app \
  --yes --agents=codex
```

For a minimal starter:

```bash
npx --yes --package @craft-ts/dev-tools craft create my-app \
  --yes --i18n=none --design-system=none \
  --agents=none
```

To create a project with Promise server functions:

```bash
npx --yes --package @craft-ts/dev-tools craft create my-app \
  --yes --backend-runtime=promise
```

The main configuration options are:

| Option              | Values                          | Purpose                                                                 |
| ------------------- | ------------------------------- | ----------------------------------------------------------------------- |
| `--backend-runtime` | `none`, `promise`               | Choose whether the project has server functions                         |
| `--yes`             | flag                            | Ask nothing and use the defaults                                        |
| `--agents`          | comma-separated names or `none` | Add editor-specific agent integrations; `AGENTS.md` is always generated |
| `--i18n`            | `strict`, `loose`, `none`       | Configure type-safe i18n                                                |
| `--locales`         | comma-separated locales         | Locales of the app (default: `en-US,fr-FR`)                             |
| `--default-locale`  | one of the locales              | Locale used by default                                                  |
| `--design-system`   | `basic`, `none`                 | Include the design-system starter                                       |
| `--attest`          | flag, or `--no-attest`          | Generate the attestation workflow (off with `--yes`)                    |
| `--attestation`     | `manual`, `ai`, `none`          | Who reviews the attestations                                            |
| `--viewports`       | `mobile`, `tablet`, `desktop`   | Viewports of the happy paths, comma-separated                           |
| `--viewport`        | `name=WIDTHxHEIGHT`             | Add a custom viewport                                                   |
| `--visual-tests`    | flag, or `--no-visual-tests`    | Include visual hotspot tests                                            |
| `--workspace`       | `standalone`, `nx`              | Choose the workspace layout                                             |
| `--references`      | `none`, `craft-ts`              | Include the CraftTS source reference (default: `craft-ts`)              |
| `--no-demos`        | flag                            | Generate a domain feature without explanatory demo pages                |
| `--domain`          | slug                            | Name the first domain feature when using `--no-demos`                   |
| `--force`           | flag                            | Allow an existing non-empty destination                                 |
| `--json`            | flag                            | Print the effective configuration as JSON                               |

With `--yes`, the defaults are: frontend only, `strict` i18n, the `basic` design
system, no attestation, the CraftTS reference and the Codex integration. The
workspace is Nx when the folder you run the command from has an `nx.json`,
standalone otherwise.

Every project styles through `@craft-ts/style`, whatever the options: there is
no plain-CSS starter and no `src/styles.css`. The element defaults and the app
shell live in `src/app/app.style.ts`; `--design-system=basic` adds the starter
design system in `src/app/ui/ui.style.ts`. `--no-typed-css` is no longer
accepted.

Use `craft create --help` to see the complete list:

```bash
npx --yes --package @craft-ts/dev-tools craft create --help
```

Every app ends its routes with a catch-all (`path: '**'`) that shows
`src/app/not-found-page.ts` for any other address. Keep it last: `craft route
add` writes new routes before it. The app is a client application, so the server
still answers `200` for such an address.

For a domain-first starting point, omit the explanatory home/services/about
pages and name the feature explicitly:

```bash
npx --yes --package @craft-ts/dev-tools craft create pet-foster \
  --yes --no-demos --domain animal --backend-runtime=promise
```

The generated feature lives under `src/app/features/animal/`. Add a form to
that feature with the existing primitives and its unit/submission test:

```bash
cd pet-foster
npx craft add form animal
# advanced nested/schema variant:
npx craft add form animal --advanced
```

The form goes into `src/app/features/animal/` when that feature exists. In a
project with i18n, its texts are added to the catalogue under
`ui.forms.animal`.

## After generation

The generator creates a Git repository when the destination is not already
inside another repository. When references are enabled, it adds them as
tracked Git subtrees and creates the minimal Git history required by
`git subtree` when the destination is a new repository. The generated
`.gitignore` excludes `node_modules/`, build outputs, and test reports.

Install dependencies and start the generated application:

```bash
cd my-app
npm install
npm run dev
```

In an Nx workspace, install and start from the workspace root instead. The
command is prefixed with the app name:

```bash
npm install
npm run my-app:dev
```

CraftTS has no hot module replacement. Saving a component, a service or a style
file reloads the whole page, so state held in memory starts again.

The app listens on port 4173. Options given after `--` go to Vite, so another
port is one of them:

```bash
npm run dev -- --port 4000          # standalone
npm run my-app:dev -- --port 4000   # Nx workspace root
```

The generated project also includes the following checks:

```bash
npm run lint
npm run typecheck
npm test
npm run architecture
npm run build
```

### `npm run style:check`

Every project gets one more, and it is the only one that needs explaining:

```bash
npm run style:check
```

It builds once — which is how the style plugin writes
`.craft/style-graph.json` — then proves WCAG 2.2 AA **text contrast** for
every element the graph can show holds text, in every state your axes can
produce, with no browser involved. It is in the generated CI workflow.

The starter is set up to pass it out of the box: the palette is named, so a
failure can say `ui.accent.dangerHover` rather than a hexadecimal string, and
the generated link writes its hovered colour through `interaction.hover`
rather than a hand-written selector, so the hovered state is a state the check
can actually measure.

Two things to know before your first failure:

- **A result the analysis cannot prove fails the run.** `--allow-indeterminate`
  turns those into warnings and you have to type it. A check whose default
  treats "I could not tell" as "fine" reports a clean bill on the part of the
  application it did not understand.
- **A clean run is a contrast proof, not an accessibility audit.**

[Text contrast](./style/contrast.md) has the full coverage contract: what is
proven, what comes back as `indeterminate`, and how to close a gap honestly.

### Generated architecture rules

The generated `oxlint.config.mts` imports `@craft-ts/dev-tools/oxlint-rules`
and activates the `plainFrontend` preset. This preset
enforces the same architecture as the generated project guide:

- remote reads and writes stay directly in query or mutation loaders; they
  must not be hidden in `craftMethod`;
- `query`, `mutation` and `asyncProcess` loaders are generator functions;
  express asynchronous work with `yield*`, never with `async` or a native
  `Promise` return;
- resource loaders infer their result instead of using casts such as
  `as PromiseLike<...>`;
- route-visible filters, search, sort and pagination use route-level
  `queryParams`, not component-local `state`;
- template event handlers emit one `source$`; query, mutation and state react
  through `on$` instead of chaining imperative method calls.

The generated agent skill repeats these boundaries so new features follow the
same rules. Run `npm run lint` after generation to verify the project.

With a backend, `src/server/application.ts` owns the registry, while
`src/server/node-http.ts` is only the Node stream adapter. `server.ts`
re-exports both for compatibility.

## Troubleshooting

### `could not determine executable to run`

If the error mentions `craft@0.1.0`, `npx` resolved the unrelated public npm
package named `craft`. Use the explicit `--package @craft-ts/dev-tools`
form shown above.

If `@craft-ts/dev-tools` is already installed in the project, its local binary
can also be called with:

```bash
npx craft create my-app
```

The explicit form is still the safest command when bootstrapping a project
that has no `package.json` yet.
