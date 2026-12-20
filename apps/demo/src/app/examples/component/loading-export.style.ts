import {
  asyncSlot,
  alignItems,
  bg,
  borderColor,
  borderStyle,
  borderWidth,
  color,
  craftStyles,
  cursor,
  display,
  fontVariantNumeric,
  flexWrap,
  font,
  fontWeight,
  gap,
  inlineSize,
  justifyContent,
  lineWidth,
  margin,
  minBlockSize,
  maxInlineSize,
  minInlineSize,
  num,
  p,
  radii,
  radius,
  space,
  text,
  unit,
} from '@craft-ts/style';
import { theme } from '@craft-ts/ui/style';

const row = [display.flex, flexWrap.wrap, alignItems.center, gap(space(3))];

export const exportUi = craftStyles('loadingExport', {
  card: [
    display.grid,
    gap(space(2)),
    p(space(5)),
    bg(theme.raised),
    color(theme.ink),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(theme.line),
    radius(radii.xl),
  ],
  header: [...row, justifyContent.spaceBetween],
  title: [...font(text.lg), fontWeight(num(650)), margin(space(0))],
  // Start and cancel swap in place: the same width, so the header keeps its shape.
  trigger: [minInlineSize(unit.rem(10))],
  row: [...row, ...font(text.sm), color(theme.tipInk)],
  // One line for the hint and for the progress: the card never moves between them.
  progressLine: [asyncSlot.reserved({ block: unit.rem(1.75) })],
  // The CSV summary appears when the export ends: its line is already there.
  result: [minBlockSize(unit.rem(1.5))],
  meter: [inlineSize(unit.rem(12)), maxInlineSize(unit.pct(100))],
  // The count gains digits as it runs: its room is that of three of them.
  count: [
    display.inlineBlock,
    fontVariantNumeric.tabularNums,
    inlineSize(unit.rem(1.75)),
  ],
  detail: [...font(text.sm), color(theme.inkMuted)],
  summary: [cursor.pointer, color(theme.link), ...font(text.sm)],
  csv: [
    inlineSize(unit.pct(100)),
    p(space(2)),
    bg(theme.surface),
    color(theme.ink),
  ],
});
