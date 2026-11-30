---
name: craft-ts-declarative-patterns
description: Make Craft services and components go straight to the point - one source of truth per value, no hand-written step a primitive already performs. Run the `declarative` ESLint preset, apply the recipe each message names, then the recipes no rule can see yet, proving each with lint, tsc and the browser. Use when asked to make Craft code more declarative, more concise, less imperative, or to review it against `examples/effect-ui-direct`.
---

# Declarative Craft patterns

The question for every line of logic: **is this a step the framework already
does?** A primitive reloads, cancels, debounces (by dropping a superseded
load), defaults its value, reports its status; a route guard stays live; a
component reads its inputs. Code that re-does one of these is a second source
of truth and a place for bugs.

The worked example is `apps/demo/src/app/examples/effect-ui-direct/`: each file
says in its header what it no longer writes by hand. Compare it with
`examples/effect-ui/` (the first port) when a recipe is unclear.

## 1. Let the rules find the steps (deterministic)

```bash
cd apps/demo && ../../node_modules/.bin/eslint -f json --max-warnings 0 <files> \
  | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{for(const r of JSON.parse(d.slice(d.indexOf('[{'))))for(const m of r.messages)console.log(r.filePath+':'+m.line,m.ruleId,m.message)})"
```

Use `-f json` (or the default formatter). **`-f unix` no longer exists in
ESLint 9: it exits with code 2 and prints nothing, which reads like a clean
run.**

| Message | Recipe |
| --- | --- |
| `no-reactive-navigation` | Delete the navigation and whatever triggers it. Write a `craftGen` guard that reads the value and returns `craftException({ _tag })` when the page must be left; put it in the route's `canActivate`, redirect in `handleExceptions`. Guards stay live: the value changing while the page is shown re-runs the guard (`phase === 'active'`), so "leave after sign-out" and "leave after sign-in" are both route rules. |
| `prefer-resource-reload` | Delete the counter state and its method. Publish `restart: () => reload()` from the resource's insertion and bind it. `reload()` also restarts a load cancelled with `cancelLoading()` (status `idle`). |
| `no-delay-relay-primitive` | Delete the delaying primitive. The consumer query reads the source state in `params` and starts its loader with `yield* craftSleep(ms)`. A new param drops the running load, sleep included: that is the debounce, and `isLoading` covers wait + fetch. |
| `prefer-resource-default-value` | Delete the computed; add `defaultValue: FALLBACK` to the resource config; bind `resource.value`. If a consumer needs the type without `undefined` (seeding a `state`), keep the computed and disable the line with the reason: `defaultValue` does not narrow `value` yet. |
| `prefer-resource-status-flags` | Delete the computed; bind `isLoading` / `hasException` / `hasValue`. |
| `no-mirrored-resource-value` | Delete the copied state. Consumers read `resource.value`; clearing becomes `set(undefined)` published from the resource insertion (`signOut: () => set(noSession())`). |
| `actions-only-from-gestures` (warn) | Move the call into the primitive that changes. A loader or a service body that writes another state → that state reacts with `afterRecomputation(process.value, …)` or `on$(source, …)` in its own insertion. A first `query.call('')` → `params`. A hand-made ticker or `subscribe` → `on$` over `interval` / `fromEvent`. A relay action that only emits → bind `x$.emit` in the template. (`counter.ts`, `uploads.ts`) |

The `declarative` preset is on for `apps/demo` (`apps/demo/craft-eslint-rules.mjs`).
Elsewhere, enable it per project: `...craftRules.configs.declarative`.

## 2. Recipes no rule sees yet

Apply them by reading; each is proven in `effect-ui-direct`.

- **A row's input is read where it is used.** A list row that receives
  `{ id }` reads `inputs.id` in the template and `yield* inputs.id()` in a
  handler (`*click() { yield* ListView.items.remove(yield* inputs.id()); }`).
  It needs a service only for state it *owns* (its own count), provided
  statically with `{ providers: [provideRowView()] }`. No `$provided` +
  `craftExpose` + `craftMethod` relay. (`counters.ts`, `cart-product.ts`,
  `composition.ts`)
- **Derive the next id.** `update((ids) => [...ids, Math.max(0, ...ids) + 1])`,
  or `uploads.length` when the list only grows. No `nextId` state advanced
  beside the list. (`counters.ts`, `uploads.ts`)
