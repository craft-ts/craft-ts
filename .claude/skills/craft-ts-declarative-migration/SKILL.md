---
name: craft-ts-declarative-migration
description: Rewrite Craft code (services, components, routes) into its most declarative, reactive and concise form without changing behaviour. Apply the verified recipes R1-R9 one at a time, prove each with lint, tsc and the browser, report before/after counts, and stop with a framework request when a recipe needs an API that does not exist. Use when asked to make Craft code more declarative, remove intermediate steps, shorten an example, or review code against the declarative baseline.
---

# Declarative migration

Goal: fewer intermediate steps, same behaviour. A value that can be derived is
not stored; a reaction is declared, not orchestrated by a method; a projection
is read, not recomputed. Full evidence and the open questions live in
`declarative-migration-plan.md` at the repo root: read it first.

## Start from the rules, not from taste

The rules do the deterministic part. Run them first and treat their output as
the worklist (from `apps/demo`):

```bash
npx eslint <scope>            # recommended preset: includes the four below as warn
npx eslint <scope> --rule 'craft-ts/prefer-deep-yieldable-for-item: warn' \
  --rule 'craft-ts/no-craft-service-component-same-file: warn' \
  --rule 'craft-ts/prefer-browser-boundaries: warn'   # switched off for the catalogue
```

| Rule | Pattern it finds | Fix |
|---|---|---|
| `no-sequential-primitive-actions` | a generator chaining 2+ `yield* handle.action()` | derive the first input (R9), or make the second a reaction (R5, R14) |
| `prefer-inject-at-point-of-use` | a dependency resolved at the top of the factory, used only by nested generators | move `yield* Service()` into the method that uses it (R10). Not for computeds: `no-craft-computed-side-effects` requires hoisting there |
| `no-reexposed-craft-service-dependency` | `craftExpose(k, dependencyOrInput)` | delete it; read the input in the template (R6) or yield the dependency where used |
| `no-untracked-input-read` | a reactive `$provided` input read once in the factory body | read it inside the method/loader that uses it (R10) |

| `prefer-insert-state-react-on-mutation` | `afterRecomputation(mutation.x, cb)` whose callback writes a state | `insertStateReactOnMutation(mutation, { filter, update })` (R15) |

If the rules find nothing, stop: the code is at its floor for the current API.
Judgement recipes (R1-R4, R7, R8, R11-R14) are for what the rules cannot see.

## Measure first, and last

Count in the files you touch: `craftComputed(`, `craftMethod(`, `craftExpose(`,
`asyncProcess(`, `yield\* state(`. The report is those five numbers before and
after. Line count alone is misleading (comments, formatting).

## Recipes (apply in this order, one at a time)

| # | Before | After | Behaviour change |
|---|---|---|---|
| R1 | `asyncProcess` + `afterRecomputation` + `craftSleep` only to debounce | `streamSignal('term', toStream(x).pipe(debounce(n)))`; the query reads `term.value` | No "loading" during the debounce window. **Say so.** |
| R2 | one `craftComputed` per property of an object state | `insertStatePipe(insertDeepYieldable(), …)`, read `obj.prop` | none |
| R3 | `craftComputed` that is only `value ?? []` | `defaultValue: CONST` on the query (insertions still see `T \| undefined`: keep `?? CONST` there) | none |
| R4 | a numeric "attempt" state used only as `params` | `reload()` from the query insertion (works from `idle` after `cancelLoading`) | none |
| R5 | a method that writes a history, then patches the URL | `afterRecomputation(urlParams, …)` so the history reacts to the URL | back/forward now recorded. **Say so.** |
| R6 | a row service taking an input only to display it | read `inputs.x` in the template; the service keeps only state | none |
| R7 | constructor helpers to avoid `as const` | `{ tag: 'A', … } satisfies Union` | none |
| R8 | `CraftRouterLink(function* () { return { to } })` for a static target | `CraftRouterLink({ to })`, drop the `href` | none |
| R9 | a stored `nextId` beside a list | derive it (`Math.max(0, ...ids) + 1`) | the last id can be reused after a delete. **Say so.** |

| R10 | `const x = yield* inputs.$provided.x()` (or a service) at the top, used by one method | read it inside that method/loader; the row service then needs no `craftExpose` | none |
| R11 | `asyncProcess` + `cancelLoading` to cancel | a `query` with a `method`: cancelling is another call (a new call replaces the run in flight) | the cancelled state carries no name |
| R12 | a "which file / was it cancelled" state next to a process | derive the phase from the query's `isLoading`, `value` and the loader's result shape | none |
| R13 | `craftExpose('x', service-or-input)` | delete | none |
| R14 | a method that writes A then B, with B derivable from A | `afterRecomputation(A, …)` on B | B also reacts to A written elsewhere. **Say so.** |

