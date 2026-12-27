import { craftNodeDirective } from '@craft-ts/core';
import {
  ɵinjectCraftPlatform,
  ɵisCraftReplaySession,
} from '@craft-ts/core/internal';
import { ɵisServer } from './element-directive';

function canFocus(element: Element): element is Element & HTMLOrSVGElement {
  return 'focus' in element && typeof element.focus === 'function';
}

/**
 * Focuses its element once it is in the document.
 *
 * Nothing happens if the node is gone by then, on the server, or during a replay
 * session. When a server render is resumed, a focus the person has already put
 * somewhere else stays there, and the page does not scroll.
 *
 * ```ts
 * input({ type: 'search' }).pipe(focusOnMount);
 * ```
 */
export const focusOnMount = craftNodeDirective(
  'focusOnMount',
  [],
  (context) => {
    const platform = ɵinjectCraftPlatform();
    if (ɵisServer(platform)) return;
    const { element } = context;
    const resuming = platform?.hydrating === true;
    let cancelled = false;
    // The node is mounted before its parent inserts it.
    queueMicrotask(() => {
      if (cancelled || ɵisCraftReplaySession()) return;
      if (!element.isConnected || !canFocus(element)) return;
      const { activeElement, body } = element.ownerDocument;
      if (resuming && activeElement && activeElement !== body) return;
      element.focus({ preventScroll: resuming });
    });
    return () => {
      cancelled = true;
    };
  },
);
