import { ɵcraftIsDrawing, ɵcraftPageNumber } from './craft-drawing';
import { ɵCRAFT_MAX_REDIRECTS } from './craft-redirect-limit';

/**
 * Bounds the navigations that drawings call one after the other: pages that
 * send to each other would do it forever. What counts is the pages left that
 * way, not the calls: all those of one page count for one. Components of one
 * page may contradict each other without any page being drawn again: the
 * returns to one address count too. The row ends once nothing is waited for any
 * more and the stack is over, so that a page stayed.
 *
 * Read in a microtask: a chain lets go of its wait between two addresses.
 */
export function ɵcreateDrawnNavigationBound(
  tracker: {
    subscribeWaiting(listener: (waiting: boolean) => void): () => void;
  },
  report: (error: Error) => void,
): (url: string, shown: () => string) => boolean {
  let inARow = 0;
  // The page of the last count.
  let counted: number | undefined;
  // How often the row came back to each address, and the last one counted.
  const returns = new Map<string, number>();
  let last: string | undefined;
  let reported = false;
  let waiting = false;
  let checking = false;
  const checkLater = () => {
    if (checking || !inARow) return;
    checking = true;
    queueMicrotask(() => {
      checking = false;
      if (waiting) return;
      inARow = 0;
      counted = undefined;
      returns.clear();
      last = undefined;
      reported = false;
    });
  };
  tracker.subscribeWaiting((value) => {
    waiting = value;
    if (!value) checkLater();
  });
  return (url, shown) => {
    // Going where the router already is leaves no page.
    if (!ɵcraftIsDrawing() || url === shown()) return true;
    if (counted !== ɵcraftPageNumber()) {
      counted = ɵcraftPageNumber();
      inARow++;
      checkLater();
    }
    // Asked again before the address changed, it is one return only.
    if (url !== last) {
      last = url;
      returns.set(url, (returns.get(url) ?? 0) + 1);
    }
    if ((returns.get(url) ?? 0) > ɵCRAFT_MAX_REDIRECTS) {
      inARow = Math.max(inARow, ɵCRAFT_MAX_REDIRECTS + 1);
    }
    if (inARow <= ɵCRAFT_MAX_REDIRECTS) return true;
    if (!reported) {
      reported = true;
      report(
        new Error(
          `[craft router] The navigation to "${url}" is ignored: what is called while being drawn led to ${ɵCRAFT_MAX_REDIRECTS} pages in a row, or ${ɵCRAFT_MAX_REDIRECTS} times back to one address, and nothing stayed. Until something does, what is called while drawing is ignored, without another report. Navigate from an event, a method or a route guard.`,
        ),
      );
    }
    return false;
  };
}
