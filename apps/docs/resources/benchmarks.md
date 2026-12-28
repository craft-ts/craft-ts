---
description: "Mount, update and teardown times of CraftTS compared with SolidJS and plain DOM code, with the method and its limits."
---

# Benchmarks

How fast CraftTS mounts, updates and tears down a page, measured against
SolidJS and plain DOM code, how the numbers were taken, and how to take them
again. The full campaign reports, with every sample, live in the repository
under `docs/benchmarks/`; this page keeps the figures that matter and the
method behind them.

These are local measurements of a list fixture and of one realistic page. They
are not the `js-framework-benchmark`, not a ranking of frameworks, and not a
promise for every application, browser or device.

## Machine and method

- **Machine**: Apple M3 (8 cores, 24 GB), macOS. Node 22 to 25 depending on the
  campaign, Chromium 153 driven by Playwright, Vite 8 production builds,
  minified.
- **Fresh context per navigation**: every navigation opens a new browser
  context (empty HTTP cache). Variants are interleaved in a shuffled order with
  a fixed seed, so a slow moment of the machine hits every variant alike.
- **Repetitions**: 5 to 9 navigations per case and variant; in each, 2 warm-up
  loops then 5 or 6 measured loops of every action. Tables give medians.
- **Mount** surrounds the synchronous `bootstrapCraft` call (imports already
  evaluated). **Actions** run from a native click to the DOM mutation that
  publishes the new revision, microtasks included; layout and paint are not
  included. This is not LCP and not INP.
- **Heap** is the retained JavaScript heap after the action loop and a forced
  GC, not the browser's total memory.
- **Correctness before timing**: every variant must produce the same visible
  DOM, keep row identity across moves, show the right positions, and destroy
  cleanly. A variant that fails a check is not timed.
- Only before/after pairs measured in the **same cohort** are compared. Two
  tables from different days are not.

### Fixtures

- **List** (`apps/framework-benchmark`): one component per row, a keyed
  `forNode`, generator bindings, 1 000 or 5 000 rows, with or without a
  displayed index. The same list is written in CraftTS, Solid (`For` and a
  reconciled store), React, Vue, Svelte and plain DOM code.
- **Realistic page** (`apps/framework-benchmark/src/craft-page` and
  `src/solid/page`): an admin page with a header, sidebar, stats, a board, a
  feed, a table and a form, about 1 700 component instances at scale 1, written
  twice with the same DOM, components and reducer. The runner proves the two
  pages are the same page, after mount and after every action, before timing.
- **Smoke** (`apps/performance-smoke`): start-up, interactions and code changes
  of a small app, in development and production, from a Vite server.

## Results

### List: where the renderer stands

1 000 and 5 000 rows without index, medians in ms, heap in MiB. Same cohort,
quiet machine (load average 4 to 5).

| 1 000 rows             | Mount | One row | 10 % | Reverse | Filter | Restore | Heap |
| ---------------------- | ----: | ------: | ---: | ------: | -----: | ------: | ---: |
| CraftTS 0.11.0         |  59.4 |    0.75 | 6.55 |    4.85 |   7.55 |   23.25 | 23.4 |
| CraftTS, current       |  23.6 |    0.60 | 2.95 |    3.70 |   2.15 |    6.30 |  7.8 |
| Minimal renderer (POC) |   8.8 |    0.60 | 1.50 |    2.30 |   1.20 |    4.40 |  4.2 |
| Solid + store          |   5.9 |    1.65 | 2.75 |    3.50 |   1.75 |    4.25 |  3.5 |
| Plain DOM              |   1.5 |    0.45 | 0.80 |    2.30 |   1.05 |    1.20 |  1.4 |