| R15 | a state written by `afterRecomputation(mutation.value, …)` | `insertStateReactOnMutation(mutation, { filter, update })` in the state's insertion (compose with `insertStatePipe`) | none |

| R16 | a row query with `params: () => true` that reads its input in the loader | `params: inputs.$provided.x` (pass the reader), `loader: function* ({ params })`; a query with only a `loader` does not type-check | none |
| R17 | `craftComputed` that is `status() === 'loading'` | the primitive's own `isLoading` | none |
| R18 | a search text debounced as typed | `map((t) => t.trim())` before `debounce` keeps the original trimming | none |

A recipe that changes visible behaviour is reported, never applied silently.
Every recipe must be **exercised in the browser, including its failure path**
(cancel, refusal, rejection): a recipe that only compiles is not proven.

## Traps (each cost an iteration)

- A `source$` exposed by a service is not in the instance type. Put it in its
  own service typed `source$<void, 'x$'>('x$')` and consume it with
  `on$(ThatService, …)`.
- A loader returning a union of object shapes breaks inference ("No overload
  matches"). Return one object type (`{ ok: boolean; … }`).
- `as const` and any `as` are banned: use `satisfies` or typed constructors.
- `craftEffect(name, function* () {…})` is a factory that must **return** the
  effect body. To react to a value, prefer `afterRecomputation` in an insertion.
- `style:` only accepts literal `assign(...)` calls in the template. Compute
  the typed values in the service, spread `assign(...)` in the template.
- `cancelLoading()` from an **`asyncProcess` insertion does nothing** (the late
  result still lands). It works on a `query`. Never ship a cancel you have not
  clicked while the work is in flight.
- `resource.paramSrc()` is not the raw method params (a trigger nonce wraps
  them): do not derive a name from it.
- `CraftFieldDirective(form.selectEmail())` (documented) is refused by
  `require-yieldable-template-method`; the `craftExpose` stays until the rule or
  the API changes (F11).
- `a(name, props, children)` needs the props argument: dropping `href` means
  passing `{}`; `a('x', 'text')` fails lint and `tsc`.
- `require-primitive-derived-property` pushes a method that depends on one
  state into that state's insertion (R5/R14: the submit goes on the state, the
  template calls `state.submit()`).
- Templates select by the first argument of the helper (`button('row-remove', …)`
  → `data-craft-name="row-remove"`), not by `data-testid`.
- `insertStateReactOnMutation` composes through `insertStatePipe`, which also
  accepts generator insertions.
- A `python str.replace` that finds nothing fails silently: assert the old
  text is present, or you will report a recipe you did not apply.
- No `const` and no read-then-act chain in a template handler
  (`no-ephemeral-template-form-state`, `no-imperative-template-action-chain`):
  a row that acts on its parent needs a row service with `$provided`, a
  `craftMethod` and `withComponentProviders`. This is an API gap (F1), not
  something to work around.
- Style sheets are global: a copied sheet needs unique `cssVars`,
  `craftStyles`, `definePalette` and `defineStateAxis` names.
- `insertDeepYieldableValue()` does not cover array values; the compile error
  can be silent (`item.name` is `Function.name`).

## Stop and ask for the framework

Do not work around these; write a short request instead:
F1 row actions need an input-to-service binding (smaller now: R10 removes the
expose and the frozen read, the row service and `withComponentProviders` stay);
F11 `CraftFieldDirective`; F6 `BrowserWindow` has no key
events (`prefer-browser-boundaries` flags `window`); F10 no idiom to navigate
when a value appears (the `asyncProcess` whose loader navigates is a
workaround); F5 deep yieldable on array values.

## Verify each recipe

From `apps/demo` (nx is broken here, use the tools directly). The route spec
only applies to a folder wired in `app.routes.spec.ts`; otherwise rely on lint,
tsc and the browser. Use any free port for vite (4220, 4230…):

```bash
npx eslint --max-warnings 0 <touched files>
../../node_modules/.bin/tsc -p tsconfig.app.json --noEmit --pretty false
```

Then the route spec (`node tools/run-lib-vitest.mjs apps/demo/vitest.config.ts
src/app/app.routes.spec.ts -t "<route>"`) and the page in the browser, driving
the real interaction (type, click, cancel). Start vite directly:
`node node_modules/vite/bin/vite.js --config apps/demo/vite.config.ts --port 4210`.
The architecture suite needs `NODE_OPTIONS=--max-old-space-size=12288`.

Also run the rules the demo catalogue switches off, as `warn`, to see what it
hides: `--rule 'craft-ts/prefer-deep-yieldable-for-item: warn'`, same for
`no-craft-service-component-same-file`, `prefer-browser-boundaries`,
`prefer-route-query-params-for-filter-state`.

## Never

Add an `eslint-disable`, an `as`, or touch files outside the requested scope
(other sessions have uncommitted work in this checkout). Never commit unless
asked.
