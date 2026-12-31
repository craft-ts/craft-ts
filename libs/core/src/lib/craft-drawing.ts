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
