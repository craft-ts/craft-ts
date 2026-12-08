/**
 * The switches of the agent demo (`apps/docs/guide/ai/agent-demo.md`): a bug
 * that can be turned on, and the « send context to AI » overlay. The dev
 * server holds them in memory and writes them into every page it serves
 * (`vite.config.ts`); a production build never has them.
 *
 * They are read from the page, not from the recording: a replay loads the
 * page again from the dev server, so it runs the code as it is now — with the
 * bug, or with the fix.
 */
export const AGENT_DEMO_BUGS = ['double-discount'] as const;
export type AgentDemoBug = (typeof AGENT_DEMO_BUGS)[number];

export interface AgentDemoSwitches {
  /** Mounts the « Signaler à l’IA » launcher of `@craft-ts/ai`. */
  readonly overlay: boolean;
  /** The bugs turned on. */
  readonly bugs: readonly AgentDemoBug[];
}

/** `GET` reads the switches, `POST` changes them (a partial body). */
export const AGENT_DEMO_SWITCHES_PATH = '/__craft/agent-demo';
/**
 * The overlay's webhook: `POST` receives a report (the versioned payload of
 * `provideSendContextToAi`), `GET` lists them, `DELETE` empties the inbox.
 * In a real setup it is the agent gateway.
 */
export const AGENT_DEMO_INBOX_PATH = '/__craft/ai-inbox';
/** The global the dev server sets in the page. */
export const AGENT_DEMO_GLOBAL = '__CRAFT_AGENT_DEMO__';

export const AGENT_DEMO_OFF: AgentDemoSwitches = { overlay: false, bugs: [] };

/**
 * The switches the dev server starts with: `CRAFT_AGENT_DEMO=1` turns the
 * overlay and every bug on, a comma-separated list of bugs turns the overlay
 * and those bugs on, anything else leaves the demo off.
 */
export function agentDemoSwitchesFromEnv(
  value: string | undefined,
): AgentDemoSwitches {
  const text = value?.trim() ?? '';
  if (!text || text === '0') return AGENT_DEMO_OFF;
  if (text === '1') return { overlay: true, bugs: [...AGENT_DEMO_BUGS] };
  return { overlay: true, bugs: parseAgentDemoBugs(text.split(',')) };
}

export function parseAgentDemoBugs(
  values: readonly unknown[],
): readonly AgentDemoBug[] {
  return AGENT_DEMO_BUGS.filter((bug) =>
    values.some((value) => typeof value === 'string' && value.trim() === bug),
  );
}

/** The switches after a `POST` body: unknown keys and values are ignored. */
export function mergeAgentDemoSwitches(
  current: AgentDemoSwitches,
  body: unknown,
): AgentDemoSwitches {
  if (typeof body !== 'object' || body === null) return current;
  const patch = body as { readonly overlay?: unknown; readonly bugs?: unknown };
  return {
    overlay:
      typeof patch.overlay === 'boolean' ? patch.overlay : current.overlay,
    bugs: Array.isArray(patch.bugs)
      ? parseAgentDemoBugs(patch.bugs)
      : current.bugs,
  };
}
