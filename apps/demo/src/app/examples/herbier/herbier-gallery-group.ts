import {
  craftComponent,
  div,
  heading,
  renderContent,
  section,
  type ContentSlot,
  type Input,
} from '@craft-ts/component';
import { example } from '../shared/example.style';
import { gallery } from './herbier-gallery.style';

/** One family of the gallery, its samples side by side. */
export const GalleryGroup = craftComponent(
  'GalleryGroup',
  (inputs: { readonly heading: Input<string>; readonly body: ContentSlot }) =>
    section({ class: gallery.group }, [
      heading({ class: example.subtitle }, inputs.heading),
      div({ class: gallery.row }, renderContent(inputs.body)),
    ]),
);

/** The same, one sample under the other: for the wide ones. */
export const GalleryStackedGroup = craftComponent(
  'GalleryStackedGroup',
  (inputs: { readonly heading: Input<string>; readonly body: ContentSlot }) =>
    section({ class: gallery.group }, [
      heading({ class: example.subtitle }, inputs.heading),
      div({ class: example.stack }, renderContent(inputs.body)),
    ]),
);
