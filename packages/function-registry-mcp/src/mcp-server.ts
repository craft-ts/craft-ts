import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { RegistryBridgeBroker } from './bridge-broker.js';
import type { RegistryBrokerMethod } from './protocol.js';
import { diagnoseGuidedResume } from './resume-doctor.js';
import type { SharedRegistryBridge } from './shared-bridge.js';

type RegistryRequester = Pick<RegistryBridgeBroker, 'request'>;

/*
 * Tool schemas cost tokens in every agent session. These validate like their
 * zod counterparts but leave out of the JSON schema what zod adds for them:
 * the 200-character UUID pattern and the safe-integer bounds of int().
 */
const uuid = () =>
  z
    .string()
    .refine((value) => z.uuid().safeParse(value).success, 'Invalid UUID')
    .meta({ format: 'uuid' });
const nonNegativeInt = () =>
  z.number().int().nonnegative().meta({ maximum: undefined });
const positiveInt = () =>
  z.number().int().positive().meta({ maximum: undefined });
const anyInt = () =>
  z.number().int().meta({ minimum: undefined, maximum: undefined });

/** A page action: goto a route, or fill / press / click (neither) a control. */
const pageAction = z.union([
  z.object({ goto: z.string().min(1) }),
  z.object({
    id: z.string().min(1),
    fill: z.unknown().optional(),
    press: z.string().optional(),
    match: z
      .object({
        index: nonNegativeInt().optional(),
        track: z.string().min(1).optional(),
      })
      .optional(),
  }),
]);

export type RegistryMcpServerOptions = Readonly<{
  /** Where resume points are kept; `LOG_SERVER_URL` or the local log server. */
  logServerUrl?: string;
  fetch?: typeof fetch;
  /** How this server holds the bridge, for resume.doctor. */
  bridge?: Pick<SharedRegistryBridge, 'role' | 'address'>;
  /**
   * Also answer the 16 per-kind tool names that `registry.resource` replaced
   * (`registry.query.get`, `registry.mutation.set`…), for clients written
   * before it. Off by default: they add 16 tools to every agent's context.
   * `CRAFT_REGISTRY_LEGACY_TOOLS=1` turns it on from the command line.
   */
  legacyResourceTools?: boolean;
}>;

export function createRegistryMcpServer(
  bridge: RegistryRequester,
  options: RegistryMcpServerOptions = {},
): McpServer {
  const server = new McpServer({
    name: 'craft-ts-function-registry',
    version: '0.1.0',
  });

  registerTool(
    server,
    bridge,
    'page',
    'page',
    'Read named controls and visible notices (alerts, status, errors) of the connected tab, or batch goto / fill / click / press actions in one act array; the answer is the page once navigation has settled. Omit clientId when exactly one tab is ready. detail "dom-styles" only to debug layout/CSS.',
    {
      clientId: z.string().min(1).optional(),
      act: z.array(pageAction).optional(),
      detail: z.enum(['controls', 'dom-styles']).optional(),
      styles: z.array(z.string()).optional(),
      timeoutMs: nonNegativeInt().optional(),
    },
    true,
  );

  registerTool(
    server,
    bridge,
    'registry.clients',
    'registry/clients',
    'List every page/registry client card (ready, connecting, reloading). Pass clientId to page and registry.* when more than one card is ready.',
  );
  server.registerTool(
    'bridge.timings',
    {
      description:
        'Read recent MCP-to-browser bridge timings (total, page readiness wait, browser round trip) to see where tool time goes. Keeps the latest 200 calls; returns 20 by default.',
      inputSchema: {
        limit: z.number().int().min(1).max(100).optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ limit }) =>
      toolResult(
        await bridge.request(
          'bridge/timings',
          limit === undefined ? {} : { limit },
        ),
      ),
  );

  registerTool(
    server,
    bridge,
    'registry.list',
    'registry/list',
    'List active registry entries',
    { clientId: z.string().min(1).optional() },
  );
  registerTool(
    server,
    bridge,
    'registry.get',
    'registry/get',
    'Get one active registry entry',
    { clientId: z.string().min(1).optional(), key: z.string().min(1) },
  );
  registerTool(
    server,
    bridge,
    'registry.call',
    'registry/call',
    'Invoke an active registry entry',
    {
      clientId: z.string().min(1).optional(),
      key: z.string().min(1),
      args: z.array(z.unknown()).optional(),
    },
    true,
  );
  registerResourceTool(server, bridge);
  if (options.legacyResourceTools) registerLegacyResourceTools(server, bridge);
  registerTool(
    server,
    bridge,
    'registry.override',
    'registry/override',
    'Replace an active primitive method at runtime with a development-only JavaScript function, e.g. ({ state }) => state.update(n => n + 10) or ({ queryParams }) => queryParams.patch(p => ({ page: p.page + 1 }))',
    {
      clientId: z.string().min(1).optional(),
      key: z.string().min(1),
      source: z.string().min(1).max(20_000),
    },
    true,
  );
  registerTool(
    server,
    bridge,
    'registry.restore',
    'registry/restore',
    'Remove a runtime override and restore the original method',
    { clientId: z.string().min(1).optional(), key: z.string().min(1) },
    true,
  );
  registerTool(
    server,
    bridge,
    'registry.logs',
    'registry/logs',
    'Read observable registry and bridge events',
    {
      clientId: z.string().min(1).optional(),
      sinceId: nonNegativeInt().optional(),
    },
  );

  registerGuidedResumeTools(server, bridge);
  registerCheckpointTools(server, bridge, options);
  registerRecipeTools(server, bridge, options);

  return server;
}

