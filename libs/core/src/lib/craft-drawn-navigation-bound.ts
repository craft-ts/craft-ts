import { ɵcraftIsDrawing } from './craft-drawing';
import { ɵCRAFT_MAX_REDIRECTS } from './craft-redirect-limit';

/**
 * Bounds the navigations that drawings call one after the other: pages that
 * send to each other would do it forever. The row ends once nothing is waited
 * for any more and the stack is over, so that a page stayed.
 *
 * Read in a microtask: a chain lets go of its wait between two addresses.
 */
export function ɵcreateDrawnNavigationBound(
  tracker: {
    subscribeWaiting(listener: (waiting: boolean) => void): () => void;
  },
  report: (error: Error) => void,
): (url: string) => boolean {
  let inARow = 0;
  let waiting = false;
  let checking = false;
  const checkLater = () => {
    if (checking || !inARow) return;
    checking = true;
    queueMicrotask(() => {
      checking = false;
      if (!waiting) inARow = 0;
    });
  };
  tracker.subscribeWaiting((value) => {
    waiting = value;
    if (!value) checkLater();
  });
  return (url) => {
    if (!ɵcraftIsDrawing()) return true;
    inARow++;
    checkLater();
    if (inARow <= ɵCRAFT_MAX_REDIRECTS) return true;
    if (inARow === ɵCRAFT_MAX_REDIRECTS + 1) {
      report(
        new Error(
          `[craft router] The navigation to "${url}" is ignored: ${ɵCRAFT_MAX_REDIRECTS} navigations in a row were called while being drawn, and no page stayed. Navigate from an event, a method or a route guard.`,
        ),
      );
    }
    return false;
  };
}
