import { ɵinjectCraftLoadingText } from '@craft-ts/core/internal';
import { craftComponent } from './component';
import { craftPending } from './craft-defaults.style';
import { div } from './hyperscript';
import type { CraftComponent } from './types';

/**
 * The loader shown once a route's guard/resolve chain outruns both
 * `CraftStayMs` and `CraftBlankMs`. Override them globally with
 * `withPendingComponent`, or per route via the route's `pendingComponent`.
 *
 * The component package owns this default because it owns the renderer.
 *
 * The type is written out: an inferred one names the style and core packages by
 * their path in this repository, which the published declaration cannot reach.
 */
export const DefaultCraftPendingComponent: CraftComponent = craftComponent(
  'craftPending',
  () => div({ class: craftPending.root }, ɵinjectCraftLoadingText()),
);
