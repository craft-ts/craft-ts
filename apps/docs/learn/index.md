---
description: "A step-by-step tutorial that builds one task list, from a first state to server data, a form, a route and tests."
---

# Learn @craft-ts

This is the guided path. You build **one app**, from an empty component to a
routed, tested feature — adding exactly one idea per step.

If you are looking for a specific answer instead, go to the
[Guide](/guide/) (organised by task) or search.

## What you will build

A task list, added as a page to the app that
[`craft create`](/guide/create-project) writes. It starts as two tasks in a
component and ends up with server data, optimistic updates, URL state, a
validated form, a typed route and tests. Every code block is a whole file, with
the path to copy it to.

| Step                                                    | What you add                            |
| ------------------------------------------------------- | --------------------------------------- |
| [1. Your first state](/learn/01-first-state)            | `craftComponent`, `state`               |
| [2. Derive instead of duplicate](/learn/02-derive)      | computed + methods                      |
| [3. Move logic out of the component](/learn/03-service) | `craftService`                          |
| [4. Compose services](/learn/04-compose)                | generators, `yield*`                    |
| [5. Load server data](/learn/05-load-data)              | `query`                                 |
| [6. Write server data](/learn/06-mutate-data)           | `mutation`, optimistic updates          |
| [7. Put state in the URL](/learn/07-url-state)          | `queryParams`                           |
| [8. Build a form](/learn/08-forms)                      | `insertForm`, validators                |
| [9. Wire up routing](/learn/09-routing)                 | `craftRoute`, compile-time DI check     |
| [10. Test what you wrote](/learn/10-testing)            | testing by register, architecture rules |

Then: [Where to go next](/learn/next).

## Before you start

You need Node.js 24.11+ (current LTS) and Git; step 1 creates the app. No prior
knowledge of generators, RxJS or signals internals is required — each is
introduced when it first earns its place.

::: tip Read in order
Every step builds on the previous one's code. Skipping ahead works, but step 4
is where the mental model clicks — don't skip that one.
:::

::: warning Experimental
`@craft-ts` and this documentation are both experimental. APIs can still move
between minor versions.
:::

<div style="text-align: right; margin-top: 2rem">

[Start → Your first state](/learn/01-first-state)

</div>
