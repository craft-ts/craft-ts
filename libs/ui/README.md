# @craft-ts/ui

Herbier, the CraftTS design system: a theme (palette, fonts, motion, the four
seasons, light and dark) and the accessible components built on it — buttons,
badges, callouts, fields, switches, tabs, code blocks, toasts, dialogs, menus,
tooltips and the appearance controls.

```sh
npm install @craft-ts/ui @craft-ts/core @craft-ts/component @craft-ts/style
```

`@craft-ts/core`, `@craft-ts/component` and `@craft-ts/style` are peer
dependencies: the application owns one copy of each.

## Using it

A component of Herbier is a `craftComponent` like any other. Render it from a
template and pass its inputs — readers, as for any Craft component — and its
content slots:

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

An element of your own takes the look of a Herbier component through its sheet:

```ts
import { button } from '@craft-ts/component';
import { buttonUi } from '@craft-ts/ui';

button(
  'save',
  { class: buttonUi.root, 'data-variant': 'primary', type: 'button' },
  'Save',
);
```

A `*.style.ts` reads the theme from `@craft-ts/ui/style` (vocabulary only, safe
to evaluate in Node):

```ts
import { theme } from '@craft-ts/ui/style';
```

| entry                | what it is                                                                      |
| -------------------- | ------------------------------------------------------------------------------- |
| `@craft-ts/ui`       | the components, their sheets (`buttonUi`, `badgeUi`, …) and the theme variables |
| `@craft-ts/ui/style` | the theme and the sheets a `*.style.ts` may import, with no component           |

The sheets ship as `*.style.js` files: the `@craft-ts/style` Vite plugin turns
them into CSS at build time. It walks the application's own sources, not
`node_modules`, so name the package in `include`:

```ts
// vite.config.ts
import { craftStyle } from '@craft-ts/style/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [craftStyle({ include: ['@craft-ts/ui'] })],
});
```

## Appearance

`data-mode` (`light` | `dark`) and `data-season` on the document root drive every
colour and drawing. `bootScript()` returns the few lines to put inline in the
`<head>` so they are written before the first paint, and `DocModeToggle` /
`DocSeasonPicker` change them afterwards. The choice is kept in `localStorage`
under `craft-mode` and `craft-season`. Provide `provideDocModeView()` and
`provideDocSeasonView()` once, at the root of the application; a page that
shows toasts provides `provideDocToastQueue()` and renders `DocToastRegion`.

## In this repository

The docs site (`libs/docs-ui`, `apps/docs-herbier`) and the demo (`apps/demo`)
read it from the workspace; the demo exported to StackBlitz installs it from npm
like any application. Everything under `src` imports only its peers
(`@craft-ts/core`, `@craft-ts/component`, `@craft-ts/style`) and its own files:
`tools/release-local.test.mjs` checks it, and
`src/publishable-declarations.spec.ts` checks that every public export has a
declaration file.
