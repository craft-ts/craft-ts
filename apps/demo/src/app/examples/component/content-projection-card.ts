import {
  content,
  craftComponent,
  heading,
  renderContent,
  section,
  type ContentRequirement,
  type ContentSlot,
  type RequiredContent,
} from '@craft-ts/component';
import { projectionDemo } from './component-demos.style';

// The selector's literal types are what the slot checks, so the object stays const.
// eslint-disable-next-line craft-ts/no-type-assertions-in-craft-code
export const cardBody = {
  selector: { tag: 'p', 'data-projection': 'content' },
} as const satisfies ContentRequirement;

export type CardInput = {
  readonly header?: ContentSlot;
  readonly body: RequiredContent<typeof cardBody>;
};

export const card = craftComponent(
  'card',
  (input: CardInput) =>
    section({ class: projectionDemo.card }, [
      renderContent(
        'header',
        input.header ??
          content(() =>
            heading({ class: projectionDemo.fallback }, 'Default title'),
          ),
      ),
      section(
        { class: projectionDemo.body },
        renderContent('body', input.body),
      ),
    ]),
);
