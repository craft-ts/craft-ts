/**
 * The film of the front page: a framed plate nearly as wide as the feature cards,
 * because its words are small, and one line under it.
 *
 * The film is a rendered video in the classic Herbier colours, so its frame is
 * what ties it to the season the page is read in.
 */
import {
  aspectRatio,
  bg,
  blockSize,
  borderColor,
  borderRadius,
  borderStyle,
  borderWidth,
  color,
  craftStyles,
  display,
  font,
  fontFamily,
  inlineSize,
  lineWidth,
  marginBlock,
  marginBlockStart,
  marginInline,
  maxInlineSize,
  num,
  p,
  radii,
  space,
  text,
  textAlign,
  unit,
} from '@craft-ts/style';
import { sansFont, theme } from '@craft-ts/docs-ui/style';

export const homeFilmUi = craftStyles('homeFilm', {
  root: [
    display.block,
    maxInlineSize(unit.rem(66)),
    marginInline.auto,
    marginBlock(space(8)),
    p(space(0)),
  ],
  // The frame keeps the place of the film before its poster has loaded.
  film: [
    display.block,
    inlineSize(unit.pct(100)),
    blockSize.auto,
    aspectRatio(num(16 / 9)),
    borderRadius(radii.md),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(theme.line),
    bg(theme.raised),
  ],
  caption: [
    display.block,
    marginBlockStart(space(3)),
    fontFamily(sansFont),
    ...font(text.sm),
    color(theme.inkMuted),
    textAlign.center,
  ],
});