| 5 000 rows             | Mount | One row |  10 % | Reverse | Filter | Restore |  Heap |
| ---------------------- | ----: | ------: | ----: | ------: | -----: | ------: | ----: |
| CraftTS 0.11.0         | 238.5 |    1.55 | 19.15 |   17.55 |  35.55 |    92.8 | 106.5 |
| CraftTS, current       |  59.0 |    1.40 |  6.80 |   11.70 |   7.45 |   22.25 |  28.7 |
| Minimal renderer (POC) |  24.9 |    1.55 |  3.80 |    6.50 |   4.15 |    17.9 |  13.5 |
| Solid + store          |  18.2 |    5.55 |  6.95 |   10.80 |   5.45 |    12.4 |  11.5 |
| Plain DOM              |   6.1 |    1.35 |  2.05 |    6.45 |   2.65 |     3.4 |   1.9 |

Reading:

- **Updates** are on par with Solid: one row is faster, a tenth of the rows
  and reversing are within 10 % of Solid; filtering is 1.2 to 1.4 times Solid and
  restoring 1.5 to 1.8 times.
- **Mount** was divided by 2.5 (1 000 rows) and 4 (5 000 rows) since 0.11.0,
  and is still 3 to 4 times Solid.
- **Memory** was divided by 3 to 3.7 since 0.11.0, and is still 2.2 to 2.5
  times Solid.
- The **minimal renderer** is a proof of concept that mounts the very same
  application code on a 450-line renderer without SSR, hydration, directives
  or boundaries. It bounds what the authoring model costs: generators,
  hyperscript and one component per row cost about 9 ms for 1 000 rows, not 24. The gap is renderer bookkeeping, not the way applications are written.

Later batches lowered memory further (heap 27.3 MiB, 9.4 KB allocated per row
at mount, against 30.3 KB in 0.11.0) without a measurable change in time. A
component's template no longer re-runs when its parent re-renders with the same
host props: updating a tenth of the rows went from 6.0 to 5.0 ms at 5 000 rows
(−17 %), below Solid.

### Realistic page

Seven navigations per variant, medians in ms. CraftTS runs the interpreter
(no compiler).

| Case                          |  CraftTS |   Solid |
| ----------------------------- | -------: | ------: |
| Mount, scale 1 (2 579 nodes)  |     40.0 |     9.3 |
| Remount, scale 1              |     20.7 |     4.9 |
| Back to a tab, scale 1        |     6.85 |    1.65 |
| Restore after filter, scale 1 |     4.25 |    1.30 |
| Heap after mount, scale 1     | 10.3 MiB | 3.0 MiB |
| Mount, scale 2 (4 788 nodes)  |     56.2 |    14.9 |

Mounting and remounting a whole page are where the gap with Solid remains:
about four times, and three times the heap.

### Teardown of a subtree

When an element leaves the document, everything under it leaves with it. The
renderer now releases what the views below own — effects, injectors,
`DestroyRef` callbacks — without taking their nodes out one by one. A view that
goes away on its own (its condition turns false) still removes its nodes.
Portals still take their content out of their target, wherever it is.

Measured in jsdom on a section holding 1 000 row components (each with a
conditional view) and 1 000 conditional views, when the condition around the
section turns false; median of 7 rounds, two interleaved runs per variant:

| Removing the section         |         Before |       After |
| ---------------------------- | -------------: | ----------: |
| `removeChild` calls          |          6 001 |           1 |
| Time (jsdom, loaded machine) | 675 – 1 671 ms | 98 – 277 ms |

The call count does not depend on the machine. The times were taken under a
load average of 50 to 66 on 8 cores: only the order of magnitude is meaningful.
No browser cohort was run for this change.

### Wide reactive fan-out

A renderer effect that finishes a `craftBatch` while the scheduler drains its
queue used to drain the rest of the queue recursively. With 6 000 sibling
effects this overflowed the stack (`RangeError: Maximum call stack size
exceeded`). Inner batches closed during a drain are now kept open until the
drain returns, then balanced, even when an effect throws. The 6 000-effect
fan-out now publishes in one pass.

## Reproduce

From the repository root, with dependencies installed:

