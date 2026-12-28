# MCP tools

CraftTS exposes separate MCP servers for documentation, a running application,
local logs, and the static dependency graph. Connect only the server required
for the task.

## Documentation MCP: `@craft-ts/mcp`

Install it in an application or run it without adding a dependency:

```bash
npm install -D @craft-ts/mcp
npx -y @craft-ts/mcp
```

Register it in `.mcp.json`:

```json
{
  "mcpServers": {
    "craft-ts": {
      "command": "npx",
      "args": ["-y", "@craft-ts/mcp"]
    }
  }
}
```

| Tool                     | Purpose                                                |
| ------------------------ | ------------------------------------------------------ |
| `get_best_practices`     | Load CraftTS rules and the `AGENTS.md` snippet         |
| `search_documentation`   | Search Learn, Guide, Reference, Resources, or examples |
| `get_documentation_page` | Read one documentation page as Markdown                |
| `find_examples`          | Find tutorial and demo examples for a task             |
| `list_skills`            | List the Agent Skills shipped with the package         |
| `get_skill`              | Load a skill or one of its reference files             |
| `get_llms_txt`           | Get the public `llms.txt` URLs and bundled page index  |

This server is read-only and searches the documentation bundled at publish
time. It is the right starting point when an agent needs to understand the
CraftTS API or conventions.

## Live page and registry MCP

`@craft-ts/function-registry-mcp` connects over stdio to an MCP client and over
WebSocket to the running development tab:

```bash
npx -y @craft-ts/function-registry-mcp
```

The [Live page MCP](/guide/ai/dev-page) page explains the named-control
contract, client selection, and `page` actions.

### Browser surface

| Tool               | Purpose                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| `page`             | Read named controls and notices, then `goto`, `fill`, `click`, or `press` and return the settled state |
| `registry.clients` | List connected tabs and their `ready`, `connecting`, or `reloading` state                              |

If multiple tabs are ready, pass the explicit `clientId`. Never guess based on
which tab connected most recently.

### Registry surface

| Tool                | Purpose                                                                      |
| ------------------- | ---------------------------------------------------------------------------- |
| `registry.list`     | List active registry entries                                                 |
| `registry.get`      | Read one registry entry                                                      |
| `registry.call`     | Invoke an active registry entry                                              |
| `registry.logs`     | Read registry and bridge events                                              |
| `registry.override` | Replace a primitive method at runtime for development                        |
| `registry.restore`  | Remove a runtime override                                                    |
| `registry.resource` | Read or mutate `query`, `mutation`, `asyncProcess`, and `queryParams` values |
| `app.state`         | Read live values and method addresses (apps with the guided resume)          |
| `bridge.timings`    | Read recent MCP-to-browser timings, to see where tool time goes              |

The `registry.*` tools show live state **in clear, by design** (`app.state`
masks by name, they do not): never wire them into a production build holding
real secrets.

`registry.resource` takes `kind` (`query`, `mutation`, `asyncProcess`,
`queryParams`), `op` (`get`, `set` with `value`, `update` / `patch` with
`source`, JavaScript evaluating to `(current) => next` or a partial object) and
the entry `key`. `query`, `mutation`, and `asyncProcess` support an optional
`id` for grouped instances; `queryParams` does not. Every app with
`provideCraftDevTools` answers these tools; a tab without the registry bridge
is reported as such, and `app.state` and `page` still work. Runtime overrides
and mutating value tools are development-only operations and should never be
connected to an untrusted or production browser.

`registry.resource` replaces the former per-kind tools: `registry.query.update
{ key, source }` is now `registry.resource { kind: 'query', op: 'update', key,
source }`. Set `CRAFT_REGISTRY_LEGACY_TOOLS=1` on the registry server to keep
the 16 old names as deprecated aliases for an older client.

### Guided resume surface

These tools drive an app that has the guided resume: they reopen a point of a
recorded session, and save what it takes to get back there.

| Tools                                                               | Purpose                                                        |
| ------------------------------------------------------------------- | -------------------------------------------------------------- |
| `resume.doctor`                                                     | Check in one call everything a guided resume needs             |
| `app.launch`, `app.diff`, `app.replay`, `app.writes`, `app.handoff` | Open the app, compare it with the target, replay, and hand off |
| `scenario.search`, `scenario.get`                                   | Find and load the declared scenarios of the app                |
| `recipe.save`, `recipe.run`, `recipe.repair`, `recipe.network`      | Save, run, repair a recipe, or activate its network profile    |
| `checkpoint.save`, `checkpoint.list`, `checkpoint.restore`          | Keep and reopen resume points                                  |
| `checkpoint.validate`, `checkpoint.cleanup`                         | Check that a point still holds, delete what the resume created |

## Logs MCP: `@craft-ts/log-mcp`

The logs server reads JSONL files written by the Craft log server. It does not
talk to the browser or ingest logs itself:

```bash
npm run logs:mcp
```

