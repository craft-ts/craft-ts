import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { runArchitectureMigration } from '../architecture/migrate-architecture.js';

// The `@craft-ts/*` packages are released as one group: a starter asks for the
// release of the dev-tools that generate it. The relative path is the same from
// the sources and from the built package.
export const CRAFT_TS_STARTER_VERSION = `^${
  (
    JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../package.json'), 'utf8'),
    ) as { version: string }
  ).version
}`;
export const EFFECT_V4_VERSION = '^4.0.0-rc.112';

export type CreateAgent = 'codex' | 'cursor' | 'claude-code' | 'cloud-code';
export type CreateMode = 'effect' | 'plain';

export type FrontendRuntime = 'plain' | 'effect';
export type BackendRuntime = 'none' | 'promise' | 'effect';
export type WorkspaceKind = 'standalone' | 'nx';
export type CreateAttestationMode = 'manual' | 'ai';
export type CreateViewport = {
  readonly width: number;
  readonly height: number;
};
export type CreateAttestationConfig = {
  readonly mode: CreateAttestationMode;
  readonly viewports: Readonly<Record<string, CreateViewport>>;
  /** Component-level visual tests, also called visual hotspots. */
  readonly visualTests: boolean;
};
/** Vendored repositories provide agent context; application dependencies stay on npm. */
export type ReferenceMode = 'context';

export type StarterConfig = {
  /** Legacy input only. Templates use the explicit runtime axes. */
  readonly mode?: CreateMode;
  readonly frontendRuntime: FrontendRuntime;
  readonly backendRuntime: BackendRuntime;
  readonly workspace: {
    readonly kind: WorkspaceKind;
    readonly projectName: string;
    readonly rootDir: string;
  };
  readonly i18n: {
    readonly enabled: boolean;
    readonly locales: readonly string[];
    readonly defaultLocale: string;
    readonly validation: 'strict' | 'loose';
  };
  readonly designSystem: 'none' | 'basic';
  readonly attest: boolean;
  readonly attestation: CreateAttestationConfig;
  readonly references: {
    readonly craftTs: boolean;
    readonly effectTs: boolean;
    readonly mode: ReferenceMode;
    readonly craftTsRef: string;
    readonly effectTsRef: string;
  };
  readonly agents: readonly CreateAgent[];
  readonly demoPages: boolean;
  readonly domain: string;
};

export type CreateProjectOptions = {
  readonly directory: string;
  readonly rootDir?: string;
  readonly mode?: CreateMode;
  readonly frontendRuntime?: FrontendRuntime;
  readonly backendRuntime?: BackendRuntime;
  readonly effectScope?: 'none' | 'frontend' | 'backend' | 'both';
  readonly agents?: readonly CreateAgent[];
  readonly force?: boolean;
  readonly locales?: readonly string[];
  readonly defaultLocale?: string;
  readonly i18n?: 'strict' | 'loose' | 'none';
  readonly i18nEnabled?: boolean;
  readonly designSystem?: 'none' | 'basic';
  /** Generate the opt-in attestation workflow (default: false). */
  readonly attest?: boolean;
  /** Configure the generated visual attestation workflow. */
  readonly attestation?: {
    readonly mode?: CreateAttestationMode;
    /** Empty means that application happy paths are not captured. */
    readonly viewports?: Readonly<Record<string, CreateViewport>>;
    readonly visualTests?: boolean;
  };
  readonly workspace?: WorkspaceKind;
  readonly references?: 'none' | 'craft-ts' | 'all';
  readonly referenceMode?: ReferenceMode;
  readonly craftTsRef?: string;
  readonly effectTsRef?: string;
  readonly cloneCraftTs?: boolean;
  readonly cloneEffectTs?: boolean;
  /** Release runner override; normal users should leave this unset. */
  readonly packageVersion?: string;
  /** Generate the explanatory demo pages (default: true). */
  readonly demoPages?: boolean;
  /** Domain/feature name used when demo pages are disabled. */
  readonly domain?: string;
};

export type CreateProjectResult = {
  readonly directory: string;
  readonly mode: CreateMode;
  readonly frontendRuntime: FrontendRuntime;
  readonly backendRuntime: BackendRuntime;
  readonly config: StarterConfig;
  readonly agents: readonly CreateAgent[];
  readonly changedFiles: readonly string[];
};

const DEFAULT_AGENTS: readonly CreateAgent[] = ['codex'];

/** The creation flow starts with the three screen families most projects need. */
export const DEFAULT_CREATE_VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  tablet: { width: 834, height: 1112 },
  desktop: { width: 1440, height: 1000 },
} as const;

const GENERATED_GITIGNORE = `node_modules/
dist/
coverage/
.vite/
playwright-report/
test-results/
craft-dependency-graph.*
.DS_Store
`;

/**
 * Reminds an agent that the dependency graph answers structural questions.
 *
 * The failure it addresses is not a missing tool but an old habit: an agent
 * greps for a name instead of asking the graph, and never sees the relations
 * the type checker already proved.
 *
 * Advisory by construction — it prints `additionalContext` and exits 0, so the
 * search always runs — and it speaks once per session: a reminder attached to
 * every Grep becomes noise, and noise gets switched off.
 */
const GRAPH_FIRST_HOOK_SCRIPT = `#!/usr/bin/env node
import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Each agent spells context injection differently, so the caller passes the
// flavour and the message stays written once.
const FORMAT = process.argv[2] === undefined ? 'claude' : process.argv[2];

function envelope(eventName, message) {
  if (FORMAT === 'cursor') return { additional_context: message };
  if (FORMAT === 'codex' || FORMAT === 'gemini') {
    return {
      hookSpecificOutput: { hookEventName: eventName, additionalContext: message },
    };
  }
  return {
    hookSpecificOutput: { hookEventName: eventName },
    additionalContext: message,
  };
}

const chunks = [];
process.stdin.on('data', (chunk) => chunks.push(chunk));
process.stdin.on('end', () => {
  let sessionId = 'unknown';
  let eventName = FORMAT === 'claude' ? 'PreToolUse' : 'SessionStart';
  try {
    const event = JSON.parse(chunks.join(''));
    if (typeof event.session_id === 'string') sessionId = event.session_id;
    if (typeof event.hook_event_name === 'string') eventName = event.hook_event_name;
  } catch {
    sessionId = 'unknown';
  }

  // Claude Code fires this before every Grep and Glob; the other agents fire it
  // once, when the session starts. Only the repeated one needs a marker.
  if (FORMAT === 'claude') {
    const marker = join(
      tmpdir(),
      'craft-graph-hint-' + sessionId.replace(/[^A-Za-z0-9_-]/g, '') + '.marker',
    );
    if (existsSync(marker)) process.exit(0);
    try {
      writeFileSync(marker, '');
    } catch {
      // A read-only temp directory only costs a repeated reminder.
    }
  }

  const message = [
        'This project exposes its CraftTS dependency graph through the',
        'craft-ts-graph MCP server. To find where a route, component, service or',
        'primitive lives, what it depends on, what a change can break, or how two',
        'of them are connected, graph.search, graph.node and graph.impact answer',
        'with relations proven by the type checker, each with its file and line.',
        'Run npm run graph once to make those answers instant.',
    'Text search remains the right tool for configuration and for code the',
    'graph does not model.',
  ].join(' ');

  process.stdout.write(JSON.stringify(envelope(eventName, message)));
  process.exit(0);
});
`;

/**
 * Where each agent accepts context without blocking.
 *
 * Claude Code is the only one that can speak before a search, so it hooks
 * Grep and Glob. Codex, Gemini and Cursor only accept context at the start of
 * a session — their before-tool events can deny a call but not annotate it —
 * so they say it once, up front, which is also what keeps it quiet.
 */
const CLAUDE_GRAPH_HOOK_SETTINGS = {
  hooks: {
    PreToolUse: [
      {
        matcher: 'Grep|Glob',
        hooks: [
          {
            type: 'command',
            command:
              'node "${CLAUDE_PROJECT_DIR}/.claude/hooks/graph-first.mjs" claude',
            timeout: 10,
          },
        ],
      },
    ],
  },
};

const CODEX_GRAPH_HOOK_SETTINGS = {
  hooks: {
    SessionStart: [
      {
        matcher: 'startup',
        hooks: [
          {
            type: 'command',
            command:
              'node "$(git rev-parse --show-toplevel)/.codex/hooks/graph-first.mjs" codex',
            timeout: 10,
            statusMessage: 'Reading the CraftTS graph tools',
          },
        ],
      },
    ],
  },
};

const GEMINI_GRAPH_HOOK_SETTINGS = {
  hooks: {
    SessionStart: [
      {
        matcher: 'startup',
        hooks: [
          {
            name: 'craft-ts-graph',
            type: 'command',
            command:
              'node "$GEMINI_PROJECT_DIR/.gemini/hooks/graph-first.mjs" gemini',
            // Gemini counts this timeout in milliseconds.
            timeout: 10000,
          },
        ],
      },
    ],
  },
};

const CURSOR_GRAPH_HOOKS = {
  version: 1,
  hooks: {
    sessionStart: [
      {
        command: 'node ./.cursor/hooks/graph-first.mjs cursor',
        timeout: 10,
      },
    ],
  },
};

const GRAPH_AGENT_SKILL = `---
name: craft-ts-graph-mcp
description: Answer architecture questions about this project from its static CraftTS dependency graph, through the graph MCP server (graph.* tools). Use when asked where a route, component, service or primitive lives and what it depends on; what a change can break; how two nodes are connected; which code is complex, central or uncovered; or why an architecture rule fails.
---

# CraftTS graph MCP

\`.mcp.json\` registers \`craft-ts-graph\`. The server answers from the same static
analysis as the architecture suite: routes, components, services, primitives and
the proven relations between them. No application has to be running.

Run \`npm run graph\` once: it writes \`craft-dependency-graph.json\` (plus the
Markdown report and the HTML explorer). Without it the server analyses the
TypeScript program on its first call, which takes seconds on a real project.

Prefer these tools over grepping the sources: a relation here is proven by the
type checker or the AST, and carries the file and line that established it.

## Start with graph.status

It reports where the graph came from, when it was built, the node counts per
kind and the diagnostics. Then read \`stale\` in **every** answer:

- \`false\`: the graph matches the sources.
- \`true\`: a source file changed after the graph was built. Call
  \`graph.rebuild\` before answering about recent code, and say that you did.
- \`unknown\`: no tsconfig was found to compare with. Say the freshness could not
  be checked.

## Chain the tools

- "Where is X, what does it use?" — \`graph.search\`, then \`graph.node\` with the
  id it returned. Ask for \`includeSource\` only when the relations are not enough.
- "What breaks if I change X?" — \`graph.impact\`, narrowed with \`kind\` to answer
  "which pages?".
- "How is A connected to B?" — \`graph.path\`. \`reachable: false\` means no chain
  in that direction; try the other one before concluding.
- "What surrounds X?" — \`graph.neighbors\`, \`depth\` 1 first.
- "Where is the risk?" — \`graph.hotspots\`, with \`churnSince\` for recent activity.
- "Is the architecture sound?" — \`graph.violations\`, or \`graph.report\` for the
  whole picture.

## Read the answers faithfully

- Quote the \`proof\` location when you state a dependency.
- A metric that is absent is **unknown, not zero**: a node without a source
  range was never measured. Never call it simple or uncovered.
- \`graph.impact\` follows what can change a node's output, not every file that
  mentions its name.
- \`graph.node\` on a shared label answers \`ambiguous: true\` with candidates:
  pick by \`kind\` or \`location\` instead of guessing.
- Every list reports \`total\` and \`truncated\`: say so rather than presenting a
  truncated list as complete.

## Environment

\`CRAFT_GRAPH_FILE\`, \`CRAFT_GRAPH_TSCONFIG\` (defaults to \`tsconfig.app.json\`),
\`CRAFT_GRAPH_COVERAGE\` (an Istanbul \`coverage-final.json\`, for coverage per node
and per route), \`CRAFT_GRAPH_DOCS\` (Markdown globs) and \`CRAFT_GRAPH_READONLY\`
(hides \`graph.rebuild\`) are set in the \`.mcp.json\` entry when needed.
`;

export const GRAPH_MCP_PACKAGE = '@craft-ts/graph-mcp';
export const GRAPH_MCP_SERVER_NAME = 'craft-ts-graph';
export const GRAPH_MCP_SERVER_ENTRY = {
  command: 'npx',
  args: ['craft-ts-graph-mcp'],
};
export const GRAPH_SCRIPTS: Readonly<Record<string, string>> = {
  graph:
    'craft-graph --project tsconfig.app.json --root . --out craft-dependency-graph --format all',
  'graph:mcp': 'craft-ts-graph-mcp',
};
export const GRAPH_GITIGNORE_ENTRY = 'craft-dependency-graph.*';

/** The directory each agent owns, used to recognise the agents a project uses. */
export const AGENT_MARKER_DIRECTORIES: Readonly<Record<CreateAgent, string>> = {
  codex: '.agents',
  cursor: '.cursor',
  'claude-code': '.claude',
  'cloud-code': '.gemini',
};

export type GraphAgentFiles = {
  /** Files this tooling owns and may overwrite. */
  readonly documents: Readonly<Record<string, string>>;
  /** The agent's hook configuration, merged rather than overwritten. */
  readonly hookConfig?: {
    readonly file: string;
    readonly value: Record<string, unknown>;
  };
};

/**
 * The graph skill and hook for one agent.
 *
 * Shared with `craft agents sync`, so an existing project can receive exactly
 * what `craft create` writes today without regenerating anything else.
 */
export function graphAgentFiles(agent: CreateAgent): GraphAgentFiles {
  if (agent === 'codex') {
    return {
      documents: {
        '.agents/skills/craft-ts-graph-mcp/SKILL.md': GRAPH_AGENT_SKILL,
        '.codex/hooks/graph-first.mjs': GRAPH_FIRST_HOOK_SCRIPT,
      },
      hookConfig: {
        file: '.codex/hooks.json',
        value: CODEX_GRAPH_HOOK_SETTINGS,
      },
    };
  }
  if (agent === 'cursor') {
    return {
      documents: {
        '.cursor/skills/craft-ts-graph-mcp/SKILL.md': GRAPH_AGENT_SKILL,
        '.cursor/hooks/graph-first.mjs': GRAPH_FIRST_HOOK_SCRIPT,
      },
      hookConfig: { file: '.cursor/hooks.json', value: CURSOR_GRAPH_HOOKS },
    };
  }
  if (agent === 'claude-code') {
    return {
      documents: {
        '.claude/skills/craft-ts-graph-mcp/SKILL.md': GRAPH_AGENT_SKILL,
        '.claude/hooks/graph-first.mjs': GRAPH_FIRST_HOOK_SCRIPT,
      },
      hookConfig: {
        file: '.claude/settings.json',
        value: CLAUDE_GRAPH_HOOK_SETTINGS,
      },
    };
  }
  return {
    documents: {
      '.gemini/skills/craft-ts-graph-mcp/SKILL.md': GRAPH_AGENT_SKILL,
      '.gemini/hooks/graph-first.mjs': GRAPH_FIRST_HOOK_SCRIPT,
    },
    hookConfig: {
      file: '.gemini/settings.json',
      value: GEMINI_GRAPH_HOOK_SETTINGS,
    },
  };
}

function graphAgentTemplates(agent: CreateAgent): Record<string, string> {
  const { documents, hookConfig } = graphAgentFiles(agent);
  return {
    ...documents,
    ...(hookConfig ? { [hookConfig.file]: json(hookConfig.value) } : {}),
  };
}

const BASE_AGENT_SKILL = `---
name: craft-ts-project
description: Build and evolve a framework-independent CraftTS application with typed reactivity, routing, API boundaries, lint and architecture contracts. Use when adding or reviewing CraftTS state, queries, mutations, components, routes, tests, or project structure.
---

# CraftTS project

This project uses CraftTS without Angular. The renderer is @craft-ts/component,
the reactive runtime is @craft-ts/core, and the application entry point is
bootstrapCraft.

## Workflow

1. Read the existing component, route and API boundary before editing.
2. Use query for server reads, mutation for writes, and CraftHttpClient
   for transport. Yield every Craft reader.
   Put CraftHttpClient calls directly in the owning query, mutation, or
   asyncProcess loader;
   never hide remote work in craftMethod and never silence loader typing with
   an \`as PromiseLike<...>\` assertion.
   Do not add explicit parameter or return annotations to loaders (for example
   \`{ params: string }\` or \`Generator<...>\`): let the resource infer its
   contract from \`params\`, \`method\`, and the yielded operation.
   Resource loaders are generator functions (\`function*\`) and must return
   their final value from the generator. Never make a query, mutation, or
   asyncProcess loader \`async\` and never return a native Promise from it:
   use \`yield*\` for each Craft request or other yieldable operation.
3. Put the state needed to restore the current view in the URL: selected
   item, applied search, filters, sort or page. Read that route-owned value in
   the view and its loader. Keep input drafts and transient suggestions local.
4. In template event handlers, emit one source$ event and let query, mutation
   and state react through on$. Do not chain imperative Craft actions there.
    Bind a lone live input to its state and write through one craftMethod. Use
    insertForm for form validation or typed submit; an entirely local submit
    can emit a source$ event without introducing a mutation.
    In editable lists, use the same stable ID for forNode track and for writes;
    never bind a field by row index when rows can move. Use insertForm with an
    identifier for a root array and insertSelectFormTree with an identifier for a
    nested array; bind selected leaves with CraftFieldDirective.
    When a form commits a draft on submit, bind its fields with insertForm and
    CraftFieldDirective. Keep native submit for local actions; use insertFormSubmit
    to connect a mutation. A lone live input does not require a form.
5. Use craftComponent, craftRoutes, ComponentDepsOf and the route DI proof;
   do not introduce Angular decorators or inject().
6. Keep translations in src/i18n/catalog.ts. Add locales with
   defineLocaleLike and project-specific tokens in project-tokens.ts.
   @craft-ts/i18n integrates with CraftTS: a token may resolve a service or
   parse its parameter with a Standard Schema. Do not import Effect for plain
   translations. Run npm run i18n:check and npm run i18n:test after changes.
7. Style only through @craft-ts/style. There is no global stylesheet, no
   component CSS and no inline style: element defaults and the app shell live
   in src/app/app.style.ts (craftGlobalStyles, craftStyles), the design system
   in src/app/ui/, and a component's own rules in a *.style.ts next to it. A
   deliberate bypass is an eslint-disable with its reason, or an entry in
   architecture/waivers.ts; both are listed for a decision in Review Attest.
   A sheet may import @craft-ts/style vocabulary and nothing else; the build plugin
   evaluates it in Node. Static variation goes to a class the emitter wrote
   at build time; dynamic variation goes through a typed custom property.
   Never build a class string at render time and never bind class to a
   template literal or a function: the template sets one constant class and a
   data-* attribute, and the variant is an axis. For a local style variant,
   put the axis attribute on the same element as the class. A class assembled in the
   browser is a visual state nothing recorded, which is what no-raw-class,
   no-free-has, no-raw-css-value and style-file-boundary exist to prevent.
   Components read theme variables, never palette tokens directly. Name
   palettes with definePalette('name', spec), and model hover with
   when(interaction.hover, [...]) while declaring interaction in the sheet's
   axes budget; a hand-written :hover is invisible to static scenarios.
   Run npm run style:check after changing a
   colour, background, font metric, template class, theme or visual axis. It
   proves WCAG AA text contrast from the style dump and template graph without
   a browser. Do not leave --allow-indeterminate in CI, do not treat an
   uncovered ESLint path as analysed, and do not describe this text-contrast
   proof as a complete accessibility audit.
8. Run the focused test, then npm run lint and fix every lint error before
   continuing. Keep derived values on their owning Craft primitive, read
   reactive values through the documented bindings, give every button an
   explicit type, and declare Node globals in Node-only scripts. Then run
   npm run typecheck and npm run architecture; run npm run e2e only after
   those checks pass and only when the browser flow changed.
9. Keep the generated development surface enabled: 'npm run logs:server'
   stores Craft 'Console.*' entries locally, 'npm run logs:mcp' exposes them
   to an MCP client, 'npm run graph:mcp' answers architecture questions from
   the static dependency graph (nodes, paths, impact, hotspots, violations),
   and 'npm run registry:mcp' exposes the named page surface.
   Do not replace 'Console.*' with raw 'console.*' when an entry must be
   searchable through the log MCP server.

## Declarative review

Review new and changed reactive code with the general craft-ts skill's
Declarative review (get_skill). Use craftRules.configs.declarative alongside
this project's normal ESLint config, without --fix. If it is not enabled,
append the preset in a temporary flat-config overlay and lint the changed
source. Fix safe simplifications or record why the current behavior is needed.
These are advisory warnings; keep the normal lint and CI gates separate.

## Architecture tests

The architecture/ suite is a graph-wide contract, not feature-level TDD. It
checks invariants such as one owner per HTTP endpoint, no dependency cycles,
declarative reactive code, named interactive elements and armed route DI.
Run it after each structural change. Do not add an architecture it() merely
because a new feature was added. Add a new rule only when a product invariant
must prevent a recurring graph smell and no baseline helper covers it.

The catalog is generated by architecture/load-graph.ts; never hand-edit
architecture/catalog.ts.
`;

