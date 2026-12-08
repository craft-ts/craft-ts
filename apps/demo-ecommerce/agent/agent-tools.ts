import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
// The MCP servers run in this process, from source, behind real MCP clients:
// the scripted agent calls the very tools a coding agent calls over stdio.
// eslint-disable-next-line @nx/enforce-module-boundaries
import {
  GraphStore,
  createGraphMcpServer,
} from '../../../packages/graph-mcp/src/index';
// eslint-disable-next-line @nx/enforce-module-boundaries
import { LogReader } from '../../../packages/log-mcp/src/log-reader';
// eslint-disable-next-line @nx/enforce-module-boundaries
import { createLogMcpServer } from '../../../packages/log-mcp/src/mcp-server';

export type Json = Readonly<Record<string, unknown>>;

/** One tool call of the agent, as its transcript shows it. */
export type ToolCall = Readonly<{
  server: 'logs' | 'graph';
  tool: string;
  args: Json;
}>;

/**
 * The two MCP servers the agent works with — `@craft-ts/log-mcp` (the
 * recordings: `resume.*`, `session.*`, `sessions.replay`) and
 * `@craft-ts/graph-mcp` (the static graph: `graph.*`) — and the calls made.
 */
export type AgentTools = Readonly<{
  logs: <T = Json>(tool: string, args?: Json) => Promise<T>;
  graph: <T = Json>(tool: string, args?: Json) => Promise<T>;
  calls: readonly ToolCall[];
  close: () => Promise<void>;
}>;

/** The app the graph is built from. */
export const DEMO_ECOMMERCE_ROOT = resolve(
  fileURLToPath(new URL('..', import.meta.url)),
);

export async function connectAgentTools(
  options: Readonly<{ logServerUrl: string; appRoot?: string }>,
): Promise<AgentTools> {
  // The logs MCP reads the log server named by this variable.
  process.env['LOG_SERVER_URL'] = options.logServerUrl;
  const appRoot = options.appRoot ?? DEMO_ECOMMERCE_ROOT;
  // The logs MCP's own `logs.*` tools read JSONL files: none here.
  const scratch = mkdtempSync(join(tmpdir(), 'craft-agent-demo-'));
  const logs = await connect(
    createLogMcpServer(new LogReader({ directory: scratch })),
  );
  // Analysed in memory: the graph file is written nowhere in the repository.
  const graph = await connect(
    createGraphMcpServer(
      new GraphStore({
        rootDir: appRoot,
        tsConfigFilePath: join(appRoot, 'tsconfig.json'),
        graphFile: join(scratch, 'craft-dependency-graph.json'),
        readonly: true,
      }),
    ),
  );
  const calls: ToolCall[] = [];
  const caller =
    (server: ToolCall['server'], client: Client) =>
    async <T>(tool: string, args: Json = {}): Promise<T> => {
      calls.push({ server, tool, args });
      return callTool<T>(client, tool, args);
    };
  const graphTool = caller('graph', graph);
  // The graph is analysed on its first question (a few seconds): ask it now,
  // so that the investigation does not stall in the middle of its calls.
  await graphTool('graph.status');
  return {
    logs: caller('logs', logs),
    graph: graphTool,
    calls,
    close: async () => {
      await logs.close();
      await graph.close();
      rmSync(scratch, { recursive: true, force: true });
    },
  };
}

async function connect(server: McpServer): Promise<Client> {
  const client = new Client({ name: 'craft-scripted-agent', version: '1.0.0' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return client;
}

/** A tool's structured answer; a tool error, or an `error` field, throws. */
async function callTool<T>(
  client: Client,
  name: string,
  args: Json,
): Promise<T> {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError)
    throw new Error(`${name} failed: ${JSON.stringify(result.content)}`);
  const structured = result.structuredContent as
    | Record<string, unknown>
    | undefined;
  // The logs MCP wraps its answers in `result`; the graph MCP does not.
  const payload = (
    structured && 'result' in structured ? structured['result'] : structured
  ) as (T & { error?: unknown }) | undefined;
  if (payload === undefined)
    throw new Error(
      `${name} answered no structured content: ${JSON.stringify(result.content)}`,
    );
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'error' in payload &&
    payload.error
  )
    throw new Error(`${name} failed: ${String(payload.error)}`);
  return payload;
}
