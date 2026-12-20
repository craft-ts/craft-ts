import {
  asyncSlot,
  alignItems,
  animate,
  bg,
  blockSize,
  borderColor,
  borderStyle,
  borderWidth,
  color,
  craftStyles,
  display,
  easing,
  flexWrap,
  font,
  fontWeight,
  gap,
  inlineSize,
  justifyContent,
  keyframes,
  lineWidth,
  margin,
  minBlockSize,
  num,
  opacity,
  p,
  radii,
  radius,
  space,
  text,
  unit,
} from '@craft-ts/style';

import { theme } from '@craft-ts/ui/style';

const pulse = keyframes('reportPulse', {
  from: [opacity(num(0.25))],
  to: [opacity(num(1))],
});

export const reportUi = craftStyles('dailyReport', {
  card: [
    display.flex,
    flexWrap.wrap,
    alignItems.center,
    justifyContent.spaceBetween,
    gap(space(4)),
    p(space(5)),
    bg(theme.raised),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(theme.line),
    radius(radii.xl),
  ],
  copy: [display.grid, gap(space(1))],
  // The feedback line and the summary each keep their own line, reserved
  // whether or not they hold something: neither pushes the other.
  row: [display.grid, gap(space(1))],
  line: [
    display.flex,
    alignItems.center,
    asyncSlot.reserved({ block: unit.em(1.5) }),
  ],
  summary: [
    margin(space(0)),
    ...font(text.sm),
    color(theme.inkMuted),
    minBlockSize(unit.em(1.5)),
  ],
  title: [
    margin(space(0)),
    ...font(text.lg),
    fontWeight(num(650)),
    color(theme.ink),
  ],
  detail: [margin(space(0)), ...font(text.sm), color(theme.inkMuted)],
  activity: [
    display.inlineFlex,
    alignItems.center,
    gap(space(2)),
    ...font(text.sm),
    color(theme.tipInk),
  ],
  dot: [
    inlineSize(space(2)),
    blockSize(space(2)),
    radius(radii.full),
    bg(theme.tipInk),
    ...animate(pulse, {
      duration: unit.ms(480),
      easing: easing.easeInOut,
      iterations: 'infinite',
      direction: 'alternate',
    }),
  ],
});