const EFFECT_AGENT_SKILL = `---
name: craft-ts-effect-v4
description: Build the Effect v4 integration of a framework-independent CraftTS project with typed services, Layers, queryEffect and Effect diagnostics. Use when editing an Effect-enabled starter or introducing Effect domain code.
---

# CraftTS + Effect v4

This project deliberately uses Effect v4 (effect@${EFFECT_V4_VERSION}) and
@craft-ts/effect. Keep the boundary explicit:

- domain operations return Effect.Effect and depend on Context.Service;
- production implementations are supplied by Layer;
- UI data loading uses queryEffect, never a component-side runPromise;
- remote reads and writes belong directly in the corresponding queryEffect or
  mutationEffect loader; never wrap CraftHttpClient in craftMethod or cast the
  loader result with \`as PromiseLike<...>\`;
- route-visible filters, search, sort and pagination use route-level
  queryParams;
- template event handlers emit one source$ event and let query, mutation and
  state react through on$ instead of chaining imperative method calls;
- installCraftEffectBridge() is installed once at bootstrap;
- never use JavaScript try/catch inside Effect.gen; model failures with Effect's
  error channel and combinators such as Effect.result;
- use return yield* for terminal effects such as Effect.fail, Effect.die and
  Effect.interrupt;
- use Effect.fnUntraced for reusable functions whose body only wraps
  Effect.gen; keep Effect.gen for inline composition and one-off programs;
- define Context.Service contracts with the class syntax;
- run npm run effect-check after changing an Effect generator, service or
  Layer, then run the architecture suite.

Do not silently replace Effect v4 APIs with v3 examples. Confirm a symbol in
the installed package before using it.
`;

function referenceAgentGuidance(config?: StarterConfig): string {
  if (!config || (!config.references.craftTs && !config.references.effectTs))
    return '';
  const root =
    config.workspace.kind === 'nx' ? '../../.references' : '.references';
  const entries = [
    config.references.craftTs
      ? `- CraftTS source: \`${root}/craft-ts\` (library code in \`libs/*/src\`, working examples in \`apps/demo*\`, documentation in \`apps/docs\`)`
      : '',
    config.references.effectTs
      ? `- EffectTS source: \`${root}/effect-ts\`\nRead \`${root}/effect-ts/.patterns/effect.md\` for the Effect library patterns.`
      : '',
  ].filter(Boolean);
  return `
## Local source references (consult BEFORE writing code)

The following repositories are vendored with git subtree and are the source of
truth for how CraftTS and EffectTS work:
${entries.join('\n')}

**Mandatory.** Do not write CraftTS code from memory or from generic
TypeScript habits: the API is specific (generator loaders, yielded readers,
typed exceptions) and guessing it produces code that compiles badly or runs
wrongly. Before writing or changing code that uses a CraftTS or EffectTS
primitive (query, mutation, component, route, service, style, i18n, server
function, stream, Effect layer...):

1. Search the references first (\`grep -rn "<primitive>" ${root}/craft-ts/libs ${root}/craft-ts/apps\`)
   and open the implementation, its \`.spec.ts\` files and the closest demo
   in \`${root}/craft-ts/apps/demo*\`.
2. Copy the idiom of that example; do not invent a signature, an option or an
   import path. If a symbol is not found in the references or in the installed
   package, do not use it.
3. When the compiler or a lint rule rejects your code, read the reference
   before retrying a variation.

Say which reference file you relied on when you explain a non-trivial change.
These directories are read-only: do not edit them unless explicitly asked.
The application must always import CraftTS and EffectTS from the npm
dependencies declared in \`package.json\`; do not add TypeScript, Vite or
package \`file:\` aliases to these references.
`;
}

function agentsMd(
  mode: CreateMode,
  config?: StarterConfig,
  projectSkillPath = '.agents/skills/craft-ts-project/SKILL.md',
): string {
  const frontend =
    config?.frontendRuntime ?? (mode === 'effect' ? 'effect' : 'plain');
  const backend = config?.backendRuntime ?? 'none';
  const i18n = config?.i18n.enabled ?? true;
  const designSystem = config?.designSystem !== 'none';
  const attestation = config?.attestation;
  const effectFrontend = frontend === 'effect';
  const effectBackend = backend === 'effect';
  const effect = effectFrontend || effectBackend;
  const effectSkillPaths = (config?.agents ?? []).map((agent) =>
    agent === 'codex'
      ? '.agents/skills/craft-ts-effect-v4/SKILL.md'
      : agent === 'cursor'
        ? '.cursor/skills/craft-ts-project/SKILL.md'
        : agent === 'claude-code'
          ? '.claude/skills/craft-ts-effect-v4/SKILL.md'
          : '.gemini/skills/craft-ts-effect-v4/SKILL.md',
  );
  const effectSkillLine = effectSkillPaths.length
    ? `Read the Effect-specific guidance in ${effectSkillPaths.map((path) => `\`${path}\``).join(', ')}.`
    : 'Use the Effect v4 guidance in the project documentation when adding Effect code.';
  const verify = [
    'npm run lint',
    'npm run typecheck',
    'npm run typecheck-spec',
    ...(i18n ? ['npm run i18n:check', 'npm run i18n:test'] : []),
    'npm run style:check',
    ...(backend !== 'none' ? ['npm run server:test'] : []),
    ...(effect ? ['npm run effect-check'] : []),
    'npm test',
    'npm run architecture',
    'npm run typecheck-architecture',
    'npm run build',
  ];
  const effectGuidance = effect
    ? `
## Effect boundary

${effectFrontend ? '- Effect v4 is enabled in the browser; use `queryEffect` and the installed Craft Effect bridge.' : '- The browser runtime is plain; keep Effect imports out of browser components.'}
${effectBackend ? '- Effect v4 is enabled on the backend; keep server Effects in `src/server/`, provide services through `Layer`, and run `npm run effect-check` after changes.' : '- The backend does not use Effect; do not add Effect dependencies or server Effects unless the runtime choice changes.'}
${effectSkillLine}
`
    : `
## Effect boundary

Effect is not selected in this starter. Keep the application on the plain
CraftTS runtime and do not add Effect imports or dependencies incidentally.
`;
  return `# CraftTS project

This project was created with \`craft create\`. Treat this file as the project
guide for coding agents: it records the selected runtime and feature surfaces.

## Selected configuration

- Frontend runtime: **${frontend}**
- Backend runtime: **${backend}**
- Type-safe i18n: **${i18n ? 'enabled' : 'disabled'}**
- Design system: **${designSystem ? 'enabled' : 'disabled'}**
- Styling: **@craft-ts/style**, the only way to style a component
- Starter surface: **${config?.demoPages === false ? 'domain-first' : 'demo pages'}**
${
  config?.attest
    ? `- Attestation: **${attestation?.mode ?? 'manual'}**, ${Object.keys(attestation?.viewports ?? {}).length} application viewport(s), template obligations **disabled**, visual hotspot tests **${attestation?.visualTests ? 'enabled' : 'disabled'}**`
    : '- Attestation: **disabled**'
}

${config?.demoPages === false ? 'The starter is already domain-first.' : 'Before starting product development, run `npm run reset:starter` to remove the explanatory demo pages and keep only the first domain feature.'}

Read \`${projectSkillPath}\` before changing application
code. ${i18n ? 'Translation keys live in `src/i18n/`; run `npm run i18n:check` and `npm run i18n:test` after changes.' : 'This starter has no i18n surface; do not add translation files unless the project configuration changes.'}
${referenceAgentGuidance(config)}
${effectGuidance}

${
  config?.attest
    ? `## Attestation

The attestation choices are recorded in \`.craft/starter.json\` and the typed
\`review-attest.config.ts\`. Add project-specific viewport entries there when a
new screen family matters. In **ai** mode, a coding agent may run the capture,
inspect the review application and prepare the evidence; verdicts should still
be recorded explicitly with \`craft-ts attest renew\` so the ledger remains auditable.`
    : ''
}

## Workflow

Use Craft primitives and yield every Craft reader. Keep the browser, server and
transport boundaries aligned with the selected runtimes. The architecture
suite is a graph contract: run \`npm run architecture\` after structural
changes, and do not add a test per feature or a rule for a smell already
covered by the baseline helpers.

## Stability

A page that loops fails nothing: it keeps drawing while it re-instantiates,
reloads or hammers one URL. Give every routed page a test that mounts it and
counts, \`expectRouteToSettle(routes, '/path')\` from
\`@craft-ts/component/testing\`, and name each looping \`asyncProcess\` in its
\`budget.perKey\`. A loop driven by \`yield*\` must suspend on \`craftSleep\`.
In development, \`provideCraftLoopGuard()\` reports a suspected loop on the
console and in the page. A server endpoint needs its own latency budget, measured
on a data set the size of production, not on fixtures.

## Verification

Run the checks relevant to this generated configuration:

${verify.map((command) => `- \`${command}\``).join('\n')}
`;
}

const AGENTS_MD = agentsMd;

type TemplateContext = {
  readonly projectName: string;
  readonly config: StarterConfig;
  readonly mode: CreateMode;
  readonly locales: readonly string[];
  readonly defaultLocale: string;
  readonly i18nStrict: boolean;
  readonly packageVersion?: string;
};

function slugForGeneratedDomain(value: string | undefined): string {
  const slug = (value ?? 'feature')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return slug || 'feature';
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function normaliseCreateViewports(
  viewports: Readonly<Record<string, CreateViewport>> | undefined,
): Readonly<Record<string, CreateViewport>> {
  const selected = viewports ?? DEFAULT_CREATE_VIEWPORTS;
  if (
    typeof selected !== 'object' ||
    Array.isArray(selected) ||
    selected === null
  ) {
    throw new Error('Attestation viewports must be an object.');
  }
  for (const [name, viewport] of Object.entries(selected)) {
    if (
      !name.trim() ||
      !Number.isInteger(viewport?.width) ||
      viewport.width < 1 ||
      !Number.isInteger(viewport?.height) ||
      viewport.height < 1
    ) {
      throw new Error(
        `Invalid attestation viewport '${name}': expected a name and positive integer dimensions.`,
      );
    }
  }
  return Object.fromEntries(
    Object.entries(selected).map(([name, viewport]) => [name.trim(), viewport]),
  );
}

function packageJson(context: TemplateContext): string {
  const effectFrontend = context.config.frontendRuntime === 'effect';
  const effectBackend = context.config.backendRuntime === 'effect';
  const hasEffect = effectFrontend || effectBackend;
  const hasI18n = context.config.i18n.enabled;
  const hasAttest = context.config.attest;
  const hasVisualCapture =
    hasAttest && Object.keys(context.config.attestation.viewports).length > 0;
  const regenerateOption = hasVisualCapture
    ? ' --regenerate-script attest:capture'
    : '';
  const attestReport = '${CRAFT_ATTEST_REPORT:-.craft/runs/attest.json}';
  const hasServer = context.config.backendRuntime !== 'none';
  const packageVersion = context.packageVersion ?? CRAFT_TS_STARTER_VERSION;
  const craftPackage = (): string => packageVersion;
  const effectPackage = EFFECT_V4_VERSION;
  return json({
    name: context.projectName,
    private: true,
    type: 'module',
    engines: { node: '>=20.19.0' },
    scripts: {
      dev: 'node scripts/dev.mjs',
      'reset:starter': 'node scripts/reset-starter.mjs',
      build: 'vite build',
      lint: 'eslint .',
      typecheck: 'node scripts/typecheck.mjs',
      'typecheck-spec': 'tsc -p tsconfig.spec.json --noEmit',
      ...(hasI18n
        ? { 'i18n:check': 'craft i18n check', 'i18n:test': 'craft i18n test' }
        : {}),
      test: 'vitest run --config vitest.config.ts',
      e2e: 'playwright test',
      'logs:server': 'craft-ts-log-server',
      'logs:mcp': 'craft-ts-log-mcp',
      graph:
        'craft-graph --project tsconfig.app.json --root . --out craft-dependency-graph --format all',
      'graph:mcp': 'craft-ts-graph-mcp',
      'registry:mcp': 'craft-ts-registry-mcp',
      ...(hasAttest
        ? {
            ...(hasVisualCapture
              ? {
                  'attest:capture':
                    'CRAFT_ATTEST_REPORT=${CRAFT_ATTEST_REPORT:-.craft/runs/attest.json} npx playwright test e2e/attestation.spec.ts --project chromium',
                }
              : {}),
            'attest:status':
              'craft-ts attest status --config review-attest.config.ts --kind all --report ${CRAFT_ATTEST_REPORT:-.craft/runs/attest.json} --tsconfig tsconfig.graph.json',
            'attest:review': `craft-ts attest review --config review-attest.config.ts --kind all --report ${attestReport} --tsconfig tsconfig.graph.json${regenerateOption}`,
            'attest:check': `npm run architecture && ${hasVisualCapture ? 'npm run attest:capture && ' : ''}npm run attest:status`,
            'review:generate': `npm run architecture && ${hasVisualCapture ? 'npm run attest:capture && ' : ''}(npm run attest:status || test $? -eq 1)`,
            'review:apply': `craft-ts attest devtools --config review-attest.config.ts --report ${attestReport} --tsconfig tsconfig.graph.json${regenerateOption}`,
            review: `npm run architecture && ${hasVisualCapture ? 'npm run attest:capture && ' : ''}(npm run attest:status || test $? -eq 1) && npm run attest:review`,
          }
        : {}),
      ...(hasEffect
        ? {
            'effect-check':
              'node scripts/run-effect-tsgo.mjs diagnostics --project tsconfig.effect.json --severity error,warning',
          }
        : {}),
      'style:check': 'node scripts/style-check.mjs',
      ...(hasServer
        ? {
            'server:test': 'vitest run --config vitest.server.config.ts',
          }
        : {}),
      ...(context.config.references.craftTs ||
      context.config.references.effectTs
        ? {
            'update:references': 'node scripts/update-references.mjs',
            ...(context.config.references.craftTs
              ? { 'update:craft-ts': 'node scripts/update-craft-ts.mjs' }
              : {}),
            ...(context.config.references.effectTs
              ? { 'update:effect-ts': 'node scripts/update-effect-ts.mjs' }
              : {}),
          }
        : {}),
      architecture: 'vitest run --config vitest.architecture.config.ts',
      'typecheck-architecture': 'tsc -p tsconfig.architecture.json --noEmit',
    },
    dependencies: {
      '@craft-ts/component': craftPackage(),
      '@craft-ts/core': craftPackage(),
      ...(hasI18n ? { '@craft-ts/i18n': craftPackage() } : {}),
      '@craft-ts/style': craftPackage(),
      ...(hasEffect && hasI18n
        ? { '@craft-ts/i18n-effect': craftPackage() }
        : {}),
      ...(hasEffect ? { '@craft-ts/effect': craftPackage() } : {}),
      // `@craft-ts/core/server` imports `effect`, which is an optional peer of
      // core: a Promise backend needs it installed too.
      ...(hasEffect || hasServer ? { effect: effectPackage } : {}),
    },
    devDependencies: {
      '@craft-ts/dev-tools': craftPackage(),
      '@craft-ts/mcp': craftPackage(),
      '@craft-ts/function-registry-mcp': craftPackage(),
      '@craft-ts/log-mcp': craftPackage(),
      '@craft-ts/graph-mcp': craftPackage(),
      '@craft-ts/log-server': craftPackage(),
      ...(hasAttest ? { '@craft-ts/cli': craftPackage() } : {}),
      ...(hasEffect ? { effect: effectPackage } : {}),
      // The review app of `craft-ts attest review` is written with it.
      ...(hasAttest ? { '@craft-ts/ai': craftPackage() } : {}),
      ...(hasAttest ? { '@craft-ts/style-testing': craftPackage() } : {}),
      '@playwright/test': '^1.52.0',
      '@vitest/browser-playwright': '^4.0.0',
      '@types/node': '^22.0.0',
      'aria-query': '^5.3.2',
      jsdom: '^27.1.0',
      tslib: '^2.3.0',
      ...(hasEffect ? { '@effect/tsgo': '^0.24.3' } : {}),
      // `tsc` is TypeScript 7 (npm links the bin of `@typescript/native` first).
      // `typescript` stays on 6 for what needs its JavaScript API: the Craft
      // tooling and typescript-eslint.
      '@typescript/native': 'npm:typescript@7.0.2',
      '@eslint/js': '^9.0.0',
      eslint: '^9.0.0',
      'eslint-config-prettier': '^10.0.0',
      'eslint-plugin-playwright': '^2.0.0',
      typescript: '^6.0.3',
      'typescript-eslint': '^8.0.0',
      vite: '^8.0.0',
      vitest: '^4.0.0',
    },
  });
}

function tsconfig(context: TemplateContext): string {
  const hasEffect =
    context.config.frontendRuntime === 'effect' ||
    context.config.backendRuntime === 'effect';
  const hasServer = context.config.backendRuntime !== 'none';
  return json({
    compilerOptions: {
      target: 'ES2022',
      module: 'preserve',
      moduleResolution: 'bundler',
      strict: true,
      noEmit: true,
      isolatedModules: true,
      verbatimModuleSyntax: true,
      erasableSyntaxOnly: false,
      skipLibCheck: true,
      types: ['node'],
    },
    references: [
      { path: './tsconfig.app.json' },
      { path: './tsconfig.spec.json' },
      { path: './tsconfig.architecture.json' },
      ...(hasEffect ? [{ path: './tsconfig.effect.json' }] : []),
      ...(hasServer ? [{ path: './tsconfig.server.json' }] : []),
    ],
  });
}

const tsconfigApp = `{
  "extends": "./tsconfig.json",
  "compilerOptions": { "types": ["vite/client"] },
  "files": ["src/main.ts"],
  "include": ["src/**/*.d.ts"],
  "exclude": ["src/**/*.spec.ts", "src/**/*.test.ts"]
}\n`;

function tsconfigSpec(context: TemplateContext): string {
  return `{
  "extends": "./tsconfig.json",
  "compilerOptions": { "types": ["node", "vitest/globals", "vite/client"] },
  "include": ["src/**/*.ts", "src/**/*.d.ts", "e2e/**/*.ts"${context.config.attest ? ', "review-attest.config.ts"' : ''}],
  "exclude": ["src/main.ts"]
}\n`;
}

const tsconfigEffect = `{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "noEmit": true,
    "plugins": [{
      "name": "@effect/language-service",
      "diagnostics": true,
      "diagnosticsName": true,
      "overrides": [{
        "include": ["src/**/*.ts"],
        "exclude": ["src/**/*.spec.ts", "src/**/*.test.ts"],
        "options": {
          "diagnosticSeverity": {
            "floatingEffect": "error",
            "missingEffectContext": "error",
            "missingEffectError": "error",
            "missingLayerContext": "error",
            "missingReturnYieldStar": "error",
            "missingStarInYieldEffectGen": "error",
            "outdatedApi": "error",
            "unsafeEffectTypeAssertion": "error",
            "asyncFunction": "warning",
            "newPromise": "warning",
            "nodeBuiltinImport": "warning",
            "preferSchemaOverJson": "warning"
          }
        }
      }]
    }]
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.spec.ts", "src/**/*.test.ts"]
}\n`;

function viteConfig(context: TemplateContext): string {
  const hasServer = context.config.backendRuntime !== 'none';
  return `import { readFileSync } from 'node:fs';
import { defineConfig, type ViteDevServer } from 'vite';
import { craftStyle } from '@craft-ts/style/vite';

const typecheckStatusPath = new URL('./.craft/typecheck-status.json', import.meta.url);
const starterPort = Number(process.env.CRAFT_STARTER_PORT ?? 4173);

function readTypecheckStatus(): { status: 'running' | 'passed' | 'failed' } {
  try {
    const value = JSON.parse(readFileSync(typecheckStatusPath, 'utf8')) as { status?: string };
    if (value.status === 'running' || value.status === 'passed' || value.status === 'failed') {
      return { status: value.status };
    }
  } catch {
    // The type-check process may not have written its first status yet.
  }
  return { status: 'running' };
}

function craftTypecheckStatusPlugin() {
  return {
    name: 'craft-typecheck-status',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/__craft/typecheck', (_request, response) => {
        response.statusCode = 200;
        response.setHeader('content-type', 'application/json');
        response.setHeader('cache-control', 'no-store');
        response.end(JSON.stringify(readTypecheckStatus()));
      });
    },
  };
}

${
  hasServer
    ? `function serverFunctionsPlugin() {
  return {
    name: 'craft-starter-server-functions',
    async configureServer(server: ViteDevServer) {
      const module = await server.ssrLoadModule('/src/server/node-http.ts') as typeof import('./src/server/node-http');
      server.middlewares.use('/__server-functions', (request, response) => {
        void module.handleRequest(request, response).catch((error: unknown) => {
          if (response.headersSent) {
            response.destroy();
            return;
          }
          response.statusCode = 500;
          response.end('Internal Server Error');
          console.error(error);
        });
      });
    },
  };
}`
    : ''
}

