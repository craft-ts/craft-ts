# Activating `@craft-ts/style`

The typed style system is not a runtime library you import and call. It is a
**build step**: a Vite plugin evaluates every `*.style.ts` in Node, deduplicates
what they registered, and emits one stylesheet. Without that plugin the
vocabulary still typechecks and still compiles — and the page renders with no
CSS at all.

This page is the one to follow before the other four.

## Install

```bash
npm install @craft-ts/style
npm install --save-dev @craft-ts/dev-tools
# Optional, for visual scenario matrices and attestation:
npm install --save-dev @craft-ts/style-testing
```

`@craft-ts/style` carries the vocabulary — tokens, kinds, typed custom
properties, axes, sheets, obligations. `@craft-ts/dev-tools` carries the
`craft-graph` contrast command and the Oxlint guard rails.
`@craft-ts/style-testing` carries the optional scenario matrix and the drivers
that reach each of its points; it never ships to the browser, so it belongs in
`devDependencies` when visual scenarios or attestation are enabled.

`@craft-ts/style` does not depend on `@craft-ts/core`: the same package styles
an application with no CraftTS renderer at all — see
[Style without CraftTS](./without-craft.md). `@craft-ts/style-testing` declares
`@craft-ts/style`. Keep all installed `@craft-ts/*` packages on the same
release line. The runtime style package and the optional testing package are
both `sideEffects: false`.

## Wire the plugin

<<< @/tests/snippets/guide/style/setup/vite-config.spec.ts#plugin

`craftStyle` takes ten options, all optional:

