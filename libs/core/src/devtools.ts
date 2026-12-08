/**
 * `@craft-ts/core/devtools` — what connects a running application to the Craft
 * dev tools: `provideCraftDevTools`, the MCP bridge methods, the page actor
 * agents drive named controls with and the page hook the browser DevTools
 * extension reads. Provide it in development builds only.
 */
export * from './lib/dev-tools';
export {
  CRAFT_DEVTOOLS_HOOK_KEY,
  craftDevToolsHook,
  provideCraftDevToolsHook,
} from './lib/dev-tools-hook';
export type {
  CraftDevToolsHook,
  CraftDevToolsInspection,
  CraftDevToolsPrimitive,
  CraftDevToolsPrimitiveKind,
} from './lib/dev-tools-hook';
export type { CraftMcpBridgeMethod } from './lib/dev-tools-bridge-methods';
export * from './lib/dev-tools-page-actor';