export default defineConfig({
  plugins: [
    craftTypecheckStatusPlugin(),
    // Evaluates every *.style.ts in Node and emits the generated sheet: this
    // app's, and the ones @craft-ts/component ships (pending state, skip link,
    // AI overlay), which the plugin includes by default. The reset and the
    // base defaults are on by default too.
    craftStyle({
      dumpPath: '.craft/style-graph.json',
    }),
${hasServer ? '    serverFunctionsPlugin(),' : ''}
  ],
  server: {
    host: '127.0.0.1',
    port: starterPort,
    forwardConsole: true,
  },
  build: { target: 'es2022' },
});
`;
}

const tsconfigServer = `{
  "extends": "./tsconfig.json",
  "compilerOptions": { "types": ["node"], "noEmit": true },
  "include": ["src/server/**/*.ts", "src/**/*.fn-serveur.ts", "src/**/*.mw-serveur.ts"],
  "exclude": ["src/**/*.spec.ts", "src/**/*.test.ts"]
}
`;

function typecheckScript(context: TemplateContext): string {
  const projects = [
    'tsconfig.app.json',
    ...(context.config.backendRuntime !== 'none'
      ? ['tsconfig.server.json']
      : []),
  ];
  return `import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';

const projectRoot = resolve(import.meta.dirname, '..');
const statusPath = resolve(projectRoot, '.craft/typecheck-status.json');
const nonBlocking = process.argv.includes('--non-blocking');

function writeStatus(status) {
  mkdirSync(dirname(statusPath), { recursive: true });
  writeFileSync(statusPath, JSON.stringify({ status, updatedAt: new Date().toISOString() }) + '\\n');
}

writeStatus('running');
const projects = ${JSON.stringify(projects)};
let exitCode = 0;
for (const project of projects) {
  const result = spawnSync(resolve(projectRoot, 'node_modules/.bin/tsc'), [
    '-p', project, '--noEmit', '--pretty', 'false',
  ], { cwd: projectRoot, stdio: 'inherit' });
  if (result.status !== 0) exitCode = result.status ?? 1;
}
writeStatus(exitCode === 0 ? 'passed' : 'failed');
process.exitCode = exitCode === 0 || nonBlocking ? 0 : exitCode;
`;
}

const devScript = `import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const projectRoot = resolve(import.meta.dirname, '..');
const processes = [
  spawn(process.execPath, [resolve(projectRoot, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1'], {
    cwd: projectRoot,
    stdio: 'inherit',
  }),
  spawn(process.execPath, [resolve(projectRoot, 'scripts/typecheck.mjs'), '--non-blocking'], {
    cwd: projectRoot,
    stdio: 'inherit',
  }),
];

const stop = () => {
  for (const child of processes) child.kill('SIGTERM');
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
processes[0].once('exit', (code) => {
  stop();
  process.exitCode = code ?? 1;
});
`;

const effectTsgoRunner = `import { chmodSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { relative, resolve } from 'node:path';

const projectRoot = resolve(import.meta.dirname, '..');
const effectTsgoPath = resolve(projectRoot, 'node_modules/.bin/effect-tsgo');
if (process.platform !== 'win32') {
  const nativeBinary = resolve(
    projectRoot,
    'node_modules',
    '@effect',
    'tsgo-' + process.platform + '-' + process.arch,
    'lib',
    'tsc',
  );
if (existsSync(nativeBinary)) chmodSync(nativeBinary, 0o755);
}
const originalArgs = process.argv.slice(2);
const projectArgument = valueAfter(originalArgs, '--project') ?? valueAfter(originalArgs, '-p');
if (originalArgs[0] === 'diagnostics' && projectArgument) {
  const projectPath = resolve(projectRoot, projectArgument);
  const listed = spawnSync(
    resolve(projectRoot, 'node_modules/.bin/tsc'),
    ['-p', projectPath, '--listFilesOnly', '--pretty', 'false'],
    { cwd: projectRoot, encoding: 'utf8' },
  );
  const programFiles = (listed.stdout ?? '').split(/\\r?\\n/).filter((file) => /\\.(ts|tsx|mts|cts)$/.test(file));
  console.log('Effect check scope: ' + relative(projectRoot, projectPath));
  console.log('TypeScript program files: ' + programFiles.length);
  if (programFiles.length === 0) {
    console.error('Effect check refused to continue: the TypeScript program contains no files. Check --project and tsconfig include/exclude.');
    process.exitCode = 1;
    process.exit();
  }
}
const args =
  originalArgs[0] === 'diagnostics' && !originalArgs.includes('--progress')
    ? [...originalArgs, '--progress']
    : originalArgs;
const result = spawnSync(effectTsgoPath, args, {
  cwd: projectRoot,
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

function valueAfter(args, flag) {
  const index = args.indexOf(flag);
  if (index >= 0) return args[index + 1];
  const inline = args.find((argument) => argument.startsWith(flag + '='));
  return inline?.slice(flag.length + 1);
}
`;

/**
 * `npm run style:check` — a real proof, not a file-existence test.
 *
 * What it replaced checked that `vite.config.ts` was on disk and printed
 * "Typed CSS configuration present." That is a check nobody can fail and
 * therefore a check that says nothing; worse, it occupied the name, so a
 * project could have a green `style:check` and no contrast guarantee at all.
 *
 * Two steps, in order, because the second needs the first: build once so the
 * style plugin evaluates every sheet and writes the dump, then run the
 * contrast analysis over the dump and the TypeScript program together. The
 * build is where a dead rule or an invalid `@property` initial value already
 * fails, so it is not wasted work.
 */
const styleCheckScript = `import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const root = import.meta.dirname + '/..';
const dump = root + '/.craft/style-graph.json';

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// The dump is written by the style plugin during a build; there is no way to
// produce it without evaluating the sheets, and evaluating them is the point.
run('npx', ['vite', 'build', '--mode', 'development']);
if (!existsSync(dump)) {
  console.error(
    'style:check: the build did not write ' + dump + '. Give craftStyle({ dumpPath }) that path in vite.config.ts.',
  );
  process.exit(1);
}

// Indeterminate results fail by default. A contrast check whose default lets
// "I could not tell" through reports a clean bill on the half of the
// application it understood, which is the one shape this check must not have.
run('npx', ['craft-graph', '--style-contrast', '--style-dump', dump, '--project', 'tsconfig.app.json']);
`;

const vitestConfig = `import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'craft-ts-app',
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
`;

const eslintConfig = (
  effect: boolean,
  backendEffect = false,
  i18n = false,
) => `import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import playwright from 'eslint-plugin-playwright';
import tseslint from 'typescript-eslint';
import craftRules from '@craft-ts/dev-tools/eslint-rules';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      '.references/**',
      '**/.references/**',
      '**/architecture/catalog.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/*.spec.ts', 'src/**/*.test.ts'],
    plugins: { 'craft-ts': craftRules },
    rules: {
      ...craftRules.configs.security.rules,
      'no-nested-ternary': 'error',
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: [
      'src/server/**/*.ts',
      'src/**/*.fn-serveur.ts',
      'src/**/*.mw-serveur.ts',
      'src/**/*.spec.ts',
      'src/**/*.test.ts',
    ],
    plugins: { 'craft-ts': craftRules },
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.app.json', './tsconfig.spec.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // This preset enforces remote placement, loader inference, route-level
      // filter params and source-driven template actions.
      ...craftRules.configs.${effect ? 'effect' : 'recommended'}.rules,
${i18n ? '      // Visible text belongs to src/i18n, not to a template literal.\n      ...craftRules.configs.i18n.rules,\n' : ''}      // Keeps npm run style:check honest: a :hover or a colour written
      // outside the DSL is invisible to it, so the run would come back clean
      // on styles nobody proved.
      ...craftRules.configs.typedCss.rules,
      // An _-prefixed parameter declares a contract (a component's inputs)
      // before the body reads it.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
${effect ? '' : "      'craft-ts/no-effect-import-in-frontend': 'error',"}
    },
  },
  {
    files: ['src/**/*.spec.ts', 'src/**/*.test.ts'],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.spec.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'craft-ts/no-async-await': 'off',
      'craft-ts/no-throw': 'off',
      'craft-ts/prefer-browser-boundaries': 'off',
      'craft-ts/prefer-craft-template-blocks': 'off',
      'craft-ts/no-ephemeral-template-form-state': 'off',
    },
  },
${
  backendEffect
    ? `  {
    files: ['src/server/**/*.ts', 'src/**/*.fn-serveur.ts', 'src/**/*.mw-serveur.ts'],
    ignores: ['src/**/*.spec.ts', 'src/**/*.test.ts'],
    plugins: { 'craft-ts': craftRules },
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.server.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      ...craftRules.configs.effect.rules,
    },
  },`
    : ''
}
  {
    files: ['e2e/**/*.ts'],
    ...playwright.configs['flat/recommended'],
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
      },
    },
  },
  prettier,
);
`;

function indexHtml(locale: string): string {
  return `<!doctype html>
<html lang="${locale}" dir="${/^ar|he|fa|ur/.test(locale) ? 'rtl' : 'ltr'}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>CraftTS starter</title>
  </head>
  <body>
    <craft-root></craft-root>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
`;
}

/**
 * The page itself: the document defaults and the app shell.
 *
 * There is no global stylesheet. The reset and the good defaults (focus ring,
 * reduced motion, colour scheme) come from craft-ts itself, through
 * craftStyle() in vite.config.ts. What is left for the app is written here,
 * with the same vocabulary as any other sheet: craftGlobalStyles for the
 * element defaults, craftStyles for the shell the App component renders.
 */
const appStyleTs = `import {
  alignItems,
  bg,
  borderBlockEndColor,
  borderBlockEndStyle,
  borderBlockEndWidth,
  borderColor,
  borderStyle,
  borderWidth,
  color,
  craftGlobalStyles,
  craftStyles,
  darkOf,
  definePalette,
  display,
  fontFamily,
  fontSize,
  fontWeight,
  gap,
  lineHeight,
  lineWidth,
  marginInline,
  marginInlineStart,
  maxInlineSize,
  minBlockSize,
  minWidth,
  num,
  px,
  py,
  radii,
  radius,
  scheme,
  space,
  systemFontStack,
  unit,
  when,
  whiteSpace,
} from '@craft-ts/style';

export const page = definePalette('page', {
  surface: {
    page: { light: '#f7f8fb', dark: '#0b0d11' },
    bar: { light: '#ffffff', dark: '#151922' },
    badge: { light: '#fff8e6', dark: '#2b2216' },
  },
  text: {
    strong: { light: '#172033', dark: '#f2f4f8' },
    link: { light: '#2457d6', dark: '#7aa2ff' },
    badge: { light: '#7a4b00', dark: '#ffcc80' },
  },
  border: {
    subtle: { light: '#e3e7ef', dark: '#232936' },
    badge: { light: '#f0c36d', dark: '#6b5a2e' },
  },
});

// One call per app: the element defaults, in the craft.global layer.
craftGlobalStyles('page', {
  elements: {
    body: [
      minWidth(unit.px(320)),
      fontFamily(systemFontStack(['Inter', 'ui-sans-serif', 'system-ui'], 'sans-serif')),
      fontSize(unit.rem(1)),
      lineHeight(num(1.5)),
      bg(page.surface.page),
      color(page.text.strong),
      when(scheme.dark, [
        bg(darkOf(page.surface.page)),
        color(darkOf(page.text.strong)),
      ]),
    ],
    a: [color(page.text.link), when(scheme.dark, [color(darkOf(page.text.link))])],
    label: [fontSize(unit.rem(0.875)), lineHeight(num(1.35)), fontWeight(num(600))],
  },
});

/**
 * The frame App renders around every route.
 *
 * The page colours are set on the root class as well as on body: the contrast
 * proof (npm run style:check) reads classes, not element defaults, so text
 * inside the shell is only proved when its colour comes from a class.
 */
export const shell = craftStyles('appShell', {
  root: [
    minBlockSize(unit.vh(100)),
    bg(page.surface.page),
    color(page.text.strong),
    when(scheme.dark, [
      bg(darkOf(page.surface.page)),
      color(darkOf(page.text.strong)),
    ]),
  ],
  link: [color(page.text.link), when(scheme.dark, [color(darkOf(page.text.link))])],
  /**
   * A routed page's own frame. The proof analyses a lazy route on its own,
   * so a page that took its colours from the shell alone would be unproved.
   */
  content: [
    bg(page.surface.page),
    color(page.text.strong),
    when(scheme.dark, [
      bg(darkOf(page.surface.page)),
      color(darkOf(page.text.strong)),
    ]),
  ],
  nav: [
    display.flex,
    alignItems.center,
    gap(space(4)),
    py(space(4)),
    px(unit.rem(1.25)),
    bg(page.surface.bar),
    borderBlockEndWidth(lineWidth.hairline),
    borderBlockEndStyle.solid,
    borderBlockEndColor(page.border.subtle),
    when(scheme.dark, [
      bg(darkOf(page.surface.bar)),
      borderBlockEndColor(darkOf(page.border.subtle)),
    ]),
  ],
  main: [
    maxInlineSize(unit.px(860)),
    marginInline.auto,
    py(unit.rem(3)),
    px(unit.rem(1.25)),
  ],
  badge: [
    display.inlineFlex,
    alignItems.center,
    marginInlineStart.auto,
    py(unit.rem(0.25)),
    px(unit.rem(0.55)),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(page.border.badge),
    radius(radii.full),
    color(page.text.badge),
    bg(page.surface.badge),
    fontSize(unit.rem(0.75)),
    fontWeight(num(600)),
    lineHeight(num(1.2)),
    whiteSpace.nowrap,
    when(scheme.dark, [
      borderColor(darkOf(page.border.badge)),
      color(darkOf(page.text.badge)),
      bg(darkOf(page.surface.badge)),
    ]),
  ],
});
`;

/**
 * The dev-only type-check badge, pinned over the page.
 *
 * Its own palette rather than the app's: it reports on the build, not on the
 * page, and must read the same whatever the page does with its colours.
 */
const typecheckIndicatorStyleTs = `import {
  alignItems,
  animate,
  animationName,
  bg,
  blockSize,
  borderColor,
  borderStyle,
  borderTopColor,
  borderWidth,
  color,
  craftStyles,
  cssString,
  cursor,
  defineStateAxis,
  definePalette,
  display,
  easing,
  fontSize,
  fontWeight,
  gap,
  inlineSize,
  insetBlockStart,
  insetInlineEnd,
  int,
  interaction,
  keyframes,
  lineHeight,
  lineWidth,
  math,
  maxInlineSize,
  num,
  p,
  placeItems,
  position,
  pseudo,
  px,
  py,
  radii,
  radius,
  rotate,
  shadow,
  space,
  unit,
  when,
  zIndex,
} from '@craft-ts/style';

const badge = definePalette('typecheck', {
  surface: {
    running: { light: '#eff6ff', dark: '#eff6ff' },
    failed: { light: '#fef2f2', dark: '#fef2f2' },
    dismissHover: { light: '#fee2e2', dark: '#fee2e2' },
    transparent: { light: 'transparent', dark: 'transparent' },
  },
  text: {
    running: { light: '#1e3a8a', dark: '#1e3a8a' },
    failed: { light: '#991b1b', dark: '#991b1b' },
  },
  border: {
    running: { light: '#bfdbfe', dark: '#bfdbfe' },
    failed: { light: '#fecaca', dark: '#fecaca' },
  },
  effect: {
    running: { light: '#1e3a8a1f', dark: '#1e3a8a1f' },
    failed: { light: '#991b1b1f', dark: '#991b1b1f' },
  },
});

/** Drives data-typecheck on the badge. */
export const typecheckStatus = defineStateAxis('typecheck', ['failed']);

const spin = keyframes('typecheckSpin', {
  to: [rotate(unit.deg(360))],
});

export const typecheckIndicator = craftStyles('typecheck', {
  root: [
    position.fixed,
    insetBlockStart(space(3)),
    insetInlineEnd(space(3)),
    zIndex(int(9999)),
    display.inlineFlex,
    alignItems.center,
    gap(space(2)),
    maxInlineSize(math.min(unit.rem(24), unit.vw(90))),
    py(space(1)),
    px(space(2)),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(badge.border.running),
    radius(radii.lg),
    color(badge.text.running),
    bg(badge.surface.running),
    shadow({ y: unit.px(4), blur: unit.px(12), color: badge.effect.running }),
    fontSize(unit.rem(0.7)),
    fontWeight(num(600)),
    pseudo.before([
      pseudo.content.empty,
      inlineSize(unit.rem(0.55)),
      blockSize(unit.rem(0.55)),
      borderWidth(lineWidth.thick),
      borderStyle.solid,
      borderColor(badge.text.running),
      borderTopColor(badge.surface.transparent),
      radius(radii.full),
      animate(spin, {
        duration: unit.ms(800),
        easing: easing.linear,
        iterations: 'infinite',
      }),
      when(typecheckStatus.failed, [
        pseudo.content.text(cssString('⚠')),
        borderStyle.none,
        animationName.none,
        fontSize(unit.rem(0.8)),
      ]),
    ]),
    when(typecheckStatus.failed, [
      borderColor(badge.border.failed),
      color(badge.text.failed),
      bg(badge.surface.failed),
      shadow({ y: unit.px(4), blur: unit.px(12), color: badge.effect.failed }),
    ]),
  ],
  dismiss: [
    display.inlineGrid,
    inlineSize(unit.rem(1.25)),
    blockSize(unit.rem(1.25)),
    p(space(0)),
    placeItems.center,
    radius(radii.sm),
    color(badge.text.failed),
    bg(badge.surface.transparent),
    cursor.pointer,
    fontSize(unit.rem(1)),
    lineHeight(num(1)),
    when(interaction.hover, [bg(badge.surface.dismissHover)]),
  ],
});
`;

const projectTokensTs = `import { dateLong, defineToken, money, number } from '@craft-ts/i18n';

export const orderCount = number('count');
export const orderAmount = money('amount', undefined, { currency: 'EUR', minimumFractionDigits: 2 });
export const orderDate = dateLong('date');
export const errorMessage = defineToken({ name: 'errorMessage', kind: 'text', format: (value: string) => value });
`;

const typographyTs = `export const typography = {
  family: 'Inter, ui-sans-serif, system-ui, sans-serif',
  fallback: 'system-ui, sans-serif',
  roles: {
    heading: { fontSize: '2rem', lineHeight: '1.2', fontWeight: 700 },
    body: { fontSize: '1rem', lineHeight: '1.5', fontWeight: 400 },
    label: { fontSize: '.875rem', lineHeight: '1.35', fontWeight: 600 },
    button: { fontSize: '.9375rem', lineHeight: '1.35', fontWeight: 600 },
    caption: { fontSize: '.75rem', lineHeight: '1.35', fontWeight: 400 },
  },
};

