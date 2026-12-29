import {
  craftComponent,
  div,
  h1,
  p,
  renderContent,
  section,
  type ContentSlot,
  type Input,
} from '@craft-ts/component';
import { page as pageStyle } from '../ssr-lab.style';

export const PageLayout = craftComponent(
  'SsrPageLayout',
  (inputs: {
    readonly eyebrow: Input<string>;
    readonly heading: Input<string>;
    readonly intro: Input<string>;
    readonly body: ContentSlot;
  }) =>
    section({ class: pageStyle.root }, [
      div({ class: pageStyle.hero }, [
        p({ class: pageStyle.eyebrow }, inputs.eyebrow),
        h1({ class: pageStyle.title }, inputs.heading),
        p({ class: pageStyle.intro }, inputs.intro),
      ]),
      renderContent(inputs.body),
    ]),
);
