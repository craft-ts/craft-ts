/**
 * `@craft-ts/browser/testing` — a fake browser for specs. It is injected with
 * `provideCraftBrowser({ environment })`: no global is replaced.
 */
export { createFakeBrowser, type CraftFakeBrowser } from './lib/fake-browser';
export {
  createFakeElementBrowser,
  type CraftFakeElementBrowser,
  type CraftFakeIntersectionOptions,
} from './lib/element/fake-element-browser';
