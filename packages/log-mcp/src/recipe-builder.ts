import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { runInSandbox, type SandboxApi } from './code-sandbox.js';
import { SESSION_EXECUTE_TYPES, buildSessionApi } from './resume-execute.js';
import {
  guarded,
  isRecord,
  load,
  logServerUrl,
  pointSchema,
} from './resume-tools.js';

/**
 * The recipe builder, evaluated inside the sandbox before the agent's code.
 * It only accumulates plain data: the host validates the result and the log
 * server remains the authority on what a recipe may contain. Written without
 * template literals so it can live in a TypeScript template string.
 */
export const RECIPE_BUILDER_PRELUDE = `
(() => {
  const steps = [];
  const cleanup = [];
  let profile;
  const LEVELS = ['essential', 'accessory'];
  const MODES = ['functional', 'mocked'];
  const need = (ok, message) => { if (!ok) throw new Error(message); };
  const text = (value, name) => need(typeof value === 'string' && value.length > 0, name + ' must be a non-empty string.');
  const add = (step) => { steps.push(Object.freeze(step)); return builder; };
  const builder = {
    goto(route, options) { text(route, 'goto route'); return add({ type: 'goto', route, ...(options || {}) }); },
    handoff(message, options) { text(message, 'handoff message'); return add({ type: 'handoff', message, ...(options || {}) }); },
    create(address, options) {
      text(address, 'create address');
      const o = options || {};
      need(Object.prototype.hasOwnProperty.call(o, 'cleanup'), 'create "' + address + '" needs a cleanup: pass { cleanup: { address, args } } that undoes it, or { cleanup: null } when nothing outlives the run.');
      const { cleanup: undo, ...rest } = o;
      return add({ type: 'create', address, ...rest, ...(undo ? { cleanup: undo } : {}) });
    },
    ensure(condition, options) { need(condition && typeof condition === 'object', 'ensure needs a condition.'); return add({ type: 'ensure', condition, ...(options || {}) }); },
    invoke(address, args, options) { text(address, 'invoke address'); return add({ type: 'invoke', address, ...(args ? { args } : {}), ...(options || {}) }); },
    act(action, options) { need(action && typeof action === 'object', 'act needs an action: { id, fill|press, match } or { goto }.'); return add({ type: 'act', action, ...(options || {}) }); },
    expect(level, condition, options) {
      need(LEVELS.includes(level), 'expect level must be "essential" or "accessory".');
      need(condition && typeof condition === 'object', 'expect needs a condition: { route }, { text } or { address, path, equals|exists|matches }.');
      return add({ type: 'expect', level, condition, ...(options || {}) });
    },
    checkpoint(options) { return add({ type: 'checkpoint', ...(options || {}) }); },
    network(mode) { need(MODES.includes(mode), 'network mode must be "functional" or "mocked".'); return add({ type: 'network', mode }); },
    /** Recipe-level network profile; mocked mode needs one entry per call. */
    profile(mode, mocks) { need(MODES.includes(mode), 'profile mode must be "functional" or "mocked".'); profile = { mode, mocks: mocks || [] }; return builder; },
    /** A call that runs after the recipe, or when it stops on a failure. */
    cleanup(call) { need(call && typeof call.address === 'string', 'cleanup needs { address }.'); cleanup.push(call); return builder; },
    /** A raw step, for a step type this builder has no method for. */
    step(raw) { need(raw && typeof raw.type === 'string', 'step needs a type.'); return add({ ...raw }); },
    /** Reuse a function that adds steps, for example a sign-in. */
    use(fragment, ...args) { need(typeof fragment === 'function', 'use needs a function (builder, ...args).'); fragment(builder, ...args); return builder; },
    build() {
      need(steps.length > 0, 'The recipe has no step.');
      return { steps: steps.slice(), cleanup: cleanup.slice(), ...(profile ? { network: profile } : {}) };
    },
  };
  globalThis.recipe = Object.freeze(builder);
})();
`.trim();

/** Declarations shown in the tool description. */
export const RECIPE_BUILDER_TYPES = `
type Condition = { route: string } | { text: string /* regexp on the visible page text */ } | { address: string; path?: string; equals?: unknown; notEquals?: unknown; exists?: boolean; matches?: string; unmasked?: boolean };
type Call = { address: string; args?: unknown[]; input?: unknown; serverFunction?: boolean };
type Opts = { timeoutMs?: number };
type MockCase = { id: string; kind: 'success'; response?: unknown; scenario?: { operationId: string; scenarioId: string; catalogVersion: string }; nextChoices?: Record<string, string> } | { id: string; kind: 'exception'; tag: string; payload?: unknown } | { id: string; kind: 'failure'; message: string };
declare const recipe: {
  goto(route: string, o?: Opts): typeof recipe;
  /** Without \`until\`, the person observes the result here (needed once). */
  handoff(message: string, o?: { field?: string; until?: Condition; reuseMs?: number } & Opts): typeof recipe;
  /** \`cleanup\` is required: the call that undoes the creation, or null. */
  create(address: string, o: { cleanup: Call | null; function?: string; serverFunction?: boolean; input?: unknown; args?: unknown[]; as?: string; resultPath?: string; waitFor?: Condition } & Opts): typeof recipe;
  ensure(condition: Condition, o?: { remedy?: object | object[] } & Opts): typeof recipe;
  invoke(address: string, args?: unknown[], o?: { as?: string; waitFor?: Condition } & Opts): typeof recipe;
  act(action: { goto: string } | { id: string; fill?: unknown; press?: string; match?: { index?: number; track?: string } }, o?: { waitFor?: Condition } & Opts): typeof recipe;
  expect(level: 'essential' | 'accessory', condition: Condition, o?: { remedy?: object | object[] } & Opts): typeof recipe;
  checkpoint(o?: { ttlMs?: number; ttlReason?: string; probes?: object[] }): typeof recipe;
  network(mode: 'functional' | 'mocked'): typeof recipe;
  profile(mode: 'functional' | 'mocked', mocks?: { call: string; defaultCaseId?: string; cases: MockCase[] }[]): typeof recipe;
  cleanup(call: Call): typeof recipe;
  step(raw: { type: string }): typeof recipe;
  use<A extends unknown[]>(fragment: (r: typeof recipe, ...args: A) => void, ...args: A): typeof recipe;
};
`.trim();

