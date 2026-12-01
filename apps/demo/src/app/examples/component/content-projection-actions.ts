import {
  button,
  craftComponent,
  renderContent,
  span,
  type ContentSlot,
  type Input,
  type Output,
} from '@craft-ts/component';
import { projectionDemo } from './component-demos.style';
import { buttonUi } from '@craft-ts/ui/style';

export const userBadge = craftComponent(
  'userBadge',
  {},
  (inputs: { readonly role: Input<string> }) =>
    span({ class: projectionDemo.badge }, inputs.role),
);

export const toolbarAction = craftComponent(
  'toolbarAction',
  {},
  (input: {
    readonly content: ContentSlot;
    readonly trigger: Output<() => void>;
  }) =>
    button(
      'action',
      {
        class: buttonUi.root,
        'data-variant': 'primary',
        type: 'button',
        click: input.trigger,
      },
      renderContent(input.content),
    ),
);
