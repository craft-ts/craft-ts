/**
 * `@craft-ts/browser` — browser sources as Craft primitives: a mandatory server
 * value, no hydration mismatch, listeners released with their scope, values
 * recorded and replayed.
 */
export {
  provideCraftBrowser,
  type CraftBrowserEnvironment,
  type CraftBrowserOptions,
  type CraftMediaQueryList,
} from './lib/browser-config';
export { mediaQuery } from './lib/media-query';
export {
  preferredColorScheme,
  type CraftColorScheme,
} from './lib/preferred-color-scheme';
export { preferredReducedMotion } from './lib/preferred-reduced-motion';
export { windowSize, type CraftWindowSize } from './lib/window-size';
export { copyText } from './lib/copy-text';