export type TypographyRole = keyof typeof typography.roles;
`;

function starterPluralCategories(locale: string): readonly string[] {
  return new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
}

/**
 * The visible copy of the starter pages. It lives in the catalogue because
 * the i18n rules are part of the generated lint configuration as soon as i18n
 * is enabled: a starter that kept its own labels inline or composed translated
 * fragments in the template would fail the rules it ships with.
 */
function starterUiCopy(context: TemplateContext, french: boolean) {
  const domain = context.config.domain;
  return french
    ? {
        navHome: 'Accueil',
        navServices: 'Services',
        navAbout: 'À propos',
        badge: 'Expérimental · vos retours sont bienvenus',
        homeTitle: 'Bienvenue dans CraftTS',
        homeTitleEffect: 'Bienvenue dans CraftTS + Effect v4',
        homeLoading: 'Chargement de l’API…',
        homeApiError: 'La requête API a échoué. Ouvrez l’onglet réseau.',
        homeApiTitle: 'Titre API',
        homeApiBody: 'Corps API',
        homeApiErrorDetail: 'Erreur API : ',
        aboutTitle: 'À propos de ce starter',
        aboutBody:
          'Cette page prouve que le routage Craft et le chargement paresseux des composants sont câblés.',
        servicesTitle: 'Services',
        servicesPlain: 'Le service est résolu par Craft DI.',
        servicesEffect:
          'Service Effect : Context.Service + Layer + provideLayer sont installés à l’échelle de l’application.',
        typecheckRunning: 'Vérification des types en cours…',
        typecheckFailed:
          'La vérification des types a échoué — l’application continue.',
        typecheckDismiss: 'Fermer l’avertissement de vérification des types',
        domainBody: `Voici la frontière du domaine ${domain}. Ajoutez-y le flux métier.`,
        componentsContinue: 'Continuer',
        componentsAlert: 'Alerte',
      }
    : {
        navHome: 'Home',
        navServices: 'Services',
        navAbout: 'About',
        badge: 'Experimental · feedback welcome',
        homeTitle: 'Welcome to CraftTS',
        homeTitleEffect: 'Welcome to CraftTS + Effect v4',
        homeLoading: 'Loading API…',
        homeApiError: 'The API request failed. Check the network tab.',
        homeApiTitle: 'API title',
        homeApiBody: 'API body',
        homeApiErrorDetail: 'API error: ',
        aboutTitle: 'About this starter',
        aboutBody:
          'This page proves that Craft routing and lazy component loading are wired.',
        servicesTitle: 'Services',
        servicesPlain: 'The service is resolved through Craft DI.',
        servicesEffect:
          'Effect service: Context.Service + Layer + provideLayer are installed at app scope.',
        typecheckRunning: 'Type checking in progress…',
        typecheckFailed: 'Type checking failed — app is still running',
        typecheckDismiss: 'Dismiss type-check warning',
        domainBody: `This is the ${domain} feature boundary. Add the domain flow here.`,
        componentsContinue: 'Continue',
        componentsAlert: 'Alert',
      };
}

/** `fr-FR` as an identifier: its import name and its catalogue key. */
function localeKey(locale: string): string {
  return locale.replace(/[^a-zA-Z0-9]/g, '');
}

function i18nUiSectionTs(context: TemplateContext, french: boolean): string {
  const domain = context.config.domain;
  const type = typeNameForTemplate(domain);
  const copy = starterUiCopy(context, french);
  const localeLabels =
    context.locales.length > 1
      ? [
          '    locale: {',
          ...context.locales.map(
            (locale) => `      ${localeKey(locale)}: msg\`${locale}\`,`,
          ),
          '    },',
          '',
        ].join('\n')
      : '';
  return `  ui: {
${localeLabels}    nav: {
      home: msg\`${copy.navHome}\`,
      services: msg\`${copy.navServices}\`,
      about: msg\`${copy.navAbout}\`,
      domain: msg\`${domain}\`,
    },
    badge: msg\`${copy.badge}\`,
    home: {
      title: msg\`${copy.homeTitle}\`,
      titleEffect: msg\`${copy.homeTitleEffect}\`,
      loading: msg\`${copy.homeLoading}\`,
      apiError: msg\`${copy.homeApiError}\`,
      apiTitle: msg\`${copy.homeApiTitle}\`,
      apiBody: msg\`${copy.homeApiBody}\`,
      apiErrorDetail: msg\`${copy.homeApiErrorDetail}\${errorMessage}\`,
    },
    about: {
      title: msg\`${copy.aboutTitle}\`,
      body: msg\`${copy.aboutBody}\`,
    },
    services: {
      title: msg\`${copy.servicesTitle}\`,
      plain: msg\`${copy.servicesPlain}\`,
      effect: msg\`${copy.servicesEffect}\`,
    },
    typecheck: {
      running: msg\`${copy.typecheckRunning}\`,
      failed: msg\`${copy.typecheckFailed}\`,
      dismiss: msg\`${copy.typecheckDismiss}\`,
    },
    domain: {
      title: msg\`${type}\`,
      body: msg\`${copy.domainBody}\`,
    },
    components: {
      continue: msg\`${copy.componentsContinue}\`,
      alert: msg\`${copy.componentsAlert}\`,
    },
  },`;
}

function i18nCatalogTs(context: TemplateContext): string {
  const locales = context.locales;
  const categories = starterPluralCategories(locales[0]);
  const branches = categories
    .map(
      (category) =>
        `      ${category}: msg\`\${orderCount} ${category === 'one' ? 'item' : 'items'}\`,`,
    )
    .join('\n');
  return `import { defineCatalog, msg, plural } from '@craft-ts/i18n';
import { errorMessage, orderAmount, orderCount, orderDate } from './project-tokens';

// Add application keys here. Every locale is checked against this shape.
export const baseCatalog = defineCatalog({
  order: {
    summary: msg\`Order ${'${'}orderAmount} on ${'${'}orderDate}: ${'${'}orderCount} item(s).\`,
    items: plural(orderCount, {
${branches}
    }),
  },
${i18nUiSectionTs(context, false)}
});
`;
}

function i18nLocaleTs(
  locale: string,
  index: number,
  context: TemplateContext,
): string {
  const locales = context.locales;
  const isFrench = locale.toLowerCase().startsWith('fr');
  const categories = starterPluralCategories(locale);
  const branches = categories
    .map((category) => {
      const word = isFrench
        ? category === 'one'
          ? 'article'
          : 'articles'
        : category === 'one'
          ? 'item'
          : 'items';
      return `      ${category}: msg\`\${orderCount} ${word}\`,`;
    })
    .join('\n');
  if (index === 0) {
    return `import { defineLocale } from '@craft-ts/i18n';
import { baseCatalog } from '../catalog';

export const ${locale.replace(/[^a-zA-Z0-9]/g, '')} = defineLocale('${locale}', baseCatalog);
`;
  }
  const summary = isFrench
    ? 'Le ${orderDate}, la commande contient ${orderCount} article(s) pour ${orderAmount}.'
    : 'Order ${orderAmount} on ${orderDate}: ${orderCount} item(s).';
  return `import { defineLocaleLike, msg, plural } from '@craft-ts/i18n';
import { errorMessage, orderAmount, orderCount, orderDate } from '../project-tokens';
import { ${locales[0].replace(/[^a-zA-Z0-9]/g, '')} } from './${locales[0]}';

export const ${locale.replace(/[^a-zA-Z0-9]/g, '')} = defineLocaleLike(${locales[0].replace(/[^a-zA-Z0-9]/g, '')}, '${locale}', {
  order: {
    summary: msg\`${summary}\`,
    items: plural(orderCount, {
${branches}
    }),
  },
${i18nUiSectionTs(context, isFrench)}
});
`;
}

function i18nRuntimeTs(context: TemplateContext): string {
  const localeImports = context.locales
    .map(
      (locale) =>
        `import { ${locale.replace(/[^a-zA-Z0-9]/g, '')} } from './locales/${locale}';`,
    )
    .join('\n');
  const localeValues = context.locales
    .map((locale) => locale.replace(/[^a-zA-Z0-9]/g, ''))
    .join(', ');
  const switchable = context.locales.length > 1;
  // One method per button: the starter's architecture rules give every exposed
  // method a single call site.
  const languageState = switchable
    ? [
        "    const language = yield* state('language', runtime.locale(), function* ({ set }) {",
        '      const use = function* (next: StarterLocaleId) {',
        '        runtime.setLocale(next);',
        '        applyDocumentLocale(next);',
        '        yield* set(next);',
        '      };',
        ...context.locales.flatMap((locale) => [
          `      yield* craftMethod('use${localeKey(locale)}', function* () {`,
          `        yield* use('${locale}');`,
          '      });',
        ]),
        '    });',
      ].join('\n')
    : "    const language = yield* state('language', runtime.locale());";
  return `import { craftExpose, ${switchable ? 'craftMethod, ' : ''}craftService, state } from '@craft-ts/core';
import { createI18nRuntime, type I18nRuntime, type LocaleId } from '@craft-ts/i18n';
${localeImports}

export const locales = [${localeValues}] satisfies readonly [${context.locales
    .map((locale) => `typeof ${locale.replace(/[^a-zA-Z0-9]/g, '')}`)
    .join(', ')}];

export type StarterLocaleId = LocaleId<(typeof locales)[number]>;

function isLocale(value: string): value is StarterLocaleId {
  return locales.some((locale) => locale.id === value);
}

function applyDocumentLocale(locale: StarterLocaleId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.documentElement.dir = /^ar|he|fa|ur/.test(locale) ? 'rtl' : 'ltr';
}

/**
 * A new runtime, on the locale the page URL asks for. A runtime holds one
 * active locale, so it is never created when a module loads: a server renders
 * every request of the process through the same modules, and they would all
 * share it. Create it per application instead — through \`I18n\` below.
 */
export function createStarterI18nRuntime(): I18nRuntime<typeof locales> {
  const runtime = createI18nRuntime<typeof locales>({
    locales,
    defaultLocale: '${context.defaultLocale}',
    strict: ${context.i18nStrict},
  });
  const requestedLocale = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('locale') : null;
  if (requestedLocale && isLocale(requestedLocale)) {
    runtime.setLocale(requestedLocale);
    applyDocumentLocale(requestedLocale);
  }
  return runtime;
}

// \`providedIn: 'global'\` lives on the root injector of one application, that
// is one server request: the active locale of a request never leaks into
// another. Templates read \`I18n.translate('key')\`, which re-reads when the
// active locale changes.
export const { I18n } = craftService(
  { name: 'I18n', providedIn: 'global' },
  function* () {
    const runtime = createStarterI18nRuntime();
${languageState}
    yield* craftExpose('translate', runtime.bind(language));
  },
);
`;
}

const i18nIndexTs = `export * from './catalog';
export * from './project-tokens';
export * from './runtime';
export * from './typography';
`;

const effectI18nTs = `import { translateEffect as translateEffectRaw } from '@craft-ts/i18n-effect';
import type { StaticTranslationKey, TranslationParams } from '@craft-ts/i18n';
import { locales } from './runtime';

type AppLocales = typeof locales;

export const translateEffect = <Key extends StaticTranslationKey<AppLocales[number]>>(
  key: Key,
  ...params: keyof TranslationParams<AppLocales[number], Key & string> extends never
    ? [params?: TranslationParams<AppLocales[number], Key & string>]
    : [params: TranslationParams<AppLocales[number], Key & string>]
) => translateEffectRaw<AppLocales, Key>(key, ...params);
`;

const effectLayerTs = `import { provideI18nRuntime } from '@craft-ts/i18n-effect';
import { Layer } from 'effect';
import { createStarterI18nRuntime } from './runtime';

// Suspended: each application that builds the layer gets its own runtime.
export const i18nLayer = Layer.suspend(() => provideI18nRuntime(createStarterI18nRuntime()));
`;

/**
 * The starter's design system, in one sheet.
 *
 * It is deliberately small — a palette, one state axis, one set of typed
 * variables, three classes — but it is the real thing: every value is a token,
 * the variant is an attribute rather than a class string, and the whole file is
 * evaluated in Node by the build plugin.
 *
 * A `*.style.ts` may import vocabulary and nothing else. `style-file-boundary`
 * enforces it, and that is exactly what makes importing this file in Node safe:
 * there is no application code in it to run.
 */
const uiStyleTs = `import {
  bg,
  borderColor,
  borderStyle,
  borderWidth,
  color,
  craftStyles,
  cssVars,
  darkOf,
  defineStateAxis,
  definePalette,
  display,
  interaction,
  kind,
  lineWidth,
  p,
  radii,
  radius,
  scheme,
  set,
  space,
  when,
} from '@craft-ts/style';

// ─── palette ────────────────────────────────────────────────────────────────
// Every token carries both of its values; the group it sits in gives it a role.
//
// The palette is **named**. The name travels with every colour, so a contrast
// failure reads \`ui.text.strong on ui.accent.danger\` instead of
// \`#172033 on #b42318\` — the first names the decision to change, the second
// names two strings that appear in several places. \`npm run style:check\`
// prints those names.

export const ui = definePalette('ui', {
  surface: {
    page: { light: '#f7f8fb', dark: '#0b0d11' },
    raised: { light: '#ffffff', dark: '#151922' },
  },
  text: {
    strong: { light: '#172033', dark: '#f2f4f8' },
    muted: { light: '#5c677d', dark: '#98a2b3' },
  },
  border: {
    subtle: { light: '#e3e7ef', dark: '#232936' },
  },
  accent: {
    info: { light: '#2457d6', dark: '#7aa2ff' },
    danger: { light: '#b42318', dark: '#ff6b6b' },

    // The hovered fills, as tokens rather than as a \`darken()\` at the use
    // site. A function hides the resulting colour from the palette, and the
    // palette is where the contrast question is settled.
    infoHover: { light: '#1a419f', dark: '#a8c4ff' },
    dangerHover: { light: '#8f1c13', dark: '#ffa0a0' },
  },
});

// ─── axes ───────────────────────────────────────────────────────────────────
// A component may only vary along an axis declared here. The point carries the
// driver that reaches it, so a state the matrix enumerates is a state a test
// can produce.

/** Drives \`data-tone\` on the element that carries it. */
export const tone = defineStateAxis('tone', ['neutral', 'danger']);

// ─── theme ──────────────────────────────────────────────────────────────────

/**
 * \`inherits: true\` belongs to theme variables and to nothing else: they are
 * set once on a wrapper and read by everything below. The default, \`false\`,
 * is right for a variable an element both sets and reads on itself.
 */
const themed = { inherits: true };

export const theme = cssVars('app', {
  ink: kind.color(ui.text.strong, themed),
  inkMuted: kind.color(ui.text.muted, themed),
  raised: kind.color(ui.surface.raised, themed),
  border: kind.color(ui.border.subtle, themed),
  accent: kind.color(ui.accent.info, themed),
});

/** Dark mode is one rule, here — not one rule per component. */
export const appTheme = craftStyles('appTheme', {
  root: [
    set(theme.ink, ui.text.strong),
    set(theme.inkMuted, ui.text.muted),
    set(theme.raised, ui.surface.raised),
    set(theme.border, ui.border.subtle),
    set(theme.accent, ui.accent.info),
    when(scheme.dark, [
      set(theme.ink, darkOf(ui.text.strong)),
      set(theme.inkMuted, darkOf(ui.text.muted)),
      set(theme.raised, darkOf(ui.surface.raised)),
      set(theme.border, darkOf(ui.border.subtle)),
      set(theme.accent, darkOf(ui.accent.info)),
    ]),
  ],
});

// ─── classes ────────────────────────────────────────────────────────────────
// A component reads theme variables, never palette tokens: that indirection is
// what keeps dark mode above, in one place.

export const surface = craftStyles('appSurface', {
  card: [
    display.block,
    p(space(5)),
    bg(theme.raised),
    color(theme.ink),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(theme.border),
    radius(radii.md),
  ],
  note: [color(theme.inkMuted)],
  /**
   * One class, two states. The template sets \`data-tone\`; nothing here
   * produces a name a template has to assemble.
   */
  message: [
    color(theme.accent),
    when(tone.danger, [set(theme.accent, ui.accent.danger)]),
  ],
});

/**
 * A hovered link, written as an **axis** and not as a hand-written selector.
 *
 * The difference is not cosmetic. \`interaction.hover\` puts the point in the
 * class's variant contract, so the visual matrix captures the hovered state
 * and \`npm run style:check\` measures the colours it writes. A pseudo-class
 * typed into a string emits the same CSS and is invisible to both — which is
 * how a link ends up readable at rest and unreadable under the pointer, in
 * the one state nobody screenshots. \`prefer-hover-axis\` enforces it.
 */
export const link = craftStyles(
  'appLink',
  {
    root: [
      color(theme.accent),
      when(interaction.hover, [set(theme.accent, ui.accent.infoHover)]),
      when(tone.danger, [
        set(theme.accent, ui.accent.danger),
        when(interaction.hover, [set(theme.accent, ui.accent.dangerHover)]),
      ]),
    ],
  },
  // Every axis a sheet uses multiplies the matrix of every page that renders
  // it, so the cost is declared rather than inherited.
  { axes: [tone, interaction] },
);
`;

function uiComponentsTs(context: TemplateContext): string {
  const styleImport = "import { link, surface } from './ui.style';";
  const hasI18n = context.config.i18n.enabled;
  const i18nImport = hasI18n ? "\nimport { I18n } from '../../i18n';" : '';
  const continueLabel = hasI18n
    ? "I18n.translate('ui.components.continue')"
    : "'Continue'";
  return `import { a, button, craftComponent } from '@craft-ts/component';
${styleImport}${i18nImport}

export const Button = craftComponent('Button', () => button('continue', { class: surface.card, type: 'button', 'aria-label': ${continueLabel} }, ${continueLabel}));
// The hovered state is a variant of one class, not a second component. Its
// colours are checked by \`npm run style:check\` without a browser.
export const Link = craftComponent('Link', () => a('more', { class: link.root, href: '#', 'aria-label': ${continueLabel} }, ${continueLabel}));
`;
}

function mainTs(): string {
  return `import { bootstrapCraft } from '@craft-ts/component';
import { appConfig } from './app/app.config';
import { startCraftTypecheckIndicator } from './dev-typecheck-indicator';
import 'virtual:craft-style.css';

startCraftTypecheckIndicator();
bootstrapCraft({ config: appConfig });
`;
}

function typecheckIndicatorTs(context: TemplateContext): string {
  const i18nEnabled = context.config.i18n.enabled;
  const i18nImport = i18nEnabled
    ? "import { createStarterI18nRuntime } from './i18n';\n"
    : '';
  // Outside the Craft tree, and only ever in one browser page: the indicator
  // reads a runtime of its own rather than the application's I18n service.
  const i18nRuntime = i18nEnabled
    ? '\n  const i18n = createStarterI18nRuntime();'
    : '';
  const text = (key: string, literal: string) =>
    i18nEnabled ? `i18n.t('ui.typecheck.${key}')` : `'${literal}'`;
  return `/// <reference types="vite/client" />
import { typecheckIndicator } from './dev-typecheck-indicator.style';
${i18nImport}import { ɵinjectCraftTemporalRuntime } from '@craft-ts/core/internal';

/* eslint-disable craft-ts/prefer-browser-boundaries, craft-ts/prefer-craft-http-transport, craft-ts/no-async-await -- Dev-server bootstrap adapter, intentionally outside the Craft component tree. */
export function startCraftTypecheckIndicator(): void {
  if (!import.meta.env.DEV) return;${i18nRuntime}

  const indicator = document.createElement('div');
  const message = document.createElement('span');
  const dismiss = document.createElement('button');

  indicator.className = typecheckIndicator.root;
  indicator.setAttribute('role', 'status');
  indicator.setAttribute('aria-live', 'polite');
  message.textContent = ${text('running', 'Type checking in progress…')};
  dismiss.type = 'button';
  dismiss.className = typecheckIndicator.dismiss;
  dismiss.setAttribute('aria-label', ${text('dismiss', 'Dismiss type-check warning')});
  dismiss.title = ${text('dismiss', 'Dismiss')};
  dismiss.textContent = '×';
  dismiss.hidden = true;
  indicator.append(message, dismiss);
  document.body.append(indicator);

  let dismissed = false;
  dismiss.addEventListener('click', () => {
    dismissed = true;
    indicator.remove();
  });

  const poll = async (): Promise<void> => {
    try {
      const response = await fetch('/__craft/typecheck', { cache: 'no-store' });
      const payload: { status?: 'running' | 'passed' | 'failed' } = await response.json();
      if (dismissed) return;
      if (payload.status === 'passed') {
        indicator.remove();
        return;
      }
      if (payload.status === 'failed') {
        indicator.setAttribute('data-typecheck', 'failed');
        message.textContent = ${text('failed', 'Type checking failed — app is still running')};
        dismiss.hidden = false;
        return;
      }
    } catch {
      // Keep polling while Vite is starting.
    }
    ɵinjectCraftTemporalRuntime().schedule(() => void poll(), 250, {
      owner: 'dev-typecheck-indicator',
    });
  };
  void poll();
}
`;
}

function appTs(context: TemplateContext): string {
  const designSystem = context.config.designSystem !== 'none';
  const spanImport = context.config.demoPages ? '  span,\n' : '';
  const uiImport = designSystem
    ? "import { appTheme } from './ui/ui.style';\n"
    : '';
  const themeOpen = designSystem
    ? 'div({ class: [appTheme.root, shell.root] }, ['
    : 'div({ class: shell.root }, [';
  const themeClose = designSystem ? '])' : '])';
  const i18nEnabled = context.config.i18n.enabled;
  const text = (key: string, literal: string) =>
    i18nEnabled ? `I18n.translate('${key}')` : `'${literal}'`;
  const i18nImport = i18nEnabled ? "import { I18n } from '../i18n';\n" : '';
  const localeSwitcher =
    i18nEnabled && context.locales.length > 1
      ? context.locales
          .map(
            (locale) =>
              `        button('locale-${locale}', { class: shell.link, type: 'button', 'aria-label': I18n.translate('ui.locale.${localeKey(locale)}'), click: I18n.language.use${localeKey(locale)} }, I18n.translate('ui.locale.${localeKey(locale)}')),`,
          )
          .join('\n')
      : '';
  const buttonImport = localeSwitcher ? '  button,\n' : '';
  const badge = context.config.demoPages
    ? `        span({ class: shell.badge }, ${text('ui.badge', 'Experimental · feedback welcome')}),`
    : '';
  const navigation = context.config.demoPages
    ? `        a('home', { class: shell.link, 'aria-label': ${text('ui.nav.home', 'Home')} }, ${text('ui.nav.home', 'Home')}).pipe(CraftRouterLink({ to: '' })),
        a('services', { class: shell.link, 'aria-label': ${text('ui.nav.services', 'Services')} }, ${text('ui.nav.services', 'Services')}).pipe(CraftRouterLink({ to: 'services' })),
        a('about', { class: shell.link, 'aria-label': ${text('ui.nav.about', 'About')} }, ${text('ui.nav.about', 'About')}).pipe(CraftRouterLink({ to: 'about' })),`
    : `        a('${context.config.domain}', { class: shell.link, 'aria-label': ${text('ui.nav.domain', context.config.domain)} }, ${text('ui.nav.domain', context.config.domain)}).pipe(CraftRouterLink({ to: '${context.config.domain}' })),`;
  return `import {
  a,
${buttonImport}  CraftRouterOutlet,
  craftComponent,
  div,
  main,
  nav,
${spanImport}
} from '@craft-ts/component';
import { CraftRouterLink } from '@craft-ts/core';
${i18nImport}${uiImport}import { shell } from './app.style';

export const App = craftComponent('App', () =>
  ${themeOpen}
    nav({ class: shell.nav }, [
${navigation}
${localeSwitcher}
${badge}
    ]),
    main({ class: shell.main }, CraftRouterOutlet()),
  ${themeClose},
);
`;
}

