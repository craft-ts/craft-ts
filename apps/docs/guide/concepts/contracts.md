# Contracts: four questions

Everything Craft builds — a program, a service, a resource, a stream, a
component, a route — answers the same four questions to whoever uses it:

| Question                | Word                | Who answers for it                                           |
| ----------------------- | ------------------- | ------------------------------------------------------------ |
| What does it give?      | **success**         | nobody: it is what you get                                   |
| How can it fail?        | **exceptions**      | `catchTag`, `catchNode`, a route's `handleExceptions`        |
| What does it need?      | **requirements**    | `withProviders`, a route's providers, the application config |
| What is it waiting for? | **pending sources** | `pendingNode`                                                |

The first is a value. The other three are **obligations**: each one travels up,
from what you wrote to whatever uses it, until a **boundary** takes it. An
obligation nothing took is a compile error.

That is the whole model. The four answers together are the **contract** of the
thing, and one type reads it whatever the thing is:

<<< @/tests/snippets/guide/concepts/contracts/contract.spec.ts#program

If you know Effect, this is `Effect<A, E, R>` with a fourth field. The
differences are [at the end of this page](#coming-from-effect).

## `yield*` is how a contract travels

A generator that delegates to another one with `yield*` takes over its
obligations: its exceptions and requirements join the ones the caller already
has. Nothing has to be declared, and nothing can be forgotten — it is the type
of the generator.

A boundary is the opposite move: it takes an obligation off the contract.
`catchTag` takes one exception code, and leaves everything else as it was:

<<< @/tests/snippets/guide/concepts/contracts/contract.spec.ts#compose

So reading code comes down to two things: what each `yield*` adds, and what
each boundary takes.

## One boundary per obligation

| Obligation     | Raised by                                                             | Taken by                                                                                                           | Checked                                                                                               |
| -------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| exception      | returning a `craftException`, delegating to a program that can fail   | `catchTag` on a program or a stream; `catchNode` in a template; `handleExceptions` on a route                      | by `craftComponent` for a template; by `craftRoute` and `assertExhaustiveRouteExceptions` for a route |
| requirement    | yielding a service declared `providedIn: 'toProvide'` or `'abstract'` | `withProviders` on a component; `providers` or `.withProviders(...)` on a route; the providers of `craftAppConfig` | where you ask: `RouteCheckedDI` with `CanRun`, next to the route                                      |
| pending source | reading `settledValue`, or `settled(resource)` in a `craftComputed`   | `pendingNode` around the template that renders it                                                                  | by `craftComponent`                                                                                   |

A service that is `providedIn: 'global'` is nobody's to provide: yielding it
adds a dependency, not a requirement.

See [Exceptions as values](/guide/concepts/exceptions),
[Route exception handling](/guide/routing/exception-handling),
[Route providers](/guide/routing/route-providers) and
[Routing setup](/guide/routing/setup) for each boundary in detail.

## A resource holds what it could not give

`query`, `mutation` and `asyncProcess` do not fail and do not make you wait:
they **hold** the exception and the loading state, as values you can read
(`exception()`, `status()`). That is why a service that owns a query has no
exception of its own.

Reading `settledValue` — or `yield* settled(resource)` in a `craftComputed` —
is what puts both back in the flow: the reader gives a real value, and in
exchange it can fail and it waits. The contract of the computed says so:

<<< @/tests/snippets/guide/concepts/contracts/contract.spec.ts#resource

A resource also has requirements: the services its `params`, `method` and
`loader` yield. They reach the service that owns it, like any other `yield*`.

## A component is where obligations are met

A template that renders `Profile.welcome` inherits its two obligations, and
`craftComponent` refuses it until a `pendingNode` covers the source and a
`catchNode` covers the codes. What is left on the component is what only
something above it can answer — its requirements:

<<< @/tests/snippets/guide/concepts/contracts/contract.spec.ts#component

Providing `Profile` on the component also makes the component the one that
creates it, query included. What that scope can fail with becomes the
component's **initialization exceptions**: they are for a
`catchTag.exhaustive` or a `catchNode.exhaustive` piped on the component, or
for the route that mounts it. See
[Choosing an exception utility](/guide/components/customization#choosing-an-exception-utility).

A component keeps two more obligations for its parents, with the same rule and
their own boundary: the **inputs** the caller passes, and the `heading()` a
parent wraps in a `headingSection`. See
[Composition boundaries](/guide/components/composition-boundaries).

## A route is the last boundary before the application

A route can provide services and has to handle the exceptions that reach it.
`CraftRouteOf` picks one route of a collection so that the same readers apply:

<<< @/tests/snippets/guide/concepts/contracts/contract.spec.ts#route

The requirements of a route are what its component is still missing **and**
what its guards, resolver, exception handlers and providers yield, less what
the route and its parents provide. A route mounted by `loadChildren` is picked
by its full path, the one `META_DATA` lists: `'team/:teamId/users'`.

`RequirementsOf` tells you what is left; `RouteCheckedDI` is still what turns a
requirement nobody provides into a compile error.

## The readers

All of them are types exported by `@craft-ts/core`. They read; they change
nothing.

| Reader                  | Answers                                                         |
| ----------------------- | --------------------------------------------------------------- |
| `ContractOf<T>`         | the four answers at once, exceptions by code — the one to hover |
| `SuccessOf<T>`          | what it gives                                                   |
| `ExceptionsOf<T>`       | the exceptions it can fail with, payload included               |
| `ExceptionCodesOf<T>`   | their `_tag`s: what a `catchTag` names                          |
| `RequirementsOf<T>`     | the names of the services still to provide                      |
| `PendingSourcesOf<T>`   | the names of the async sources still to cover                   |
| `CraftRouteOf<R, Path>` | one route of a `craftRoutes` collection, for the readers above  |

What `T` can be, and where the answer is read from:

| Kind             | `T`                                                   | Notes                                                                                                |
| ---------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| program          | a `craftGen` factory or invocation, any `function*`   | a bare generator still _returns_ its exceptions; they are counted                                    |
| service          | `typeof Session`                                      | success is its API; it requires itself when it is `toProvide`                                        |
| service shortcut | `typeof Profile.welcome`                              | the member it designates, plus the service to provide                                                |
| reactive value   | a `state`, a `craftComputed`, `resource.settledValue` | success is what it reads                                                                             |
| resource         | the ref of a `query`, `mutation`, `asyncProcess`      | read through its `settledValue`; with an `identifier`, through what `selectOrCreate(id)` hands back  |
| stream           | a `CraftStream`                                       | success is what it emits — a `craftException` it emits is a value, one it fails with is an exception |
| component        | a `craftComponent`, a `loadCraftComponent` fragment   | exceptions are the codes no `catchTag` / `catchNode` of the component took                           |
| route            | `CraftRouteOf<typeof routes, 'path'>`                 | requirements are what its parents still have to provide                                              |

A value typed `any` answers `unknown` everywhere: nothing can be said about it.

## Words

The same words are used across the documentation and the error messages.

- **Contract** — the four answers of one thing.
- **Success** — what it gives once nothing stands in the way.
- **Exception** — a failure you declared and returned with `craftException`.
  An _error_ is the unexpected kind: it is thrown, and it is in no contract.
- **Dependency** — anything a generator yields, global services included.
- **Requirement** — a dependency somebody still has to provide.
- **Provider** — what answers a requirement.
- **Missing provider** — a requirement that reached the top with no provider;
  what `RouteCheckedDI` reports.
- **Pending source** — an async source a template has to cover, by its name.
- **Boundary** — the place that takes an obligation off a contract.

## Coming from Effect

`ContractOf` reads like `Effect<A, E, R>`: success is `A`, exceptions are `E`,
requirements are `R`. `AsEffect`, from `@craft-ts/effect`, projects a program
onto `Effect<A, E>` when you want that exact notation — see
[Effect](/guide/advanced/effect) for the integration. Four things differ:

- **There is no wrapper type.** You write a plain `function*`; the contract is
  read off its type instead of being the type you write.
- **There are more than three obligations.** Waiting is one too, and a
  component adds inputs and headings. Each has its boundary.
- **A requirement is a name.** `RequirementsOf` answers `'Session'`, the name
  a provider is registered under, not a service type.
- **A service's API is what it yields**, not what it returns: its success is
  the set of named primitives its factory declared.

## See Also

- [The mental model](/guide/concepts/mental-model)
- [Generators and `yield*`](/guide/concepts/generators)
- [Exceptions as values](/guide/concepts/exceptions)
- [Type-level tests](/guide/testing/type-level)