```sh
# List fixture against Solid, React, Vue, Svelte and plain DOM
npm ci --prefix apps/framework-benchmark --workspaces=false --ignore-scripts
npm --prefix apps/framework-benchmark run bench

# Fast loop: compare entries or two checkouts, profile one of them
cd apps/framework-benchmark
LAB_VARIANTS="craft,craft-floor,solid,vanilla" LAB_RUNS=7 node lab.mjs
LAB_VARIANTS="ref=craft@/path/to/another/root,now=craft" node lab.mjs
LAB_VARIANTS=craft LAB_PROFILE=craft LAB_ALLOCATIONS=true node lab.mjs

# Realistic page, CraftTS against Solid
PAGE_VARIANTS="craft=craft-page,solid=solid-page" PAGE_SCALES=1,2 \
  PAGE_RUNS=7 node page-lab.mjs

# Start-up, interactions and code changes of a small app
npm run perf:smoke
```

A `label=entry@root` variant reads `libs/{core,component,style,test-type}` and
`tsconfig.base.json` from `root`, which must sit under the repository so that
`node_modules` resolves, for example
`git archive <ref> libs/core libs/component libs/style libs/test-type tsconfig.base.json | tar -x -C tmp/perf-lab/<name>`.

Run on a quiet machine: close builds and test runs, check the load average
before and after, and discard a cohort measured under load. Prefer ratios
inside one cohort to absolute times across days.

## Discarded and deferred leads

The `codex/all-performance-experiments` branch gathers 37 experiments made on
top of the November renderer work. What was kept and why the rest was not:

| Experiment                                                                            | Measured effect                                                                          | Decision                                                                                          |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| No recursive batch drain (`craftBatch`)                                               | Removes a stack overflow on wide fan-outs                                                | **Integrated**                                                                                    |
| Optional compiler (`@craft-ts/compiler`, DOM plans, proven lists)                     | Mount −15 to −27 % on lists; nothing on the realistic page (7 definitions of 62 covered) | Deferred: new package, opt-in Vite plugin, its own review                                         |
| `lean` compiler mode                                                                  | Page mount −33 %, heap −46 to −53 %, 5 000-row mount −68 %                               | Deferred: trades away runtime features (replay targets, own injector) and depends on the compiler |
| Local and imported list factories, `attrs`/`h`, styles compiled                       | Up to −31 % mount, −43 % heap on the list; no gain on the page                           | Deferred with the compiler                                                                        |
| Lazy list index cells                                                                 | Heap −6 % on lean lists only; mount unchanged                                            | Discarded for the interpreter: only wired to compiled lean lists                                  |
| Allocation-free teardown of compiled components                                       | Restore −27 % on 5 000 compiled rows                                                     | Deferred with the compiler; the interpreter already tears down without allocating                 |
| Lazy error list in `runCraftCleanups`                                                 | No measurable time gain in isolation                                                     | Not integrated: no measured gain                                                                  |
| Service request without wrapper, shared bound resolvers                               | Page mount 36.4 → 35.9 ms, within noise; resolvers slower with a wrapper                 | Discarded                                                                                         |
| Cache of already-marked service objects                                               | Theme 3.15 → 2.05 ms                                                                     | Discarded: breaks reactive member replacement, re-read getters and proxies                        |
| Effect-less bindings for proven constants                                             | −6 % mount on a targeted fixture, nothing on the page, more memory                       | Discarded                                                                                         |
| Scalar binding fusion, fixed root ranges, windowing, collection layouts, parser costs | Measurements and ablations only                                                          | Kept as research reports in `docs/benchmarks/` on that branch                                     |
| Imperative tables with Craft islands                                                  | Prototype                                                                                | Retired by its own campaign                                                                       |

One finding on that branch was not about performance: a binding that threw on
its first render stayed subscribed to the signals it read. It has since been
fixed, and a renderer test (`initial-binding-error.spec.ts`) covers attribute
and style bindings.

WebAssembly was also considered and set aside without a prototype: DOM
operations weigh less than 10 % of a mount, the reactive core 2 to 3 %, and the
rest is bookkeeping around JavaScript closures that a Wasm module cannot run.
