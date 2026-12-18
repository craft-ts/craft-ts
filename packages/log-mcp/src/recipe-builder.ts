import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { runInSandbox, type SandboxApi } from './code-sandbox.js';
import {
  SESSION_EXECUTE_TYPES,
  buildSessionApi,
  originOf,
  scenarioCatalog,
} from './resume-execute.js';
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
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  /** A value the recording masked: it cannot be replayed as is. */
  const masked = (value) => typeof value === 'string'
    ? value === '[REDACTED]' || value.indexOf('craft-ref:') === 0
    : Array.isArray(value) ? value.some(masked) : isObject(value) ? Object.keys(value).some((key) => masked(value[key])) : false;
  /** 'service:cart / state:cartLines / method:add' -> 'add'. */
  const methodOf = (address) => { const parts = address.split(' / '); return parts[parts.length - 1].replace(/^method:/, ''); };
  const OFFLINE = { id: 'offline', kind: 'failure', message: 'Transport simulé indisponible' };
  const successCase = (id, success, catalogVersion) => {
    need(success !== undefined, 'mockAll: "' + id + '" has no success; pass options.success["' + id + '"] as { scenarioId } (with options.catalogVersion), a scenario { operationId, scenarioId, catalogVersion } or { response }.');
    if (isObject(success) && typeof success.scenarioId === 'string') {
      const version = typeof success.catalogVersion === 'string' ? success.catalogVersion : catalogVersion;
      need(typeof version === 'string', 'mockAll: the scenario of "' + id + '" needs a catalogVersion; pass options.catalogVersion from scenarios.search().');
      need(typeof success.operationId === 'string', 'mockAll: the scenario of "' + id + '" needs its operationId (from scenarios.search()); the call "' + id + '" is not an operation id.');
      const scenario = { operationId: success.operationId, scenarioId: success.scenarioId, catalogVersion: version };
      return { id: success.id || success.scenarioId, kind: 'success', scenario, ...(success.nextChoices ? { nextChoices: success.nextChoices } : {}) };
    }
    if (isObject(success) && has(success, 'response'))
      return { id: success.id || 'success', kind: 'success', response: success.response, ...(success.nextChoices ? { nextChoices: success.nextChoices } : {}) };
    return { id: 'success', kind: 'success', response: success };
  };
  const builder = {
    goto(route, options) { text(route, 'goto route'); return add({ type: 'goto', route, ...(options || {}) }); },
    handoff(message, options) { text(message, 'handoff message'); return add({ type: 'handoff', message, ...(options || {}) }); },
    create(request, options) {
      text(request, 'create request');
      const separator = request.indexOf(' ');
      need(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].indexOf(request.slice(0, Math.max(separator, 0)).toUpperCase()) >= 0 && request.charAt(separator + 1) === '/', 'create needs "METHOD /path" (for example "PUT /api/products/p1"), not "' + request + '".');
      const o = options || {};
      need(Object.prototype.hasOwnProperty.call(o, 'cleanup'), 'create "' + request + '" needs a cleanup: pass { cleanup: { method, url } } that undoes it, or { cleanup: null } when nothing outlives the run.');
      const { cleanup: undo, ...rest } = o;
      return add({ type: 'create', method: request.slice(0, separator).toUpperCase(), url: request.slice(separator + 1), ...rest, ...(undo ? { cleanup: undo } : {}) });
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
    profile(mode, mocks) { need(MODES.includes(mode), 'profile mode must be "functional" or "mocked".'); profile = { mode, mocks: (mocks || []).slice() }; return builder; },
    /** One invoke per recorded invocation whose address matches; masked or nested ones are skipped. */
    fromInvocations(list, filter, options) {
      need(Array.isArray(list), 'fromInvocations needs the steps of session.story().');
      const o = options || {};
      need(o.only === undefined || Array.isArray(o.only), 'fromInvocations option only must be an array of method names.');
      const only = o.only ? o.only.map((name) => String(name).replace(/^method:/, '')) : undefined;
      need(filter === undefined || filter instanceof RegExp || typeof filter === 'string', 'fromInvocations filter must be a RegExp or a string.');
      const matches = (label) => {
        if (filter instanceof RegExp) { filter.lastIndex = 0; return filter.test(label); }
        return filter === undefined || label.indexOf(filter) !== -1;
      };
      const skipped = [];
      for (const s of list) {
        if (!isObject(s) || s.kind !== 'invocation' || typeof s.label !== 'string' || !matches(s.label)) continue;
        const detail = isObject(s.detail) ? s.detail : {};
        if (detail.nested && !o.nested) continue;
        if (only && only.indexOf(methodOf(s.label)) === -1) continue;
        const args = Array.isArray(detail.args) ? detail.args : [];
        if (masked(args)) { skipped.push(s.label + ' (#' + s.sequence + ')'); continue; }
        add({ type: 'invoke', address: s.label, ...(args.length ? { args } : {}) });
      }
      if (skipped.length) console.warn('fromInvocations skipped ' + skipped.length + ' invocation(s) whose arguments are masked; hand them to the person or rebuild them: ' + skipped.join(', '));
      return builder;
    },
    /** One mock per distinct call: its success, the offline failure, its exceptions. */
    mockAll(list, options) {
      need(Array.isArray(list), 'mockAll needs an array of operation ids or of story steps of kind "call".');
      const o = options || {};
      const pick = (name) => (isObject(o[name]) ? o[name] : {});
      const success = pick('success');
      const exceptions = pick('exceptions');
      const defaults = pick('defaults');
      const extra = pick('scenarios');
      const ids = [];
      for (const c of list) {
        const id = typeof c === 'string' ? c : isObject(c) && c.kind === 'call' && typeof c.label === 'string' ? c.label : undefined;
        if (id && ids.indexOf(id) === -1) ids.push(id);
      }
      need(ids.length > 0, 'mockAll found no call: pass operation ids or story steps of kind "call".');
      if (!profile) profile = { mode: 'mocked', mocks: [] };
      need(profile.mode === 'mocked', 'mockAll needs a mocked profile, but recipe.profile("' + profile.mode + '") was set.');
      for (const id of ids) {
        const first = successCase(id, has(success, id) ? success[id] : undefined, o.catalogVersion);
        const raised = has(exceptions, id) ? [].concat(exceptions[id]) : [];
        const variants = has(extra, id) ? [].concat(extra[id]) : [];
        const cases = [first].concat(variants.map((scenarioId) => {
          text(scenarioId, 'mockAll: each scenario of "' + id + '"');
          return successCase(id, { scenarioId, operationId: first.scenario && first.scenario.operationId }, o.catalogVersion);
        })).concat([OFFLINE]).concat(raised.map((e) => {
          need(isObject(e) && typeof e.tag === 'string', 'mockAll: each exception of "' + id + '" needs { tag }.');
          return { id: e.id || e.tag, kind: 'exception', tag: e.tag, ...(has(e, 'payload') ? { payload: e.payload } : {}) };
        }));
        const defaultCaseId = has(defaults, id) ? defaults[id] : first.id;
        need(cases.some((c) => c.id === defaultCaseId), 'mockAll: the default case "' + defaultCaseId + '" of "' + id + '" is not one of ' + cases.map((c) => c.id).join(', ') + '.');
        profile.mocks = profile.mocks.filter((m) => m.call !== id).concat([{ call: id, defaultCaseId, cases }]);
      }
      return builder;
    },
    /** A call that runs after the recipe, or when it stops on a failure. */
    cleanup(call) { need(call && typeof call.url === 'string', 'cleanup needs { method, url }.'); cleanup.push(call); return builder; },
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
type Call = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; url: string; headers?: Record<string, string>; body?: unknown };
type Opts = { timeoutMs?: number };
type MockCase = { id: string; kind: 'success'; response?: unknown; scenario?: { operationId: string; scenarioId: string; catalogVersion: string }; nextChoices?: Record<string, string> } | { id: string; kind: 'exception'; tag: string; payload?: unknown } | { id: string; kind: 'failure'; message: string };
declare const recipe: {
  goto(route: string, o?: Opts): typeof recipe;
  /** Without \`until\`, the person observes the result here (needed once). */
  handoff(message: string, o?: { field?: string; until?: Condition; reuseMs?: number } & Opts): typeof recipe;
  /** An HTTP request of the app, as "METHOD /path". \`cleanup\` is required: the request that undoes the creation, or null. */
  create(request: string, o: { cleanup: Call | null; headers?: Record<string, string>; body?: unknown; as?: string; resultPath?: string; waitFor?: Condition } & Opts): typeof recipe;
  ensure(condition: Condition, o?: { remedy?: object | object[] } & Opts): typeof recipe;
  invoke(address: string, args?: unknown[], o?: { as?: string; waitFor?: Condition } & Opts): typeof recipe;
  act(action: { goto: string } | { id: string; fill?: unknown; press?: string; match?: { index?: number; track?: string } }, o?: { waitFor?: Condition } & Opts): typeof recipe;
  expect(level: 'essential' | 'accessory', condition: Condition, o?: { remedy?: object | object[] } & Opts): typeof recipe;
  checkpoint(o?: { ttlMs?: number; ttlReason?: string; probes?: object[] }): typeof recipe;
  network(mode: 'functional' | 'mocked'): typeof recipe;
  profile(mode: 'functional' | 'mocked', mocks?: { call: string; defaultCaseId?: string; cases: MockCase[] }[]): typeof recipe;
  /** One invoke per story invocation whose address matches (substring or RegExp); skips masked args (logged) and nested calls unless nested. */
  fromInvocations(steps: Step[], filter?: RegExp | string, o?: { only?: string[] /* method names */; nested?: boolean }): typeof recipe;
  /** Adds to the mocked profile, per distinct call: its success, other catalog scenarios (case id = scenarioId, e.g. a business error), { id: 'offline', kind: 'failure' }, its exceptions; default case = the success unless defaults says otherwise. */
  mockAll(calls: (string | Step)[], o: { success: Record<string, { operationId: string; scenarioId: string; catalogVersion?: string } | { response: unknown } | unknown>; catalogVersion?: string; scenarios?: Record<string, string[]>; exceptions?: Record<string, { tag: string; payload?: unknown; id?: string }[]>; defaults?: Record<string, string> }): typeof recipe;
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
        'Helpers: `recipe.fromInvocations(steps, /^service:cart \\//)` replays recorded invocations; `recipe.mockAll(steps.filter((s) => s.kind === "call"), { catalogVersion, success: { "shop.checkout": { scenarioId: "order-placed" } } })` mocks each call with its success plus an offline failure. Scenario references are checked against the app catalog (`scenarios.search`): a wrong one is listed in `issues` (dry run) and refuses the save.',
        'Example: `async () => { const { steps } = await session.story(); recipe.goto("/connexion").handoff("Connectez-vous", { until: { address: "service:session / state:currentSession", path: "token", unmasked: true } }); for (const s of steps.filter((s) => s.kind === "interaction" && s.detail?.act)) recipe.act(s.detail.act); recipe.expect("essential", { route: "/admin" }).handoff("Observez le résultat").checkpoint(); }`',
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
        const api: SandboxApi = buildSessionApi(
          loaded,
          origin ? { origin } : {},
        );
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
        const { issues, warnings } = await checkScenarioReferences(
          built['network'],
          appOrigin,
        );
        if (dryRun)
          return {
            dryRun: true,
            recipe: draft,
            issues,
            ...(warnings.length ? { warnings } : {}),
            logs: outcome.logs,
          };
        if (issues.length > 0)
          throw new Error(
            `Recipe not saved: ${issues.join(' ')} Fix the scenario references (scenarios.search() lists them), then compose again.`,
          );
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
          ...(warnings.length ? { warnings } : {}),
          logs: outcome.logs,
          next: 'Open a fresh app tab from the dashboard to prevalidate it; repair a failed run with recipe.repair.',
        };
      }),
  );
}

