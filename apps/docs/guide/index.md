---
description: "The CraftTS guide, organised by task, with the pages to read first."
---

# Guide

The guide is organised by **what you are trying to do**. If you are starting
out, the [Learn path](/learn/) is a better entry point — it introduces the same
material one idea at a time.

## Start here

A few pages carry most of the weight. Reading them in this order is worth an
afternoon:

1. [The mental model](/guide/concepts/mental-model) — the principles the API
   follows and the guarantees they provide
2. [Which primitive should I use?](/guide/concepts/choose-primitive) — the
   six-way decision you make constantly
3. [Anatomy of a primitive](/guide/concepts/primitive-anatomy) — the shape all
   six share
4. [Generators and `yield*`](/guide/concepts/generators) — the tracking channel
   everything is built on
5. [Insertions](/guide/concepts/insertions) — how behaviour is composed
6. [Contracts: four questions](/guide/concepts/contracts) — what anything
   gives, fails with, needs and waits for, and where each is answered

## Project setup

[Create a CraftTS project](/guide/create-project) — interactive and
non-interactive starters, configuration options, and first checks

## By topic

### Managing state

[Local state](/guide/state/local-state) ·
[State machines](/guide/state/state-machines) ·
[query](/guide/state/server-state) ·
[Mutations](/guide/state/mutations) ·
[queryParams](/guide/state/url-state) ·
[pathParams](/guide/state/url-state#path-parameters) ·
[asyncProcess](/guide/state/async-process) ·
[Collections](/guide/state/collections) ·
[Persistence](/guide/state/persistence) ·
[Selecting](/guide/state/select) ·
[Reacting to mutations](/guide/state/react-on-mutation) ·
[Schema validation](/guide/state/schema-validation)

### Structuring the app

[craftService](/guide/app/craft-service) ·
[Service scopes](/guide/app/service-scopes) ·
[Shaping the public API](/guide/app/expose-api) ·
[Abstract services](/guide/app/abstract-services) ·
[App start](/guide/app/app-start) ·
[Lazy services](/guide/app/lazy-services)

[Server functions](/guide/app/server-functions) ·
[File uploads](/guide/app/file-uploads) ·
[Forms without JavaScript](/guide/app/forms-without-javascript) ·
[Content Security Policy](/guide/app/content-security-policy)

### Recommended approaches

[Inject at the point of use](/guide/patterns/inject-at-point-of-use)

### Routing and type-safe DI

[Setup](/guide/routing/setup) ·
[CLI automation](/guide/routing/automation) ·
[Oxlint rules](/guide/routing/oxlint-rules) ·
[Route providers](/guide/routing/route-providers) ·
[Guards](/guide/routing/guards) ·
[Exception handling](/guide/routing/exception-handling) ·
[Pending UI](/guide/routing/pending-ui) ·
[Route load errors](/guide/routing/route-load-errors) ·
[Fixed URL routing with hashes](/guide/routing/hash-location) ·
[Leaving a page, scroll and search params](/guide/routing/navigation-behaviour) ·
[Scaling routes](/guide/routing/scaling)

### Components and templates

[Components](/guide/components/) ·
[Fine-grained reactivity](/guide/components/fine-grained-reactivity) ·
[Progressive `forNode`](/guide/components/schedule-for) ·
[Directives and `.pipe(...)`](/guide/components/directives) ·
[Customization](/guide/components/customization) ·
[Content projection](/guide/components/content-projection) ·
[Styling a component](/guide/components/styles) ·
[Accessibility](/guide/components/accessibility) ·
[Composition boundaries](/guide/components/composition-boundaries)

### Forms

[Overview](/guide/forms/) ·
[Validators](/guide/forms/validation) ·
[Submitting](/guide/forms/submit) ·
[Nested forms](/guide/forms/nested)

### Testing

[Services](/guide/testing/services) ·
[Components](/guide/testing/components) ·
[Type-level tests](/guide/testing/type-level) ·
[Browser boundaries](/guide/testing/browser-boundaries) ·
[Architecture rules](/guide/testing/architecture) ·
[Craft graph vs Nx](/guide/testing/craft-graph-vs-nx)

### Reactivity utilities

[craftComputed](/guide/reactivity/craft-computed) ·
[craftEffect](/guide/reactivity/craft-effect) ·
[craftMethod](/guide/reactivity/craft-method) ·
[source$](/guide/reactivity/source) ·
[on$](/guide/reactivity/on)

### Going further

[SSR and hydration](/guide/advanced/ssr-hydration) ·
[Program operators](/guide/advanced/program-operators) ·
[Pattern matching](/guide/advanced/pattern-matching) ·
[Observability](/guide/advanced/observability)

### AI agents

[AI agents overview](/guide/ai/) ·
[Coding agents](/resources/ai-agents) ·
[MCP tools](/guide/ai/mcp-tools) ·
[Live page MCP](/guide/ai/dev-page) ·
[Send context to AI](/guide/ai/send-context-webhook)

## Looking for one symbol?

The [API index](/reference/) lists every export with a one-line description.
