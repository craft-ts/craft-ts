/**
 * The Canvas Art board. Each ball is positioned with four per-ball variables
 * written at runtime with `assign(...)`: where it is, how big, and its colour.
 */
import {
  aspectRatio,
  bg,
  borderColor,
  borderStyle,
  borderWidth,
  craftStyles,
  cssVars,
  cursor,
  definePalette,
  display,
  inlineSize,
  insetBlockStart,
  insetInlineStart,
  kind,
  lineWidth,
  marginInline,
  math,
  num,
  p,
  position,
  radii,
  radius,
  space,
  unit,
  type ColorValue,
} from '@craft-ts/style';
import { theme } from '@craft-ts/ui/style';

const palette = definePalette('canvasArt', {
  surface: {
    rose: { light: '#ff2d55', dark: '#ff2d55' },
    amber: { light: '#ffcc00', dark: '#ffcc00' },
    green: { light: '#34c759', dark: '#34c759' },
    sky: { light: '#5ac8fa', dark: '#5ac8fa' },
    violet: { light: '#af52de', dark: '#af52de' },
    orange: { light: '#ff9500', dark: '#ff9500' },
  },
});

const COLORS: readonly ColorValue[] = [
  palette.surface.rose,
  palette.surface.amber,
  palette.surface.green,
  palette.surface.sky,
  palette.surface.violet,
  palette.surface.orange,
];

/** The colour of a ball, by index; an unknown index falls back to the first. */
export const ballColor = (index: number): ColorValue =>
  COLORS[index] ?? palette.surface.rose;

export const ballVars = cssVars('canvasBall', {
  left: kind.percentage(unit.pct(0)),
  top: kind.percentage(unit.pct(0)),
  size: kind.percentage(unit.pct(4)),
  color: kind.color(palette.surface.rose),
});

export const canvasArt = craftStyles('canvasArt', {
  board: [
    position.relative,
    display.block,
    inlineSize(math.min(unit.pct(100), unit.rem(37.5))),
    aspectRatio(num(3 / 2)),
    marginInline.auto,
    p(space(0)),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(theme.lineStrong),
    radius(radii.xl),
    bg(theme.ink),
    cursor.crosshair,
  ],
  ball: [
    position.absolute,
    display.block,
    insetInlineStart(ballVars.left),
    insetBlockStart(ballVars.top),
    inlineSize(ballVars.size),
    aspectRatio(num(1)),
    radius(radii.full),
    bg(ballVars.color),
  ],
});
