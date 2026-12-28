---
layout: home

hero:
  name: '@craft-ts'
  text: 'The frontend framework your compiler understands'
  tagline: CraftTS is an open-source TypeScript framework for web apps. Components, state, services and routes declare what they depend on, so on a checked route a missing provider or an unhandled failure is a type error, not a production bug.
  note: 'Pre-1.0: the API can still change.'

  image:
    src: /assets/craft-ts-logo.png
    alt: craft-ts logo

  actions:
    - theme: brand
      text: Get started
      link: /guide/create-project
    - theme: alt
      text: Try online
      link: https://stackblitz.com/fork/github/craft-ts/craft-ts-demo/tree/main?file=src%2Fapp%2Fexamples%2Fcart%2Fcart-page.ts&initialpath=%2Fcart
    - theme: alt
      text: GitHub
      link: https://github.com/craft-ts/craft-ts

features:
  - title: Forget a provider, get a type error.
    details: On a route with its proof, the type check shows that the page gets the services it needs.
    link: /guide/routing/setup
  - title: Failures are part of the type.
    details: A declared failure is returned, not thrown, and each route handles the ones it can produce.
    link: /guide/concepts/exceptions
  - title: One shape for every kind of state.
    details: Local state, server data, mutations and URL params share a name, a config and insertions.
    link: /guide/concepts/choose-primitive
  - title: Only the binding that read it updates.
    details: A signal read in a binding refreshes that text or attribute, not the whole template.
    link: /guide/components/fine-grained-reactivity
  - title: Architecture rules you can test.
    details: Keep checkout away from admin with a Vitest assertion on the static graph of your app.
    link: /guide/testing/architecture
  - title: Readable by coding agents.
    details: Agents query the same graph, drive the running page in development and replay recorded sessions.
    link: /guide/ai/
---

State that stays in a component is declared there:

<<< @/tests/snippets/home/counter.ts#home-counter

When state is shared, it becomes a service:

<<< @/tests/snippets/home/cart-page.ts#home-cart

Remove `provideCart()` and the route check fails:

```text
Type '["Missing provider for the cart service in component: cart. Fix: withProviders(() => [provideCart()])"]'
does not satisfy the constraint 'true'.
```

This applies to a route that has its
[proof](/resources/status#what-the-compiler-checks-and-when).

Also included: [forms](/guide/forms/),
[events](/guide/reactivity/from-event-to-source),
[SSR](/guide/advanced/ssr-hydration), [i18n](/guide/i18n/),
[accessibility](/guide/components/accessibility),
[CSP](/guide/app/content-security-policy), [tests](/guide/testing/components),
[measurements](/resources/benchmarks) and [the limits](/resources/status).
Coming from Angular? See [CraftTS and Angular](/resources/angular).

---

## Packages

The toolkit is split into focused packages. Coding agents should start from
[`llms.txt`](https://craft-ts.github.io/craft/llms.txt) and the
[coding agents](/resources/ai-agents) guide.

| Package                                                                    | Purpose                                                             |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [`@craft-ts/core`](https://www.npmjs.com/package/@craft-ts/core)           | Reactive primitives, services, forms, routing and testing utilities |
| [`@craft-ts/component`](https://www.npmjs.com/package/@craft-ts/component) | Selectorless functional components and typed hyperscript templates  |
| [`@craft-ts/dev-tools`](https://www.npmjs.com/package/@craft-ts/dev-tools) | Codemods, generators, CLI commands and Oxlint rules                 |
| [`@craft-ts/mcp`](https://www.npmjs.com/package/@craft-ts/mcp)             | MCP server, Agent Skills and `llms.txt` helpers for coding agents   |

<AuthorNote />

CraftTS is open source and complete without it. CraftTS Cloud, a hosted service
for session replay and insights, is not built yet.
[Join the waitlist](/resources/cloud).