| Tool          | Purpose                                                                     |
| ------------- | --------------------------------------------------------------------------- |
| `logs.stats`  | Summarise levels, host tags, client IDs, files, and time range              |
| `logs.search` | Filter by text, level, host ancestry, correlation ID, client, or time range |
| `logs.tail`   | Read the most recent entries                                                |
| `logs.clear`  | Delete all active and rotated log files                                     |

The same server reads the recorded debug sessions:

| Tools                                                                                                 | Purpose                                                  |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `session.story`, `session.target`, `session.prerequisites`, `session.recordedCall`, `session.execute` | Read what happened up to a resume point                  |
| `sessions.compare`, `sessions.replay`, `sessions.goldenSet`                                           | Compare a failure, replay archives, propose a golden set |
| `resume.request`, `resume.say`, `resume.replies`                                                      | Read a "resume here" request and write in its thread     |
| `recipe.compose`, `recipe.list`, `recipe.get`, `recipe.exportPlaywright`                              | Write, read, and export recipes                          |

Use `logs.stats` before `logs.search` to understand what is available. The
`from` filter follows Craft host-tag ancestry, and `correlationId` finds all
entries from one correlated flow.

`logs.clear` is the only log tool that deletes data. Use it only when a
clean reproduction is intentional.

## Graph MCP: `@craft-ts/graph-mcp`

The graph server answers architecture questions about **your** project from the
same static analysis as the [architecture rules](/guide/testing/architecture):
routes, components, services, primitives and the proven relations between them.
It needs no running application. It reads `craft-dependency-graph.json` when the
file exists and otherwise analyses the TypeScript program.

```bash
npm install -D @craft-ts/graph-mcp
```

Projects created with `craft create` already register it. In an existing
project, add it to `.mcp.json`:

```json
{
  "mcpServers": {
    "craft-ts-graph": { "command": "npx", "args": ["craft-ts-graph-mcp"] }
  }
}
```

| Tool               | Purpose                                                               |
| ------------------ | --------------------------------------------------------------------- |
| `graph.status`     | Source and build time of the graph, counts per kind, diagnostics      |
| `graph.rebuild`    | Re-analyse the program and overwrite the graph file                   |
| `graph.search`     | Find nodes by label or id                                             |
| `graph.node`       | One node: metrics, relations with their proofs, optionally its source |
| `graph.neighbors`  | The subgraph around a node, up to three relations away                |
| `graph.path`       | The shortest relation chains between two nodes                        |
| `graph.impact`     | Every node whose output may change when this node changes             |
| `graph.hotspots`   | God nodes and hotspots, optionally weighted by git churn              |
| `graph.report`     | The [graph report](/guide/testing/graph-insights#report) as JSON      |
| `graph.violations` | The rules `assertArchitecture` enforces, by name, with their messages |

Every answer carries `stale`: `true` when a source file changed after the graph
was built, `unknown` when no tsconfig is available to check. An agent calls
`graph.rebuild` before answering about recent code.

| Variable               | Default                                                              |
| ---------------------- | -------------------------------------------------------------------- |
| `CRAFT_GRAPH_ROOT`     | The current directory                                                |
| `CRAFT_GRAPH_TSCONFIG` | First of `tsconfig.graph.json`, `tsconfig.app.json`, `tsconfig.json` |
| `CRAFT_GRAPH_FILE`     | `craft-dependency-graph.json`                                        |
| `CRAFT_GRAPH_COVERAGE` | Unset; a `coverage-final.json` to attach coverage per node and route |
| `CRAFT_GRAPH_DOCS`     | Unset; comma-separated Markdown globs linked to the nodes they cite  |
| `CRAFT_GRAPH_READONLY` | Unset; `1` removes `graph.rebuild`, for CI or shared environments    |

All tools except `graph.rebuild` are read-only, and `graph.rebuild` only writes
the graph file.

### Projects created earlier

`craft agents sync` adds today's agent wiring to a project generated by an
older CraftTS:

```bash
npx craft agents sync --dry-run   # list what would change
npx craft agents sync
npm install && npm run graph
```

It adds the skills and hooks of the agents the project already uses (detected
from `.agents/`, `.claude/`, `.cursor/` and `.gemini/`, or named with
`--agents`), registers the graph server in `.mcp.json` without touching the
servers already there, adds the `graph` and `graph:mcp` scripts and the
dependency, and ignores the graph output. It never writes application code, and
a second run reports that nothing changed.

Do not use `craft create --force` for this: it rewrites every generated file,
`src/` included.

## Which server should an agent use?

| Situation                              | Server                                                     |
| -------------------------------------- | ---------------------------------------------------------- |
| “How should I write this Craft code?”  | Documentation MCP                                          |
| “What is visible on the running page?” | Function registry MCP → `page`                             |
| “What value does this query have?”     | Function registry MCP → `app.state` or `registry.resource` |
| “What happened during this flow?”      | Logs MCP → `logs.stats`, then `logs.search`                |
| “What does this service depend on?”    | Graph MCP → `graph.search`, then `graph.node`              |
| “What can this change break?”          | Graph MCP → `graph.impact`                                 |
| “What context should I send to an AI?” | `provideSendContextToAi`, then copy or send the payload    |
