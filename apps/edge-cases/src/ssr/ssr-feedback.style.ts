import { asyncSlot, craftStyles } from '@craft-ts/style';

/**
 * The slot an SSR spec puts its loading feedback in: these specs are about what
 * the server renders, not about the layout the indicator takes.
 */
export const ssrFeedback = craftStyles('ssrFeedback', {
  slot: [asyncSlot.shift('SSR specs: the layout is not what they test')],
});