/**
 * Driving a tab towards a recorded point. The tab answers them when the app
 * installs the guided resume (`provideCraftGuidedResume`); the archive is read
 * by the tab itself from the log server.
 */
function registerGuidedResumeTools(
  server: McpServer,
  bridge: RegistryRequester,
): void {
  server.registerTool(
    'scenario.search',
    {
      description:
        'Search the connected application’s declared recipe scenarios by route, operation id, or behavior text. Returns compact titles, intent, result category, and codec names; use scenario.get to load one case. Available when the app publishes a scenario catalog.',
      inputSchema: {
        clientId: z.string().min(1).optional(),
        route: z.string().optional(),
        operationId: z.string().optional(),
        q: z.string().optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ clientId, ...query }) =>
      toolResult(
        await bridge.request('app/scenario-catalog', {
          ...(clientId ? { clientId } : {}),
          ...query,
        }),
      ),
  );
  server.registerTool(
    'scenario.get',
    {
      description:
        'Load one declared scenario from the connected application. Success cases include the exact encoded JSON text of the response; failure cases include their declared error description.',
      inputSchema: {
        clientId: z.string().min(1).optional(),
        operationId: z.string().min(1),
        scenarioId: z.string().min(1),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ clientId, ...query }) =>
      toolResult(
        await bridge.request('app/scenario-catalog', {
          ...(clientId ? { clientId } : {}),
          ...query,
        }),
      ),
  );
  const point = {
    clientId: z.string().min(1).optional(),
    sessionId: uuid(),
    beforeSequence: nonNegativeInt()
      .optional()
      .describe(
        'The point is just before this event; the end of the session when omitted',
      ),
    participantId: z
      .string()
      .min(1)
      .optional()
      .describe('The recorded tab to follow'),
    requestId: uuid()
      .optional()
      .describe('Keep this launch attached to the dashboard request and tab'),
    timeoutMs: z.number().int().positive().max(120_000).optional(),
  };
  registerTool(
    server,
    bridge,
    'app.launch',
    'app/launch',
    'Reload the connected tab on the recorded state of a session point (route, primitives, storage), with the write barrier on: writes to other origins are held, the others journaled (app.writes). Without sessionId, reload the app fresh in the same mode. Then call app.diff.',
    { ...point, sessionId: point.sessionId.optional() },
    true,
  );
  registerTool(
    server,
    bridge,
    'app.diff',
    'app/diff',
    'Compare the live tab with the recorded point: route and primitive values by address (ordinal-free), each equal, different, missing (recorded, not live) or extra. An empty `differences` means the app is at the point.',
    point,
  );
  registerTool(
    server,
    bridge,
    'app.state',
    'app/state',
    'Read the live tab as the recipe runner does: primitive values and replayable method addresses, ordinal-free, filtered by an address fragment (e.g. "placeOrder", "service:cart"). Works with the guided resume even without the registry bridge. Use it to write recipe expect conditions (address + path) and invoke steps, and to see why one failed. Long values are cut; pass path to read inside one value.',
    {
      clientId: z.string().min(1).optional(),
      address: z.string().optional().describe('Address fragment to keep'),
      path: z
        .string()
        .optional()
        .describe('Dot path inside each value, e.g. payload.message'),
    },
  );
  registerTool(
    server,
    bridge,
    'app.replay',
    'app/replay',
    'Invoke a replayable method of the live tab by its address (as session.story shows it), with arguments adapted to the live data. Waits for the call to settle and returns its outcome.',
    {
      clientId: z.string().min(1).optional(),
      address: z.string().min(1),
      args: z.array(z.unknown()).optional(),
      timeoutMs: z.number().int().positive().max(120_000).optional(),
    },
    true,
  );
  server.registerTool(
    'app.handoff',
    {
      description:
        'Hand the tab to the person for what you must not or cannot do (credentials, codes, choices only they can make): shows an « À vous » banner with the message, highlights the field, and waits until the condition holds in the live state, the person confirms or declines, or the time is up (5 minutes by default). Never ask for the secret itself.',
      inputSchema: {
        clientId: z.string().min(1).optional(),
        message: z.string().min(1).max(500),
        field: z
          .string()
          .min(1)
          .optional()
          .describe('Control id to highlight (page controls)'),
        until: condition.optional(),
        timeoutMs: z
          .number()
          .int()
          .positive()
          .max(15 * 60_000)
          .optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (params) =>
      toolResult(
        await bridge.request('app/handoff', {
          ...params,
          timeoutMs: params.timeoutMs ?? 5 * 60_000,
        }),
      ),
  );
  registerTool(
    server,
    bridge,
    'app.writes',
    'app/writes',
    'List the writes the tab made since the guided resume started, by fetch or XHR: allowed (same origin, journaled) and held (another origin, never sent). Only requests with a body are journaled: a GET is never listed.',
    { clientId: z.string().min(1).optional() },
  );
}

const probe = z
  .object({
    method: z.string().min(1).optional(),
    url: z
      .string()
      .min(1)
      .describe('Same-origin path; may use {{state <address> <path>}}'),
    headers: z.record(z.string(), z.string()).optional(),
    body: z.unknown().optional(),
    expect: z.object({
      status: anyInt().optional(),
      match: z
        .array(z.string())
        .optional()
        .describe('Substrings the answer must contain'),
    }),
  })
  .meta({ id: 'Probe' });

/*
 * Recipe schemas are declared once with an id: the JSON schema of a tool then
 * holds each in `definitions` and refers to it, instead of repeating the step
 * union (and the condition in every step) inline. The log server validates
 * the recipe again.
 */
const condition = z
  .union([
    z.object({ route: z.string().min(1).describe('Route prefix') }),
    z.object({
      text: z
        .string()
        .min(1)
        .describe('Regular expression on the visible page text'),
    }),
    z.object({
      address: z.string().min(1).describe('Ordinal-free state address'),
      path: z.string().min(1).optional().describe('Dot path in the value'),
      equals: z.unknown().optional(),
      notEquals: z.unknown().optional(),
      exists: z.boolean().optional(),
      matches: z
        .string()
        .optional()
        .describe('Regular expression on the value text'),
      unmasked: z
        .boolean()
        .optional()
        .describe('A real value, not a recording mask'),
    }),
  ])
  .meta({ id: 'Condition' });

const httpMethod = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

const recipeCall = z
  .object({
    method: httpMethod.optional(),
    url: z.string().min(1).describe('A path of the app, e.g. /api/products/p1'),
    headers: z.record(z.string(), z.string()).optional(),
    body: z.unknown().optional(),
  })
  .meta({ id: 'RecipeCall' });

const conditionRemedy = z
  .union([
    z.record(z.string(), z.unknown()),
    z.array(z.record(z.string(), z.unknown())),
  ])
  .meta({ id: 'Remedy' })
  .optional();

const stepTimeoutMs = positiveInt().optional();

const recipeStep = z
  .discriminatedUnion('type', [
    z.object({
      type: z.literal('handoff'),
      message: z.string().min(1),
      field: z.string().optional(),
      until: condition.optional(),
      reuseMs: positiveInt().optional(),
      timeoutMs: stepTimeoutMs,
    }),
    z.object({
      type: z.literal('goto'),
      route: z.string().min(1),
      timeoutMs: stepTimeoutMs,
    }),
    z.object({
      type: z.literal('create'),
      method: httpMethod.optional(),
      url: z
        .string()
        .min(1)
        .describe('A path of the app, e.g. /api/products/p1'),
      headers: z.record(z.string(), z.string()).optional(),
      body: z.unknown().optional(),
      as: z.string().optional(),
      resultPath: z.string().optional(),
      cleanup: recipeCall.optional(),
      waitFor: condition.optional(),
      timeoutMs: stepTimeoutMs,
    }),
    z.object({
      type: z.literal('ensure'),
      condition,
      remedy: conditionRemedy,
      timeoutMs: stepTimeoutMs,
    }),
    z.object({
      type: z.literal('invoke'),
      address: z.string().min(1),
      args: z.array(z.unknown()).optional(),
      as: z.string().optional(),
      waitFor: condition.optional(),
      timeoutMs: stepTimeoutMs,
    }),
    z.object({
      type: z.literal('act'),
      action: pageAction,
      waitFor: condition.optional(),
      timeoutMs: stepTimeoutMs,
    }),
    z.object({
      type: z.literal('expect'),
      level: z.enum(['essential', 'accessory']),
      condition,
      remedy: conditionRemedy,
      timeoutMs: stepTimeoutMs,
    }),
    z.object({
      type: z.literal('checkpoint'),
      ttlMs: positiveInt().optional(),
      ttlReason: z.string().optional(),
      probes: z.array(probe).optional(),
    }),
    z.object({
      type: z.literal('network'),
      mode: z.enum(['functional', 'mocked']),
    }),
  ])
  .meta({ id: 'RecipeStep' });

const mockCase = z.discriminatedUnion('kind', [
  z
    .object({
      id: z.string().min(1).max(100),
      kind: z.literal('success'),
      response: z.any().optional(),
      scenario: z
        .object({
          operationId: z.string().min(1),
          scenarioId: z.string().min(1),
          catalogVersion: z.string().min(1),
        })
        .strict()
        .optional(),
      nextChoices: z.record(z.string(), z.string()).optional(),
    })
    .strict()
    .refine(
      (value) =>
        (value.response === undefined) !== (value.scenario === undefined),
      { message: 'Set exactly one of response or scenario.' },
    ),
  z.object({
    id: z.string().min(1).max(100),
    kind: z.literal('exception'),
    tag: z.string().min(1).max(100),
    scope: z.string().optional(),
    payload: z.any().optional(),
  }),
  z.object({
    id: z.string().min(1).max(100),
    kind: z.literal('failure'),
    message: z.string().min(1).max(2_000),
  }),
]);

const recipeNetwork = z.object({
  mode: z.enum(['functional', 'mocked']),
  mocks: z
    .array(
      z.object({
        call: z.string().min(1).max(200),
        defaultCaseId: z.string().min(1).max(100).optional(),
        cases: z.array(mockCase).min(1).max(50),
      }),
    )
    .max(200),
});

/**
 * Resume points: the AI freezes the tab once it is at the recorded point, so
 * the point reopens later without it while its probes still hold.
 */
function registerCheckpointTools(
  server: McpServer,
  bridge: RegistryRequester,
  options: RegistryMcpServerOptions,
): void {
  const http = options.fetch ?? fetch;
  const base = () =>
    (
      options.logServerUrl ??
      process.env['LOG_SERVER_URL'] ??
      'http://127.0.0.1:4319'
    ).replace(/\/$/, '');
  const json = async (path: string, init?: RequestInit) => {
    const response = await http(`${base()}${path}`, init);
    const body = (await response.json()) as Record<string, unknown>;
    if (!response.ok)
      throw new Error(String(body['error'] ?? `HTTP ${response.status}`));
    return body;
  };
  const clientId = z.string().min(1).optional();

  server.registerTool(
    'resume.doctor',
    {
      description:
        'Check in one call everything a guided resume needs. Pass requestId from the dashboard prompt to select its dedicated app tab even when other tabs are open. Each failed check says what to do. Call it before app.launch, and again after fixing something.',
      inputSchema: {
        requestId: uuid()
          .optional()
          .describe('The exact dashboard request to resume'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ requestId }) =>
      toolResult(
        await diagnoseGuidedResume({
          request: (method, params) => bridge.request(method, params),
          fetch: http,
          logServerUrl: base(),
          ...(requestId ? { requestId } : {}),
          ...(options.bridge ? { bridge: options.bridge } : {}),
        }),
      ),
  );

  server.registerTool(
    'checkpoint.save',
    {
      description:
        'Freeze the tab as a resume point of a recorded session once app.diff says it is there. Record the person\u2019s goal; choose ttlMs and say why (token lifetime, data reset…). Probes, same-origin requests replayed before every reopen, start from session.prerequisites.probes plus one for the data the goal needs. List what the resume created with a cleanup request, and the deviations you accepted.',
      inputSchema: {
        clientId,
        sessionId: uuid(),
        beforeSequence: nonNegativeInt().optional(),
        label: z.string().min(1).max(200).optional(),
        goal: z
          .string()
          .min(1)
          .max(500)
          .optional()
          .describe(
            'What the person wants to observe from this point, as they said it',
          ),
        recipeId: uuid()
          .optional()
          .describe('Recipe that produced this checkpoint'),
        ttlMs: z
          .number()
          .int()
          .min(60_000)
          .max(30 * 24 * 60 * 60_000),
        ttlReason: z.string().min(1).max(300),
        probes: z.array(probe).max(20).optional(),
        created: z
          .array(
            z.object({
              kind: z.string().min(1),
              id: z.string().min(1),
              cleanup: probe.optional(),
            }),
          )
          .max(50)
          .optional(),
        deviations: z.array(z.string().min(1).max(300)).max(30).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ clientId: target, ttlMs, ...point }) => {
      const captured = (await bridge.request('app/checkpoint/capture', {
        ...(target === undefined ? {} : { clientId: target }),
      })) as { origin: string; snapshot: unknown };
      const saved = await json('/sessions/checkpoints', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...point,
          origin: captured.origin,
          snapshot: captured.snapshot,
          expiresAt: new Date(Date.now() + ttlMs).toISOString(),
        }),
      });
      return toolResult(saved['checkpoint']);
    },
  );

  server.registerTool(
    'checkpoint.list',
    {
      description:
        'List the resume points kept for a session (or all), newest first, with their expiry, reason, probes and deviations. `expired` is computed now; checkpoint.validate also runs the probes.',
      inputSchema: {
        sessionId: uuid().optional(),
        beforeSequence: nonNegativeInt().optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ sessionId, beforeSequence }) => {
      const query = new URLSearchParams({
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(beforeSequence === undefined
          ? {}
          : { beforeSequence: String(beforeSequence) }),
      });
      const listed = await json(
        `/sessions/checkpoints${query.size ? `?${query}` : ''}`,
      );
      return toolResult(listed['checkpoints']);
    },
  );

  registerTool(
    server,
    bridge,
    'checkpoint.restore',
    'app/checkpoint/restore',
    'Reload the connected tab on a resume point (state and origin storage). Then call checkpoint.validate.',
    {
      clientId,
      id: uuid(),
      timeoutMs: z.number().int().positive().max(120_000).optional(),
    },
    true,
  );
  registerTool(
    server,
    bridge,
    'checkpoint.validate',
    'app/checkpoint/validate',
    'Check a resume point from the connected tab: not expired, same origin, and every probe answers as expected. A failing probe tells what to repair, starting from the point.',
    {
      clientId,
      id: uuid(),
      timeoutMs: z.number().int().positive().max(120_000).optional(),
    },
  );

  server.registerTool(
    'checkpoint.cleanup',
    {
      description:
        'Delete what the resume created (the cleanup request of each created entity, sent from the connected tab), then forget the point unless keep is true.',
      inputSchema: {
        clientId,
        id: uuid(),
        keep: z.boolean().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ clientId: target, id, keep }) => {
      const cleaned = (await bridge.request('app/checkpoint/cleanup', {
        ...(target === undefined ? {} : { clientId: target }),
        id,
      })) as readonly { ok: boolean }[];
      const forget = keep !== true && cleaned.every((result) => result.ok);
      if (forget)
        await json(`/sessions/checkpoints/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
      return toolResult({ cleaned, forgotten: forget });
    },
  );
}

function registerRecipeTools(
  server: McpServer,
  bridge: RegistryRequester,
  options: RegistryMcpServerOptions,
): void {
  const http = options.fetch ?? fetch;
  const base = () =>
    (
      options.logServerUrl ??
      process.env['LOG_SERVER_URL'] ??
      'http://127.0.0.1:4319'
    ).replace(/\/$/, '');
  const json = async (path: string, init?: RequestInit) => {
    const response = await http(`${base()}${path}`, init);
    const body = (await response.json()) as Record<string, unknown>;
    if (!response.ok)
      throw new Error(String(body['error'] ?? `HTTP ${response.status}`));
    return body;
  };
  const clientId = z.string().min(1).optional();
  server.registerTool(
    'recipe.save',
    {
      description:
        'Save or revise a guided-resume recipe in the log server. Saving never marks it verified: the answer reports draft or validation-failed with repairable issues. name: short, recognizable; summary: one sentence on the behavior verified; objective.goal: the precise goal. Build steps with the typed step schema: goto/create, handoff, network, act/invoke, essential expect, checkpoint; include an unconditioned handoff where the person observes the result. A mocked network names success and failure cases per exact Craft HTTP call (METHOD URL, e.g. GET /api/catalog); for success data prefer a scenario reference from scenario.search/get (stale ones are rejected), inline response only without a catalog; defaultCaseId remembers a choice. Never include secrets: credentials go through handoff.',
      inputSchema: {
        clientId: z.string().min(1).optional(),
        id: uuid().optional(),
        sessionId: uuid(),
        beforeSequence: nonNegativeInt().optional(),
        origin: z.string().url(),
        name: z.string().trim().min(1).max(120),
        summary: z.string().trim().min(1).max(500),
        objective: z.object({
          goal: z.string().min(1).max(500),
          exact: z.array(z.string()).default([]),
          approximate: z.array(z.string()).default([]),
          mayWrite: z.boolean().default(false),
        }),
        strategy: z.enum(['autonomous', 'existing']).default('autonomous'),
        network: recipeNetwork.optional(),
        steps: z.array(recipeStep).min(1).max(200),
        cleanup: z.array(recipeCall).max(200).default([]),
        revisions: z
          .array(
            z.object({
              at: z.string(),
              by: z.enum(['ai', 'person']),
              reason: z.string(),
            }),
          )
          .default([]),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (params) => {
      await assertRecipeScenarioReferences(
        bridge,
        params.clientId,
        params.network,
      );
      return toolResult(
        (
          await json('/sessions/recipes', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(params),
          })
        )['recipe'],
      );
    },
  );

  server.registerTool(
    'recipe.run',
    {
      description:
        'Run a stored recipe in the connected tab; the tab records progress for the dashboard and cleans up on failure. A run is verified only when started from the dashboard in its fresh tab, every essential expect passes, the observation handoff is reached, and app.writes is empty unless objective.mayWrite. mockChoices (keyed by call id or METHOD URL) override saved defaultCaseId values for this run. Waits up to 15 minutes for hand-offs; supervised stops after each step.',
      inputSchema: {
        clientId,
        id: uuid(),
        runId: uuid().optional(),
        supervised: z.boolean().optional(),
        mockChoices: z.record(z.string(), z.string()).optional(),
        timeoutMs: z
          .number()
          .int()
          .positive()
          .max(15 * 60_000)
          .optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({
      clientId: target,
      id,
      runId,
      supervised,
      mockChoices,
      timeoutMs,
    }) =>
      toolResult(
        await bridge.request('app/recipe/run', {
          ...(target === undefined ? {} : { clientId: target }),
          id,
          ...(runId === undefined ? {} : { runId }),
          ...(supervised === undefined ? {} : { supervised }),
          ...(mockChoices === undefined ? {} : { mockChoices }),
          timeoutMs: timeoutMs ?? 15 * 60_000,
        }),
      ),
  );

  server.registerTool(
    'recipe.network',
    {
      description:
        'Activate a saved recipe network profile in the tab without rerunning its steps. In mocked mode every Craft HTTP call needs a selected case (mockChoices or a saved defaultCaseId); unconfigured calls are blocked.',
      inputSchema: {
        clientId,
        id: uuid(),
        mockChoices: z.record(z.string(), z.string()).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ clientId: target, id, mockChoices }) =>
      toolResult(
        await bridge.request('app/recipe/network', {
          ...(target === undefined ? {} : { clientId: target }),
          id,
          ...(mockChoices === undefined ? {} : { mockChoices }),
        }),
      ),
  );

  server.registerTool(
    'recipe.repair',
    {
      description:
        'Replace a recipe from the failed step onward, record the reason in revisions, save it, and point the tab runner at it. Answers a summary: validation, step count, and what to call next.',
      inputSchema: {
        clientId,
        id: uuid(),
        runId: uuid().optional(),
        fromStep: nonNegativeInt(),
        steps: z.array(recipeStep).min(1).max(200),
        reason: z.string().min(1).max(500),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ clientId: target, id, runId, fromStep, steps, reason }) => {
      const loaded = await json(`/sessions/recipes/${encodeURIComponent(id)}`);
      const recipe = loaded['recipe'] as Record<string, unknown> | undefined;
      const previousSteps = recipe?.['steps'];
      if (
        !recipe ||
        !Array.isArray(previousSteps) ||
        fromStep > previousSteps.length
      )
        throw new Error('Recipe or failed step not found.');
      const revisions = Array.isArray(recipe['revisions'])
        ? (recipe['revisions'] as unknown[])
        : [];
      const repaired = await json('/sessions/recipes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...recipe,
          steps: [...previousSteps.slice(0, fromStep), ...steps],
          revisions: [
            ...revisions,
            { at: new Date().toISOString(), by: 'ai', reason },
          ],
        }),
      });
      const applied = await bridge.request('app/recipe/repair', {
        ...(target === undefined ? {} : { clientId: target }),
        id,
        ...(runId === undefined ? {} : { runId }),
        fromStep,
        steps,
        reason,
      });
      return toolResult(
        repairSummary(
          id,
          repaired['recipe'],
          fromStep,
          steps.length,
          runId,
          applied,
        ),
      );
    },
  );
}

/**
 * What recipe.repair answers: the saved recipe is the agent's own input plus
 * the steps it kept, so only its validation and what to do next come back.
 */
function repairSummary(
  recipeId: string,
  saved: unknown,
  fromStep: number,
  count: number,
  runId: string | undefined,
  applied: unknown,
): Record<string, unknown> {
  const recipe = isRecord(saved) ? saved : {};
  const validation = isRecord(recipe['validation']) ? recipe['validation'] : {};
  const issues = Array.isArray(validation['issues'])
    ? validation['issues']
    : [];
  const resumed = isRecord(applied) && applied['updated'] === true;
  return {
    recipeId,
    validation: { status: validation['status'] ?? 'draft', issues },
    steps: Array.isArray(recipe['steps'])
      ? recipe['steps'].length
      : fromStep + count,
    replaced: { fromStep, count },
    ...(runId === undefined ? {} : { runId }),
    applied,
    next: issues.length
      ? 'Fix validation.issues with recipe.repair, then call recipe.run.'
      : resumed
        ? `Call recipe.run with id and runId to resume at step ${fromStep}.`
        : 'Call recipe.run with id to run the repaired recipe from the start.',
  };
}

async function assertRecipeScenarioReferences(
  bridge: RegistryRequester,
  clientId: string | undefined,
  network: unknown,
): Promise<void> {
  if (!isRecord(network) || !Array.isArray(network['mocks'])) return;
  for (const mock of network['mocks']) {
    if (!isRecord(mock) || !Array.isArray(mock['cases'])) continue;
    for (const item of mock['cases']) {
      if (!isRecord(item) || !isRecord(item['scenario'])) continue;
      const reference = item['scenario'];
      if (
        typeof mock['call'] === 'string' &&
        reference['operationId'] !== mock['call']
      )
        throw new Error(
          `Scenario ${String(reference['operationId'])}/${String(reference['scenarioId'])} does not belong to mocked call "${mock['call']}".`,
        );
      const actual = await bridge.request('app/scenario-catalog', {
        ...(clientId === undefined ? {} : { clientId }),
        operationId: reference['operationId'],
        scenarioId: reference['scenarioId'],
      });
      if (!isRecord(actual))
        throw new Error('The app did not return a scenario catalog entry.');
      if (
        actual['operationId'] !== reference['operationId'] ||
        actual['scenarioId'] !== reference['scenarioId']
      )
        throw new Error(
          `Scenario ${String(reference['operationId'])}/${String(reference['scenarioId'])} is unknown to the connected app; refresh it with scenario.search/get.`,
        );
      if (actual['catalogVersion'] !== reference['catalogVersion'])
        throw new Error(
          `Scenario reference ${String(reference['operationId'])}/${String(reference['scenarioId'])} is stale (recipe ${String(reference['catalogVersion'])}, app ${String(actual['catalogVersion'])}); refresh the scenario and repair the recipe.`,
        );
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const RESOURCE_KINDS = [
  'query',
  'mutation',
  'asyncProcess',
  'queryParams',
] as const;
const RESOURCE_OPS = ['get', 'set', 'update', 'patch'] as const;

/**
 * One tool for the live value of every primitive kind: `op` picks the bridge
 * method (`registry/resource/<op>`), `kind` is checked by the tab against the
 * entry it names.
 */
function registerResourceTool(
  server: McpServer,
  bridge: RegistryRequester,
): void {
  server.registerTool(
    'registry.resource',
    {
      description:
        'Read or write the live value of a query, mutation, asyncProcess or queryParams registry entry. op get; set with value; update / patch with source, JavaScript evaluating to (current) => next or (current) => partialObject. Pass id for a grouped instance (not queryParams).',
      inputSchema: {
        clientId: z.string().min(1).optional(),
        kind: z.enum(RESOURCE_KINDS),
        op: z.enum(RESOURCE_OPS),
        key: z.string().min(1),
        id: z.string().min(1).optional(),
        value: z.unknown().optional(),
        source: z.string().min(1).max(20_000).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async (params) => {
      const { clientId, kind, op, key, id, source } = params;
      if (id !== undefined && kind === 'queryParams')
        throw new Error('queryParams has no grouped instances: omit id.');
      if (
        op === 'set' &&
        !Object.prototype.hasOwnProperty.call(params, 'value')
      )
        throw new Error('op set needs value.');
      if ((op === 'update' || op === 'patch') && source === undefined)
        throw new Error(`op ${op} needs source.`);
      const method: RegistryBrokerMethod = `registry/resource/${op}`;
      return toolResult(
        await requestRegistry(bridge, method, {
          ...(clientId === undefined ? {} : { clientId }),
          key,
          ...(id === undefined ? {} : { id }),
          ...(op === 'set' ? { value: params.value } : {}),
          ...(op === 'update' || op === 'patch' ? { source } : {}),
          kind,
        }),
      );
    },
  );
}

/**
 * The per-kind names `registry.resource` replaced, each one routed to the
 * same bridge method with its kind and op fixed. Kept only for older clients.
 */
function registerLegacyResourceTools(
  server: McpServer,
  bridge: RegistryRequester,
): void {
  for (const kind of RESOURCE_KINDS)
    for (const op of RESOURCE_OPS) {
      const mutating = op !== 'get';
      server.registerTool(
        `registry.${kind}.${op}`,
        {
          description: `Deprecated: use registry.resource { kind: '${kind}', op: '${op}' }.`,
          inputSchema: {
            clientId: z.string().min(1).optional(),
            key: z.string().min(1),
            ...(kind === 'queryParams'
              ? {}
              : { id: z.string().min(1).optional() }),
            ...(op === 'set' ? { value: z.unknown() } : {}),
            ...(op === 'update' || op === 'patch'
              ? { source: z.string().min(1).max(20_000) }
              : {}),
          },
          annotations: { readOnlyHint: !mutating, destructiveHint: mutating },
        },
        async (params) =>
          toolResult(
            await requestRegistry(bridge, `registry/resource/${op}`, {
              ...params,
              kind,
            }),
          ),
      );
    }
}

/**
 * A registry request; an app without the registry bridge (no
 * `provideCraftDevTools`) is told apart from a failing entry, with what to
 * use instead.
 */
async function requestRegistry(
  bridge: RegistryRequester,
  method: RegistryBrokerMethod,
  params?: Readonly<Record<string, unknown>>,
): Promise<unknown> {
  try {
    return params === undefined
      ? await bridge.request(method)
      : await bridge.request(method, params);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      method.startsWith('registry/') &&
      /does not answer registry\//.test(message)
    )
      throw new Error(
        `This tab has no registry bridge (${method}): use app.state to read live values and method addresses, and page to drive the UI.`,
      );
    throw error;
  }
}

function registerTool(
  server: McpServer,
  bridge: RegistryRequester,
  toolName: string,
  method: RegistryBrokerMethod,
  description: string,
  inputSchema?: Record<string, z.ZodType>,
  mutating = false,
): void {
  const annotations = {
    readOnlyHint: !mutating,
    destructiveHint: mutating,
  };
  if (inputSchema === undefined) {
    server.registerTool(toolName, { description, annotations }, async () =>
      toolResult(await requestRegistry(bridge, method)),
    );
    return;
  }

  server.registerTool(
    toolName,
    { description, inputSchema, annotations },
    async (params) => toolResult(await requestRegistry(bridge, method, params)),
  );
}

function toolResult(result: unknown) {
  const text = result === undefined ? 'null' : JSON.stringify(result, null, 2);
  return {
    content: [{ type: 'text' as const, text }],
    ...(result === undefined ? {} : { structuredContent: { result } }),
  };
}
