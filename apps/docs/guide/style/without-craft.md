# Style without CraftTS

`@craft-ts/style` does not need the CraftTS renderer. A React, Vue, Svelte or
plain-DOM application gets the same thing a CraftTS one does: typed sheets,
atomic class names, static extraction by the Vite plugin, one emitted
stylesheet — and, with `@craft-ts/style-testing` and `@craft-ts/attest`, an
attestation of what each variant looks like.

[`apps/style-vanilla`](https://github.com/craft-ts/craft-ts/tree/main/apps/style-vanilla)
is the working reference for this page: a badge in plain DOM, with no
`@craft-ts/core` or `@craft-ts/component` anywhere in its graph, and tests that
check it.

## What you install

```bash
npm install @craft-ts/style
npm install --save-dev vite
# Optional, to produce and verify attestations:
npm install --save-dev @craft-ts/style-testing @craft-ts/attest @craft-ts/dev-tools @playwright/test
```

| entry point               | loads at run time                 | for                                  |
| ------------------------- | --------------------------------- | ------------------------------------ |
| `@craft-ts/style`         | nothing                           | sheets, tokens, axes — the browser   |
| `@craft-ts/style/vite`    | Node and `vite`                   | the plugin and the emitter           |
| `@craft-ts/style-testing` | `@craft-ts/style`, contrast maths | scenario matrix, drivers, digest     |
| `@craft-ts/attest`        | Node                              | the ledger and the attestation state |

Each line is a test, not a promise: `libs/style/src/entry-without-renderer.spec.ts`
and its siblings in `libs/review-attestation` and `libs/attest` fail on the
import that would pull the renderer in, and name the file it sits in.

## Wire the plugin

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { craftStyle } from '@craft-ts/style/vite';

export default defineConfig({
  plugins: [craftStyle()],
});
```

With no option the plugin walks the project for `*.style.ts`, evaluates them in
Node and serves the result as `virtual:craft-style.css`. Import it once, at the
entry:

```ts
// main.ts
import 'virtual:craft-style.css';
```

Every option of [Activating the style system](./setup.md) applies unchanged.

## A sheet, and a component that is not CraftTS

The sheet is the same file a CraftTS application writes:

```ts
// badge.style.ts — imports vocabulary and nothing else
import {
  bg,
  craftStyles,
  defineStateAxis,
  display,
  palette,
  px,
  space,
  when,
} from '@craft-ts/style';

export const tone = defineStateAxis('tone', ['neutral', 'danger'] as const);

export const badge = craftStyles('badge', {
  root: [
    display.inlineFlex,
    px(space(3)),
    bg(palette.surface.raised),
    when(tone.danger, [bg(palette.accent.danger)]),
  ],
});
```

A class is a string. Whatever sets `className` uses it; the variant is the
attribute the axis names, not a second class:

```ts
// badge.ts — plain DOM
import { badge } from './badge.style.ts';

export function createBadge(label: string, tone: 'neutral' | 'danger') {
  const root = document.createElement('span');
  root.className = badge.root;
  root.dataset['tone'] = tone;
  root.append(label);
  return root;
}
```

In React the same element is `<span className={badge.root} data-tone={tone}>`.

## Attesting a variant without CraftTS

The attestation chain has four links, and none of them needs the renderer:

1. **The matrix** comes from the sheet: `visualMatrix(badge)` returns `base`
   and `tone=danger` — only the points the sheet uses.
2. **The drivers** put a page in each scenario: `applyScenario(page, scenario,
{ target })` takes a Playwright `Page` as it is.
3. **The digest** is measured in that page: `collectLayoutDigest(page, { root })`.
   It needs a real layout engine — jsdom returns zeroes for every box and does
   not read `@layer`, so a digest taken there would attest nothing.
4. **The ledger** stores the verdicts: `observeCaptures(..., visualEvidence)`
   turns the captures into observations, `withAttestations` and
   `serialiseLedger` record what a person accepted, and `statusOf` answers
   `current`, `renewed`, `review` or `missing` on the next run.

`apps/style-vanilla/e2e/attestation.spec.ts` runs the whole chain against the
production build in Chromium, and checks the three answers that matter: the
same render is `current`; edited code with an unchanged render is `renewed`;
an edited sheet that renders differently goes back to `review`.

## What stays with CraftTS

- **The fingerprint.** In a CraftTS application the code graph computes it: the
  slice of code a component depends on, its sheets and variables included.
  Without the graph you compute it yourself — the reference app hashes the
  component and its sheet. Make it cautious: `statusOf` does not look at the
  evidence while the fingerprint has not moved, so a file the fingerprint
  misses is a regression nobody is asked about. See
  [Attestation](./attestation.md).
- **The `craft attest` command and the review screen.** Both read the CraftTS
  code graph, and the review screen is itself a CraftTS application
  (`@craft-ts/style-testing/review` needs `@craft-ts/component`). Outside
  CraftTS the ledger is written by your own script, as above, and its format is
  the same `.craft/attestations.jsonl`.
- **Context obligations as compile errors.** `requires`, `provides` and
  `clipOverflow` still emit their CSS, and a class still carries its
  obligations in its type. Turning an unanswered one into an error is the
  CraftTS render tree's job — it sums the obligations of every node — so
  another framework gets the CSS, not the check. See
  [Context obligations](./obligations.md).
- **Replay styles.** Outside production the plugin also emits
  `[data-craft-replay-*]` aliases of hover and focus rules, used to replay a
  recorded CraftTS session. They are inert elsewhere; `replayHover: false` and
  `replayFocusActive: false` drop them.
- **Component sheets.** The plugin includes the sheets shipped by
  `@craft-ts/component` whenever that package resolves. When it does not, it
  includes nothing and says nothing.
