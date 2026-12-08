/**
 * `@craft-ts/core/devtools` — what connects a running application to the Craft
 * dev tools: `provideCraftDevTools`, the MCP bridge methods and the page actor
 * agents drive named controls with. Provide it in development builds only.
 */
export * from './lib/dev-tools';
export type { CraftMcpBridgeMethod } from './lib/dev-tools-bridge-methods';
export * from './lib/dev-tools-page-actor';
