import { CANVAS_HEIGHT, CANVAS_WIDTH } from './canvas-art-domain';

/**
 * Where a pointer event landed on its element, in canvas units, without
 * asserting the DOM event target type.
 */
export function canvasPosition(
  event: PointerEvent,
): { readonly x: number; readonly y: number } | undefined {
  const target = event.currentTarget;
  if (!(target instanceof HTMLElement)) return undefined;
  const box = target.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return undefined;
  return {
    x: ((event.clientX - box.left) / box.width) * CANVAS_WIDTH,
    y: ((event.clientY - box.top) / box.height) * CANVAS_HEIGHT,
  };
}
