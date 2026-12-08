/**
 * The badge's sheet. A `*.style.ts` imports vocabulary and nothing else: the
 * Vite plugin evaluates it in Node to emit the CSS, so there must be no
 * application code in it to run.
 */
import {
  alignItems,
  bg,
  color,
  craftStyles,
  defineStateAxis,
  display,
  font,
  fontWeight,
  gap,
  palette,
  px,
  py,
  radii,
  radius,
  space,
  text,
  when,
} from '@craft-ts/style';

/** Rendered as `data-tone='…'` on the badge, so a driver can reach it. */
export const tone = defineStateAxis('tone', ['neutral', 'danger'] as const);

export const badge = craftStyles('badge', {
  root: [
    display.inlineFlex,
    alignItems.center,
    gap(space(2)),
    px(space(3)),
    py(space(1)),
    radius(radii.full),
    font(text.sm),
    fontWeight.bold,
    bg(palette.surface.raised),
    color(palette.text.strong),
    when(tone.danger, [bg(palette.accent.danger)]),
  ],
  dot: [display.block, radius(radii.full), bg(palette.text.strong)],
});
