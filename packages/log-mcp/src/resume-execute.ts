import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  resumePrerequisites,
  resumeRecordedCall,
  resumeStory,
  resumeTarget,
} from '@craft-ts/session-trace';
import { runInSandbox, type SandboxApi } from './code-sandbox.js';
import {
  guarded,
  isRecord,
  load,
  logServerUrl,
  pointOptions,
  pointSchema,
} from './resume-tools.js';

/**
 * What the code can call, in the form the model reads best: TypeScript
 * declarations. It is part of the tool description, so a run needs no
 * discovery call.
 */
export const SESSION_EXECUTE_TYPES = `
type Step = { sequence: number; elapsedMs: number; participantId?: string; kind: 'interaction'|'invocation'|'call'|'route'|'error'; label: string; detail?: Record<string, unknown> };
type RawEvent = { sequence: number; kind: string; name?: string; phase?: string; participantId?: string; payload?: any; state?: any; response?: any; [key: string]: any };
declare const session: {
  /** What the person did up to the point. */
  story(input?: { limit?: number }): Promise<{ participants: string[]; steps: Step[]; omitted: number }>;
  /** Route, primitive values by address, storage keys, pending tasks, calls in flight. */
  target(): Promise<{ route?: string; primitives: Record<string, unknown>; storageKeys: string[]; pendingTasks: unknown[]; inFlight: string[] }>;
  /** Identity, session, entities, writes and probes the point depends on. */
  prerequisites(): Promise<{ identities: { role: string; id?: string; source: string; sequence: number }[]; session: { open: boolean|'unknown'; evidence: string; signedInWhen?: { address: string; path: string; unmasked: true } }; entities: { kind: string; id: string; source: string }[]; writes: { sequence: number; call: string; status?: number }[]; pendingTasks: unknown[]; probes: { method: string; url: string; body?: unknown; expect: { status?: number; match?: string[] }; from: string; proves: string }[] }>;
  /** One recorded server call, by event sequence or by call name (last occurrence unless occurrence is set). */
  recordedCall(input: { sequence?: number; call?: string; occurrence?: number }): Promise<{ sequence: number; call: string; request: { method: string; url: string; body?: unknown }; response?: { status?: number; body?: unknown } } | null>;
  /** Raw archived events before the point, secrets masked. Filter them here instead of reading them. */
  events(input?: { kind?: string; name?: string; limit?: number }): Promise<RawEvent[]>;
};
declare const recipes: {
  /** Saved recipes for this session (and event when the point has one). */
  list(): Promise<{ id: string; name?: string; summary?: string; validation: { status: string; issues: string[] }; steps: { type: string }[] }[]>;
  /** One recipe with its steps and recorded runs. */
  get(input: { id: string }): Promise<any>;
};
`.trim();

const SECRET_KEY =
  /^(?:authorization|cookie|set-cookie|proxy-authorization|.*password.*|.*passwd.*|.*secret.*|.*credential.*|x-.*token|.*api.?key|.*otp)$/i;

/** Mask secret-looking values in raw events; recordings already mask tokens. */
export function maskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SECRET_KEY.test(key) && typeof item === 'string'
        ? '[REDACTED]'
        : maskSecrets(item),
    ]),
  );
}

const MAX_EVENTS = 20_000;

type Loaded = Awaited<ReturnType<typeof load>>;

