import {
  asyncSlot,
  animate,
  asyncPhase,
  bg,
  blockSize,
  clipOverflow,
  color,
  craftStyles,
  display,
  easing,
  flexWrap,
  font,
  fontWeight,
  gap,
  inlineSize,
  keyframes,
  margin,
  num,
  opacity,
  p,
  prop,
  radii,
  radius,
  space,
  text,
  transitions,
  translate,
  unit,
  when,
} from '@craft-ts/style';
import { theme } from '@craft-ts/ui/style';

const sweep = keyframes('quoteSweep', {
  from: [translate(unit.pct(-100))],
  to: [translate(unit.pct(400))],
});
const moving = [
  blockSize(unit.pct(100)),
  inlineSize(unit.pct(25)),
  radius(radii.full),
  ...animate(sweep, {
    duration: unit.ms(1000),
    easing: easing.easeInOut,
    iterations: 'infinite',
  }),
];
export const timing = craftStyles('quoteTiming', {
  title: [...font(text.lg), fontWeight(num(650)), margin(space(0))],
  detail: [...font(text.sm), color(theme.inkMuted), margin(space(0))],
  buttons: [display.flex, flexWrap.wrap, gap(space(2))],
  sample: [
    display.grid,
    gap(space(2)),
    p(space(3)),
    radius(radii.lg),
    bg(theme.surface),
  ],
  // Room for the price and the note that may sit above it: the box never grows.
  output: [
    display.grid,
    ...font(text.lg),
    asyncSlot.reserved({ block: unit.rem(3.6) }),
  ],
  price: [
    ...transitions([prop.opacity], { duration: unit.ms(160) }),
    when(asyncPhase.reloading, [opacity(num(0.55))]),
  ],
  skeleton: [
    clipOverflow.inline,
    blockSize(unit.rem(1.4)),
    inlineSize(unit.pct(70)),
    radius(radii.md),
    bg(theme.line),
  ],
  beam: [...moving, bg(theme.raised), opacity(num(0.65))],
  // The bar's feedback fills the track: laid over it, never in its flow.
  track: [
    clipOverflow.inline,
    blockSize(unit.px(4)),
    radius(radii.full),
    asyncSlot.overlay,
  ],
  bar: [...moving, bg(theme.action)],
});
