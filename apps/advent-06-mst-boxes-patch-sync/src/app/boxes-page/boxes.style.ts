/**
 * Upstream `style.css`: white-bordered boxes on a slate canvas, the selected
 * one in orange. Each box is placed by three per-box variables written at
 * runtime with `assign(...)`: where it is and how wide its caption makes it.
 */
import {
  alignItems,
  at,
  bg,
  blockSize,
  borderBlockEndColor,
  borderBlockEndStyle,
  borderBlockEndWidth,
  borderColor,
  borderStyle,
  borderWidth,
  color,
  craftGlobalStyles,
  craftStyles,
  cssVars,
  cursor,
  defineBreakpoints,
  defineStateAxis,
  definePalette,
  display,
  fill,
  flexWrap,
  fontFamily,
  fontSize,
  fontWeight,
  gap,
  gridTemplateColumns,
  inlineSize,
  inset,
  insetBlockStart,
  insetInlineStart,
  interaction,
  justifyContent,
  kind,
  letterSpacing,
  lineHeight,
  listStyleType,
  margin,
  marginBlockEnd,
  marginBlockStart,
  marginInline,
  maxInlineSize,
  minBlockSize,
  minInlineSize,
  monospaceStack,
  num,
  overflowWrap,
  padding,
  pointerEvents,
  position,
  px,
  py,
  radius,
  space,
  stroke,
  strokeWidth,
  systemFontStack,
  systemUiStack,
  textAlign,
  textDecorationLine,
  textTransform,
  touchAction,
  tracks,
  unit,
  userSelect,
  when,
  whiteSpace,
} from '@craft-ts/style';

const palette = definePalette('mstBoxes', {
  surface: {
    page: { light: '#e9edf1', dark: '#e9edf1' },
    paper: { light: '#fbfcfd', dark: '#fbfcfd' },
    slate: { light: '#2d3e4e', dark: '#2d3e4e' },
    selected: { light: '#f99b1d', dark: '#f99b1d' },
    tint: { light: '#dde5ec', dark: '#dde5ec' },
  },
  text: {
    ink: { light: '#18232d', dark: '#18232d' },
    muted: { light: '#46535f', dark: '#46535f' },
    accent: { light: '#a14f00', dark: '#a14f00' },
    onSlate: { light: '#ffffff', dark: '#ffffff' },
    onSelected: { light: '#18232d', dark: '#18232d' },
  },
  border: {
    rule: { light: '#c3ccd5', dark: '#c3ccd5' },
    box: { light: '#ffffff', dark: '#ffffff' },
  },
});

craftGlobalStyles('mstBoxes', {
  elements: {
    body: [
      margin(space(0)),
      fontFamily(systemUiStack),
      bg(palette.surface.page),
      color(palette.text.ink),
    ],
  },
});

/** Upstream `left: box.x; top: box.y; width: box.width`. */
/** The canvas size comes from the domain (`CANVAS_WIDTH`), written by the template. */
export const canvasVars = cssVars('mstCanvas', {
  width: kind.length(unit.px(0)),
  height: kind.length(unit.px(0)),
});

export const boxVars = cssVars('mstBox', {
  x: kind.length(unit.px(0)),
  y: kind.length(unit.px(0)),
  width: kind.length(unit.px(0)),
});

/** Upstream `box.isSelected ? "box box-selected" : "box"`. */
export const boxLook = defineStateAxis('boxLook', ['selected']);

const bp = defineBreakpoints({ wide: at.minInlineSize(unit.rem(80)) });
const serif = systemFontStack(['Georgia'], 'serif');
const bottomRule = [
  borderBlockEndColor(palette.border.rule),
  borderBlockEndStyle.solid,
  borderBlockEndWidth(unit.px(1)),
];
const border = [
  borderColor(palette.border.rule),
  borderStyle.solid,
  borderWidth(unit.px(1)),
];
const panel = [
  ...border,
  bg(palette.surface.paper),
  color(palette.text.ink),
  radius(unit.rem(0.75)),
  minInlineSize(space(0)),
];
const label = [
  fontFamily(monospaceStack),
  fontSize(unit.rem(0.73)),
  fontWeight(num(700)),
  letterSpacing(unit.em(0.1)),
  textTransform.uppercase,
  margin(space(0)),
];
const copy = [
  fontSize(unit.rem(0.9)),
  color(palette.text.muted),
  lineHeight(num(1.45)),
  margin(space(0)),
];
const control = [
  ...border,
  bg(palette.surface.paper),
  color(palette.text.ink),
  fontSize(unit.rem(0.85)),
  radius(unit.rem(0.375)),
  px(space(3)),
  py(space(1)),
  minBlockSize(space(8)),
  cursor.pointer,
  when(interaction.hover, [bg(palette.surface.tint)]),
];
const code = [fontFamily(monospaceStack), fontSize(unit.rem(0.78))];

