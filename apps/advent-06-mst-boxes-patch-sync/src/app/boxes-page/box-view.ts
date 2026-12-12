import { button, craftComponent, type Input } from '@craft-ts/component';
import { drag, type CraftPointerGesture } from '@craft-ts/core';
import { assign, unit } from '@craft-ts/style';
import type { BoxView as BoxRow } from './canvas';
import { boxes, boxVars } from './boxes.style';
import { BoxesStore } from './boxes-store';

/**
 * Upstream `components/box-view.js`: a `DraggableCore` around the box. Every
 * drag step moves the box, so every step is a patch the other tabs receive
 * while the pointer is still down.
 */
export const BoxView = craftComponent(
  'BoxView',
  (props: { readonly box: Input<BoxRow> }) =>
    button(
      'box',
      {
        type: 'button',
        class: boxes.box,
        'data-boxLook': function* () {
          return (yield* props.box()).selected ? 'selected' : undefined;
        },
        'data-testid': 'box',
        style: function* () {
          const { x, y, width } = yield* props.box();
          return {
            ...assign(boxVars.x, unit.px(x)),
            ...assign(boxVars.y, unit.px(y)),
            ...assign(boxVars.width, unit.px(width)),
          };
        },
        *click() {
          yield* BoxesStore.select((yield* props.box()).id);
        },
      },
      function* () {
        return (yield* props.box()).name;
      },
    ).pipe(
      drag({
        *onDragStart() {
          yield* BoxesStore.grab.take((yield* props.box()).id);
        },
        *onDragPreview(gesture: CraftPointerGesture) {
          yield* BoxesStore.dragTo(gesture);
        },
        *onDrop(gesture: CraftPointerGesture) {
          yield* BoxesStore.dragTo(gesture);
        },
      }),
    ),
);
