import { ɵcraftAppState } from './host/craft-app-state';

/**
 * Whether a component body is running: what it asks of the router is asked
 * while a page is being drawn, not by someone.
 */
let drawing = 0;

export function ɵcraftDraw<T>(draw: () => T): T {
  drawing++;
  try {
    return draw();
  } finally {
    drawing--;
  }
}

export function ɵcraftIsDrawing(): boolean {
  return drawing > 0;
}

/**
 * How many pages outlets have started to draw: all that is asked of the router
 * between two of them is asked by the same page.
 */
let pages = 0;

export function ɵcraftNextPage(): void {
  pages++;
}

export function ɵcraftPageNumber(): number {
  return pages;
}

/**
 * What the router of an application says about an address a drawing is about to
 * write by itself: `null` once it is past the bound, else what to call when the
 * address is written. Absent without a router.
 */
export const ɵCRAFT_DRAWN_WRITES = ɵcraftAppState(
  'CraftDrawnWrites',
  (): {
    hold?: (url: string, shown: string) => (() => void) | null;
    /** What was last asked for some keys, value and way, and is written in a microtask. */
    readonly coming: Map<string, string>;
  } => ({ coming: new Map() }),
);
