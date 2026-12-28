---
description: What CraftTS ships today, what is experimental, what is missing, and what the compiler checks and under which condition.
---

# Status and limits

Checked on 28 December 2026 against CraftTS 0.21.0. CraftTS is **pre-1.0**: a
minor version can change the API.

## Releases and support

- Releases come often: 0.14.0 on 16 December 2026, 0.21.0 on 27 December 2026, several of them with breaking changes. [Changelog](https://github.com/craft-ts/craft-ts/blob/main/CHANGELOG.md)
- Each breaking change is listed with what to change. [Migration](/resources/migration)
- One main maintainer: fixes, releases and answers depend on one person's time. [Repository](https://github.com/craft-ts/craft-ts)
- No long-term support policy is published. [Releases](https://github.com/craft-ts/craft-ts/releases)
- Node.js 24.11 or later, and TypeScript 6 for `@craft-ts/dev-tools`. [Create a project](/guide/create-project)

## What is there

"Available" means shipped and documented. It does not mean the API is frozen.

| Area                                           | Status       | Details                                                                     |
| ---------------------------------------------- | ------------ | --------------------------------------------------------------------------- |
| Components, state, services, server data       | Available    | [Guide](/guide/)                                                            |
| Routing with a compile-time provider check     | Available    | [Routing setup](/guide/routing/setup)                                       |
| Forms                                          | Available    | [Forms](/guide/forms/)                                                      |
| Server rendering and full-page hydration       | Available    | [SSR and hydration](/guide/advanced/ssr-hydration)                          |
| Internationalisation                           | Available    | [i18n](/guide/i18n/)                                                        |
| Deployment tooling, static generation included | Experimental | [Deployment](/guide/deployment/)                                            |
| Type-level testing assertions                  | Experimental | [Type-level tests](/guide/testing/type-level)                               |
| Hot module replacement                         | Not there    | [A save reloads the page](/guide/create-project)                            |
| Streaming SSR, resumability, islands           | Not there    | [Current scope](/guide/advanced/ssr-hydration#current-scope)                |
| Published DevTools extension                   | Not there    | [Build it yourself; it is read only](/guide/advanced/devtools-extension)    |
| Data table and date picker in `@craft-ts/ui`   | Not there    | [Available components](/guide/style/ui)                                     |
| Image optimisation component                   | Not there    | Write the `img` attributes yourself                                         |
| Optional injection in the public API           | Not there    | [Dependency-injection diagnostics](/guide/diagnostics/dependency-injection) |

## Known limits

- A new `mutation` call does not stop the loader already running: its result is replaced, its work goes on. [Mutations](/guide/state/mutations)
- Forms have no built-in field debounce. [Forms](/guide/forms/)
- `insertForm` takes eight insertions at most. Combine more inside one of them. [Forms](/guide/forms/)
- `insertQueryPipe` does not type on a query with an `identifier`, or with `params` that can be `undefined`. Write `(context) => craftPipe(context, …)` instead. [Insertion pipes](/guide/concepts/insertion-pipes)
- A reordered row keeps the focus only where the browser has `moveBefore`. [Components](/guide/components/)
- Every locale has to be listed up front: a fully lazy catalogue does not type yet. [i18n runtime](/guide/i18n/runtime)
- Some wrong HTML attributes compile, such as `disabled: 'non'` or a misspelled `clik`. [Components](/guide/components/)
- Mounting a whole page is about four times slower than Solid in our measurement. Nothing is measured against Angular. [Benchmarks](/resources/benchmarks)

## What the compiler checks, and when

A missing provider is a type error **when the route has its proof**: a
`CanRun` alias over `RouteCheckedDI`, or over `ValidateCascadeRoutesFile` for a
whole route file. [Routing setup](/guide/routing/setup)

It is not a type error in these cases:

- **The proof is absent or commented out.** TypeScript says nothing and the failure waits for run time. `assertRouteDiProofs` requires the proof; a project made by `craft create` runs it. [Route DI proofs](/guide/testing/architecture/route-di-proofs)
- **A service is read with `craftUse` inside an ordinary callback.** It compiles, renders, and fails when the callback runs. The lint rules refuse it: `require-craft-method-for-yieldable-callback` and `require-yieldable-template-method` report an error, `no-craft-use` a warning. [Oxlint rules](/guide/routing/oxlint-rules)
- **Two services have the same name.** The proof matches names, so it accepts the wrong one, and the page fails when it starts. `assertRuntimeEntityNamesUnique`, part of the default architecture report, forbids the duplicate. [Unique runtime names](/guide/testing/architecture/runtime-entity-names)

Very large route collections have a second condition: beyond about 300 routes
in one collection, split the proof. TypeScript can also give up on part of a
very large type without an error. [Scaling routes](/guide/routing/scaling)
