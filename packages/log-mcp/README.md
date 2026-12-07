# Logs MCP server

Exposes the JSONL files written by [`@craft-ts/log-server`](../../apps/log-server/README.md)
to an AI model over MCP stdio. It only reads the files — it never talks to the
browser or to the ingestion server.

```sh
npm run logs:mcp
```

Register it with Claude Code:

```bash
claude mcp add craft-ts-logs -- node /absolute/path/to/craft-ts/packages/log-mcp/dist/main.js
```

Run `npm run build --workspace @craft-ts/log-mcp` once beforehand, and set
`LOG_SERVER_DIR` in the MCP entry if the log server does not write to
`<cwd>/.logs`.

## Tools

| Tool          | Description                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `logs.stats`  | Totals per level, per emitting host tag, known client ids, covered time range and backing files. Best first call.         |
| `logs.search` | Filters on `text`, `level`, `from`, `correlationId`, `clientId`, `since`, `until`, `limit`. Newest first, ANDed together. |
| `logs.tail`   | The `count` most recent entries, oldest first.                                                                            |
| `logs.clear`  | Delete every log file, including rotated ones, for a clean reproduction.                                                  |

Because the entries come from the craft `Console.*` boundary, the useful filters
are craft-shaped:

- `from` matches any tag in the host ancestry, e.g. `from: "UserCard"` matches
  an entry emitted with `from: ["App", "UserCard"]`.
- `correlationId` matches a substring of the serialized craft correlation
  metadata, so one id finds every log of a single correlated flow.
- `text` searches the message _and_ the serialized arguments.

Rotated files are read oldest first, then the active file, so ordering is stable
across a rotation. A truncated trailing line — the server writing while the
reader reads — is skipped instead of failing the read.

## Code mode tools

- `session.execute` runs one async JavaScript function in a read-only sandbox
  (QuickJS compiled to WebAssembly: no network, files or environment, with time,
  memory and output limits). It can call `session.story/target/prerequisites/
recordedCall/events` and `recipes.list/get`; only the returned value comes back.
  `scenarios.search({ route?, operationId?, q? })` and
  `scenarios.get({ operationId, scenarioId })` read the app scenario catalog: the
  host fetches `<app origin>/__craft/scenarios` (the session start URL origin, or
  the `origin` of `recipe.compose`) and refuses any origin that is not loopback
  (`localhost`, `127.0.0.1`, `::1`).
- `recipe.compose` runs a script with a typed `recipe` builder plus the same
  reads, then saves the resulting plain recipe on the log server. A `create`
  without a `cleanup` is refused; `dryRun` returns the steps without saving.
  `recipe.fromInvocations(steps, filter, { only?, nested? })` adds one `invoke`
  per recorded invocation whose address matches (it skips masked arguments, with
  a console warning, and invocations another one caused unless `nested`). `recipe.mockAll(calls,
{ success, catalogVersion?, scenarios?, exceptions?, defaults? })` adds one mock per call:
  its success, other catalog scenarios (a business error included), an `offline`
  failure and its exceptions. Story interactions carry `detail.act`, ready for
  `recipe.act`. Every scenario reference
  of the mocked profile is checked against the catalog: a dry run lists wrong
  ones in `issues`, a save refuses them; an unreachable catalog only warns.

Both tool descriptions carry the TypeScript declarations of what the script can
call, so no discovery call is needed. `structuredClone` is available in the
sandbox (a JSON copy).