type ScenarioReference = Readonly<{
  call: string;
  caseId: string;
  operationId: unknown;
  scenarioId: unknown;
  catalogVersion: unknown;
}>;

/** Every mocked success that replays an app scenario. */
function scenarioReferences(network: unknown): ScenarioReference[] {
  if (!isRecord(network) || !Array.isArray(network['mocks'])) return [];
  return network['mocks'].flatMap((mock: unknown) => {
    if (!isRecord(mock) || !Array.isArray(mock['cases'])) return [];
    return mock['cases'].flatMap((entry: unknown) =>
      isRecord(entry) &&
      entry['kind'] === 'success' &&
      isRecord(entry['scenario'])
        ? [
            {
              call: String(mock['call']),
              caseId: String(entry['id']),
              operationId: entry['scenario']['operationId'],
              scenarioId: entry['scenario']['scenarioId'],
              catalogVersion: entry['scenario']['catalogVersion'],
            },
          ]
        : [],
    );
  });
}

/**
 * Checks the scenario references of the mocked profile against the app
 * catalog: a wrong one is an issue, an unreachable catalog only a warning.
 */
export async function checkScenarioReferences(
  network: unknown,
  origin: string,
): Promise<{ issues: string[]; warnings: string[] }> {
  const references = scenarioReferences(network);
  if (references.length === 0) return { issues: [], warnings: [] };
  let catalog: Record<string, unknown>;
  try {
    catalog = await scenarioCatalog(origin).search({});
  } catch (error) {
    return {
      issues: [],
      warnings: [
        `Scenario references not checked: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }
  const version = String(catalog['catalogVersion'] ?? '');
  const known = (
    Array.isArray(catalog['scenarios']) ? catalog['scenarios'] : []
  )
    .filter(isRecord)
    .map((scenario) => ({
      operationId: String(scenario['operationId']),
      scenarioId: String(scenario['scenarioId']),
    }));
  const issues = references.flatMap((reference) => {
    const where = `Mock "${reference.call}" case "${reference.caseId}"`;
    const operation = known.filter(
      (scenario) => scenario.operationId === reference.operationId,
    );
    if (operation.length === 0)
      return [
        `${where}: operation "${String(reference.operationId)}" is not in the app catalog (catalogVersion ${version}); operations with scenarios: ${[...new Set(known.map((scenario) => scenario.operationId))].join(', ')}.`,
      ];
    if (
      !operation.some(
        (scenario) => scenario.scenarioId === reference.scenarioId,
      )
    )
      return [
        `${where}: scenario "${String(reference.operationId)}/${String(reference.scenarioId)}" does not exist; use one of ${operation.map((scenario) => scenario.scenarioId).join(', ')} (catalogVersion ${version}).`,
      ];
    if (reference.catalogVersion !== version)
      return [
        `${where}: catalogVersion "${String(reference.catalogVersion)}" is not the current one; use "${version}" (the scenario "${String(reference.scenarioId)}" still exists).`,
      ];
    return [];
  });
  return { issues, warnings: [] };
}
