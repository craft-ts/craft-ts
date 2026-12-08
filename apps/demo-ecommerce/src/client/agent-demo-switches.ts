import {
  AGENT_DEMO_GLOBAL,
  AGENT_DEMO_OFF,
  mergeAgentDemoSwitches,
  type AgentDemoBug,
  type AgentDemoSwitches,
} from '../shared/agent-demo';

/**
 * The agent demo's switches, as the dev server wrote them into this page
 * (`vite.config.ts`). Read once, when the app starts: turning one over takes a
 * reload, as a deployed fix does.
 */
export const agentDemoSwitches: AgentDemoSwitches = mergeAgentDemoSwitches(
  AGENT_DEMO_OFF,
  Reflect.get(globalThis, AGENT_DEMO_GLOBAL),
);

export const hasAgentDemoBug = (bug: AgentDemoBug): boolean =>
  agentDemoSwitches.bugs.includes(bug);
