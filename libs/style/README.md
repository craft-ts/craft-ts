# `@craft-ts/style`

Typed design tokens, typed CSS custom properties and stylesheets emitted at
build time. It works with the CraftTS renderer or without it: the package does
not depend on `@craft-ts/core`.

```bash
npm install @craft-ts/style
```

## A sheet

A `*.style.ts` file imports style vocabulary only, never application code: the
Vite plugin evaluates it in Node to read what it registered.

```ts
// badge.style.ts
import {
  alignItems,
  at,
  bg,
  color,
  craftStyles,
  cssVars,
  defineBreakpoints,
  defineStateAxis,
  display,
  font,
  gap,
  kind,
  palette,
  px,
  py,
  radii,
  radius,
  space,
  text,
  unit,
  when,
} from '@craft-ts/style';

export const bp = defineBreakpoints({
  md: at.minInlineSize(unit.rem(48)),
});
export const tone = defineStateAxis('tone', ['neutral', 'danger'] as const);

export const v = cssVars('badge', {
  ink: kind.color(palette.text.strong),
  bg: kind.color(palette.surface.raised),
});

export const badge = craftStyles('badge', {
  root: [
    display.inlineFlex,
    alignItems.center,
    gap(space(2)),
    px(space(3)),
    py(space(1)),
    radius(radii.full),
    font(text.sm),
    bg(v.bg),
    color(v.ink),

    when(bp.md, [px(space(4)), font(text.base)]),
    when(tone.danger, [bg(palette.accent.danger)]),
  ],
});
```

## Emit the CSS

Without the plugin the sheets typecheck and the page renders with no CSS.

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { craftStyle } from '@craft-ts/style/vite';

export default defineConfig({
  plugins: [craftStyle()],
});
```

Then import the stylesheet once, at the app entry:

```ts
import 'virtual:craft-style.css';
```

## What the types hold

- **Values are not strings.** Properties take typed values such as `space(3)` or
  `palette.text.strong`, and a value of the wrong kind does not compile.
- **Leaving the scale leaves a trace.** `unsafeLength('13px', 'reason')`
  compiles and is counted as debt in the style graph.
- **Variants are enumerable.** The axes a class crosses give the exact list of
  its visual states.
- **Context requirements travel up the tree.** A class can
  `requires(scrollPort.block)`; a layout class answers with
  `provides(scrollPort.block)`; `assertContextSatisfied` from
  `@craft-ts/component` makes the missing answer a compile error.

## Entry points

| Import                 | Content                                   |
| ---------------------- | ----------------------------------------- |
| `@craft-ts/style`      | Tokens, kinds, variables, axes and sheets |
| `@craft-ts/style/vite` | The `craftStyle` build plugin             |

The visual scenario matrix, its drivers and visual attestation live in the
separate [`@craft-ts/style-testing`](https://craft-ts.github.io/craft/guide/style/testing)
package.

## Documentation

[Typed styles](https://craft-ts.github.io/craft/guide/style/)
