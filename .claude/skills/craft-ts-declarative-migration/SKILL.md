---
name: craft-ts-declarative-migration
description: Review or migrate Craft services, components, and routes to declarative primitives while preserving behavior. Use when asked to remove intermediate state, replace manual orchestration, or review Craft examples for simpler reactive data flow.
---

# Declarative migration

Run ESLint with `craftRules.configs.declarative` on the requested paths. Treat
its warnings as review candidates. Continue inspecting the data flow when
the rules are silent. Check who owns each value, which events should change it,
and which UI states must remain distinguishable.

- In `propose` mode, list each candidate with its file, replacement, and
  expected behavior. Explain when keeping the current code preserves an
  intentional behavior.
- In `apply` mode, make one behavior-preserving change at a time. Check the
  expected behavior before and after. Ask before applying a visible behavior
  change.
- Keep counts of `state`, `craftComputed`, `craftMethod`, `craftExpose`, and
  `asyncProcess` when comparing alternatives. Use the counts to explain which
  responsibilities moved, with no target count.

## Recipes

| Check | Replacement | Verify |
| --- | --- | --- |
| Route eligibility expressed by a navigation effect | A live `canActivate` guard and a typed redirect in `handleExceptions` | Direct links, sign-in, sign-out, and back/forward. A workflow completion can also be an explicit navigation action. |
| Mutable counter used only to rerun one resource | Publish the insertion's `reload()` | Compare timing, data retained during reload, and cancel/restart. Keep identity or pagination counters that carry business meaning. |
| Process that only delays another query | Wait at the start of the query loader or debounce a stream before passing it as params | Waiting in the loader shows loading during the wait. Stream debounce requires `toStream` and the stream operators. |
| Computed that defaults a resource value | Resource `defaultValue` if every consumer needs it | Compare idle, loading, errors, null results, and local resets. A template-only fallback is valid. |
| Computed for a built-in resource flag | `isLoading`, `hasException`, or `hasValue` when its semantics match | `isLoading` includes reloading. |
| State that copies every query value | Read the query directly | Preserve independent lifetimes for drafts, aggregates, and business state. |
| Stateful reaction to a mutation result | `insertStateReactOnMutation` for a non-grouped mutation with a loader | Record each successful result with its own request parameters. Check equal results, refusal, and a superseded request. |
| Local browser read with a Cancel button | `asyncProcess` with params and the insertion's `cancelLoading()` | Confirm no late result appears and the UI still identifies the cancelled file. |
| Reactive input captured once in the service factory | Pass the input reader as params, or read it in the consumer | Keep deliberate snapshots that initialize editable state. |
| Gesture with a relay method or several writes | Bind one action directly when possible, or derive state in its owner's insertion | Preserve ordering and explicit multi-action gestures when each action belongs to that gesture. |
| Property projection wrappers | `insertDeepYieldable()` or a direct input read in a template | Check the resulting reader, especially array items. |
| Route `handleExceptions` entry for an exception already rendered by the page | Keep the typed error code through the view model and handle it with the template's `matchNode.exhaustive`; remove the redundant route entry when the route contract accepts it | A boolean `hasException()` or a generic failure phase does not register which codes were handled. Preserve loading/retry precedence, and keep route handlers for guards, resolvers or initialization errors the page cannot handle. |
| Injectable service or runtime resolved far from its only use | Resolve it at the point of use; in a generator `on$` listener use `yield*` (e.g. `const id = yield* CraftRandomRuntime.uuid()`) | Resolve it in the immediately enclosing injectable scope only when the callback cannot yield or its runtime does not execute generators. Draw the UUID inside the reaction, never at setup. |
| Lone live input with no validation or submit | Bind the `state` as `value`; use one `craftMethod` in `*input` to write the next value. Keep derived reads in the state insertion. | Keep validation and typed submit in the form API when needed. |
| Local submit that changes multiple owners | Keep native `submit`; invoke one action that emits a `source$`. Each owner reacts through `on$`. | Example: append a todo and clear its draft. Do not invent a server mutation. |
| Current view selected with local state (post, applied filter, pagination) | Use route `queryParams` or a path parameter as the single source of truth for the view and its loader. | Verify direct links, reload and Back. Keep drafts and transient suggestions local; justify deliberate exceptions. |
| Local style variant has its `data-*` marker on the parent | Put the marker on the same template element as the styled class, or use an intentional ancestor selector. | Run the architecture check with the style dump. |

Worked examples in `apps/demo/src/app/examples/effect-ui/` include
`auth-session.ts`, `file-preview.ts`, and `posts.ts`. The counter demonstrates
delayed reset and auto-count.

## Verify

Run ESLint and the relevant TypeScript build. Exercise the affected behavior
with a focused test or in the demo, including cancellation, refusal, and
rejection where applicable. Report the cases verified and any validation
gaps. The public ESLint guide documents the preset and its suggestions.
