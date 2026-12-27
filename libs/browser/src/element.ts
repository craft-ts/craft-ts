/**
 * `@craft-ts/browser/element` — node directives for one element: inert on the
 * server, released with the node, silent during a replay session.
 */
export { elementSize, type CraftElementSize } from './lib/element/element-size';
export { dismissable, type CraftDismissal } from './lib/element/dismissable';
export {
  elementVisibility,
  type CraftElementVisibility,
  type CraftVisibilityOptions,
} from './lib/element/element-visibility';
export { focusOnMount } from './lib/element/focus-on-mount';
export { reachEnd } from './lib/element/reach-end';
