---
description: "The documentation, MCP tools and application context that give an AI agent access to CraftTS."
---

# AI agents

This section gathers everything that gives an AI agent access to CraftTS
knowledge, application state, runtime behavior, or debugging context.

There are three complementary layers:

1. **Knowledge**: documentation, examples, `llms.txt`, and Agent Skills.
2. **Observation and control**: MCP tools for the live browser, the runtime
   registry, and application logs.
3. **Application context**: `provideSendContextToAi`, which lets a developer
   assemble a selected screen, timeline, snapshot, and optional DOM/CSS capture
   before copying or sending it to an AI service.

The application-side tools — the context overlay, debug-session recording,
replay and guided resume — ship in their own package, so `@craft-ts/core` and
`@craft-ts/component` never load them:

```bash
npm install @craft-ts/ai
```

## Choose the right surface

| Need                                                        | Start here                                           | Access                                     |
| ----------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------ |
| Learn CraftTS conventions or find an API                    | [Coding agents](/resources/ai-agents)                | `@craft-ts/mcp`                            |
| Fill, click, navigate, or inspect the running app           | [Live page MCP](/guide/ai/dev-page)                  | `@craft-ts/function-registry-mcp` → `page` |
| Read or change a published primitive during development     | [MCP tools](/guide/ai/mcp-tools)                     | `registry.*` tools                         |
| Search logs from a reproducible flow                        | [MCP tools](/guide/ai/mcp-tools)                     | `@craft-ts/log-mcp` → `logs.*`             |
| Ask what a node depends on, or what a change can break      | [MCP tools](/guide/ai/mcp-tools)                     | `@craft-ts/graph-mcp` → `graph.*`          |
| Export, share, or replay a debugging session                | [Send context to AI](/guide/ai/send-context-webhook) | `provideSendContextToAi`                   |
| Resume a recorded session in the live app                   | [Guided resume](/guide/ai/guided-resume)             | `provideCraftGuidedResume` + both MCPs     |
| Understand the tracing and snapshot data behind the context | [Observability](/guide/advanced/observability)       | Craft providers and runtime hooks          |
| See a user's report become a located, replay-checked bug    | [Agent demo](/guide/ai/agent-demo)                   | Overlay + logs MCP + graph MCP             |

The tools are deliberately separated by boundary. The documentation MCP is
read-only and works offline. The registry MCP can mutate development state and
must only be connected to a local development app. The logs MCP reads local
JSONL files; its `logs.clear` operation is destructive. The graph MCP reads the
static dependency graph of the project and only writes the graph file it
rebuilds.

## MCP servers

CraftTS has four MCP servers, each with a different responsibility:

- [`@craft-ts/mcp`](https://www.npmjs.com/package/@craft-ts/mcp) gives an agent
  the published documentation, examples, skills, and LLM entry points.
- [`@craft-ts/function-registry-mcp`](/guide/ai/mcp-tools) bridges a running
  browser tab to `page` and `registry.*` tools.
- [`@craft-ts/log-mcp`](/guide/ai/mcp-tools) exposes the local log store through
  `logs.*` tools.
- [`@craft-ts/graph-mcp`](/guide/ai/mcp-tools) answers architecture questions
  from the static dependency graph through `graph.*` tools.

See [MCP tools](/guide/ai/mcp-tools) for the complete tool inventory and the
boundary between read-only and mutating operations.

## From a click to a replay

Recording is something you add to an application, with
[`provideSendContextToAi`](/guide/ai/send-context-webhook). A replay runs when
you or an agent ask for it. [Recording and privacy](/guide/ai/recording-and-privacy)
says what is captured.

<SessionLoop />

## Context integrations

This section is also the home for context providers and future agent-facing
integrations. `provideSendContextToAi` is the first application-facing context
surface: it turns an interaction into structured context that can be copied or
sent to a protected webhook.