/** The read-only functions of the sandbox, bound to one resume point. */
export function buildSessionApi(point: () => Promise<Loaded>): SandboxApi {
  return {
    session: {
      story: async (arg) => {
        const { point: at, archive } = await point();
        const limit =
          isRecord(arg) && typeof arg['limit'] === 'number'
            ? arg['limit']
            : undefined;
        return resumeStory(archive, {
          ...pointOptions(at),
          ...(limit ? { limit } : {}),
        });
      },
      target: async () => {
        const { point: at, archive } = await point();
        return resumeTarget(archive, pointOptions(at));
      },
      prerequisites: async () => {
        const { point: at, archive } = await point();
        return resumePrerequisites(archive, pointOptions(at));
      },
      recordedCall: async (arg) => {
        const { archive } = await point();
        const query = isRecord(arg) ? arg : {};
        return (
          resumeRecordedCall(archive, {
            ...(typeof query['sequence'] === 'number'
              ? { sequence: query['sequence'] }
              : {}),
            ...(typeof query['call'] === 'string'
              ? { call: query['call'] }
              : {}),
            ...(typeof query['occurrence'] === 'number'
              ? { occurrence: query['occurrence'] }
              : {}),
          }) ?? null
        );
      },
      events: async (arg) => {
        const { point: at, archive } = await point();
        const query = isRecord(arg) ? arg : {};
        const limit = Math.min(
          typeof query['limit'] === 'number' ? query['limit'] : MAX_EVENTS,
          MAX_EVENTS,
        );
        return archive.events
          .filter((event) => {
            const sequence = event['sequence'];
            if (
              at.beforeSequence !== undefined &&
              typeof sequence === 'number' &&
              sequence >= at.beforeSequence
            )
              return false;
            if (
              at.participantId !== undefined &&
              event['participantId'] !== at.participantId
            )
              return false;
            if (
              typeof query['kind'] === 'string' &&
              event['kind'] !== query['kind']
            )
              return false;
            if (
              typeof query['name'] === 'string' &&
              event['name'] !== query['name']
            )
              return false;
            return true;
          })
          .slice(0, limit)
          .map(maskSecrets);
      },
    },
    recipes: {
      list: async () => {
        const { point: at } = await point();
        const query = new URLSearchParams({
          sessionId: at.sessionId,
          ...(at.beforeSequence === undefined
            ? {}
            : { beforeSequence: String(at.beforeSequence) }),
        });
        const response = await fetch(
          `${logServerUrl()}/sessions/recipes?${query}`,
        );
        if (!response.ok)
          throw new Error(`Could not list recipes (HTTP ${response.status}).`);
        return ((await response.json()) as { recipes?: unknown }).recipes ?? [];
      },
      get: async (arg) => {
        const id = isRecord(arg) ? arg['id'] : undefined;
        if (typeof id !== 'string')
          throw new Error('recipes.get needs { id }.');
        const base = logServerUrl();
        const [recipe, runs] = await Promise.all([
          fetch(`${base}/sessions/recipes/${encodeURIComponent(id)}`),
          fetch(`${base}/sessions/recipes/${encodeURIComponent(id)}/runs`),
        ]);
        if (!recipe.ok)
          throw new Error(`Could not read recipe (HTTP ${recipe.status}).`);
        return {
          ...((await recipe.json()) as Record<string, unknown>),
          ...(runs.ok ? ((await runs.json()) as Record<string, unknown>) : {}),
        };
      },
    },
  };
}

/**
 * Code Mode for the recorded session: the agent writes one short script that
 * reads, filters and combines `session.*` and `recipes.*` in an isolated
 * interpreter, and only the value it returns enters its context. Everything
 * the script can reach is read-only.
 */
export function registerResumeExecuteTool(server: McpServer): void {
  server.registerTool(
    'session.execute',
    {
      description: [
        'Run one async JavaScript function in an isolated sandbox (no network, no files, no environment) that reads the recorded session and returns only what you compute. Use it instead of several session.* calls when you need to filter, count, join or loop: the full story, raw events and recorded answers stay in the sandbox, and only the value you return (and console.log lines) comes back. Read-only.',
        'Pass the source of an async function, for example `async () => { const { steps } = await session.story({ limit: 1000 }); return steps.filter((s) => s.kind === "interaction").map((s) => s.label); }`. Run independent calls with Promise.all. Return small, specific values; a large return is cut.',
        'Available globals:',
        SESSION_EXECUTE_TYPES,
      ].join('\n\n'),
      inputSchema: {
        code: z
          .string()
          .min(1)
          .max(20_000)
          .describe('Source of an async function expression'),
        ...pointSchema,
        timeoutMs: z.number().int().positive().max(60_000).optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async ({ code, timeoutMs, ...input }) =>
      guarded(async () => {
        let pending: ReturnType<typeof load> | undefined;
        const api = buildSessionApi(() => (pending ??= load(input)));
        const outcome = await runInSandbox(
          code,
          api,
          timeoutMs ? { timeoutMs } : {},
        );
        return outcome.ok
          ? {
              result: outcome.result,
              logs: outcome.logs,
              calls: outcome.hostCalls,
              ...(outcome.truncated ? { truncated: true } : {}),
            }
          : {
              error: outcome.error,
              logs: outcome.logs,
              calls: outcome.hostCalls,
            };
      }),
  );
}
