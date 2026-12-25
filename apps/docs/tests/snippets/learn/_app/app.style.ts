import {
  alignItems,
  asyncSlot,
  bg,
  borderBlockEndColor,
  borderBlockEndStyle,
  borderBlockEndWidth,
  borderColor,
  borderStyle,
  borderWidth,
  color,
  craftGlobalStyles,
  craftStyles,
  darkOf,
  definePalette,
  display,
  fontFamily,
  fontSize,
  fontWeight,
  gap,
  lineHeight,
  lineWidth,
  marginInline,
  marginInlineStart,
  maxInlineSize,
  minBlockSize,
  minWidth,
  num,
  px,
  py,
  radii,
  radius,
  scheme,
  space,
  systemFontStack,
  unit,
  when,
  whiteSpace,
} from '@craft-ts/style';

export const page = definePalette('page', {
  surface: {
    page: { light: '#f7f8fb', dark: '#0b0d11' },
    bar: { light: '#ffffff', dark: '#151922' },
    badge: { light: '#fff8e6', dark: '#2b2216' },
  },
  text: {
    strong: { light: '#172033', dark: '#f2f4f8' },
    link: { light: '#2457d6', dark: '#7aa2ff' },
    badge: { light: '#7a4b00', dark: '#ffcc80' },
  },
  border: {
    subtle: { light: '#e3e7ef', dark: '#232936' },
    badge: { light: '#f0c36d', dark: '#6b5a2e' },
  },
});

// One call per app: the element defaults, in the craft.global layer.
craftGlobalStyles('page', {
  elements: {
    body: [
      minWidth(unit.px(320)),
      fontFamily(
        systemFontStack(['Inter', 'ui-sans-serif', 'system-ui'], 'sans-serif'),
      ),
      fontSize(unit.rem(1)),
      lineHeight(num(1.5)),
      bg(page.surface.page),
      color(page.text.strong),
      when(scheme.dark, [
        bg(darkOf(page.surface.page)),
        color(darkOf(page.text.strong)),
      ]),
    ],
    a: [
      color(page.text.link),
      when(scheme.dark, [color(darkOf(page.text.link))]),
    ],
    label: [
      fontSize(unit.rem(0.875)),
      lineHeight(num(1.35)),
      fontWeight(num(600)),
    ],
  },
});

/**
 * The frame App renders around every route.
 *
 * The page colours are set on the root class as well as on body: the contrast
 * proof (npm run style:check) reads classes, not element defaults, so text
 * inside the shell is only proved when its colour comes from a class.
 */
export const shell = craftStyles('appShell', {
  root: [
    minBlockSize(unit.vh(100)),
    bg(page.surface.page),
    color(page.text.strong),
    when(scheme.dark, [
      bg(darkOf(page.surface.page)),
      color(darkOf(page.text.strong)),
    ]),
  ],
  link: [
    color(page.text.link),
    when(scheme.dark, [color(darkOf(page.text.link))]),
  ],
  /**
   * A routed page's own frame. The proof analyses a lazy route on its own,
   * so a page that took its colours from the shell alone would be unproved.
   */
  content: [
    bg(page.surface.page),
    color(page.text.strong),
    when(scheme.dark, [
      bg(darkOf(page.surface.page)),
      color(darkOf(page.text.strong)),
    ]),
  ],
  /**
   * The room kept for a loading message. It is reserved up front, so
   * the message moves nothing when it appears or disappears.
   */
  status: [asyncSlot.reserved({ block: unit.rem(1.5) })],
  nav: [
    display.flex,
    alignItems.center,
    gap(space(4)),
    py(space(4)),
    px(unit.rem(1.25)),
    bg(page.surface.bar),
    borderBlockEndWidth(lineWidth.hairline),
    borderBlockEndStyle.solid,
    borderBlockEndColor(page.border.subtle),
    when(scheme.dark, [
      bg(darkOf(page.surface.bar)),
      borderBlockEndColor(darkOf(page.border.subtle)),
    ]),
  ],
  main: [
    maxInlineSize(unit.px(860)),
    marginInline.auto,
    py(unit.rem(3)),
    px(unit.rem(1.25)),
  ],
  badge: [
    display.inlineFlex,
    alignItems.center,
    marginInlineStart.auto,
    py(unit.rem(0.25)),
    px(unit.rem(0.55)),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(page.border.badge),
    radius(radii.full),
    color(page.text.badge),
    bg(page.surface.badge),
    fontSize(unit.rem(0.75)),
    fontWeight(num(600)),
    lineHeight(num(1.2)),
    whiteSpace.nowrap,
    when(scheme.dark, [
      borderColor(darkOf(page.border.badge)),
      color(darkOf(page.text.badge)),
      bg(darkOf(page.surface.badge)),
    ]),
  ],
});
