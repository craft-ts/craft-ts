import {
  button,
  craftComponent,
  div,
  forNode,
  path,
  svg,
} from '@craft-ts/component';
import { assign, unit } from '@craft-ts/style';
import { BoxView } from './box-view';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from './canvas';
import { boxes, canvasVars } from './boxes.style';
import { BoxesStore } from './boxes-store';
import { canvasClick } from './dom-events';

/**
 * Upstream `components/canvas.js`: the arrows in an `<svg>`, the boxes on top.
 * The empty canvas is its own button behind them, so a click on a box never
 * reaches it and needs no `stopPropagation`.
 */
export const BoxesCanvas = craftComponent('BoxesCanvas', () =>
  div(
    {
      class: boxes.canvas,
      'data-testid': 'canvas',
      style: {
        ...assign(canvasVars.width, unit.px(CANVAS_WIDTH)),
        ...assign(canvasVars.height, unit.px(CANVAS_HEIGHT)),
      },
    },
    [
      button(
        'canvasSurface',
        {
          type: 'button',
          class: boxes.surface,
          'aria-label':
            'Toile : clic pour désélectionner, Ctrl + clic pour ajouter une boîte',
          *click(event: Event) {
            yield* BoxesStore.clickCanvas(canvasClick(event));
          },
        },
        svg(
          {
            class: boxes.arrows,
            width: CANVAS_WIDTH,
            height: CANVAS_HEIGHT,
            'aria-hidden': 'true',
          },
          forNode(
            BoxesStore.canvas.arrows,
            { track: (arrow) => arrow.id },
            (arrow) =>
              path({
                class: boxes.arrow,
                'data-testid': 'arrow',
                *d() {
                  return (yield* arrow()).d;
                },
              }),
          ),
        ),
      ),
      forNode(BoxesStore.canvas.boxes, { track: (box) => box.id }, (box) =>
        BoxView({ box }),
      ),
    ],
  ),
);