const COMPOSE_LIMITS = {
  timeoutMs: 30_000,
  maxResultChars: 2 * 1024 * 1024,
} as const;

/**
 * Recipes written as code: the agent builds the typed steps with loops and
 * reusable functions, while reading the recorded session in the same script.
 * The code runs once, to produce the recipe; what is saved and replayed is the
 * plain, validated recipe, so cleanup, expectations and repair keep working.
 */
export function registerRecipeComposeTool(server: McpServer): void {
  server.registerTool(
    'recipe.compose',
    {
      description: [
        'Write a guided-resume recipe as code instead of a long JSON document, and save it. One async JavaScript function runs in an isolated sandbox (no network, no files) with a typed `recipe` builder plus the read-only `session.*` and `recipes.*` globals of session.execute, so it can derive steps from the recorded session with loops and filters. The code runs once; the saved recipe is the resulting plain steps, validated by the log server (draft or validation-failed with issues), never marked verified. The builder refuses a create without a cleanup. Never put a secret in a step: use a handoff. Pass dryRun to see the steps without saving.',
        'Example: `async () => { const { steps } = await session.story(); recipe.goto("/connexion").handoff("Connectez-vous", { until: { address: "service:session / state:currentSession", path: "token", unmasked: true } }); for (const s of steps.filter((s) => s.kind === "interaction")) recipe.act({ id: s.detail.id }); recipe.expect("essential", { route: "/admin" }).handoff("Observez le résultat").checkpoint(); }`',
        'Globals:',
        RECIPE_BUILDER_TYPES,
        SESSION_EXECUTE_TYPES,
      ].join('\n\n'),
      inputSchema: {
        code: z
          .string()
          .min(1)
          .max(40_000)
          .describe(
            'Source of an async function expression that calls the recipe builder',
          ),
        ...pointSchema,
        id: z
          .string()
          .uuid()
          .optional()
          .describe('Revise this recipe instead of creating one'),
        origin: z
          .string()
          .url()
          .optional()
          .describe(
            'App origin; the origin of the session start URL when omitted',
          ),
        name: z.string().trim().min(1).max(120),
        summary: z.string().trim().min(1).max(500),
        objective: z.object({
          goal: z.string().min(1).max(500),
          exact: z.array(z.string()).default([]),
          approximate: z.array(z.string()).default([]),
          mayWrite: z.boolean().default(false),
        }),
        strategy: z.enum(['autonomous', 'existing']).default('autonomous'),
        dryRun: z.boolean().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({
      code,
      dryRun,
      id,
      origin,
      name,
      summary,
      objective,
      strategy,
      ...input
    }) =>
      guarded(async () => {
        let pending: ReturnType<typeof load> | undefined;
        const loaded = () => (pending ??= load(input));
        const api: SandboxApi = buildSessionApi(loaded);
        const wrapped = `async () => { await (${code})(); return recipe.build(); }`;
        const outcome = await runInSandbox(
          wrapped,
          api,
          COMPOSE_LIMITS,
          RECIPE_BUILDER_PRELUDE,
        );
        if (!outcome.ok) return { error: outcome.error, logs: outcome.logs };
        const built = outcome.result;
        if (!isRecord(built) || !Array.isArray(built['steps']))
          throw new Error('The recipe builder returned no steps.');
        const { point, archive } = await loaded();
        const appOrigin = origin ?? originOf(archive.startUrl);
        if (!appOrigin)
          throw new Error(
            'Pass `origin`: the session has no start URL to take it from.',
          );
        const draft = {
          ...(id ? { id } : {}),
          sessionId: point.sessionId,
          ...(point.beforeSequence === undefined
            ? {}
            : { beforeSequence: point.beforeSequence }),
          origin: appOrigin,
          name,
          summary,
          objective,
          strategy,
          ...(built['network'] === undefined
            ? {}
            : { network: built['network'] }),
          steps: built['steps'],
          cleanup: built['cleanup'] ?? [],
          revisions: [
            {
              at: new Date().toISOString(),
              by: 'ai',
              reason: 'Composed with recipe.compose.',
            },
          ],
        };
        if (dryRun) return { dryRun: true, recipe: draft, logs: outcome.logs };
        const response = await fetch(`${logServerUrl()}/sessions/recipes`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(draft),
        });
        const body = (await response.json()) as Record<string, unknown>;
        if (!response.ok)
          throw new Error(
            String(
              body['error'] ??
                `Could not save the recipe (HTTP ${response.status}).`,
            ),
          );
        const saved = isRecord(body['recipe']) ? body['recipe'] : {};
        return {
          recipeId: saved['id'],
          validation: saved['validation'],
          steps: (built['steps'] as unknown[]).length,
          logs: outcome.logs,
          next: 'Open a fresh app tab from the dashboard to prevalidate it; repair a failed run with recipe.repair.',
        };
      }),
  );
}

function originOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}
