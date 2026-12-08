import {
  content,
  craftComponent,
  div,
  footer,
  forNode,
  p,
  renderContent,
  section,
  type ContentSlot,
  type KeyedComponentNode,
} from '@craft-ts/component';
import { projectionDemo } from './component-demos.style';

export const toolbar = craftComponent(
  'toolbar',
  (input: { readonly actions: readonly KeyedComponentNode[] }) =>
    div(
      { class: projectionDemo.toolbar, role: 'toolbar' },
      forNode(input.actions, { track: (action) => action.key }, renderContent),
    ),
);

export const dialog = craftComponent(
  'dialog',
  (input: {
    readonly body?: ContentSlot;
    readonly actions: readonly KeyedComponentNode[];
  }) =>
    section({ class: projectionDemo.dialog, role: 'dialog' }, [
      renderContent(
        input.body ?? content(() => p('No dialog content provided.')),
      ),
      footer(
        { class: projectionDemo.toolbar },
        forNode(
          input.actions,
          { track: (action) => action.key },
          renderContent,
        ),
      ),
    ]),
);