- **The input of a read is state; the read is a resource with `params`.** A
  file picked, a search typed: store the input in one `state` and give the
  resource `params: thatState`. Server data → `query` (`posts.ts`); work in
  the browser (reading a `File`) → `asyncProcess` with `params`, whose loader
  receives non-undefined params (the architecture suite keeps `query` for
  server state). Choosing again replaces the load; Cancel is the resource's
  `cancelLoading`; no "was cancelled" flag. Make the result carry what it was
  read from (`{ file, … }`) so "cancelled" is derivable: the latest result
  belongs to another input. (`file-preview.ts`)
- **A row's resource reads the provided input as params.** `params:
  inputs.$provided.upload` — no `const upload = yield* …` snapshot. (`uploads.ts`)
- **Property readers come from `insertDeepYieldable()`**, not one
  `craftComputed` per property: `insertStatePipe(insertDeepYieldable(), …)`,
  then bind `View.game.points`. (`snake.ts`)
- **History follows the URL, not the button.** A list of past searches is
  `afterRecomputation(searchParams, ({ searchText }) => update(…))`, so links
  and the back button count; submit only writes the URL. (`routing-people.ts`)
- **A login failure is a value without a session**, not an `{ ok, error,
  session }` object with a placeholder: `errorMessage` derives from
  `status() === 'resolved' && value() === undefined`. (`auth-session.ts`)
- **The template reaches into the service; the service republishes nothing.**
  - A form field: `CraftFieldDirective(View.loginForm.form.selectEmail)`
    (the selector runs at mount), not `craftExpose('emailField', …)`.
    (`auth-login.ts`)
  - A dependency: the template calls the dependency itself, not a
    `craftExpose('searchParams', searchParams)` copy. (`routing-people.ts`)
- **A gesture emits the event itself**: `click: Events.cancelAll$.emit`, not a
  `craftMethod` that only calls `emit()`. The rows react with `on$(Events, …)`.
  (`uploads.ts`)
- **Browser globals go through their boundary service**:
  `fromEvent(yield* BrowserWindow.eventTarget(), 'keydown')`, not
  `fromEvent(window, …)`. A test then provides its own target.
  `prefer-browser-boundaries` is an error in `effect-ui-direct`. (`snake.ts`)

## 3. Known traps (framework gaps to report, not to work around silently)

- A `query` loader's `params` is typed with `undefined` even though
  `undefined` params keep the query `idle` and never call the loader: guard
  with `if (params === undefined) return undefined;` and say why in a comment.
  (`asyncProcess` already types them as non-undefined.)
- Until `libs/core/src/lib/async-process.ts` carries the fix from
  `demo/effect-ui-craft-way`, an `asyncProcess` insertion's `cancelLoading` and
  `reload` type-check but are `undefined` at runtime (`TypeError: cancelLoading
  is not a function` on click). Typing proves nothing here: click Cancel in
  the browser.
- `defaultValue` does not narrow `resource.value` to non-undefined.
- An `abstract` service (one a route provides) has no property shortcuts in
  its type. A template handler yields it inline:
  `yield* (yield* PeopleQueryParams()).search(…)`. A `const` is refused there
  (`no-ephemeral-template-form-state`).
- A static component input must still be a generator
  (`label: function* () { return 'Likes'; }`); a plain string does not type.
- Two `craftStyles` / `cssVars` with the same prefix collide app-wide: a copied
  example must import the original's style module, not duplicate it.

## 4. Prove each change

One recipe at a time, then:

1. lint the touched files (section 1) - zero messages;
2. `tsc -p apps/demo/tsconfig.app.json --noEmit` (or a scratch tsconfig whose
   `files` is the example's `*.routes.ts`, ~40 s instead of ~60 s);
3. drive the page in the browser: the behaviour the header describes, and the
   edge the recipe touches (cancel then restart, cancel after a previous
   result, back button, live-guard redirect in both directions);
4. report before/after counts of `craftComputed`, `craftMethod`, `craftExpose`,
   `state`, `asyncProcess`, `$provided`.

When a recipe needs an API that does not exist, stop and write it down as a
framework request (what, where, the code it would delete) instead of bending
the code.
