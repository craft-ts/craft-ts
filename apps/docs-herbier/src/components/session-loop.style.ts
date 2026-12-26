/**
 * The drawing of the front page: three clicks in an application, the session
 * they leave, and the agent that replays it.
 *
 * Everything moves along one clock of ten seconds, and each part only says when
 * it appears on it. Without its animation a part stays visible: the drawing at
 * rest, or under reduced motion, is the finished story.
 */
import {
  alignItems,
  animate,
  animationPlayState,
  bg,
  blockSize,
  borderColor,
  borderRadius,
  borderStyle,
  borderWidth,
  color,
  craftStyles,
  cursor,
  defineStateAxis,
  display,
  easing,
  fill,
  font,
  fontFamily,
  fontSize,
  fontWeight,
  inlineSize,
  insetBlockStart,
  insetInlineEnd,
  keyframes,
  lineWidth,
  num,
  opacity,
  position,
  px,
  radii,
  space,
  stroke,
  strokeLinecap,
  strokeLinejoin,
  strokeWidth,
  text,
  translate,
  unit,
  when,
} from '@craft-ts/style';
import { ease, sansFont, theme, weight } from '@craft-ts/docs-ui/style';

/** Written on each moving part: `animation-play-state` is not inherited. */
export const paused = defineStateAxis('paused', ['true'] as const);

const hidden = [opacity(num(0))];
const shown = [opacity(num(1))];

const play = (
  frames: ReturnType<typeof keyframes>,
  curve: typeof ease = easing.linear,
) => [
  ...animate(frames, {
    duration: unit.ms(10_000),
    easing: curve,
    iterations: 'infinite',
  }),
  when(paused.true, [animationPlayState.paused]),
];

/** Hidden until `from`, shown until the story ends, then hidden for the next one. */
const appears = (name: string, from: number) =>
  play(
    keyframes(name, {
      '0%': hidden,
      [`${from}%`]: hidden,
      [`${from + 2}%`]: shown,
      '94%': shown,
      '98%': hidden,
      '100%': hidden,
    }),
  );

/** A short light, when a button is pressed. */
const flashes = (name: string, moment: number) => [
  opacity(num(0)),
  ...play(
    keyframes(name, {
      '0%': hidden,
      [`${moment - 1}%`]: hidden,
      [`${moment}%`]: shown,
      [`${moment + 3}%`]: shown,
      [`${moment + 6}%`]: hidden,
      '100%': hidden,
    }),
  ),
];

/** The three steps stand 108 units apart. */
const column = (index: 0 | 1 | 2) => [translate(unit.px(index * 108))];

const words = [
  fontFamily(sansFont),
  fontSize(unit.px(14)),
  fontWeight(weight.semibold),
];

export const sessionLoopUi = craftStyles('sessionLoop', {
  root: [display.block, position.relative],
  drawing: [display.block, inlineSize(unit.pct(100)), blockSize.auto],
  panel: [fill(theme.raised), stroke(theme.line), strokeWidth(num(1))],
  dot: [fill(theme.lineStrong)],
  button: [fill(theme.selected)],
  label: [...words, fill(theme.ink)],
  pressedLabel: [...words, fill(theme.onAction)],
  pressed: [fill(theme.action)],
  press1: flashes('loopPress1', 8),
  press2: flashes('loopPress2', 20),
  press3: flashes('loopPress3', 32),
  pointer: [
    fill(theme.ink),
    stroke(theme.raised),
    strokeWidth(num(1.5)),
    strokeLinejoin.round,
    ...column(2),
    ...play(
      keyframes('loopPointer', {
        '0%': column(0),
        '11%': column(0),
        '18%': column(1),
        '23%': column(1),
        '30%': column(2),
        '95%': column(2),
        '100%': column(0),
      }),
      ease,
    ),
  ],
  track: [stroke(theme.line), strokeWidth(num(2)), strokeLinecap.round],
  event: [fill(theme.lineStrong)],
  link: [stroke(theme.lineStrong), strokeWidth(num(2)), strokeLinecap.round],
  recorded1: appears('loopRecorded1', 10),
  recorded2: appears('loopRecorded2', 22),
  recorded3: appears('loopRecorded3', 34),
  replayer: [
    fill.none,
    stroke(theme.action),
    strokeWidth(num(3)),
    opacity(num(0)),
    ...play(
      keyframes('loopReplayer', {
        '0%': [...hidden, ...column(0)],
        '41%': [...hidden, ...column(0)],
        '44%': [...shown, ...column(0)],
        '47%': [...shown, ...column(0)],
        '53%': [...shown, ...column(1)],
        '57%': [...shown, ...column(1)],
        '63%': [...shown, ...column(2)],
        '70%': [...shown, ...column(2)],
        '73%': [...hidden, ...column(2)],
        '100%': [...hidden, ...column(2)],
      }),
      ease,
    ),
  ],
  replayLink: [stroke(theme.action), strokeWidth(num(2)), strokeLinecap.round],
  check: [fill(theme.action)],
  tick: [
    fill.none,
    stroke(theme.onAction),
    strokeWidth(num(2.5)),
    strokeLinecap.round,
    strokeLinejoin.round,
  ],
  replayed1: appears('loopReplayed1', 46),
  replayed2: appears('loopReplayed2', 55),
  replayed3: appears('loopReplayed3', 65),
  toggle: [
    position.absolute,
    insetBlockStart(unit.pct(3.5)),
    insetInlineEnd(unit.pct(3.5)),
    display.inlineFlex,
    alignItems.center,
    blockSize(unit.rem(1.625)),
    px(space(3)),
    borderRadius(radii.md),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(theme.lineStrong),
    bg(theme.raised),
    color(theme.inkMuted),
    fontFamily(sansFont),
    ...font(text.xs),
    cursor.pointer,
  ],
});
