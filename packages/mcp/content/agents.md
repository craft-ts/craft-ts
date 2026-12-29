# CraftTS

This application uses `@craft-ts/core` without an Angular dependency. Treat
Craft APIs as the default. Use Craft primitives, services, components,
`CraftHttpClient`, `startCraft` (or explicit `bootstrapCraft` / `hydrateCraft`),
and `provideCraftRouter` in authored code.

Requests to an API that shares headers (token, locale, tenant) go through a named
client: `craftHttpClient({ name, baseUrl }, function* () { return { … } })`.

For SSR, use `renderCraft` to render one isolated request. On the browser,
`startCraft` automatically hydrates Craft SSR HTML or mounts a fresh client tree.

## Before writing Craft code

1. Read https://craft-ts.github.io/craft/llms.txt and follow the linked markdown pages.
2. If the CraftTS MCP server is configured, call `get_best_practices`, then `search_documentation` / `get_skill` instead of guessing APIs.
3. Skills live in `node_modules/@craft-ts/mcp/skills/` (architecture tests,
   routes, typed styles and contrast, spec translation, service migration,
   full-app migration). Read `craft-ts-style` before changing visual rules.

## Non-negotiable rules

- `yield*` every Craft reader (`state`, `query.value()`, service helpers). Use `craftUse` only at synchronous boundaries such as tests.
- One primitive family: `state` / `query` / `mutation` / `queryParams` / `asyncProcess`. Insertions are generators that yield what they expose (`yield* craftMethod('name', …)`), never `return { … }`; compose two or more with `function* (context) { yield* craftPipe(context, a, b); }`.
- `craftService` + generated `X()` helpers for explicit dependency composition.
- `craftRoutes` + `loadCraftComponent(...)` ; the start call checks providers, write no DI proof. Split with `loadChildren` on `TS2589` from a route collection.
- `TS2589`, `TS2321` or `TS7056` on a component tree (deep page, condition between components, slot, `forNode` row, exported component): seal the component at that boundary with `sealComponent(Component)`; it keeps the DI contract, exceptions and heading need. Never type a component as `CraftComponent<…>`.
- Enable `@craft-ts/dev-tools` Oxlint rules and run `oxlint --fix` after DI or route edits.
- In a typed-style project, name palettes, represent hover with
  `when(interaction.hover, ...)`, and run `npm run style:check` after changing
  colours, backgrounds, typography, template classes, themes or visual axes.
  The command proves WCAG AA text contrast from the style and template graphs;
  it needs no browser. Indeterminate and empty reports are failures. Use
  `--allow-indeterminate` only to inventory an old project, never as the CI
  policy, and do not present this check as a full accessibility audit.
- The `architecture/` suite is the graph contract. `craft create` scaffolds it
  at bootstrap and adds `npm run architecture`. Run it during a feature. Do not
  add an architecture rule for the feature; encode a smell only when it is a
  recurring product invariant not covered by a baseline helper.

## Docs

- Tutorial: https://craft-ts.github.io/craft/learn/
- Guide: https://craft-ts.github.io/craft/guide/
- API index: https://craft-ts.github.io/craft/reference/
- Coding agents: https://craft-ts.github.io/craft/resources/ai-agents
- Local dev: drive the tab open on the dev server with the function-registry MCP tool `page` (https://craft-ts.github.io/craft/guide/ai/dev-page). That tool is not part of `@craft-ts/mcp`.