export const boxes = craftStyles('mstBoxesLab', {
  root: [
    maxInlineSize(unit.rem(96)),
    marginInline.auto,
    px(space(4)),
    py(space(6)),
    when(bp.wide, [px(space(8))]),
  ],
  masthead: [
    ...bottomRule,
    display.flex,
    justifyContent.spaceBetween,
    gap(space(4)),
    py(space(3)),
  ],
  intro: [py(space(6))],
  title: [
    fontFamily(serif),
    fontWeight(num(500)),
    fontSize(unit.rem(3)),
    when(bp.wide, [fontSize(unit.rem(4.4))]),
    lineHeight(num(1)),
    marginBlockStart(space(1)),
    marginBlockEnd(space(3)),
    letterSpacing(unit.em(-0.04)),
  ],
  lede: [
    maxInlineSize(unit.ch(72)),
    lineHeight(num(1.55)),
    color(palette.text.muted),
    margin(space(0)),
  ],
  eyebrow: label,
  accentLabel: [...label, color(palette.text.accent)],
  workbench: [
    display.grid,
    gap(space(4)),
    alignItems.start,
    when(bp.wide, [
      gridTemplateColumns(
        tracks.list('max-content', tracks.minmax(unit.rem(18), tracks.fr(1))),
      ),
    ]),
  ],
  stage: [display.grid, gap(space(2)), minInlineSize(space(0))],
  toolbar: [display.flex, flexWrap.wrap, alignItems.center, gap(space(2))],
  control,
  // Upstream `.canvas`: the boxes are positioned inside it.
  canvas: [
    position.relative,
    inlineSize(canvasVars.width),
    blockSize(canvasVars.height),
    ...border,
    radius(unit.rem(0.5)),
    bg(palette.surface.slate),
    touchAction.none,
    userSelect.none,
  ],
  // The empty canvas: a click deselects, Ctrl + click adds a box.
  surface: [
    position.absolute,
    inset(unit.px(0)),
    display.block,
    padding(space(0)),
    borderWidth(unit.px(0)),
    radius(unit.rem(0.5)),
    bg(palette.surface.slate),
    cursor.crosshair,
  ],
  arrows: [
    position.absolute,
    insetInlineStart(unit.px(0)),
    insetBlockStart(unit.px(0)),
    pointerEvents.none,
  ],
  // Upstream `.canvas path`.
  arrow: [stroke(palette.border.box), strokeWidth(unit.px(2)), fill.none],
  // Upstream `.box` / `.box-selected`.
  box: [
    position.absolute,
    insetInlineStart(boxVars.x),
    insetBlockStart(boxVars.y),
    inlineSize(boxVars.width),
    py(unit.px(20)),
    px(space(0)),
    borderColor(palette.border.box),
    borderStyle.solid,
    borderWidth(unit.px(2)),
    radius(unit.px(8)),
    bg(palette.surface.slate),
    color(palette.text.onSlate),
    cursor.pointer,
    whiteSpace.nowrap,
    fontFamily(systemFontStack(['Arial'], 'sans-serif')),
    fontSize(unit.rem(1)),
    fontWeight(num(800)),
    textAlign.center,
    userSelect.none,
    touchAction.none,
    when(boxLook.selected, [
      bg(palette.surface.selected),
      color(palette.text.onSelected),
    ]),
  ],
  hint: [...copy, fontSize(unit.rem(0.8))],
  inspector: [...panel, display.grid, gap(space(4)), padding(space(5))],
  section: [display.grid, gap(space(2)), ...bottomRule, py(space(1))],
  panelTitle: [fontFamily(serif), fontSize(unit.rem(1.2)), margin(space(0))],
  field: [display.grid, gap(space(1))],
  input: [...control, cursor.text, fontSize(unit.rem(1))],
  copy,
  code,
  journal: [
    listStyleType.none,
    margin(space(0)),
    padding(space(0)),
    display.grid,
    gap(space(2)),
  ],
  entry: [
    ...border,
    radius(unit.rem(0.375)),
    px(space(2)),
    py(space(1)),
    display.grid,
    gap(space(1)),
  ],
  entryLine: [...code, overflowWrap.anywhere, margin(space(0))],
  mapping: [display.grid, gap(space(2)), margin(space(0)), padding(space(0))],
  mappingRow: [...copy, listStyleType.none],
  source: [
    color(palette.text.accent),
    fontSize(unit.rem(0.8)),
    textDecorationLine.underline,
  ],
});
