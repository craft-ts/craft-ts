# Herbier components (`@craft-ts/ui`)

`@craft-ts/ui` is Herbier, the design system this site and the demo are drawn
with, published as a package: a typed theme (palette, fonts, motion, four
seasons, light and dark) and the accessible components built on it. Every
component is a `craftComponent` and every sheet a `*.style.ts` written with
[`@craft-ts/style`](./index.md), so it is also a worked example of
[defining a design system](./define.md).

It is released with the other CraftTS packages, at the same version.

## Install

```bash
npm install @craft-ts/ui @craft-ts/core @craft-ts/component @craft-ts/style
```

`@craft-ts/core`, `@craft-ts/component` and `@craft-ts/style` are peer
dependencies: the application owns one copy of each, and `@craft-ts/ui` asks
for the same version.

The sheets ship as `*.style.js` files. The `@craft-ts/style` Vite plugin turns
them into CSS at build time, but it walks the application's own sources, not
`node_modules`: name the package in `include` (see
[Activating the style system](./setup.md)).

```ts
// vite.config.ts
import { craftStyle } from '@craft-ts/style/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [craftStyle({ include: ['@craft-ts/ui'] })],
});
```

## Entry points

| entry                | what it is                                                                      |
| -------------------- | ------------------------------------------------------------------------------- |
| `@craft-ts/ui`       | the components, their sheets (`buttonUi`, `badgeUi`, …) and the theme variables |
| `@craft-ts/ui/style` | the theme and the sheets alone, for a `*.style.ts`: no component, safe in Node  |

## Render a component

A Herbier component takes readers as inputs and content slots, like any Craft
component:

```ts
import { content, craftComponent, div, p } from '@craft-ts/component';
import { DocBadge, DocCallout } from '@craft-ts/ui';

const read =
  <T>(value: T) =>
  function* () {
    return value;
  };

export const ReleaseNote = craftComponent('ReleaseNote', {}, () =>
  div([
    DocBadge({ tone: read('tip'), label: read('NEW') }),
    DocCallout({
      tone: read('info'),
      caption: read('Herbier'),
      body: content(() => p('Ships with four seasons.')),
    }),
  ]),
);
```

| family     | components                                                        |
| ---------- | ----------------------------------------------------------------- |
| actions    | `DocButton`, `DocIconButton`, `DocLinkButton`, `DocCopyButton`    |
| content    | `DocBadge`, `DocCallout`, `DocCode`, `DocCodeGroup`, `DocIcon`    |
| forms      | `DocField`, `DocSwitch`                                           |
| navigation | `DocTabs`, `DocMenu`, `DocTooltip`                                |
| overlays   | `DocDialog`, `DocToast`, `DocToastRegion`                         |
| appearance | `DocModeToggle`, `DocSeasonPicker`, `DocLogo` and the decorations |

## Reuse a sheet

An element of your own takes the look of a Herbier component through its
sheet. The class names and their axes (`data-variant`) are typed:

```ts
import { button } from '@craft-ts/component';
import { buttonUi } from '@craft-ts/ui';

button(
  'save',
  { class: buttonUi.root, 'data-variant': 'primary', type: 'button' },
  'Save',
);
```

A `*.style.ts` of the application reads the theme from `@craft-ts/ui/style`,
the entry that holds style vocabulary only and that the plugin can evaluate in
Node:

```ts
import { theme } from '@craft-ts/ui/style';
```

## Mode and season

`data-mode` (`light` | `dark`) and `data-season` on the document root drive every
colour and drawing.

- `bootScript()` returns the few lines to inline in the `<head>`, so both are
  written before the first paint;
- `DocModeToggle` and `DocSeasonPicker` change them afterwards and keep the
  choice in `localStorage` (`craft-mode`, `craft-season`);
- provide `provideDocModeView()` and `provideDocSeasonView()` once, at the root
  of the application; a page that shows toasts provides
  `provideDocToastQueue()` and renders `DocToastRegion`.

## What the package guarantees

- every public export has a declaration file, and the declarations name the
  peers by their package (`import("@craft-ts/style")`), never by a path of the
  repository that built them — the release refuses a package whose `.d.ts`
  points outside itself;
- the sources import nothing but the three peers and their own files.