function routesTs(context: TemplateContext): string {
  if (!context.config.demoPages) return domainRoutesTs(context);
  const httpErrorHandler =
    context.config.backendRuntime !== 'none'
      ? `    HttpError: craftExceptionHandler(function* ({ globalError }) {
      return globalError();
    }),
`
      : '';
  const welcomeErrorHandler =
    context.config.frontendRuntime === 'effect' &&
    context.config.backendRuntime === 'none'
      ? `      WelcomeApiError: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
`
      : '';
  const backendEffectErrorHandler =
    context.config.backendRuntime === 'effect'
      ? `    StarterRepositoryError: craftExceptionHandler(function* ({ globalError }) {
      return globalError();
    }),
`
      : '';
  return `/* eslint-disable require-yield -- Route exception outcomes are synchronous by design. */
import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type RouteCheckedDI,
} from '@craft-ts/core';

export const { appRoutes } = craftRoutes('app', [
  craftRoute('', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./home-page')).then(
        (module: typeof import('./home-page')) => module.default,
      ),
    ),
  }, {
${httpErrorHandler}
${backendEffectErrorHandler}
${welcomeErrorHandler}  }),
  craftRoute('about', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./about-page')).then(
        (module: typeof import('./about-page')) => module.default,
      ),
    ),
  }, {
    HttpError: craftExceptionHandler(function* ({ globalError }) {
      return globalError();
    }),
  }),
  craftRoute('services', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./services-page')).then(
        (module: typeof import('./services-page')) => module.default,
      ),
    ),
  }, {
    HttpError: craftExceptionHandler(function* ({ globalError }) {
      return globalError();
    }),
  }),
]);

assertExhaustiveRouteExceptions(appRoutes);

type _CheckHomePageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./home-page'))['default']>,
  'CraftRouter',
  never,
  'component: home-page'
>;
type _CanRunHomePage = CanRun<_CheckHomePageDI>;

type _CheckAboutPageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./about-page'))['default']>,
  'CraftRouter',
  never,
  'component: about-page'
>;
type _CanRunAboutPage = CanRun<_CheckAboutPageDI>;

type _CheckServicesPageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./services-page'))['default']>,
  'CraftRouter',
  never,
  'component: services-page'
>;
type _CanRunServicesPage = CanRun<_CheckServicesPageDI>;

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    App: typeof appRoutes.META_PATHS;
  }
}

`;
}

function domainRoutesTs(context: TemplateContext): string {
  const domain = context.config.domain;
  const type = typeNameForTemplate(domain);
  return `/* eslint-disable require-yield -- Route exception outcomes are synchronous by design. */
import { loadCraftComponent } from '@craft-ts/component';
import { craftRoutes, type CanRun, type ComponentDepsOf, type RouteCheckedDI } from '@craft-ts/core';

export const { appRoutes } = craftRoutes('app', [
  {
    path: '${domain}',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./features/${domain}/${domain}-page')).then(
        (module: typeof import('./features/${domain}/${domain}-page')) => module.default,
      ),
    ),
  },
]);

type _Check${type}PageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./features/${domain}/${domain}-page'))['default']>,
  'CraftRouter',
  never,
  'component: ${domain}-page'
>;
type _CanRun${type}Page = CanRun<_Check${type}PageDI>;

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    App: typeof appRoutes.META_PATHS;
  }
}
`;
}

function typeNameForTemplate(value: string): string {
  return value
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function plainAppConfig(context: TemplateContext): string {
  const serverTransport =
    context.config.backendRuntime !== 'none'
      ? '  provideDefaultServerFunctionTransport(),\n'
      : '';
  return `import { provideCraftRootComponent, withProviders } from '@craft-ts/component';
import {
  craftAppConfig,
  provideCraftRouter,
${context.config.backendRuntime !== 'none' ? '  provideDefaultServerFunctionTransport,\n' : ''}
} from '@craft-ts/core';
import { provideCraftDevTools } from '@craft-ts/core/devtools';
import { App } from './app';
import { appRoutes } from './app.routes';

const developmentProviders = import.meta.env.DEV ? provideCraftDevTools() : [];

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    ...developmentProviders,
    provideCraftRootComponent(App),
    provideCraftRouter(appRoutes.toRoutes()),
${serverTransport}  ]),
);
`;
}

function apiTs(context: TemplateContext): string {
  if (context.config.backendRuntime !== 'none') {
    return `import { getStarterMessage } from '../starter.fn-client';
export type { StarterResponse as WelcomeResponse } from '../starter.fn-client';
export function loadWelcome() {
  return getStarterMessage({ filter: 'starter' });
}
`;
  }
  return `import { craftSleep } from '@craft-ts/core';

export type WelcomeResponse = {
  readonly title: string;
  readonly body: string;
};

export function* loadWelcome() {
  // No backend is configured: simulate the typed API boundary locally.
  yield* craftSleep(10);
  return {
    title: 'Local welcome',
    body: 'This response is local because no backend is configured.',
  };
}
`;
}

function serverFiles(context: TemplateContext): Record<string, string> {
  if (context.config.backendRuntime === 'none') return {};
  const effect = context.config.backendRuntime === 'effect';
  const fnServer = effect
    ? `import { serverFunction, type ServerFunctionSuccess } from '@craft-ts/core/server';
import { Effect, Schema } from 'effect';
import { StarterRepository } from './server/repository';
import { starterMiddleware } from './starter.mw-serveur';

const inputSchema = Schema.toStandardSchemaV1(Schema.Struct({ filter: Schema.String }));
const outputSchema = Schema.toStandardSchemaV1(Schema.Struct({ title: Schema.String, body: Schema.String }));

export const getStarterMessage = serverFunction(
  'starter.welcome', inputSchema, { exposure: 'client', output: outputSchema },
).use(starterMiddleware).handler(({ input }) => Effect.gen(function* () {
  const repository = yield* StarterRepository;
  return yield* repository.welcome(input.filter);
})).exposeErrors({
  StarterRepositoryError: (errorPayload) => ({
    code: 'STARTER_REPOSITORY_FAILURE',
    status: 503,
    payload: { filter: errorPayload.filter, message: errorPayload.message },
  }),
});

export type StarterResponse = ServerFunctionSuccess<typeof getStarterMessage>;
`
    : `import type { SchemaOutput, ServerFunctionContractOutput } from '@craft-ts/core';
import { flatMapContext, mapContext, portableServerFunction } from '@craft-ts/core/server';
import type { StandardSchemaV1 } from '@craft-ts/core';
import { StarterRepository } from './server/repository';

type Input = { readonly filter: string };
const inputSchema: StandardSchemaV1<Input, Input> = { '~standard': { version: 1, vendor: 'craft-starter', types: undefined,
  validate(value: unknown) { return typeof value === 'object' && value !== null && typeof (value as Input).filter === 'string'
    ? { value: value as Input } : { issues: [{ message: 'filter must be a string' }] }; } } };
const outputSchema: StandardSchemaV1<{ readonly title: string; readonly body: string }, { readonly title: string; readonly body: string }> = { '~standard': { version: 1, vendor: 'craft-starter', types: undefined,
  validate(value: unknown) { return typeof value === 'object' && value !== null && typeof (value as { title?: unknown }).title === 'string' && typeof (value as { body?: unknown }).body === 'string'
    ? { value: value as { readonly title: string; readonly body: string } } : { issues: [{ message: 'welcome response must contain title and body' }] }; } } };

export const getStarterMessage = portableServerFunction('starter.welcome', inputSchema, { exposure: 'client', output: outputSchema })
  .pipe(
    mapContext(({ input }) => ({ normalizedFilter: input.filter.trim() })),
    flatMapContext(() => StarterRepository.welcome()),
  )
  .handler(async ({ context }) => context.value as SchemaOutput<typeof outputSchema>)
  .exposeErrors({});

export type StarterResponse = ServerFunctionContractOutput<typeof getStarterMessage['contract']>;
`;
  const repository = effect
    ? `import { Context, Data, Effect, Layer } from 'effect';

export type StarterRepositoryShape = {
  readonly welcome: (filter: string) => Effect.Effect<
    { readonly title: string; readonly body: string },
    StarterRepositoryError
  >;
};
export class StarterRepository extends Context.Service<StarterRepository, StarterRepositoryShape>()('starter/StarterRepository') {}
export class StarterRepositoryError extends Data.TaggedError('StarterRepositoryError')<{
  readonly filter: string;
  readonly message: string;
}> {}

export const StarterRepositoryLive = Layer.succeed(StarterRepository, {
  welcome: (filter) => Effect.tryPromise({
    try: () => filter === 'error'
      ? Promise.reject(new Error('The starter repository failed.'))
      : Promise.resolve({ title: 'Hello from the server', body: 'Effect server function: ' + filter }),
    catch: (cause) => new StarterRepositoryError({
      filter,
      message: cause instanceof Error ? cause.message : String(cause),
    }),
  }),
});
`
    : `export const StarterRepository = {
  welcome: async () => ({ value: { title: 'Hello from the server', body: 'Promise server function works.' } }),
};
`;
  const application = effect
    ? `import { createServer, type Server } from '@craft-ts/core/server';
import { executeEffect } from '@craft-ts/effect';
${context.config.i18n.enabled ? "import { Layer } from 'effect';\n" : ''}
import { getStarterMessage } from '../starter.fn-serveur';
import { StarterRepositoryLive } from './repository';
${context.config.i18n.enabled ? "import { serverI18nLayer } from './i18n';\n" : ''}

export const runtimeLayer = ${context.config.i18n.enabled ? 'Layer.mergeAll(StarterRepositoryLive, serverI18nLayer)' : 'StarterRepositoryLive'};

export function createApplication(layer = runtimeLayer): Server {
  return createServer({
    functions: [getStarterMessage],
    execute: executeEffect(layer).run,
    runtimeOptions: {
      maxBodyBytes: 1_000_000,
      maxOutputBytes: 1_000_000,
      timeoutMs: 10_000,
    },
  });
}

export const application = createApplication();
`
    : `import { createServer, type Server } from '@craft-ts/core/server';
import { getStarterMessage } from '../starter.fn-serveur';

export function createApplication(): Server {
  return createServer({
    functions: [getStarterMessage],
    runtimeOptions: {
      maxBodyBytes: 1_000_000,
      maxOutputBytes: 1_000_000,
      timeoutMs: 10_000,
    },
  });
}

export const application = createApplication();
`;

  const nodeHttp = `
import { application } from './application';
import type { IncomingMessage, ServerResponse } from 'node:http';

export function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const abortController = new AbortController();
  const abort = () => abortController.abort();
  const close = () => {
    if (!request.complete) abort();
  };
  request.once('aborted', abort);
  request.once('close', close);
  return application
    .handle(toWebRequest(request, abortController.signal))
    .then((webResponse) => writeWebResponse(webResponse, response, request.method === 'HEAD'))
    .finally(() => {
    request.off('aborted', abort);
    request.off('close', close);
    });
}

function toWebRequest(request: IncomingMessage, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const method = request.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const body = hasBody
    ? new ReadableStream<Uint8Array>({
        start(controller) {
          request.on('data', (chunk) => {
            controller.enqueue(
              typeof chunk === 'string' ? new TextEncoder().encode(chunk) : new Uint8Array(chunk),
            );
          });
          request.once('end', () => controller.close());
          request.once('error', (cause) => controller.error(cause));
        },
        cancel() {
          request.destroy();
        },
      })
    : undefined;
  const requestInit: RequestInit & { duplex?: 'half' } = {
    method,
    headers,
    signal,
    ...(body ? { body, duplex: 'half' } : {}),
  };
  return new Request(
    'http://' + (request.headers.host ?? '127.0.0.1') + (request.url ?? '/'),
    requestInit,
  );
}

function writeWebResponse(
  webResponse: Response,
  response: ServerResponse,
  head: boolean,
): Promise<void> {
  response.statusCode = webResponse.status;
  webResponse.headers.forEach((value, name) => response.setHeader(name, value));
  if (head || webResponse.body === null) {
    response.end();
    return Promise.resolve();
  }
  return webResponse.arrayBuffer().then((body) => {
    response.end(Buffer.from(body));
  });
}
`;

  const client = `import { createServerFunctionClient, craftUnique } from '@craft-ts/core';
import type { getStarterMessage as ServerGetStarterMessage, StarterResponse } from './starter.fn-serveur';

export type { StarterResponse };
export const getStarterMessage = createServerFunctionClient<typeof ServerGetStarterMessage>(craftUnique('starter.welcome'));
`;
  const compatibilityServer = `export { application, createApplication } from './application';
${effect ? "export { runtimeLayer } from './application';\n" : ''}export { handleRequest } from './node-http';
`;
  return {
    'src/server/repository.ts': repository,
    'src/server/application.ts': application,
    'src/server/node-http.ts': nodeHttp,
    'src/server/server.ts': compatibilityServer,
    'src/starter.fn-serveur.ts': fnServer,
    'src/starter.fn-client.ts': client,
    ...(effect && context.config.i18n.enabled
      ? {
          'src/server/i18n.ts':
            "import { provideI18nRuntime } from '@craft-ts/i18n-effect';\nimport { Layer } from 'effect';\nimport { createStarterI18nRuntime } from '../i18n/runtime';\n\n// Suspended: the runtime is built with the layer, not when the module loads.\nexport const serverI18nLayer = Layer.suspend(() => provideI18nRuntime(createStarterI18nRuntime()));\n",
        }
      : {}),
    ...(effect
      ? {
          'src/starter.mw-serveur.ts':
            "import { Effect } from 'effect';\nimport { effectServerMiddleware } from '@craft-ts/effect';\n\nexport const starterMiddleware = effectServerMiddleware('starter.middleware', () =>\n  Effect.gen(function* () {\n    yield* Effect.log('starter middleware executed');\n    return { value: undefined };\n  }),\n);\n",
        }
      : {}),
    'vitest.server.config.ts': `import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { name: 'craft-starter-server', globals: true, environment: 'node', include: ['src/server/**/*.spec.ts'] } });
`,
    'src/server/server.spec.ts': serverSpec(context),
  };
}

function serverSpec(context: TemplateContext): string {
  const effectFailure =
    context.config.backendRuntime === 'effect'
      ? `
  it('exposes the typed Effect repository failure', async () => {
    const response = await application.handle(new Request('http://127.0.0.1/__server-functions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'starter.welcome', input: { filter: 'error' } }),
    }));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: { _tag: 'StarterRepositoryError', code: 'STARTER_REPOSITORY_FAILURE', filter: 'error' },
    });
  });
`
      : '';
  return `import { createServer as createNodeServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import type { StandardSchemaV1 } from '@craft-ts/core';
import { createServer, serverFunction } from '@craft-ts/core/server';
import { application, handleRequest } from './server';

const invalidInputSchema: StandardSchemaV1<unknown, unknown> = {
  '~standard': { version: 1, vendor: 'craft-starter-test', types: undefined,
    validate(value: unknown) { return { value }; } },
};
const invalidOutputSchema: StandardSchemaV1<{ readonly required: string }, { readonly required: string }> = {
  '~standard': { version: 1, vendor: 'craft-starter-test', types: undefined,
    validate(value: unknown) {
      return typeof value === 'object' && value !== null && typeof (value as { required?: unknown }).required === 'string'
        ? { value: value as { readonly required: string } }
        : { issues: [{ message: 'required must be a string' }] };
    } },
};
const invalidOutput = serverFunction(
  'starter.invalid-output',
  invalidInputSchema,
  { exposure: 'server', output: invalidOutputSchema },
).handler(() => ({ required: 123 })).exposeErrors({});

describe('server function registry', () => {
  it('invokes the starter function through the registry', async () => {
    await expect(application.invoke('starter.welcome', { filter: 'Ada' })).resolves.toMatchObject({
      title: 'Hello from the server',
    });
  });

  it('rejects invalid input', async () => {
    await expect(application.invoke('starter.welcome', { filter: 123 })).rejects.toThrow(
      'CRAFT_SERVER_FUNCTION_INPUT_INVALID',
    );
  });

  it('rejects invalid output', async () => {
    const server = createServer({ functions: [invalidOutput] });
    await expect(server.invoke('starter.invalid-output', undefined)).rejects.toThrow(
      'CRAFT_SERVER_FUNCTION_OUTPUT_INVALID',
    );
  });
${effectFailure}

  it('serves a real HTTP request through the Node adapter', async () => {
    const nodeServer = createNodeServer((request, response) => {
      void handleRequest(request, response).catch((error: unknown) => {
        if (!response.headersSent) response.statusCode = 500;
        response.end('Internal Server Error');
        throw error;
      });
    });
    await new Promise<void>((resolve) => nodeServer.listen(0, '127.0.0.1', resolve));
    const address = nodeServer.address();
    if (!address || typeof address === 'string') throw new Error('Server did not start.');
    try {
      const response = await fetch('http://127.0.0.1:' + address.port + '/__server-functions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: 'starter.welcome', input: { filter: 'Ada' } }),
      });
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ title: 'Hello from the server' });
    } finally {
      await new Promise<void>((resolve, reject) => nodeServer.close((error) => error ? reject(error) : resolve()));
    }
  });

  it('rejects unsupported method and content type', async () => {
    await expect(application.handle(new Request('http://127.0.0.1/__server-functions'))).resolves.toHaveProperty('status', 405);
    await expect(application.handle(new Request('http://127.0.0.1/__server-functions', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{}',
    }))).resolves.toHaveProperty('status', 415);
  });
});
`;
}

function referenceFiles(context: TemplateContext): Record<string, string> {
  if (!context.config.references.craftTs && !context.config.references.effectTs)
    return {};
  const manifest: Record<string, unknown> = {
    schemaVersion: 1,
    mode: 'context',
    effectEnabled:
      context.config.frontendRuntime === 'effect' ||
      context.config.backendRuntime === 'effect',
  };
  if (context.config.references.craftTs)
    manifest['craftTs'] = {
      url: 'https://github.com/craft-ts/craft-ts.git',
      requestedRef: context.config.references.craftTsRef,
      resolvedSha: '',
      path: '.references/craft-ts',
    };
  if (context.config.references.effectTs)
    manifest['effectTs'] = {
      url: 'https://github.com/Effect-TS/effect.git',
      requestedRef: context.config.references.effectTsRef,
      resolvedSha: '',
      path: '.references/effect-ts',
    };
  const resolver =
    "import { readFileSync } from 'node:fs'; import { join, resolve } from 'node:path';\nexport function resolveReferenceManifest(root) { return JSON.parse(readFileSync(join(root, '.references/manifest.json'), 'utf8')); }\nexport function resolveReferencePath(root, name) { const manifest = resolveReferenceManifest(root); return manifest[name] ? resolve(root, manifest[name].path) : undefined; }\n";
  const editorSettings = `{
  "typescript.preferences.autoImportFileExcludePatterns": [".references/**"],
  "javascript.preferences.autoImportFileExcludePatterns": [".references/**"],
  "files.exclude": { ".references/**": true },
  "files.watcherExclude": { ".references/**": true },
  "search.exclude": { ".references/**": true }
}
`;
  const updater = `import { execFileSync } from 'node:child_process'; import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'; import { join, relative, resolve } from 'node:path';
const projectRoot = realpathSync(resolve(import.meta.dirname, '..'));
const gitRoot = realpathSync(resolve(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: projectRoot, encoding: 'utf8' }).trim()));
const manifestPath = join(projectRoot, '.references/manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const metadataKeys = new Set(['schemaVersion', 'mode', 'effectEnabled']);
const subtreeSha = () => {
  const message = execFileSync('git', ['log', '-n', '20', '--format=%B'], { cwd: gitRoot, encoding: 'utf8' });
  return message.match(/^git-subtree-split: ([0-9a-f]{40})$/m)?.[1];
};
if (execFileSync('git', ['status', '--short'], { cwd: gitRoot, encoding: 'utf8' }).trim()) {
  throw new Error('Working tree is not clean; commit or stash changes before updating vendored references.');
}
for (const [, entry] of Object.entries(manifest).filter(([key, value]) => !metadataKeys.has(key) && value && value.path)) {
  const path = resolve(projectRoot, entry.path);
  if (!existsSync(path)) throw new Error('Missing vendored reference: ' + path);
  if (existsSync(join(path, '.git'))) throw new Error('Nested Git clone found; migrate this reference to git subtree: ' + path);
  const prefix = relative(gitRoot, path).replaceAll('\\\\', '/');
  const before = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: gitRoot, encoding: 'utf8' }).trim();
  execFileSync('git', ['subtree', 'pull', '--prefix=' + prefix, entry.url, entry.requestedRef, '--squash'], { cwd: gitRoot, stdio: 'inherit' });
  const after = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: gitRoot, encoding: 'utf8' }).trim();
  if (after !== before) {
    const sha = subtreeSha();
    if (sha) entry.resolvedSha = sha;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\\n');
    const manifestRelative = relative(gitRoot, realpathSync(manifestPath)).replaceAll('\\\\', '/');
    execFileSync('git', ['add', '--', manifestRelative], { cwd: gitRoot });
    execFileSync('git', ['commit', '--amend', '--no-edit'], { cwd: gitRoot, stdio: 'inherit' });
  }
}
`;
  return {
    '.gitignore': GENERATED_GITIGNORE,
    '.vscode/settings.json': editorSettings,
    '.references/manifest.json': json(manifest),
    'scripts/reference-resolver.mjs': resolver,
    'scripts/update-references.mjs': updater,
    ...(context.config.references.craftTs
      ? { 'scripts/update-craft-ts.mjs': updater }
      : {}),
    ...(context.config.references.effectTs
      ? { 'scripts/update-effect-ts.mjs': updater }
      : {}),
  };
}

function referenceEntries(
  config: StarterConfig,
): readonly [string, string, string, string][] {
  return [
    config.references.craftTs
      ? [
          'craftTs',
          'https://github.com/craft-ts/craft-ts.git',
          config.references.craftTsRef,
          '.references/craft-ts',
        ]
      : undefined,
    config.references.effectTs
      ? [
          'effectTs',
          'https://github.com/Effect-TS/effect.git',
          config.references.effectTsRef,
          '.references/effect-ts',
        ]
      : undefined,
  ].filter(
    (entry): entry is [string, string, string, string] => entry !== undefined,
  );
}

function subtreeSourceSha(root: string): string | undefined {
  const message = execFileSync('git', ['log', '-n', '20', '--format=%B'], {
    cwd: root,
    encoding: 'utf8',
  });
  return message.match(/^git-subtree-split: ([0-9a-f]{40})$/m)?.[1];
}

function gitTopLevel(root: string): string {
  return realpathSync(
    resolve(
      execFileSync('git', ['rev-parse', '--show-toplevel'], {
        cwd: root,
        encoding: 'utf8',
      }).trim(),
    ),
  );
}

function ensureGitHistoryForSubtree(root: string): string {
  initialiseGitRepository(root);
  const gitRoot = gitTopLevel(root);
  try {
    execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
      cwd: gitRoot,
      stdio: 'ignore',
    });
  } catch {
    let hasStagedChanges = false;
    try {
      execFileSync('git', ['diff', '--cached', '--quiet'], {
        cwd: gitRoot,
        stdio: 'ignore',
      });
    } catch {
      hasStagedChanges = true;
    }
    if (hasStagedChanges)
      throw new Error(
        'Cannot initialize git subtree with staged changes; commit them first.',
      );
    execFileSync(
      'git',
      [
        'commit',
        '--allow-empty',
        '--only',
        '-m',
        'chore: initialize repository for vendored references',
      ],
      { cwd: gitRoot, stdio: 'inherit' },
    );
  }
  return gitRoot;
}

