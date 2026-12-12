<p align="center">
  <img src="apps/docs/public/assets/craft-ts-logo.png" alt="craft-ts logo" width="160" />
</p>

<h1 align="center">@craft-ts/core</h1>

<p align="center">
  Type-safe, declarative building blocks for applications.<br />
  <strong>Declare. Yield. Derive. Compile — no surprises.</strong>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@craft-ts/core">npm</a> ·
  <a href="https://craft-ts.github.io/craft/">Documentation</a> ·
  <a href="https://github.com/craft-ts/craft-ts/issues">Issues</a> ·
  <a href="https://github.com/craft-ts/craft-ts/discussions">Discussions</a>
</p>

> [!WARNING]
> `@craft-ts/core` is currently in beta. APIs and documentation may evolve before a stable release.

## What is craft-ts?

craft-ts is a Signal-first toolkit for modeling state, asynchronous work, services, forms, dependency injection, and routes with explicit dependencies and strong TypeScript inference. It has no RxJS dependency: anything subscribable — an RxJS `Observable` included — is accepted structurally, and `@craft-ts/stream` brings typed streams of its own.

It is designed to keep application behavior close to where it is used while making dependency graphs visible to the compiler and to tests.

**Built for AI-assisted development.** Every primitive has one name, shared by the runtime recording, the static dependency graph and the replay. In the [agent demo](https://craft-ts.github.io/craft/guide/ai/agent-demo), a shopper reports a wrong total from the page; an agent — scripted, so it runs in CI — finds the exact primitive and line through the CraftTS MCP servers, and the shopper's own recording, replayed, proves the fix.

### Main capabilities

- **One reactive model for every kind of state** — `state`, `query`, `mutation`, `asyncProcess`, and `queryParams` cover local, server, asynchronous, and URL state.
- **Composable behavior** — insertions add reusable capabilities such as persistence, entity management, selection, pagination placeholders, and optimistic updates.
- **Function-based services** — `craftService` composes state and dependencies with explicit scopes and typed providers.
- **Type-safe routing and DI** — typed dependency injection, navigation, route inputs, route providers, guards, pending UI, and lazy-load error handling.
- **Derived forms** — form state, validation, submission, and interdependent logic remain reactive and declarative.
- **Deterministic testing** — tests describe the real dependency graph and can isolate browser or platform boundaries explicitly.
- **Observability by design** — exceptions, correlations, and application state can be captured where failures occur.
- **A typed design system** — `@craft-ts/style` makes a component's visual surface derivable rather than guessed: no value is a string, no class is built at run time, and the exhaustive set of visual states is something you can enumerate and capture. The CSS is emitted at build time by a Vite plugin.
- **Type-safe internationalisation** — `@craft-ts/i18n` closes the key set, checks every locale for parity, types each message parameter by its token, and requires the plural categories the locale actually needs. It imports no framework and no Effect.

## Installation

`@craft-ts/core` and `@craft-ts/component` provide the runtime and component
model. Node.js 20.19+ (or 22.12+) and TypeScript 7+ are required.

```bash
npm install @craft-ts/core @craft-ts/component
npm install -D @craft-ts/dev-tools
```

Every `@craft-ts/*` package is released together under one version.
`@craft-ts/core` provides the reactive primitives, `@craft-ts/component`
provides functional components, and `@craft-ts/dev-tools` provides the
codemods and ESLint rules used by the type-safe DI and routing workflow.

Effect is not required. Only the Effect adapters (`@craft-ts/effect`,
`@craft-ts/stream-effect`, `@craft-ts/i18n-effect`, `@craft-ts/deploy-alchemy`)
and the server functions of `@craft-ts/core/server` need `effect` installed.

## Quick start

A component's state lives in a named service that the component provides;
the template reads it and calls its methods directly:

```ts
import { button, craftComponent, p, withProviders } from '@craft-ts/component';
import { craftComputed, craftMethod, craftService, state } from '@craft-ts/core';

const { CounterView, provideCounterView } = craftService(
  { name: 'counterView', providedIn: 'toProvide' },
  function* () {
    yield* state('counter', 0, function* ({ state, update, set }) {
      yield* craftMethod('increment', () => update((value) => value + 1));
      yield* craftMethod('reset', () => set(0));
      yield* craftComputed('doubled', function* () {
        return (yield* state()) * 2;
      });
    });
  },
);

export const Counter = craftComponent(
  'Counter',
  () => [
    p(function* () {
      const { counter } = CounterView;
      return `Count: ${yield* counter()} (doubled: ${yield* counter.doubled()})`;
    }),
    button(
      'increment',
      { type: 'button', click: CounterView.counter.increment },
      'Increment',
    ),
  ],
).pipe(withProviders(() => [provideCounterView()]));
```

An app-wide service is `providedIn: 'global'`; another service consumes it by
yielding the member it needs:

```ts
import { craftMethod, craftService, state } from '@craft-ts/core';

const { Counter } = craftService(
  { name: 'Counter', providedIn: 'global' },
  function* () {
    yield* state('counter', 0, function* ({ update }) {
      yield* craftMethod('increment', () => update((value) => value + 1));
    });
  },
);

export const { CounterConsumer } = craftService(
  { name: 'CounterConsumer', providedIn: 'global' },
  function* () {
    yield* Counter.counter();
  },
);
```

Continue with the [getting-started guide](https://craft-ts.github.io/craft/learn), then explore:

- [Reactive primitives](https://craft-ts.github.io/craft/guide/state/local-state)
- [Services and dependency composition](https://craft-ts.github.io/craft/guide/app/craft-service)
- [Forms](https://craft-ts.github.io/craft/guide/forms)
- [Type-safe DI and routing](https://craft-ts.github.io/craft/guide/routing/setup)
- [Runnable examples](https://craft-ts.github.io/craft/resources/examples)
- [Migration tooling](https://craft-ts.github.io/craft/resources/migration)

## Repository structure

This repository is an npm workspace managed with Nx.

```text
apps/
├── demo/                       examples and integration checks
│                               (`architecture/` — static graph Vitest suite)
├── demo-ecommerce/             a storefront: server functions, Effect, behaviour
│                               proofs and mutation testing
├── demo-effect/                dedicated EffectTS + CraftTS examples
├── demo-ssr/                   server-side rendering and hydration
├── demo-stream/                typed streams and their observability
├── demo-terminal/              the same components rendered in a terminal
├── demo-with-server-function/  the server-function proof of concept
├── quickstart-effect/          minimal executable EffectTS starter
├── debug-session-dashboard/    browse and replay recorded debug sessions
├── log-server/                 @craft-ts/log-server — local JSONL log ingestion
├── framework-benchmark/        rendering compared with React, Vue, Svelte, Solid
├── performance-smoke/          CraftTS-only performance smoke (dev, prod, HMR)
├── docs/                       the documentation pages (Markdown) and their tests
└── docs-herbier/               the documentation site, drawn with @craft-ts/docs-ui
libs/
├── core/                @craft-ts/core — primitives, services, routing, forms;
│                        server functions in @craft-ts/core/server, the test
│                        harness in /testing, the dev tools in /devtools
├── component/           @craft-ts/component — the renderer and typed templates
├── stream/              @craft-ts/stream — typed streams
├── stream-effect/       @craft-ts/stream-effect — streams ⇄ Effect adapters
├── effect/              @craft-ts/effect — the Effect v4 bridge and adapters
├── style/               @craft-ts/style — the typed design system
├── style-testing/       @craft-ts/style-testing — the visual scenario matrix
│                        and the review application
├── attest/              @craft-ts/attest — the attestation ledger
├── i18n/                @craft-ts/i18n — type-safe, framework-independent i18n
├── i18n-effect/         @craft-ts/i18n-effect — the Effect adapter for i18n
├── dev-tools/           @craft-ts/dev-tools — codemods, ESLint rules, the graph,
│                        the `craft` binary
├── cli/                 @craft-ts/cli — the `craft-ts` binary
├── deploy/              @craft-ts/deploy — the deployment manifest and checks
├── deploy-alchemy/      @craft-ts/deploy-alchemy — the Alchemy provider
├── ui/                  the Herbier design system (not published)
├── docs-ui/             the documentation components (not published)
├── playwright-sessions/ Playwright fixture for debug sessions (not published)
└── test-type/           compile-time type test utilities (not published)
packages/
├── mcp/                    @craft-ts/mcp — docs and skills for coding agents
├── log-mcp/                @craft-ts/log-mcp — reads the local log store
├── function-registry-mcp/  @craft-ts/function-registry-mcp — the page surface
├── graph-mcp/              @craft-ts/graph-mcp — the dependency graph for agents
└── session-trace/          @craft-ts/session-trace — debug sessions as traces
tools/                      release, checks and generators of this repository
docs/                       design plans, benchmark reports and marketing drafts
                            (not the documentation site: see apps/docs)
```

### Local source references

The EffectTS v4 source is vendored at `.references/effect-ts` with `git
subtree` for exploring its implementation, types, tests, and examples.
`.references/manifest.json` records the pinned ref and resolved source SHA.
Refresh it with:

```bash
npm run update:references
```

The application continues to use the published npm packages from the
workspace dependencies; the subtree is read-only reference material only.

## Development

### Prerequisites

- Node.js 20.19+ (or 22.12+)
- npm

Install the exact dependency versions from the lockfile:

```bash
npm ci
```

### Run the project locally

Start the Craft demo:

```bash
npx nx serve demo
```

Start the dedicated EffectTS + CraftTS demo:

```bash
npx nx serve demo-effect
```

Start the typed streams demo (search, ticker, defect, stream trace):

```bash
npx nx serve demo-stream
```

Start the minimal EffectTS + CraftTS quickstart:

```bash
npx nx serve quickstart-effect
```

The quickstart runs at `http://localhost:4202` and is also the smallest CI
fixture for the Effect ESLint, EffectTS diagnostics and architecture rules.

The command serves all routes defined in `apps/demo/src/app/app.routes.ts`.
The demo's type checker runs alongside the Vite server. While it runs, a small
`Type checking in progress…` indicator appears at the top right of the page.
If the check fails, an overlay shows the error while the server remains
available for further investigation.

### Production mode

The `bootstrapCraft` and `startCraft` entry points explicitly select the
execution mode:

```ts
import { bootstrapCraft } from '@craft-ts/component';
import { craftAppConfig } from '@craft-ts/core';

const appConfig = craftAppConfig({ providers: [] }); // usually app/app.config.ts

bootstrapCraft({
  config: appConfig,
  mode: import.meta.env.DEV ? 'development' : 'production',
});
```

In `production` mode, Craft tracing and debug snapshot collection are disabled.
Rendering, SSR and hydration remain active. MCP bridges, log forwarding and
debugging tools should only be added through providers guarded by
`import.meta.env.DEV`.

To verify deployable bundles:

```bash
npm run production:check
```

Start the documentation site at `http://localhost:4420`:

```bash
npx nx serve docs-herbier
```

### Make a change

1. Find the relevant implementation under `libs/core/src/` or `libs/dev-tools/src/`.
2. Add or update focused tests next to the affected code.
3. Update the matching page under `apps/docs/`; the documentation is the reference for public behavior.
4. Add or update an example in `apps/demo/` when the change benefits from an executable use case.
5. Run the focused Nx targets while iterating, then run the full validation suite before opening a pull request.

Useful focused commands:

```bash
npx nx test craft-ts-core
npx nx lint craft-ts-core
npx nx build craft-ts-core
npx nx test docs
npx nx build docs-herbier
npx nx architecture demo
```

`npx nx architecture demo` runs the Vitest suite in `apps/demo/architecture/`.
See [apps/demo/README.md](apps/demo/README.md) for the commands and the rules
it imports.

Inspect all targets available for a project with:

```bash
npx nx show project craft-ts-core
```

### Review a visual change

Visual attestation records a human judgement about a rendering and carries it
forward until the rendering itself changes. Two caches decide two different
things, and confusing them is the mistake the system exists to prevent: a code
fingerprint decides whether to **re-run** a capture, and an evidence hash decides
whether to **ask a person**. Code that moves without changing the render carries
its verdict forward; a render that changes goes back to a human.

From the repository root, capture the evidence from the real demo route:

```bash
npm run attest:visual:capture
```

The capture starts the demo automatically when `BASE_URL` is not set. It writes
all the artefacts needed for review into `.craft/runs/`:

- `design-system.json`: the portable visual report;
- `design-system-*.png`: screenshots;
- `design-system-*.snapshot.html`: frozen documents used by the reviewer.

To use another report path, set `CRAFT_VISUAL_REPORT` for all commands:

```bash
CRAFT_VISUAL_REPORT=.craft/runs/my-run.json npm run attest:visual:capture
```

Check the queue before opening it:

```bash
npm run attest:visual:status
```

Then open the visual review application:

```bash
npm run attest:visual:review
```

The equivalent source-checkout command, useful when the report is not at the
default path, is:

```bash
npx tsx libs/cli/src/bin/craft-ts.ts attest review \
  --kind visual \
  --report .craft/runs/design-system.json \
  --tsconfig apps/demo/tsconfig.graph.json
```

It serves a queue on `http://127.0.0.1:4320`, one card per decision. Each card
shows the page as it was measured — a frozen, script-free copy, re-measured on
your machine and reported if it disagrees with the evidence — beside the
screenshot. `j`/`k` move, `a` accepts, `n` accepts with a note, `r` rejects.

The review refuses to start when the stored report was written by a different
collector:

```
visual report: '…#base' does not contain a layout digest v1.
```

That means the digest version moved; re-run the capture above and the report is
current again.

The rest of the command line — what is current, what carried forward, why a
subject came back, and what moved while belonging to no subject at all:

```bash
npx tsx libs/cli/src/bin/craft-ts.ts attest --help
```

The unified Attestation DevTool combines visual captures with template
obligations. It is the convenient entry point when both kinds of documents
should be reviewed together:

```bash
npm run attest:devtools
```

The review application is itself attestable. Its capture and review run as two
separate sessions so it never mutates the queue it is currently freezing:

```bash
npm run attest:review-app:capture
npm run attest:review-app:status
npm run attest:review-app:review
```

See [the attestation application workflow](libs/style-testing/attestation-app/README.md)
for the captured states, artefacts, custom report path, and the confirmed
**Regenerate all evidence** action available inside the DevTool.

Template obligations can also be generated and inspected without a browser
capture. Their proof objects are stored in `.craft/evidence/`:

```bash
npm run attest:templates:status
npx tsx libs/cli/src/bin/craft-ts.ts attest review \
  --kind template \
  --tsconfig apps/demo/tsconfig.graph.json
```

[apps/docs/guide/style/attestation.md](apps/docs/guide/style/attestation.md)
explains what is attested and why it is a layout digest rather than a
screenshot.

### Validate before submitting

Run the same core checks as CI (`.github/workflows/ci.yml`):

```bash
npx nx format:check
node --test tools/release.test.mjs tools/release-local.test.mjs
npx nx affected -t lint typecheck typecheck-spec test build
```

The behaviour ratchet (`.github/workflows/behaviors.yml`) also runs the
architecture suites of every project: `npx nx run-many -t architecture`.

To automatically format changed files first:

```bash
npx nx format:write
```

### Documentation contributions

Documentation pages live in `apps/docs/` and the site is built by `apps/docs-herbier`, whose sidebar is `apps/docs-herbier/src/server/site.ts`.

When documenting a public API:

- place the page in the matching folder: `learn/` for the tutorial, `guide/<domain>/` for a topic (`state`, `reactivity`, `app`, `components`, `forms`, `routing`, `style`, `i18n`, `testing`, `deployment`, `advanced`, …), `reference/` for the API index, and `resources/` for examples and migration;
- show the relevant import statement;
- favor complete, compilable examples;
- add the page to the sidebar in `apps/docs-herbier/src/server/site.ts` when necessary;
- run both `npx nx test docs` and `npx nx build docs-herbier`.

## Releases

Every `@craft-ts/*` package listed above is released together, from one local
command, under a single version and Git tag. `releasePackages` in
[`tools/release.mjs`](tools/release.mjs) is the source of truth for that list;
see [RELEASING.md](RELEASING.md). The command versions and builds the packages, publishes to npm, deploys the
built documentation, and synchronizes the main StackBlitz demo plus the
dedicated frontend EffectTS demo:

```bash
npm run release:local -- patch
npm run release:local -- minor
npm run release:local -- major
```

An exact version, including a prerelease, is also accepted:

```bash
npm run release:local -- 0.6.0-beta.3
```

Beta releases use an explicit `-beta.N` version. Increment `N` for each beta;
the command automatically publishes it under the npm `beta` dist-tag and marks
the GitHub Release as a prerelease.

See [RELEASING.md](RELEASING.md) for the required sibling workspaces, safe
preview, authentication, supported versions, and recovery guidance.

## Contributing

Bug reports, design discussions, documentation improvements, and pull requests are welcome. For substantial API changes, open a [discussion](https://github.com/craft-ts/craft-ts/discussions) or an [issue](https://github.com/craft-ts/craft-ts/issues) first so the intended behavior can be agreed before implementation.

## License

MIT © Romain Geffrault
