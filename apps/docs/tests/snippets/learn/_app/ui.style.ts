import {
  bg,
  borderColor,
  borderStyle,
  borderWidth,
  color,
  craftStyles,
  cssVars,
  darkOf,
  defineStateAxis,
  definePalette,
  display,
  interaction,
  kind,
  lineWidth,
  p,
  radii,
  radius,
  scheme,
  set,
  space,
  when,
} from '@craft-ts/style';

// ─── palette ────────────────────────────────────────────────────────────────
// Every token carries both of its values; the group it sits in gives it a role.
//
// The palette is **named**. The name travels with every colour, so a contrast
// failure reads `ui.text.strong on ui.accent.danger` instead of
// `#172033 on #b42318` — the first names the decision to change, the second
// names two strings that appear in several places. `npm run style:check`
// prints those names.

export const ui = definePalette('ui', {
  surface: {
    page: { light: '#f7f8fb', dark: '#0b0d11' },
    raised: { light: '#ffffff', dark: '#151922' },
  },
  text: {
    strong: { light: '#172033', dark: '#f2f4f8' },
    muted: { light: '#5c677d', dark: '#98a2b3' },
  },
  border: {
    subtle: { light: '#e3e7ef', dark: '#232936' },
  },
  accent: {
    info: { light: '#2457d6', dark: '#7aa2ff' },
    danger: { light: '#b42318', dark: '#ff6b6b' },

    // The hovered fills, as tokens rather than as a `darken()` at the use
    // site. A function hides the resulting colour from the palette, and the
    // palette is where the contrast question is settled.
    infoHover: { light: '#1a419f', dark: '#a8c4ff' },
    dangerHover: { light: '#8f1c13', dark: '#ffa0a0' },
  },
});

// ─── axes ───────────────────────────────────────────────────────────────────
// A component may only vary along an axis declared here. The point carries the
// driver that reaches it, so a state the matrix enumerates is a state a test
// can produce.

/** Drives `data-tone` on the element that carries it. */
export const tone = defineStateAxis('tone', ['neutral', 'danger']);

// ─── theme ──────────────────────────────────────────────────────────────────

/**
 * `inherits: true` belongs to theme variables and to nothing else: they are
 * set once on a wrapper and read by everything below. The default, `false`,
 * is right for a variable an element both sets and reads on itself.
 */
const themed = { inherits: true };

export const theme = cssVars('app', {
  ink: kind.color(ui.text.strong, themed),
  inkMuted: kind.color(ui.text.muted, themed),
  raised: kind.color(ui.surface.raised, themed),
  border: kind.color(ui.border.subtle, themed),
  accent: kind.color(ui.accent.info, themed),
});

/** Dark mode is one rule, here — not one rule per component. */
export const appTheme = craftStyles('appTheme', {
  root: [
    set(theme.ink, ui.text.strong),
    set(theme.inkMuted, ui.text.muted),
    set(theme.raised, ui.surface.raised),
    set(theme.border, ui.border.subtle),
    set(theme.accent, ui.accent.info),
    when(scheme.dark, [
      set(theme.ink, darkOf(ui.text.strong)),
      set(theme.inkMuted, darkOf(ui.text.muted)),
      set(theme.raised, darkOf(ui.surface.raised)),
      set(theme.border, darkOf(ui.border.subtle)),
      set(theme.accent, darkOf(ui.accent.info)),
    ]),
  ],
});

// ─── classes ────────────────────────────────────────────────────────────────
// A component reads theme variables, never palette tokens: that indirection is
// what keeps dark mode above, in one place.

export const surface = craftStyles('appSurface', {
  card: [
    display.block,
    p(space(5)),
    bg(theme.raised),
    color(theme.ink),
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(theme.border),
    radius(radii.md),
  ],
  note: [color(theme.inkMuted)],
  /**
   * One class, two states. The template sets `data-tone`; nothing here
   * produces a name a template has to assemble.
   */
  message: [
    color(theme.accent),
    when(tone.danger, [set(theme.accent, ui.accent.danger)]),
  ],
});

/**
 * A hovered link, written as an **axis** and not as a hand-written selector.
 *
 * The difference is not cosmetic. `interaction.hover` puts the point in the
 * class's variant contract, so the visual matrix captures the hovered state
 * and `npm run style:check` measures the colours it writes. A pseudo-class
 * typed into a string emits the same CSS and is invisible to both — which is
 * how a link ends up readable at rest and unreadable under the pointer, in
 * the one state nobody screenshots. `prefer-hover-axis` enforces it.
 */
export const link = craftStyles(
  'appLink',
  {
    root: [
      color(theme.accent),
      when(interaction.hover, [set(theme.accent, ui.accent.infoHover)]),
      when(tone.danger, [
        set(theme.accent, ui.accent.danger),
        when(interaction.hover, [set(theme.accent, ui.accent.dangerHover)]),
      ]),
    ],
  },
  // Every axis a sheet uses multiplies the matrix of every page that renders
  // it, so the cost is declared rather than inherited.
  { axes: [tone, interaction] },
);
