import { ɵinjectCraftLoadingText } from '@craft-ts/core/internal';
import { craftComponent } from './component';
import { craftPending } from './craft-defaults.style';
import { div } from './hyperscript';

/**
 * The loader shown once a route's guard/resolve chain outruns both
 * `CraftStayMs` and `CraftBlankMs`. Override them globally with
 * `withPendingComponent`, or per route via the route's `pendingComponent`.
 *
 * The component package owns this default because it owns the renderer.
 */
export const DefaultCraftPendingComponent = craftComponent('craftPending', () =>
  div({ class: craftPending.root }, ɵinjectCraftLoadingText()),
);
