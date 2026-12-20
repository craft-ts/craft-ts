import {
  alignItems,
  asyncSlot,
  animate,
  bg,
  borderColor,
  borderStyle,
  borderWidth,
  color,
  craftStyles,
  display,
  easing,
  flexWrap,
  font,
  fontSize,
  fontWeight,
  gap,
  insetBlockEnd,
  insetInline,
  gridTemplateColumns,
  justifyContent,
  keyframes,
  lineWidth,
  marginInline,
  maxInlineSize,
  minBlockSize,
  num,
  opacity,
  p,
  position,
  radii,
  radius,
  space,
  text,
  tracks,
  unit,
} from '@craft-ts/style';
import { theme } from '@craft-ts/ui/style';

const breathe = keyframes('loadingLabBreathe', {
  from: [opacity(num(0.65))],
  to: [opacity(num(1))],
});

export const lab = craftStyles('loadingLab', {
  page: [
    display.grid,
    gap(space(4)),
    maxInlineSize(unit.rem(64)),
    marginInline.auto,
  ],
  toolbar: [
    display.flex,
    flexWrap.wrap,
    alignItems.center,
    justifyContent.spaceBetween,
    gap(space(3)),
  ],
  metrics: [
    display.grid,
    gridTemplateColumns(tracks.autoFit(unit.rem(14))),
    gap(space(3)),
  ],
  card: [
    display.grid,
    gap(space(2)),
    p(space(4)),
    bg(theme.raised),
    radius(radii.xl),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(theme.line),
  ],
  value: [
    fontSize(unit.rem(1.55)),
    fontWeight(num(700)),
    color(theme.ink),
    minBlockSize(unit.rem(2.4)),
  ],
  muted: [font(text.sm), color(theme.inkMuted)],
  status: [
    font(text.sm),
    color(theme.tipInk),
    fontWeight(num(600)),
    ...animate(breathe, {
      duration: unit.ms(550),
      easing: easing.easeInOut,
      iterations: 'infinite',
      direction: 'alternate',
    }),
  ],
  // The line owns the room of one line of text. The indicator's track lies
  // over its bottom edge instead of stacking under the text: showing or
  // hiding it changes nothing around it.
  statusLine: [
    position.relative,
    display.flex,
    alignItems.center,
    // The room of one line, paid by the line: the feedback is clamped to it.
    asyncSlot.reserved({ block: unit.rem(1.5) }),
  ],
  // The estimate's note lies over the value's own room: nothing is added.
  estimate: [asyncSlot.overlay],
  activityTrack: [
    position.absolute,
    insetInline(unit.px(0)),
    insetBlockEnd(unit.px(0)),
  ],
});
