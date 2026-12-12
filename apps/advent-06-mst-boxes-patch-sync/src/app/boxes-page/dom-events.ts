/** Read a form control value without asserting the DOM event target type. */
export function eventValue(event: Event): string {
  const target = event.target;
  if (target && 'value' in target && typeof target.value === 'string') {
    return target.value;
  }
  return '';
}

/** What a click on the empty canvas asks for. */
export type CanvasClick =
  | { readonly kind: 'deselect' }
  | { readonly kind: 'create'; readonly x: number; readonly y: number };

/**
 * Upstream `onCanvasClick`: Ctrl + click creates a box at
 * `(clientX - 50, clientY - 20)`, any other click clears the selection.
 * Upstream's canvas fills the window; this one is measured from its corner.
 * ⌘ + click counts too: on macOS, Ctrl + click opens the context menu.
 */
export function canvasClick(event: Event): CanvasClick {
  if (!(event instanceof MouseEvent) || !(event.ctrlKey || event.metaKey)) {
    return { kind: 'deselect' };
  }
  const target = event.currentTarget;
  const origin =
    target instanceof Element ? target.getBoundingClientRect() : undefined;
  return {
    kind: 'create',
    x: Math.round(event.clientX - (origin?.left ?? 0) - 50),
    y: Math.round(event.clientY - (origin?.top ?? 0) - 20),
  };
}