| option              | default                                          | what it decides                                                                                                                                                |
| ------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `suffix`            | `'.style.ts'`                                    | the filename suffix that marks a module as a sheet                                                                                                             |
| `ignore`            | `['node_modules', 'dist', '.git', '.nx', 'tmp']` | directory names the walk never descends into                                                                                                                   |
| `dumpPath`          | none — no dump is written                        | where to write the graph dump                                                                                                                                  |
| `alias`             | `@craft-ts/style` → the installed package entry  | module aliases for the **Node** evaluation of the sheets                                                                                                       |
| `reset`             | `true`                                           | ship the craft-ts reset — see [Global foundation](./foundation.md)                                                                                             |
| `base`              | `true`                                           | ship colour scheme, focus ring, reduced motion, selection                                                                                                      |
| `replayHover`       | on outside Vite's `production` mode              | emit the CSS aliases that reproduce Craft-managed hover states during replay                                                                                   |
| `replayFocusActive` | on outside Vite's `production` mode              | the same for focus, focus-visible and active states                                                                                                            |
| `include`           | `@craft-ts/component`, when it resolves          | packages or directories whose sheets are evaluated too: `node_modules` is never walked, so a component library such as [`@craft-ts/ui`](./ui.md) is named here |
| `prebuild`          | `true` — `boolean \| { report?: boolean }`       | in a production client build, ship the sheets that are plain data as values — see [Prebuilt sheets](#prebuilt-sheets)                                          |

`alias` exists because the sheets are evaluated by a real bundler in a separate
pass, before your app's own resolution applies, from an entry file written in a
temporary directory. The plugin points `@craft-ts/style` at the entry of the
package it ships in, so a project that installed it from npm can leave `alias`
out. An `@craft-ts/style` key in `alias` replaces that default. In this
monorepo the demo passes the workspace source paths — see
[`apps/demo/vite.config.ts`](https://github.com/craft-ts/craft-ts/blob/main/apps/demo/vite.config.ts),
which is the working reference for everything on this page.

Then import the emitted sheet once, at the app entry:

```ts
import 'virtual:craft-style.css';
```

If your `tsconfig` does not already know that id, declare it next to your other
ambient types:

```ts
declare module 'virtual:craft-style.css';
```

## What the plugin produces

Two artefacts, from one evaluation.

**The CSS.** Every `when(...)` and `set(...)` the sheets registered, rendered as
atomic rules and `@property` registrations, deduplicated across files, and
served under `virtual:craft-style.css`. This is the whole stylesheet: no class
is ever assembled in the browser, so what the browser gets is exactly what the
emitter proved.

**The dump**, when `dumpPath` is set. A JSON picture of the registry — classes,
atoms, and typed variables — written on _every_ emission, so it can never
describe a sheet older than the CSS that was served alongside it. The dump is
the style half of the dependency graph: it is what
[`style_impact`, `style_matrix` and `style_debt`](./testing.md#what-the-graph-adds)
read, and what the `@craft-ts/dev-tools` style queries read.

The plugin re-derives the whole sheet when a `*.style.ts` changes rather than
patching it. Atomic output is small and the emission is one bundle away; an
incremental path here would be a second source of truth about what the CSS says.

## Prebuilt sheets

A sheet computes its class names when its module runs. In a production build the
plugin has already run every sheet in Node to write the CSS, so it serves a
sheet that is plain data as those values, and the browser does not compute them
again. The stylesheet is the same either way.

This applies to the client side of a production `vite build`. The dev server,
server rendering and watched builds keep the sources, and so does a build Vite
does not consider production — with `NODE_ENV=development` exported in your
shell, for instance. Your application changes nothing: same imports, same export
names, same classes.

A sheet is replaced whole or not at all. The build ends with one line, which
counts the style modules it loaded:

```text
craft-style: prebuild replaced 35 style module(s), kept 12
```

`craftStyle({ prebuild: { report: true } })` also lists what was decided for
each of them. An excerpt from the demo, with paths relative to the Vite root:

```text
craft-style: prebuild replaced 35 style module(s), kept 12
  replaced src/app/demo-shell.style.ts
  replaced ../../libs/ui/src/button/button.style.ts
  …
  kept src/app/examples/component/css-vars.style.ts: export 'badgeVars' holds a function at .ink.or; export 'forwardingVars' holds a function at .ink.or; export 'forwardingVars' holds a function at .bg.or; and 7 more
  kept src/app/examples/primitives/pixel-art/pixel.style.ts: export 'pixelColor' holds a function; export 'pixelVars' holds a function at .fill.or
  …
```

Both lines go through Vite's logger at the `info` level, so a `logLevel` of
`warn` or `silent` hides them.

### What keeps a sheet as it is

A kept sheet runs in the browser as it did before: nothing is wrong with it.

| the sheet                                                                                                                          | why its source stays                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| exports a function                                                                                                                 | a function cannot be written out as a value                                  |
| exports CSS variables                                                                                                              | each of them carries `.or()`, which is a function                            |
| shares an object between two exports, or with another sheet                                                                        | written out, it would become two objects                                     |
| exports anything else JSON would not give back unchanged: `undefined`, `NaN`, a `Set`, a class instance, a frozen object…          | the browser would receive a different value                                  |
| reads a name outside the allowed list, such as `Date`, `window` or `process`, or uses `Math.random`, `import.meta` or `toLocale*`… | the value computed in Node has to be the one the browser would have computed |
| imports a value from something that is neither a sheet nor a `*/style` entry                                                       | that code is not checked                                                     |
| writes to a value it did not declare                                                                                               | the effect would be lost                                                     |
| modifies what another sheet exports, or imports the modified sheet                                                                 | the change would be lost, or made twice                                      |
| reads or resets the style registry (`registered*`, `reset*`, `classKeyOf`, `ɵ*`, `import *`)                                       | the answer depends on which sheets ran before                                |
| resolves `@craft-ts/style` to a copy that cannot read prebuilt modules, or that is external to the build                           | that copy has to see the sheet register its classes                          |

The allowed names are `undefined`, `NaN`, `Infinity`, `Object`, `Array`,
`String`, `Number`, `Boolean`, `JSON`, `Math`, `Set`, `Map`, `parseInt`,
`parseFloat`, `isNaN`, `isFinite` and `encodeURIComponent`. `this`, `import()`,
a top-level `await`, `constructor`, `prototype`, decorators and `localeCompare`
are refused too. The source checks
also apply to every module a sheet imports, so one refused module keeps the
sheets that reach it.

`craftStyle({ prebuild: false })` turns the whole thing off. Use it to compare
two builds, or to rule the prebuild out while you look for a bug.

### Known limits

The values are computed with the aliases of `craftStyle({ alias })`, while the
imports are checked with your application's own resolution. An alias that points
somewhere else in `resolve.alias` can therefore ship values computed from
another module than the one your application imports. Keep the two in agreement.

The values and the source checks come from the files on disk. If another plugin
rewrites a sheet while loading it, what it changes is not in the served values.
Turn the prebuild off in that case.

A sheet that modifies what another one exports is detected, even through a local
alias or a method such as `push`: the modified sheet and every sheet that imports
it keep their sources, and the report says so. State a module does not export
cannot be seen. Here, `add` changes a list the build cannot compare:

```ts
// list.style.ts
const names: string[] = [];
export const add = (name: string) => names.push(name);
export const all = () => names;

// extra.style.ts — may be replaced by its values, and `add` is then never called
import { add } from './list.style.ts';
add('x');
export const extra = 'extra';
```

Export values rather than functions that change hidden state, or set
`prebuild: false`.

## What breaks without it

| missing                            | symptom                                                                      |
| ---------------------------------- | ---------------------------------------------------------------------------- |
| the plugin                         | no CSS at all — the classes exist as strings, nothing ever wrote their rules |
| `import 'virtual:craft-style.css'` | same, and less obviously: the plugin runs but nothing pulls its output       |
| `dumpPath`                         | `style_matrix` and the other graph queries have nothing to read and say so   |

The MCP server names the fix in its own error message: it points you back at
`craftStyle({ dumpPath })`. If you are reading this because you saw that
message, `dumpPath` is the line you are missing.

## Emitting without a Vite server

`@craft-ts/style/vite` exports the emitter itself, so a test or a script can get
the same two artefacts without standing up a dev server:

<<< @/tests/snippets/guide/style/setup/emit.spec.ts#emit

`vite` is a peer of that entry point, not a dependency: a project that builds
with something else can still call `emitStyles` without pulling Vite's types
into its own program.

## Next

- [Define your design system](./define.md) — palette, axes, theme: where `bp`,
  `scheme` and `palette` come from.
- [Tokens and typed variables](./tokens.md) — level 1.
- [Axes and the visual matrix](./variants.md) — level 2.
