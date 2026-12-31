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