function ensureReferenceSubtrees(root: string, config: StarterConfig): void {
  const entries = referenceEntries(config);
  if (entries.length === 0) return;

  const gitRoot = ensureGitHistoryForSubtree(root);
  const manifestPath = join(root, '.references', 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<
    string,
    { path?: string; resolvedSha?: string }
  >;

  for (const [name, url, ref, relativePath] of entries) {
    const target = join(root, relativePath);
    if (existsSync(target)) {
      if (existsSync(join(target, '.git')))
        throw new Error(
          `Nested Git clone found at ${target}; remove it before using the vendored subtree.`,
        );
      continue;
    }

    const prefix = relative(
      gitRoot,
      join(realpathSync(root), relativePath),
    ).replaceAll('\\', '/');
    execFileSync(
      'git',
      ['subtree', 'add', `--prefix=${prefix}`, url, ref, '--squash'],
      { cwd: gitRoot, stdio: 'inherit' },
    );
    const sha = subtreeSourceSha(gitRoot);
    if (sha) manifest[name] = { ...manifest[name], resolvedSha: sha };
    writeFileSync(
      manifestPath,
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );
    execFileSync(
      'git',
      ['add', '--', relative(gitRoot, realpathSync(manifestPath))],
      {
        cwd: gitRoot,
      },
    );
    execFileSync('git', ['commit', '--amend', '--no-edit'], {
      cwd: gitRoot,
      stdio: 'inherit',
    });
  }
}

function ensureGitignore(root: string): void {
  const gitignorePath = join(root, '.gitignore');
  if (!existsSync(gitignorePath)) {
    writeFileSync(gitignorePath, GENERATED_GITIGNORE, 'utf8');
    return;
  }
  const existing = readFileSync(gitignorePath, 'utf8');
  const existingLines = new Set(
    existing.split(/\r?\n/).map((line) => line.trim()),
  );
  const missing = GENERATED_GITIGNORE.trimEnd()
    .split('\n')
    .filter((line) => !existingLines.has(line));
  if (missing.length > 0) {
    writeFileSync(
      gitignorePath,
      `${existing.trimEnd()}\n\n# CraftTS generated project\n${missing.join('\n')}\n`,
      'utf8',
    );
  }
}

function initialiseGitRepository(root: string): void {
  if (existsSync(join(root, '.git'))) return;
  try {
    const parentRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (parentRoot && resolve(parentRoot) !== resolve(root)) return;
  } catch {
    // The destination is not inside an existing Git worktree.
  }
  execFileSync('git', ['init', '--quiet'], { cwd: root, stdio: 'ignore' });
}

function aboutPageTs(context: TemplateContext): string {
  const designSystem = context.config.designSystem !== 'none';
  const surfaceImport = designSystem
    ? "import { surface } from './ui/ui.style';\n"
    : "import { shell } from './app.style';\n";
  const card = designSystem
    ? '{ class: surface.card }, '
    : '{ class: shell.content }, ';
  const sample = context.config.i18n.enabled
    ? [
        "p(I18n.translate('order.summary', { amount: 1234.5, count: 2, date: Date.UTC(2026, 0, 15) })),",
      ]
    : [];
  const title = context.config.i18n.enabled
    ? "I18n.translate('ui.about.title')"
    : "'About this starter'";
  const body = context.config.i18n.enabled
    ? "I18n.translate('ui.about.body')"
    : "'This page proves that Craft routing and lazy component loading are wired.'";
  const i18nImport = context.config.i18n.enabled
    ? "import { I18n } from '../i18n';\n"
    : '';
  const children = [
    `heading({ 'aria-label': ${title} }, ${title}),`,
    ...sample,
    `p(${body}),`,
  ].join('\n      ');
  return `import { craftComponent, div, heading, p } from '@craft-ts/component';
${surfaceImport}${i18nImport}

export const AboutPage = craftComponent('AboutPage', () =>
  div(${card}[
    ${children}
  ]),
);

export default AboutPage;
`;
}

function domainPageTs(context: TemplateContext): string {
  const domain = context.config.domain;
  const type = typeNameForTemplate(domain);
  const i18nEnabled = context.config.i18n.enabled;
  const i18nImport = i18nEnabled
    ? "import { I18n } from '../../../i18n';\n"
    : '';
  const title = i18nEnabled ? "I18n.translate('ui.domain.title')" : `'${type}'`;
  const body = i18nEnabled
    ? "I18n.translate('ui.domain.body')"
    : `'This is the ${domain} feature boundary. Add the domain flow here.'`;
  return `import { craftComponent, div, heading, p } from '@craft-ts/component';
import { shell } from '../../app.style';
${i18nImport}
/** Domain-first entry point. Add queries, mutations and forms in this feature. */
export const ${type}Page = craftComponent('${type}Page', () =>
  div({ class: shell.content }, [
    heading({ 'aria-label': ${title} }, ${title}),
    p(${body}),
  ]),
);

export default ${type}Page;
`;
}

function resetStarterScript(context: TemplateContext): string {
  const minimalContext: TemplateContext = {
    ...context,
    config: { ...context.config, demoPages: false },
  };
  const files = {
    'src/app/app.ts': appTs(minimalContext),
    'src/app/app.routes.ts': routesTs(minimalContext),
    [`src/app/features/${context.config.domain}/${context.config.domain}-page.ts`]:
      domainPageTs(minimalContext),
    [`src/app/features/${context.config.domain}/${context.config.domain}-page.spec.ts`]: `import { describe, expect, it } from 'vitest';
import ${typeNameForTemplate(context.config.domain)}Page from './${context.config.domain}-page';

describe('${context.config.domain} feature', () => {
  it('exports the domain entry point', () => expect(${typeNameForTemplate(context.config.domain)}Page).toBeDefined());
});
`,
    [`src/app/features/${context.config.domain}/README.md`]: `# ${context.config.domain} feature

This is the domain boundary generated by craft create. Add the query, mutation, form and server function for this feature here.
`,
    '.craft/starter.json': starterManifest(minimalContext),
    'README.md': readme(minimalContext),
  };
  const removed = [
    'src/app/api.ts',
    'src/app/domain.ts',
    'src/app/home-page.ts',
    'src/app/home-page.service.ts',
    'src/app/home-page.spec.ts',
    'src/app/about-page.ts',
    'src/app/services-page.ts',
    'e2e/starter.spec.ts',
    'e2e/i18n.spec.ts',
  ];
  return `import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const manifestPath = join(root, '.craft/starter.json');
if (!existsSync(manifestPath)) {
  throw new Error('This project was not generated by craft create.');
}
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
if (manifest.status !== 'demo') {
  console.log('Starter is already in domain-first state; nothing to reset.');
  process.exit(0);
}

for (const file of ${JSON.stringify(removed)}) {
  await rm(join(root, file), { recursive: true, force: true });
}
for (const [file, contents] of Object.entries(${JSON.stringify(files)})) {
  const target = join(root, file);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, contents, 'utf8');
}
console.log('Reset complete: demo pages removed; domain feature is ready.');
`;
}

function servicesPageTs(context: TemplateContext): string {
  const designSystem = context.config.designSystem !== 'none';
  const uiImport = designSystem
    ? "import { surface } from './ui/ui.style';\n"
    : "import { shell } from './app.style';\n";
  const card = designSystem
    ? '{ class: surface.card }, '
    : '{ class: shell.content }, ';
  const i18n =
    context.config.i18n.enabled && context.config.frontendRuntime !== 'effect'
      ? "import { I18n } from '../i18n';\n"
      : '';
  const effectI18n =
    context.config.frontendRuntime === 'effect' && context.config.i18n.enabled
      ? "import { I18n } from '../i18n';\n"
      : '';
  const hasI18n = context.config.i18n.enabled;
  const title = hasI18n ? "I18n.translate('ui.services.title')" : "'Services'";
  const effectLead = hasI18n
    ? "p(I18n.translate('ui.services.effect')),"
    : "p('Effect service: Context.Service + Layer + provideLayer are installed at app scope.'),";
  const body =
    context.config.frontendRuntime === 'effect'
      ? `${effectLead}
      ${hasI18n ? "p(I18n.translate('order.items', { count: 2 }))," : "p('The service contract is isolated from the page.'),"}`
      : `p(function* () { return (yield* StarterService()).label; }),
      ${hasI18n ? "p(I18n.translate('ui.services.plain'))," : "p('The service is resolved through Craft DI.'),"}`;
  const service =
    context.config.frontendRuntime === 'effect'
      ? ''
      : `import { craftExpose, craftService } from '@craft-ts/core';

// A craftService exposes what it yields, under its name.
const { StarterService } = craftService({ name: 'StarterService', providedIn: 'global' }, function* () {
  yield* craftExpose('label', 'resolved through Craft DI');
});
`;
  return `import { craftComponent, div, heading, p } from '@craft-ts/component';
${uiImport}${i18n}${effectI18n}${service}
export const ServicesPage = craftComponent('ServicesPage', () =>
  div(${card}[
    heading({ 'aria-label': ${title} }, ${title}),
    ${body}
  ]),
);

export default ServicesPage;
`;
}

function plainHomePageTs(context: TemplateContext): string {
  const designSystem = context.config.designSystem !== 'none';
  const surfaceImport = designSystem
    ? "import { surface } from './ui/ui.style';\n"
    : "import { shell } from './app.style';\n";
  const card = designSystem
    ? '{ class: surface.card }, '
    : '{ class: shell.content }, ';
  const note = designSystem ? '{ class: surface.note }, ' : '';
  const message = designSystem
    ? "{ class: surface.message, 'data-tone': 'danger' }, "
    : '';
  const i18n = context.config.i18n.enabled
    ? "import { I18n } from '../i18n';\n"
    : '';
  const hasI18n = context.config.i18n.enabled;
  const summary = hasI18n
    ? "p(I18n.translate('order.summary', { amount: 1234.5, count: 2, date: Date.UTC(2026, 0, 15) })),"
    : "p('A framework-independent starter with a typed API boundary.'),";
  const title = hasI18n
    ? "I18n.translate('ui.home.title')"
    : "'Welcome to CraftTS'";
  const loading = hasI18n
    ? "I18n.translate('ui.home.loading')"
    : "'Loading API…'";
  const apiTitle = hasI18n
    ? "I18n.translate('ui.home.apiTitle')"
    : "'API title'";
  const apiBody = hasI18n ? "I18n.translate('ui.home.apiBody')" : "'API body'";
  const apiError = hasI18n
    ? "I18n.translate('ui.home.apiError')"
    : "'The API request failed. Check the network tab.'";
  return `import {
  craftComponent,
  div,
  heading,
  ifNode,
  p,
} from '@craft-ts/component';
${i18n}${surfaceImport}
import { HomePageViewModel } from './home-page.service';
export const HomePage = craftComponent('HomePage', () =>
  div(${card}[
    heading({ 'aria-label': ${title} }, ${title}),
    ${summary}
    ifNode('welcomeLoading', function* () {
      const { welcomeQuery } = yield* HomePageViewModel();
      return yield* welcomeQuery.isLoading();
    }, () => p(${note}${loading})),
    p(${apiTitle}),
    p(function* () {
      const { welcomeQuery } = yield* HomePageViewModel();
      return String((yield* welcomeQuery.value())?.title);
    }),
    p(${apiBody}),
    p(function* () {
      const { welcomeQuery } = yield* HomePageViewModel();
      return String((yield* welcomeQuery.value())?.body);
    }),
    ifNode('welcomeException', function* () {
      const { welcomeQuery } = yield* HomePageViewModel();
      return yield* welcomeQuery.hasException();
    }, () => p(${message}${apiError})),
  ]),
);

export default HomePage;
`;
}

function plainHomePageServiceTs(context: TemplateContext): string {
  const apiImport =
    context.config.backendRuntime === 'none'
      ? "import { loadWelcome } from './api';"
      : "import { getStarterMessage } from '../starter.fn-client';";
  const loader =
    context.config.backendRuntime === 'none'
      ? 'function* () { return yield* loadWelcome(); }'
      : "function* () { return yield* getStarterMessage({ filter: 'starter' }); }";
  return `import { craftService, query } from '@craft-ts/core';
${apiImport}

export const { HomePageViewModel } = craftService(
  { name: 'HomePageViewModel', providedIn: 'global' },
  function* () {
    yield* query('welcomeQuery', {
      params: () => true,
      loader: ${loader},
    });
  },
);
`;
}

function effectDomainTs(context: TemplateContext): string {
  const loadImplementation =
    context.config.backendRuntime === 'none'
      ? `  load: Effect.fnUntraced(function* () {
    // No backend is configured: simulate the typed API boundary locally.
    yield* Effect.sleep('10 millis');
    return {
      title: 'Local welcome',
      body: 'This response is local because no backend is configured.',
    };
  }),`
      : `  load: () =>
    Effect.tryPromise({
      try: async () => {
        const response = await fetch('/api/welcome');
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return (await response.json()) as WelcomeResponse;
      },
      catch: (cause) => new WelcomeApiError({ message: String(cause) }),
    }),`;
  const transportLintBoundary =
    context.config.backendRuntime === 'none'
      ? ''
      : '/* eslint-disable craft-ts/prefer-craft-http-transport, craft-ts/no-async-await, craft-ts/no-throw -- Effect owns this typed transport boundary. */\n';
  return `${transportLintBoundary}
import { Context, Data, Effect, Layer } from 'effect';

export type WelcomeResponse = {
  readonly title: string;
  readonly body: string;
};

export class WelcomeApiError extends Data.TaggedError('WelcomeApiError')<{
  readonly message: string;
}> {}

export type WelcomeRepository = {
  readonly load: () => Effect.Effect<WelcomeResponse, WelcomeApiError>;
};

export class WelcomeRepositoryService extends Context.Service<
  WelcomeRepositoryService,
  WelcomeRepository
>()('starter/WelcomeRepository') {}

export const WelcomeRepositoryLive = Layer.succeed(WelcomeRepositoryService, {
${loadImplementation}
});

export const loadWelcome = Effect.fnUntraced(function* () {
  const repository = yield* WelcomeRepositoryService;
  return yield* repository.load();
});
`;
}

function effectHomePageTs(context: TemplateContext): string {
  const designSystem = context.config.designSystem !== 'none';
  const surfaceImport = designSystem
    ? "import { surface } from './ui/ui.style';\n"
    : "import { shell } from './app.style';\n";
  const card = designSystem
    ? '{ class: surface.card }, '
    : '{ class: shell.content }, ';
  const note = designSystem ? '{ class: surface.note }, ' : '';
  const message = designSystem
    ? "{ class: surface.message, 'data-tone': 'danger' }, "
    : '';
  const i18nImports = context.config.i18n.enabled
    ? "import { I18n } from '../i18n';\n"
    : '';
  const effectImport =
    context.config.backendRuntime === 'none'
      ? ''
      : "import { Effect } from 'effect';\n";
  const hasI18n = context.config.i18n.enabled;
  const summary = hasI18n
    ? "p(I18n.translate('order.summary', { amount: 1234.5, count: 2, date: Date.UTC(2026, 0, 15) })),"
    : "p('The page uses queryEffect over a typed repository Layer.'),";
  const title = hasI18n
    ? "I18n.translate('ui.home.titleEffect')"
    : "'Welcome to CraftTS + Effect v4'";
  const loading = hasI18n
    ? "I18n.translate('ui.home.loading')"
    : "'Loading API…'";
  const apiTitle = hasI18n
    ? "I18n.translate('ui.home.apiTitle')"
    : "'API title'";
  const apiBody = hasI18n ? "I18n.translate('ui.home.apiBody')" : "'API body'";
  const effectLoader =
    context.config.backendRuntime === 'none'
      ? 'loadWelcome()'
      : 'Effect.tryPromise({ try: () => loadWelcome(), catch: (cause) => new Error(String(cause)) })';
  const effectErrorTag =
    context.config.backendRuntime === 'none'
      ? 'WelcomeApiError'
      : 'EffectFailure';
  const translatedError = hasI18n
    ? "yield* i18n.translate('ui.home.apiErrorDetail', { errorMessage })()"
    : "'API error: ' + errorMessage";
  // Resolved by the service: a computed only reads reactive values.
  const resolveI18n = hasI18n ? '    const i18n = yield* I18n();\n' : '';
  if (context.config.backendRuntime !== 'none') {
    const apiError = hasI18n
      ? "I18n.translate('ui.home.apiError')"
      : "'The API request failed. Check the network tab.'";
    return `import {
  craftComponent,
  div,
  heading,
  ifNode,
  p,
} from '@craft-ts/component';
${i18nImports}${surfaceImport}
import { HomePageViewModel } from './home-page.service';

export const HomePage = craftComponent('HomePage', () =>
  div(${card}[
    heading({ 'aria-label': ${title} }, ${title}),
    ${summary}
    ifNode('welcomeLoading', function* () {
      const { welcomeQuery } = yield* HomePageViewModel();
      return yield* welcomeQuery.isLoading();
    }, () => p(${note}${loading})),
    div([
      p(${apiTitle}),
      p(function* () {
        const { welcomeQuery } = yield* HomePageViewModel();
        return String((yield* welcomeQuery.value())?.title);
      }),
      p(${apiBody}),
      p(function* () {
        const { welcomeQuery } = yield* HomePageViewModel();
        return String((yield* welcomeQuery.value())?.body);
      }),
    ]),
    ifNode('welcomeException', function* () {
      const { welcomeQuery } = yield* HomePageViewModel();
      return yield* welcomeQuery.hasException();
    }, () => p(${message}${apiError})),
  ])
);

export default HomePage;
`;
  }
  return `import {
  craftComponent,
  div,
  heading,
  ifNode,
  p,
  span,
  withProviders,
} from '@craft-ts/component';
import { queryEffect } from '@craft-ts/effect';
import { craftComputed, craftService } from '@craft-ts/core';
${effectImport}
${i18nImports}${surfaceImport}
import { loadWelcome } from './api';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readWelcomeField(value: unknown, field: 'title' | 'body'): string {
  if (!isRecord(value) || !(field in value)) {
    return '';
  }
  const fieldValue = value[field];
  return typeof fieldValue === 'string' ? fieldValue : '';
}

const { HomePageViewModel, provideHomePageViewModel } = craftService(
  { name: 'HomePageViewModel', providedIn: 'toProvide' },
  function* () {
${resolveI18n}    const welcomeQuery = yield* queryEffect(
    'welcomeQuery',
    {
      method: (request: boolean) => request,
      loader: () => ${effectLoader},
    },
    function* ({ resource, exceptions }) {
      yield* craftComputed('hasWelcome', () => resource.hasValue());
      yield* craftComputed('welcomeTitle', function* () {
        return readWelcomeField(yield* resource.value(), 'title');
      });
      yield* craftComputed('welcomeBody', function* () {
        return readWelcomeField(yield* resource.value(), 'body');
      });
      yield* craftComputed('errorText', function* () {
        const loaderError = (yield* exceptions()).loader;
        const errorMessage = loaderError?.${effectErrorTag}?.message ?? 'Unknown API error';
        return ${translatedError};
      });
    },
    );
    yield* welcomeQuery.call(true);
  },
);

export const HomePage = craftComponent(
  'HomePage',
  () =>
  div(${card}[
    heading({ 'aria-label': ${title} }, ${title}),
    ${summary}
    ifNode('welcomeLoading', function* () {
      return yield* (yield* HomePageViewModel()).welcomeQuery.isLoading();
    }, () => p(${note}${loading})),
    ifNode('welcomeResult', function* () {
      return yield* (yield* HomePageViewModel()).welcomeQuery.hasWelcome();
    }, () =>
      div([
        p(${apiTitle}),
        p(function* () {
          return yield* (yield* HomePageViewModel()).welcomeQuery.welcomeTitle();
        }),
        p(${apiBody}),
        p(function* () {
          return yield* (yield* HomePageViewModel()).welcomeQuery.welcomeBody();
        }),
      ]),
    ),
    ifNode('welcomeException', function* () {
      return yield* (yield* HomePageViewModel()).welcomeQuery.hasException();
    }, () =>
      p(${message}span(function* () {
        return yield* (yield* HomePageViewModel()).welcomeQuery.errorText();
      })),
    ),
  ])
).pipe(withProviders(() => [provideHomePageViewModel()]));

export type HomePageError = unknown;

export default HomePage;
`;
}

function effectAppConfig(context: TemplateContext): string {
  const i18n = context.config.i18n.enabled;
  const hasLocalEffectRepository = context.config.backendRuntime === 'none';
  const effectLayer = hasLocalEffectRepository
    ? i18n
      ? 'Layer.mergeAll(WelcomeRepositoryLive, i18nLayer)'
      : 'WelcomeRepositoryLive'
    : i18n
      ? 'i18nLayer'
      : undefined;
  return `import { provideCraftRootComponent, withProviders } from '@craft-ts/component';
import {
  craftAppConfig,
  provideAppStart,
  provideCraftRouter,
${context.config.backendRuntime !== 'none' ? '  provideDefaultServerFunctionTransport,\n' : ''}
} from '@craft-ts/core';
import { provideCraftDevTools } from '@craft-ts/core/devtools';
import {
  installCraftEffectBridge,
  provideLayer,
} from '@craft-ts/effect';
${i18n && hasLocalEffectRepository ? "import { Layer } from 'effect';" : ''}
import { App } from './app';
import { appRoutes } from './app.routes';
${i18n ? "import { i18nLayer } from '../i18n/effect-layer';" : ''}
${hasLocalEffectRepository ? "import { WelcomeRepositoryLive } from './domain';" : ''}

const effectProviders = ${effectLayer ? `provideLayer(${effectLayer})` : 'undefined'};
const developmentProviders = import.meta.env.DEV ? provideCraftDevTools() : [];

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    ...developmentProviders,
    provideCraftRootComponent(App),
    provideCraftRouter(appRoutes.toRoutes()),
${context.config.backendRuntime !== 'none' ? '    provideDefaultServerFunctionTransport(),\n' : ''}
    ...(effectProviders ? [effectProviders] : []),
    provideAppStart(() => installCraftEffectBridge()),
  ]),
);

// Keep all application layers inside one provider: provideLayer replaces the
// level when registered twice, so separate providers would drop one layer.
`;
}

function unitTestTs(context: TemplateContext): string {
  const effect = context.mode === 'effect';
  const hasServer = context.config.backendRuntime !== 'none';
  const localEffectRepository = effect && !hasServer;
  const expectedTitle = hasServer ? 'Hello from the API' : 'Local welcome';
  const serverMock = hasServer
    ? `vi.mock('../starter.fn-client', async () => {
  const { craftSleep } = await import('@craft-ts/core');
  return {
    getStarterMessage: vi.fn(function* () {
      yield* craftSleep(0);
      return { title: 'Hello from the API', body: 'Server function works.' };
    }),
  };
});
`
    : '';
  return `// @vitest-environment jsdom
import { mountCraftComponent } from '@craft-ts/component';
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
${effect ? `import { installCraftEffectBridge${localEffectRepository ? ', provideLayer' : ''} } from '@craft-ts/effect';\n` : ''}${localEffectRepository ? "import { WelcomeRepositoryLive } from './domain';\n" : ''}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
${serverMock}import { HomePage } from './home-page';

describe('HomePage', () => {
  ${effect ? 'let disposeBridge: () => void;' : ''}
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
    ${effect ? 'disposeBridge = installCraftEffectBridge();' : ''}
  });

  afterEach(() => {
    ${effect ? 'disposeBridge();' : ''}
    vi.unstubAllGlobals();
    CraftTestBed.resetTestingModule();
  });

  it('renders the API result', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const injector = ${localEffectRepository ? 'CraftTestBed.rootInjector.createChild([provideLayer(WelcomeRepositoryLive)])' : 'CraftTestBed.rootInjector'};
    const mounted = mountCraftComponent(HomePage, host, injector as unknown as CraftInjector);
    CraftTestBed.tick();
    await vi.waitFor(() => expect(host.textContent).toContain('${expectedTitle}'));
    mounted.destroy();
  });
});
`;
}

function e2eTestTs(context: TemplateContext): string {
  const hasServer = context.config.backendRuntime !== 'none';
  const expectedTitle = hasServer ? 'Hello from the server' : 'Local welcome';
  const routeMock = hasServer ? '' : '';
  return `import { expect, test } from '@playwright/test';

${routeMock}

test('loads the API page and navigates to About', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Welcome to CraftTS/ })).toBeVisible();
  await expect(page.getByText('${expectedTitle}')).toBeVisible();
  await page.getByRole('link', { name: 'Services' }).click();
  await expect(page.getByRole('heading', { name: 'Services' })).toBeVisible();
  await page.getByRole('link', { name: 'About' }).click();
  await expect(page.getByRole('heading', { name: 'About this starter' })).toBeVisible();
});
`;
}

function i18nE2eTestTs(context: TemplateContext): string {
  const effect = context.config.frontendRuntime === 'effect';
  // Read from the same copy the catalogue is generated from: the assertion
  // fails if a locale stops translating the page, not if a string moves.
  const titles = Object.fromEntries(
    context.locales.map((locale) => {
      const copy = starterUiCopy(
        context,
        locale.toLowerCase().startsWith('fr'),
      );
      return [locale, effect ? copy.homeTitleEffect : copy.homeTitle];
    }),
  );
  return `import { expect, test } from '@playwright/test';

const locales = ${JSON.stringify(context.locales)} as const;
const titles: Record<string, string> = ${JSON.stringify(titles)};

for (const locale of locales) {
  test(\`renders the real starter page without layout overflow in \${locale}\`, async ({ page }) => {
    await page.goto('/?locale=' + locale);
    await page.evaluate(async () => { await document.fonts.ready; });
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(
      page.getByRole('heading', { name: titles[locale] }),
    ).toBeVisible();
    const layout = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      body: document.body.scrollWidth,
      rootFont: getComputedStyle(document.documentElement).fontSize,
      bodyFont: getComputedStyle(document.body).fontFamily,
      bodyLineHeight: getComputedStyle(document.body).lineHeight,
    }));
    expect(layout.body).toBeLessThanOrEqual(layout.viewport);
    expect(layout.rootFont).toBeTruthy();
    expect(layout.bodyFont).toContain('system-ui');
    expect(layout.bodyLineHeight).not.toBe('normal');
  });
}
`;
}

const playwrightConfig = `import { defineConfig, devices } from '@playwright/test';

const starterPort = Number(process.env.CRAFT_STARTER_PORT ?? 4173);

export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://127.0.0.1:' + starterPort, ...devices['Desktop Chrome'] },
  webServer: {
    command: 'npm run dev',
    url: 'http://127.0.0.1:' + starterPort,
    reuseExistingServer: false,
  },
});
`;

const mcpConfig = `{
  "mcpServers": {
    "craft-ts": { "command": "npx", "args": ["craft-ts-mcp"] },
    "craft-ts-logs": { "command": "npx", "args": ["craft-ts-log-mcp"] },
    "craft-ts-graph": { "command": "npx", "args": ["craft-ts-graph-mcp"] },
    "craft-ts-registry": { "command": "npx", "args": ["craft-ts-registry-mcp"] }
  }
}
`;

function githubWorkflow(context: TemplateContext): string {
  const effect =
    context.config.frontendRuntime === 'effect' ||
    context.config.backendRuntime === 'effect';
  const i18n = context.config.i18n.enabled;
  const attest = context.config.attest;
  const server = context.config.backendRuntime !== 'none';
  return `name: CI

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20.19.0
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      - run: npm run typecheck-spec
${i18n ? '      - run: npm run i18n:check\n      - run: npm run i18n:test\n' : ''}      - run: npm run style:check
${attest ? '      - run: npm run attest:check\n' : ''}${server ? '      - run: npm run server:test\n' : ''}
${effect ? '      - run: npm run effect-check\n' : ''}      - run: npm test
      - run: npm run architecture
      - run: npm run typecheck-architecture
      - run: npm run build
`;
}

function readme(context: TemplateContext): string {
  const effect =
    context.config.frontendRuntime === 'effect' ||
    context.config.backendRuntime === 'effect';
  const i18n = context.config.i18n.enabled;
  const attest = context.config.attest;
  const attestation = context.config.attestation;
  const designSystem = context.config.designSystem !== 'none';
  const server = context.config.backendRuntime !== 'none';
  const demoPages = context.config.demoPages;
  const references =
    context.config.references.craftTs || context.config.references.effectTs;
  const referencePath =
    context.config.workspace.kind === 'nx'
      ? '../../.references'
      : '.references';
  return [
    `# ${context.projectName}`,
    '',
    'A framework-independent CraftTS starter generated by craft create.',
    '',
    'This project includes:',
    '',
    demoPages
      ? '- a routed Craft component page;'
      : `- a domain-first ${'`'}${context.config.domain}${'`'} feature boundary;`,
    `- a ${server ? 'server-function' : 'typed CraftHttpClient'} API boundary${effect ? ' with an Effect v4 repository service and Layer' : ''};`,
    ...(demoPages
      ? ['- three lazy routes: `/`, `/services` and `/about`;']
      : [
          `- one lazy route: ${'`'}/${context.config.domain}${'`'};`,
          '- no explanatory demo pages; add a form with `craft add form <name>`.',
        ]),
    ...(designSystem ? ['- a typed-CSS design-system composition;'] : []),
    '- development logs forwarded from Craft Console.* to a local JSONL server;',
    '- MCP configuration for Craft guidance, logs and the browser page surface;',
    '- flat-config ESLint with Craft rules;',
    '- unit tests, graph-wide architecture tests and a Playwright E2E flow.',
    ...(i18n
      ? [
          '- a type-safe i18n catalogue with locale parity, semantic tokens and strict plural checks.',
        ]
      : []),
    ...(references
      ? [
          `- vendored CraftTS/EffectTS source references for coding agents under \`${referencePath}/\`; run \`npm run update:references\` to refresh them.`,
        ]
      : []),
    '',
    '## Start',
    '',
    'npm install',
    'npm run logs:server',
    'npm run registry:mcp',
    'npm run dev',
    '',
    demoPages
      ? 'Before product development, run `npm run reset:starter` to remove the explanatory demo pages and keep the generated domain feature.'
      : 'The starter is already in its minimal domain-first state.',
    '',
    'The browser type-check runs beside Vite. Its status is visible in the page;',
    'the same command writes the status used by CI. Raw console.* calls are not',
    'forwarded to the log MCP server: use Craft Console.* for searchable entries.',
    '',
    '## MCP',
    '',
    'The generated .mcp.json registers the Craft documentation server, the local',
    'log reader, the dependency graph server and the browser registry/page server.',
    'Start logs:server and registry:mcp when using the corresponding MCP tools.',
    'The graph server needs nothing running: it reads craft-dependency-graph.json',
    'or analyses the TypeScript program, and tells the agent when it is stale.',
    '',
    'Run `npm run graph` once so the graph server answers instantly: it writes',
    'craft-dependency-graph.json, the Markdown report (god nodes, hotspots,',
    'cycles, architecture violations) and a standalone HTML explorer. The files',
    'are gitignored; rerun it, or let the agent call graph.rebuild, after',
    'structural changes.',
    '',
    'The graph entry accepts CRAFT_GRAPH_FILE, CRAFT_GRAPH_TSCONFIG (defaults to',
    'tsconfig.app.json), CRAFT_GRAPH_COVERAGE (an Istanbul coverage-final.json,',
    'for coverage per node and per route), CRAFT_GRAPH_DOCS (Markdown globs) and',
    'CRAFT_GRAPH_READONLY=1, which hides graph.rebuild.',
    '',
    'Each selected agent also gets a hook that names the graph tools: Claude Code',
    'before a Grep or a Glob (once per session), Codex, Gemini and Cursor when a',
    'session starts, because their before-tool events can deny a call but not',
    'annotate it. No hook ever blocks a search. Delete the hooks file and its',
    'graph-first.mjs script to remove it.',
    '',
    '## Verify',
    '',
    'npm run lint',
    'npm run typecheck',
    'npm run typecheck-spec',
    ...(i18n ? ['npm run i18n:check', 'npm run i18n:test'] : []),
    'npm run style:check',
    ...(attest
      ? [
          '',
          '## Review attestations',
          '',
          `This starter uses **${attestation.mode}** attestation with ${Object.keys(attestation.viewports).length} application viewport(s).`,
          ...(Object.keys(attestation.viewports).length > 0
            ? [
                'Run `npm run review` for architecture, capture, status and review.',
                'Add or remove viewport entries in `review-attest.config.ts` as the product grows.',
              ]
            : []),
          ...(attestation.visualTests
            ? [
                'Visual hotspot tests are enabled; add `visualMatrix(...)` scenarios to the `matrices` section.',
              ]
            : ['Visual hotspot tests are disabled for this starter.']),
          'Use `npm run attest:check` in CI; it fails while a decision remains.',
        ]
      : []),
    ...(server ? ['npm run server:test'] : []),
    ...(effect ? ['npm run effect-check'] : []),
    'npm test',
    'npm run architecture',
    'npm run typecheck-architecture',
    ...(demoPages ? ['npm run e2e'] : []),
    'npm run build',
    '',
    ...(i18n
      ? [
          '## i18n',
          '',
          '',
          'Add or change translation keys in src/i18n/catalog.ts. Add a locale under',
          'src/i18n/locales/ with defineLocaleLike so keys, parameters and token kinds',
          'stay aligned. Define application tokens in project-tokens.ts with',
          'defineToken or defineTokenFactory; the plain i18n package does not require',
          'Effect. Strict plural categories and locale parity are checked by',
          'npm run i18n:check. Use npm run i18n:test for runtime and page fixtures.',
        ]
      : []),
    ...(references
      ? [
          '## References',
          '',
          `The \`${referencePath}/manifest.json\` file records the requested refs and resolved SHAs.`,
          'The vendored repositories are read-only context for coding agents; the application always uses the npm dependencies declared in package.json.',
          'Do not add file: dependencies or TypeScript/Vite aliases to the references.',
          'Run `npm run update:references` to update them with git subtree pull after reviewing the resulting commit.',
        ]
      : []),
    '',
    '### Declarative review',
    '',
    'Review new and changed reactive code with the [declarative ESLint preset](https://craft-ts.github.io/craft/guide/routing/eslint-rules.html#let-the-framework-do-the-step-declarative-preset).',
    'Run it alongside the normal lint as an advisory review, not a blocking CI gate.',
    '',
    '### Architecture tests',
    '',
    'architecture/ is the dependency-graph contract. It runs without booting the',
    'browser and catches duplicate HTTP ownership, dependency cycles, declarative',
    'graph violations, unnamed interactive elements and missing route DI proofs.',
    'Run it after structural changes. Add a rule only for a recurring product',
    'invariant that the baseline helpers do not cover; do not add one test per',
    'feature.',
    '',
    'The generated catalog is refreshed by architecture/load-graph.ts; do not edit',
    'architecture/catalog.ts by hand.',
    '',
  ].join('\n');
}

function starterManifest(context: TemplateContext): string {
  return json({
    schemaVersion: 1,
    status: context.config.demoPages ? 'demo' : 'domain',
    domain: context.config.domain,
    frontendRuntime: context.config.frontendRuntime,
    backendRuntime: context.config.backendRuntime,
    i18n: context.config.i18n.enabled ? context.config.i18n.validation : 'none',
    locales: context.locales,
    defaultLocale: context.defaultLocale,
    designSystem: context.config.designSystem,
    attest: context.config.attest,
    attestation: context.config.attestation,
  });
}

function reviewAttestConfigTs(context: TemplateContext): string {
  const { attestation } = context.config;
  const pages = context.config.demoPages
    ? [
        ['home', '/', '/', 'component:src/app/home-page.ts:HomePage'],
        [
          'services',
          '/services',
          '/services',
          'component:src/app/services-page.ts:ServicesPage',
        ],
        [
          'about',
          '/about',
          '/about',
          'component:src/app/about-page.ts:AboutPage',
        ],
      ]
    : [
        [
          context.config.domain,
          `/${context.config.domain}`,
          `/${context.config.domain}`,
          `component:src/app/features/${context.config.domain}/${context.config.domain}-page.ts:${typeNameForTemplate(context.config.domain)}Page`,
        ],
      ];
  const pageSource = pages
    .map(
      ([id, route, url, component]) => `    {
      id: ${JSON.stringify(id)},
      route: ${JSON.stringify(route)},
      url: ${JSON.stringify(url)},
      component: ${JSON.stringify(component)},
      scenarios: [
        {
          id: 'happy-path',
          label: 'Happy path',
          category: 'happy-path',
          mocks: defineHappyPathHttpMocks('e2e/attestation.spec.ts', {}),
          steps: [
            {
              action: 'capture',
              id: 'page',
              expect: [{ kind: 'url', url: ${JSON.stringify(url)} }],
            },
          ],
        },
      ],
    }`,
    )
    .join(',\n');
  const viewports = json(attestation.viewports)
    .trimEnd()
    .split('\n')
    .map((line, index) => (index === 0 ? line : `      ${line}`))
    .join('\n');
  const visualSections = [
    Object.keys(attestation.viewports).length > 0
      ? `    app: defineVisualAppConfig({\n      // Add another named viewport here when the project needs one.\n      viewports: ${viewports},\n      pages: [\n${pageSource}\n      ],\n    })`
      : '',
    attestation.visualTests
      ? `    matrices: [\n      // Add visualMatrix(...) entries for component-level visual hotspots.\n    ]`
      : '',
  ].filter(Boolean);
  const visual =
    visualSections.length > 0
      ? `  visual: {\n${visualSections.join(',\n')}\n  },\n`
      : '';
  const imports = [
    attestation.viewports && Object.keys(attestation.viewports).length > 0
      ? '  defineHappyPathHttpMocks,\n  defineVisualAppConfig,'
      : '',
    '  defineReviewAttestConfig,',
  ]
    .filter(Boolean)
    .join('\n');
  return `import {
${imports}
} from '@craft-ts/style-testing';

export const reviewAttestConfig = defineReviewAttestConfig({
${visual}});

export default reviewAttestConfig;
`;
}

function attestationCaptureSpecTs(): string {
  return `import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { expect, test, type TestInfo } from '@playwright/test';
import {
  collectCapture,
  determinismScript,
  visualAppHappyPaths,
  visualReport,
  type VisualReportCapture,
} from '@craft-ts/style-testing';
import { reviewAttestConfig } from '../review-attest.config';

const reportPathFor = (testInfo: TestInfo): string =>
  resolve(process.env.CRAFT_ATTEST_REPORT ?? testInfo.outputPath('attest.json'));

test('captures configured attestation surfaces', async ({ page }, testInfo) => {
  await page.addInitScript(determinismScript());
  const reportPath = reportPathFor(testInfo);
  await mkdir(dirname(reportPath), { recursive: true });
  const captures: VisualReportCapture[] = [];
  for (const scenario of visualAppHappyPaths(reviewAttestConfig.visual?.app ?? { viewports: {}, pages: [] })) {
    await page.setViewportSize(scenario.viewport);
    await page.goto(scenario.page.url);
    await expect(page.locator('body')).toBeVisible();
    const { digest } = await collectCapture(page, { root: 'body' });
    const image = testInfo.outputPath(scenario.id + '.png');
    await page.screenshot({ path: image, fullPage: true });
    captures.push({
      component: scenario.page.component,
      scenario: scenario.id,
      digest,
      image,
      metadata: { viewport: scenario.viewport, target: 'body' },
    });
  }
  await writeFile(reportPath, JSON.stringify(visualReport(captures), null, 2) + '\\n', 'utf8');
});
`;
}

function agentFiles(
  mode: CreateMode,
  agent: CreateAgent,
  config?: StarterConfig,
): Record<string, string> {
  const effectEnabled =
    config?.frontendRuntime === 'effect' ||
    config?.backendRuntime === 'effect' ||
    mode === 'effect';
  const baseSkill =
    config?.i18n.enabled === false
      ? BASE_AGENT_SKILL.replace(
          /4\. Keep translations[\s\S]*?5\. Keep visual/,
          '5. Keep visual',
        )
      : BASE_AGENT_SKILL;
  const referenceGuidance = referenceAgentGuidance(config);
  const skillBase = referenceGuidance
    ? baseSkill.replace(
        '## Workflow',
        `${referenceGuidance.trim()}\n\n## Workflow`,
      )
    : baseSkill;
  const skill = `${skillBase}${effectEnabled ? `\n${EFFECT_AGENT_SKILL}` : ''}`;
  if (agent === 'codex') {
    return {
      '.agents/skills/craft-ts-project/SKILL.md': skill,
      ...graphAgentTemplates(agent),
      ...(effectEnabled
        ? { '.agents/skills/craft-ts-effect-v4/SKILL.md': EFFECT_AGENT_SKILL }
        : {}),
    };
  }
  if (agent === 'cursor') {
    return {
      '.cursor/skills/craft-ts-project/SKILL.md': skill,
      ...graphAgentTemplates(agent),
      '.cursor/rules/craft-ts.mdc': `---\ndescription: CraftTS project rules\nglobs: **/*.ts\nalwaysApply: true\n---\n\nRead .cursor/skills/craft-ts-project/SKILL.md before editing CraftTS code.\n`,
    };
  }
  if (agent === 'claude-code') {
    return {
      'CLAUDE.md': AGENTS_MD(
        mode,
        config,
        '.claude/skills/craft-ts-project/SKILL.md',
      ),
      '.claude/skills/craft-ts-project/SKILL.md': skill,
      ...graphAgentTemplates(agent),
      ...(effectEnabled
        ? { '.claude/skills/craft-ts-effect-v4/SKILL.md': EFFECT_AGENT_SKILL }
        : {}),
    };
  }
  return {
    'GEMINI.md': AGENTS_MD(
      mode,
      config,
      '.gemini/skills/craft-ts-project/SKILL.md',
    ),
    '.gemini/skills/craft-ts-project/SKILL.md': skill,
    ...graphAgentTemplates(agent),
    ...(effectEnabled
      ? { '.gemini/skills/craft-ts-effect-v4/SKILL.md': EFFECT_AGENT_SKILL }
      : {}),
  };
}

function templates(context: TemplateContext): Record<string, string> {
  const effect = context.config.frontendRuntime === 'effect';
  const hasEffect = effect || context.config.backendRuntime === 'effect';
  const hasServer = context.config.backendRuntime !== 'none';
  const hasI18n = context.config.i18n.enabled;
  const hasDesignSystem = context.config.designSystem !== 'none';
  const demoPages = context.config.demoPages;
  const localeFiles = Object.fromEntries(
    hasI18n
      ? context.locales.map((locale, index) => [
          `src/i18n/locales/${locale}.ts`,
          i18nLocaleTs(locale, index, context),
        ])
      : [],
  );
  const files: Record<string, string> = {
    'package.json': packageJson(context),
    'AGENTS.md': AGENTS_MD(context.mode, context.config),
    '.gitignore': GENERATED_GITIGNORE,
    'tsconfig.json': tsconfig(context),
    'tsconfig.app.json': tsconfigApp,
    'tsconfig.spec.json': tsconfigSpec(context),
    ...(hasEffect
      ? {
          'tsconfig.effect.json': tsconfigEffect,
          'scripts/run-effect-tsgo.mjs': effectTsgoRunner,
        }
      : {}),
    'scripts/style-check.mjs': styleCheckScript,
    ...(hasServer ? { 'tsconfig.server.json': tsconfigServer } : {}),
    'scripts/typecheck.mjs': typecheckScript(context),
    'scripts/dev.mjs': devScript,
    'scripts/reset-starter.mjs': resetStarterScript(context),
    'vite.config.ts': viteConfig(context),
    'vitest.config.ts': vitestConfig,
    'eslint.config.mjs': eslintConfig(
      effect,
      context.config.backendRuntime === 'effect',
      context.config.i18n.enabled,
    ),
    'playwright.config.ts': playwrightConfig,
    'index.html': indexHtml(context.defaultLocale),
    '.mcp.json': mcpConfig,
    '.github/workflows/ci.yml': githubWorkflow(context),
    'README.md': readme(context),
    'src/main.ts': mainTs(),
    'src/dev-typecheck-indicator.ts': typecheckIndicatorTs(context),
    'src/dev-typecheck-indicator.style.ts': typecheckIndicatorStyleTs,
    'src/app/app.style.ts': appStyleTs,
    '.craft/starter.json': starterManifest(context),
    ...(hasI18n
      ? {
          'src/i18n/catalog.ts': i18nCatalogTs(context),
          'src/i18n/project-tokens.ts': projectTokensTs,
          'src/i18n/runtime.ts': i18nRuntimeTs(context),
          'src/i18n/typography.ts': typographyTs,
          'src/i18n/index.ts': i18nIndexTs,
        }
      : {}),
    ...localeFiles,
    ...(effect && hasI18n
      ? {
          'src/i18n/effect.ts': effectI18nTs,
          ...(effect ? { 'src/i18n/effect-layer.ts': effectLayerTs } : {}),
        }
      : {}),
    'src/types.d.ts':
      '/// <reference types="vite/client" />\n' +
      "\n// Served by the craftStyle plugin; it has no file on disk to resolve.\ndeclare module 'virtual:craft-style.css';\n",
    'src/app/app.ts': appTs(context),
    'src/app/app.config.ts': effect
      ? effectAppConfig(context)
      : plainAppConfig(context),
    'src/app/app.routes.ts': routesTs(context),
    ...(demoPages
      ? {
          ...(hasServer
            ? {}
            : {
                'src/app/api.ts': effect
                  ? "export { loadWelcome } from './domain';\nexport type { WelcomeResponse } from './domain';\n"
                  : apiTs(context),
              }),
          ...(effect
            ? {
                ...(!hasServer
                  ? { 'src/app/domain.ts': effectDomainTs(context) }
                  : {}),
                'src/app/home-page.ts': effectHomePageTs(context),
                ...(hasServer
                  ? {
                      'src/app/home-page.service.ts':
                        plainHomePageServiceTs(context),
                    }
                  : {}),
              }
            : {
                'src/app/home-page.ts': plainHomePageTs(context),
                'src/app/home-page.service.ts': plainHomePageServiceTs(context),
              }),
          'src/app/about-page.ts': aboutPageTs(context),
          'src/app/services-page.ts': servicesPageTs(context),
          'src/app/home-page.spec.ts': unitTestTs(context),
          'e2e/starter.spec.ts': e2eTestTs(context),
          ...(hasI18n ? { 'e2e/i18n.spec.ts': i18nE2eTestTs(context) } : {}),
        }
      : {
          [`src/app/features/${context.config.domain}/${context.config.domain}-page.ts`]:
            domainPageTs(context),
          [`src/app/features/${context.config.domain}/${context.config.domain}-page.spec.ts`]: `import { describe, expect, it } from 'vitest';\nimport ${typeNameForTemplate(context.config.domain)}Page from './${context.config.domain}-page';\n\ndescribe('${context.config.domain} feature', () => {\n  it('exports the domain entry point', () => expect(${typeNameForTemplate(context.config.domain)}Page).toBeDefined());\n});\n`,
          [`src/app/features/${context.config.domain}/README.md`]: `# ${context.config.domain} feature\n\nThis is the domain boundary generated by craft create --no-demos. Add the query, mutation, form and server function for this feature here.\n`,
        }),
  };
  if (hasDesignSystem) {
    files['src/app/ui/ui.style.ts'] = uiStyleTs;
    files['src/app/ui/components.ts'] = uiComponentsTs(context);
  }
  if (context.config.attest) {
    files['review-attest.config.ts'] = reviewAttestConfigTs(context);
    if (Object.keys(context.config.attestation.viewports).length > 0) {
      files['e2e/attestation.spec.ts'] = attestationCaptureSpecTs();
    }
  }
  Object.assign(files, serverFiles(context));
  return files;
}

function nxProjectJson(context: TemplateContext): string {
  const projectRoot = `apps/${context.config.workspace.projectName}`;
  const run = (command: string) => ({
    executor: 'nx:run-commands',
    options: {
      command: `npm run ${context.config.workspace.projectName}:${command}`,
      cwd: '.',
    },
  });
  return json({
    name: context.config.workspace.projectName,
    $schema: '../../node_modules/nx/schemas/project-schema.json',
    sourceRoot: `${projectRoot}/src`,
    projectType: 'application',
    targets: {
      typecheck: run('typecheck'),
      test: run('test'),
      architecture: run('architecture'),
      'typecheck-architecture': run('typecheck-architecture'),
      build: run('build'),
      e2e: run('e2e'),
      ...(context.config.attest
        ? {
            'review-generate': run('review:generate'),
            'review-apply': run('review:apply'),
            review: run('review'),
          }
        : {}),
      ...(context.config.references.craftTs ||
      context.config.references.effectTs
        ? { 'update-references': run('update:references') }
        : {}),
    },
  });
}

function normaliseAgent(agent: string): CreateAgent {
  const value = agent.trim().toLowerCase();
  if (value === 'codex') return 'codex';
  if (value === 'cursor') return 'cursor';
  if (value === 'claude' || value === 'claude-code') return 'claude-code';
  if (value === 'cloud-code' || value === 'cloudcode' || value === 'gemini')
    return 'cloud-code';
  throw new Error(
    `Unknown agent "${agent}". Use codex, cursor, claude-code, or cloud-code.`,
  );
}

export function parseCreateAgents(
  value: string | undefined,
): readonly CreateAgent[] {
  if (!value) return DEFAULT_AGENTS;
  if (value.trim() === '' || value.trim().toLowerCase() === 'none') return [];
  return [...new Set(value.split(',').map(normaliseAgent))];
}

function projectNameForDirectory(directory: string): string {
  return (
    directory
      .split(/[\\/]/)
      .at(-1)
      ?.replace(/[^a-zA-Z0-9._-]/g, '-') || 'craft-app'
  );
}

/**
 * Turns CLI, legacy and interactive values into the one renderer contract.
 * Keeping this pure is intentional: prompts and filesystem writes live at the
 * edges, while all contradictions are caught before a single file is written.
 */
export function normalizeCreateOptions(
  options: CreateProjectOptions,
): StarterConfig {
  const requestedRootDir = resolve(options.rootDir ?? process.cwd());
  const rootDir =
    !options.rootDir && isAbsolute(options.directory)
      ? dirname(resolve(options.directory))
      : requestedRootDir;
  const requestedMode = options.mode;
  let frontendRuntime = options.frontendRuntime ?? requestedMode ?? 'plain';
  let backendRuntime = options.backendRuntime ?? 'none';

  if (options.effectScope) {
    const scoped = {
      none: ['plain', 'none'],
      frontend: ['effect', 'none'],
      backend: ['plain', 'effect'],
      both: ['effect', 'effect'],
    } as const;
    const selectedScope = scoped[options.effectScope];
    if (!selectedScope)
      throw new Error(`Unknown effect scope "${options.effectScope}".`);
    const [scopedFrontend, scopedBackend] = selectedScope;
    if (options.frontendRuntime && options.frontendRuntime !== scopedFrontend) {
      throw new Error('--effect-scope conflicts with --frontend-runtime.');
    }
    if (options.backendRuntime && options.backendRuntime !== scopedBackend) {
      throw new Error('--effect-scope conflicts with --backend-runtime.');
    }
    frontendRuntime = scopedFrontend;
    backendRuntime = scopedBackend;
  }

  if (
    frontendRuntime === 'effect' &&
    requestedMode === 'plain' &&
    options.frontendRuntime === undefined
  ) {
    frontendRuntime = 'plain';
  }
  if (!['plain', 'effect'].includes(frontendRuntime)) {
    throw new Error(`Unknown frontend runtime "${frontendRuntime}".`);
  }
  if (!['none', 'promise', 'effect'].includes(backendRuntime)) {
    throw new Error(`Unknown backend runtime "${backendRuntime}".`);
  }
  if (
    options.i18n !== undefined &&
    !['strict', 'loose', 'none'].includes(options.i18n)
  ) {
    throw new Error(`Unknown i18n mode "${options.i18n}".`);
  }
  if (
    options.designSystem !== undefined &&
    !['none', 'basic'].includes(options.designSystem)
  ) {
    throw new Error(`Unknown design system "${options.designSystem}".`);
  }
  if (
    options.workspace !== undefined &&
    !['standalone', 'nx'].includes(options.workspace)
  ) {
    throw new Error(`Unknown workspace "${options.workspace}".`);
  }
  const attestationInput = options.attestation;
  if (
    attestationInput?.mode !== undefined &&
    !['manual', 'ai'].includes(attestationInput.mode)
  ) {
    throw new Error(`Unknown attestation mode "${attestationInput.mode}".`);
  }
  if (options.attest === false && attestationInput !== undefined) {
    throw new Error('--no-attest conflicts with --attestation.');
  }
  const attest = options.attest ?? attestationInput !== undefined;
  const attestation: CreateAttestationConfig = {
    mode: attestationInput?.mode ?? 'manual',
    viewports: attest
      ? normaliseCreateViewports(attestationInput?.viewports)
      : {},
    visualTests: attest ? (attestationInput?.visualTests ?? false) : false,
  };

  const i18nEnabled = options.i18nEnabled ?? options.i18n !== 'none';
  const hasExplicitLocaleOptions =
    options.locales !== undefined || options.defaultLocale !== undefined;
  if (!i18nEnabled && hasExplicitLocaleOptions) {
    throw new Error(
      '--locales and --default-locale require i18n to be enabled.',
    );
  }
  const locales = i18nEnabled
    ? [...new Set(options.locales ?? ['en-US', 'fr-FR'])]
    : [];
  if (i18nEnabled && locales.length === 0) {
    throw new Error('At least one i18n locale is required.');
  }
  const defaultLocale = options.defaultLocale ?? locales[0] ?? 'en-US';
  if (i18nEnabled && !locales.includes(defaultLocale)) {
    throw new Error(`Default locale "${defaultLocale}" is not in --locales.`);
  }

  const references = options.references ?? 'none';
  if (!['none', 'craft-ts', 'all'].includes(references)) {
    throw new Error(`Unknown references selection "${references}".`);
  }
  if (
    options.referenceMode !== undefined &&
    options.referenceMode !== 'context'
  ) {
    throw new Error(
      `Reference mode "${options.referenceMode}" is no longer supported; vendored references are context only and npm packages remain the runtime dependencies.`,
    );
  }
  const craftTs =
    options.cloneCraftTs ?? (references === 'craft-ts' || references === 'all');
  const effectTs = options.cloneEffectTs ?? references === 'all';
  if (effectTs && frontendRuntime !== 'effect' && backendRuntime !== 'effect') {
    throw new Error(
      'EffectTS references require an Effect frontend or backend runtime.',
    );
  }
  const directory = resolve(rootDir, options.directory);
  const workspaceKind =
    options.workspace ??
    (existsSync(join(rootDir, 'nx.json')) ? 'nx' : 'standalone');
  const projectName = projectNameForDirectory(directory);
  return {
    ...(requestedMode ? { mode: requestedMode } : {}),
    frontendRuntime,
    backendRuntime,
    workspace: { kind: workspaceKind, projectName, rootDir },
    i18n: {
      enabled: i18nEnabled,
      locales,
      defaultLocale,
      validation: options.i18n === 'loose' ? 'loose' : 'strict',
    },
    designSystem: options.designSystem ?? 'basic',
    attest,
    attestation,
    references: {
      craftTs,
      effectTs,
      mode: 'context',
      craftTsRef: options.craftTsRef ?? 'main',
      effectTsRef: options.effectTsRef ?? 'main',
    },
    agents: options.agents ?? DEFAULT_AGENTS,
    demoPages: options.demoPages ?? true,
    domain: slugForGeneratedDomain(options.domain),
  };
}

export async function createCraftProject(
  options: CreateProjectOptions,
): Promise<CreateProjectResult> {
  const config = normalizeCreateOptions(options);
  const rootDir = config.workspace.rootDir;
  const directory = resolve(rootDir, options.directory);
  const mode: CreateMode = config.frontendRuntime;
  const agents = config.agents;
  const context: TemplateContext = {
    projectName: config.workspace.projectName,
    config,
    mode,
    locales: config.i18n.locales,
    defaultLocale: config.i18n.defaultLocale,
    i18nStrict: config.i18n.validation === 'strict',
    packageVersion:
      options.packageVersion ?? process.env['CRAFT_RELEASE_VERSION'],
  };

  if (
    existsSync(directory) &&
    !options.force &&
    (await readdir(directory)).length > 0
  ) {
    throw new Error(
      `Refusing to create in non-empty directory: ${directory}. Use --force to merge.`,
    );
  }

  const files: Record<string, string> = {
    ...templates(context),
    ...referenceFiles(context),
    ...agents.reduce<Record<string, string>>(
      (all, agent) => Object.assign(all, agentFiles(mode, agent, config)),
      {},
    ),
  };
  if (config.workspace.kind === 'nx') {
    delete files['package.json'];
    delete files['.references/manifest.json'];
    delete files['.gitignore'];
    delete files['.vscode/settings.json'];
    delete files['scripts/reference-resolver.mjs'];
    delete files['scripts/update-references.mjs'];
    delete files['scripts/update-craft-ts.mjs'];
    delete files['scripts/update-effect-ts.mjs'];
    files['project.json'] = nxProjectJson({
      ...context,
      config: {
        ...config,
        workspace: {
          ...config.workspace,
          projectName: config.workspace.projectName,
        },
      },
    });
  }
  await Promise.all(
    Object.entries(files).map(async ([file, contents]) => {
      const target = join(directory, file);
      if (
        (file === '.gitignore' || file === '.vscode/settings.json') &&
        existsSync(target)
      )
        return;
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, contents, 'utf8');
    }),
  );

  if (config.workspace.kind === 'nx') {
    const rootPackagePath = join(rootDir, 'package.json');
    const rootPackage = existsSync(rootPackagePath)
      ? (JSON.parse(await readFile(rootPackagePath, 'utf8')) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
          scripts?: Record<string, string>;
        })
      : ({
          name: config.workspace.projectName,
          private: true,
          type: 'module',
        } as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
          scripts?: Record<string, string>;
        });
    const generatedPackage = JSON.parse(packageJson(context)) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    rootPackage.dependencies = {
      ...rootPackage.dependencies,
      ...generatedPackage.dependencies,
    };
    rootPackage.devDependencies = {
      ...rootPackage.devDependencies,
      ...generatedPackage.devDependencies,
    };
    rootPackage.scripts = {
      ...rootPackage.scripts,
      ...Object.fromEntries(
        Object.entries(generatedPackage.scripts ?? {}).map(([name]) => [
          `${config.workspace.projectName}:${name}`,
          `npm --prefix ${relative(rootDir, directory)} run ${name.replace(/:/g, '\\:')}`,
        ]),
      ),
    };
    await writeFile(rootPackagePath, json(rootPackage), 'utf8');
    const nxJsonPath = join(rootDir, 'nx.json');
    if (!existsSync(nxJsonPath))
      await writeFile(nxJsonPath, json({ plugins: [] }), 'utf8');
    const rootReferenceFiles = referenceFiles(context);
    await Promise.all(
      Object.entries(rootReferenceFiles).map(async ([file, contents]) => {
        const target = join(rootDir, file);
        if (
          (file === '.gitignore' || file === '.vscode/settings.json') &&
          existsSync(target)
        )
          return;
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, contents, 'utf8');
      }),
    );
  }

  const gitRoot = config.workspace.kind === 'nx' ? rootDir : directory;
  ensureGitignore(gitRoot);

  if (config.references.craftTs || config.references.effectTs)
    ensureReferenceSubtrees(gitRoot, config);

  // Reuse the same deterministic scaffold as migration, but with a standalone
  // project root. It also adds architecture/typecheck scripts to package.json.
  await runArchitectureMigration({
    rootDir: join(directory, 'src'),
    tsConfigFilePath: join(directory, 'tsconfig.app.json'),
    write: true,
  });
  initialiseGitRepository(gitRoot);

  return {
    directory,
    mode,
    frontendRuntime: config.frontendRuntime,
    backendRuntime: config.backendRuntime,
    config,
    agents,
    changedFiles: Object.keys(files).map((file) =>
      relative(directory, join(directory, file)),
    ),
  };
}

export function createModeFromFlag(
  value: string | undefined,
): CreateMode | undefined {
  if (!value) return undefined;
  if (value === 'v4' || value === 'effect' || value === 'true') return 'effect';
  if (value === 'none' || value === 'plain' || value === 'false')
    return 'plain';
  throw new Error(`Unknown --effect value "${value}". Use v4 or none.`);
}
