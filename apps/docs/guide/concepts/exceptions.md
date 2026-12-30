---
description: "Declared failures are returned as values with a code, so the set of failures to handle is part of the type."
---

# Exceptions as values

A declared failure is a **value you return**, not something you throw. It travels
through types instead of escaping through the stack — so the compiler can see it,
follow it, and tell you when nobody handled it.

That is the whole idea, and it rests on a line most codebases leave blurry:

- an **exception** is a failure you declared, expect, and intend to handle —
  "this email is taken", "the session expired", "that id is malformed";
- an **error** is everything else — the unexpected kind, which should surface
  loudly rather than be silently absorbed.

A `try/catch` tells you nothing about what it might catch. A returned
`craftException` carries its code and payload all the way to whoever handles it,
and the set of reachable codes is a **type** — which is what makes exhaustive
checking possible at all.

## Declaring one

```typescript
import { craftException } from '@craft-ts/core';

craftException({ _tag: 'TITLE_REQUIRED' }, { received: payload.title });
```

The first argument carries the `_tag` (and an optional `scope`); the second is a
free-form **payload**, whose type flows all the way to whoever handles it.

## Where they come from

An exception is a **returned value**, not a thrown one. Return it from the place
that detects the failure and the rest of the pipeline stops on its own:

```typescript
const createTask = yield* mutation('createTask', {
  // rejected before any request is sent — the loader never runs
  method: (payload: { title: string }) =>
    payload.title.trim().length === 0
      ? craftException({ _tag: 'TITLE_REQUIRED' }, { received: payload.title })
      : payload,

  loader: function* ({ params }) {
    return yield* CraftHttpClient.post(({ response }) => ({
      url: '/api/tasks',
      payload: params,
      success: response<Task>(),
      // recognised from the response
      exceptions: [
        function* ({ status }) {
          if (!(yield* status(409))) return;
          return craftException({ _tag: 'TITLE_ALREADY_EXISTS' });
        },
      ],
    }));
  },
});
```

A `mutation` loader written as a generator that also returns a promise cannot
`return craftException(…)` itself (TS2769); move the rule into a `craftGen` and
return it with `yield*` — see
[Rejecting bad input](/guide/state/mutations#rejecting-bad-input-and-reading-exceptions).

Guards, matchers and the queries a route holds on (`holdUntil`) raise them the same way — see
[Route guards](/guide/routing/guards).

## Propagating through a shared utility

The interesting case isn't one primitive failing — it's a rule that lives in one
place and travels. Wrap it in a [`craftGen`](/guide/concepts/generators) and it
becomes a reusable unit that **short-circuits its callers**:

```typescript
import { craftException, craftGen, craftUntilSettled } from '@craft-ts/core';

// one business rule, declared once
export const loadReport = craftGen(function* () {
  const reportRef = yield* Report();
  const report = yield* craftUntilSettled(reportRef);

  return report.totalUsers === 0
    ? craftException({ _tag: 'REPORT_EMPTY' })
    : report;
});
```

Consumers just `yield*` it. If the rule rejects, everything after the yield is
skipped — no `if (result.isError)` at each level:

```typescript
const { ReportFacade } = craftService(
  { name: 'ReportFacade', providedIn: 'global' },
  function* () {
    const report = yield* loadReport(); // narrowed: never the exception
    yield* craftExpose('total', report.totalUsers);
  },
);
```

`report` is the success value only. The exception left through the generator
channel, and — this is the point — **`REPORT_EMPTY` is now part of
`ReportFacade`'s reachable codes.** It keeps travelling up until someone deals
with it.

### Stopping the propagation

Two ways, and the difference matters:

**Recover locally** with `catchTag`, and the code **leaves the union** — nobody
upstream has to know about it:

```typescript
const loadReportOrEmpty = loadReport().pipe(
  catchTag('REPORT_EMPTY', function* () {
    return { totalUsers: 0, generatedAt: null };
  }),
);
```

**Let it reach the route**, and `handleExceptions` must have a handler for it —
the compiler says so. That's the right choice when the failure should change what
the user sees, rather than being papered over with a default value. A route that
holds on a query (`holdUntil`) has no other way: the decision « an empty report is
an error » lives in the **loader of the query**, so every consumer sees it, and
the exception arrives in `handleExceptions` with no fallback value in between —
see [Hold a route until a query is settled](/guide/routing/guards#hold-a-route-until-a-query-is-settled-holduntil).

::: tip Composition rule
When several utilities are composed, the **first exception wins** — the rest of
the program doesn't run. See [Program
operators](/guide/advanced/program-operators) for `catchTag` and `retry`.
:::

Working example: the `slow-page` demo raises `REPORT_EMPTY` from the loader of the
report query, holds the route on that query, and renders a dedicated component from
the route's `REPORT_EMPTY` handler —
[slow-page.routes.ts](https://github.com/craft-ts/craft-ts/blob/main/apps/demo/src/app/examples/routes/slow-page/slow-page.routes.ts).

## Reading them

Every async primitive exposes its exceptions **split by origin**, and typed from
the codes you declared:

```typescript
yield* createTask.hasException(); // boolean

(yield* createTask.exceptions()).params?.TITLE_REQUIRED; // rejected by `method`

const failure = (yield* createTask.exceptions()).loader; // produced by the request
// with CraftHttpClient the union also holds `HttpError`: narrow on `_tag`
if (failure?._tag === 'TITLE_ALREADY_EXISTS') {
  failure.TITLE_ALREADY_EXISTS; // the payload
}
```

The origin matters: `params` means nothing left the browser, `loader` means the
server was involved. The union is closed, so the compiler knows
`TITLE_ALREADY_EXISTS` exists and that `TITLE_TOO_LONG` doesn't.

`queryParams` follows the same shape with a `parse` origin for decode failures.

## Handling them

Where you handle an exception depends on how far it needs to travel:

| The failure concerns…      | Handle it…                                                               |
| -------------------------- | ------------------------------------------------------------------------ |
| One primitive's own UI     | Read `exceptions()` where you render it                                  |
| A form's submission        | [`insertFormSubmit`](/guide/forms/submit) — reshape the mutation's codes |
| Whether a route can render | [Route exception handling](/guide/routing/exception-handling)            |
| Nothing in particular      | Let it be an error — the global error component catches it               |

## An unhandled exception doesn't just disappear

This is the rule that ties the whole system together, and it is easy to miss.

When a component's factory — or one of its providers — can raise a
`craftException`, that code becomes part of the component's **initialization
exceptions**. It stays attached to the component until something handles it.

An exception that can only surface **when a method is called** is not an
initialization exception. Initialization is what the service generator runs while
it is built, so what counts depends on **when the loader runs**:

| Primitive                                   | Its loader runs…                  | Counted |
| ------------------------------------------- | --------------------------------- | ------- |
| `query` / `asyncProcess` driven by `params` | when the params resolve, on mount | yes     |
| `mutation`, `insertFormSubmit`              | on `mutate`                       | no      |
| `asyncProcess` / `query` with a `method`    | on `method` / `call`              | no      |
| `asyncProcess` driven by a source           | on each emission                  | no      |

A `mutation` loader (`STORAGE_FULL`, `INVOICE_REJECTED`…), an `asyncProcess`
`method` and a `query` `method` therefore do not reach the component or its route.
Read their exceptions where the outcome is read — `exceptions()`,
`settled(...)` — and handle them there. A `query` driven by a source cannot be
told apart from a `params` query by its type, so its codes stay counted.

```typescript
// Before: the route needed a handler that could never run.
craftRoute('files', { ...loadFilesPage }, {
  STORAGE_FULL: craftExceptionHandler(function* ({ globalError }) {
    return globalError();
  }),
});

// After: STORAGE_FULL is not an initialization exception; no route handler.
craftRoute('files', { ...loadFilesPage });
```

Most of the time what you want is a **fallback to render**, which is
`catchNode.exhaustive`:

```typescript
const Restricted = MyRestrictedComponent.pipe(
  withProviders(() => [provideRestrictedData(/* … */)]),
  catchNode.exhaustive({
    NO_ACCESS: () => p('You do not have access to this data.'),
  }),
);
```

Here the failure comes from a provider, before the template exists — so there is
no source block to preserve and the fallback renders alone. When the source
_does_ exist and should stay visible, use the object form:

```typescript
catchNode.exhaustive({
  NO_ACCESS: { render: () => p('Restricted'), showSource: true, position: 'after' },
});
```

Reach for `catchTag.exhaustive` only when the reaction is **logic** and produces
no DOM — logging it, notifying a service:

```typescript
catchTag.exhaustive({
  NO_ACCESS: function* () {
    yield* ToastService.show(() => 'No access');
  },
});
```

Every handler must do that work. An empty generator or a bare `return;` only
removes the exception from the component/route contract; it does not show the
user what failed. The `craft-ts/require-catch-tag-exhaustive-reaction` Oxlint
rule rejects both patterns. If a primitive exposes the error through
`exceptions()`, `matchNode.exhaustive` can render each case directly. If the
component must handle its initialization exception with `catchTag`, make the
handler perform a real action that updates the view model so the template can
show the result. Use `catchNode.exhaustive` for an initialization fallback.

An exception raised by an event handler (a `click`, a node directive, an
`Output`) is caught **in that handler**, with `catchTag`. The handler runs
outside of the rendering, so no `catchNode` receives it, and a component that
leaves it uncaught does not compile. A handler cannot wait either: to run an
asynchronous program, call a method that starts a `mutation` and read its
`exceptions()`.

Before — all four HTTP errors are swallowed, so the component cannot tell the
user what happened:

```ts
catchTag.exhaustive({
  TransientHttpError: function* () { return; },
  HttpError: function* () { return; },
  HttpResponseDecodeError: function* () { return; },
  SearchHttpError: function* () { return; },
});
```

After — each handler records a user-facing message, and the template displays
that message as an alert:

```ts
catchTag.exhaustive({
  TransientHttpError: function* () {
    yield* SearchView.showSearchFailure('The search is still unavailable after retries.');
  },
  HttpError: function* () {
    yield* SearchView.showSearchFailure('The HTTP request failed. Try again shortly.');
  },
  HttpResponseDecodeError: function* () {
    yield* SearchView.showSearchFailure('The search service returned unreadable data.');
  },
  SearchHttpError: function* () {
    yield* SearchView.showSearchFailure('The search service rejected this request.');
  },
});

ifNode(searchQuery.hasSearchError, () =>
  p({ role: 'alert' }, searchQuery.searchFailureMessage),
);
```

Either way, handling a code at the component **removes it** from the component's
contract and from the route's. Whatever you don't handle is **residual**, and it flows up
into the route's exception union — where `handleExceptions` must cover it:

```
component + providers
        ↓  (codes not handled by .pipe)
   residual exceptions
        ↓
route exception union  ──  handleExceptions must be exact
```

At the route, the check is exhaustive **in both directions**: a reachable code
with no handler is a type error, and a handler for a code nothing can produce is
a type error too.

::: warning Where the compile error actually appears
Today the enforcement is at the **route**, not at the component. The variadic
component `.pipe(...)` overload is deliberately kept permissive to avoid
excessive TypeScript instantiation depth, so an unhandled code there is rejected
by **runtime** dispatch rather than by the compiler. The compile-time proof is
[`assertExhaustiveRouteExceptions(routes)`](/guide/routing/exception-handling#exhaustiveness).

Practical consequence: a component rendered outside any route — in a test, or
nested inside another component — gets no compile-time reminder. Handle its
codes explicitly.
:::

Three utilities do the handling, and which one you want depends on whether the
result is logic or DOM:

| Utility                | Handles in | Produces                                                  |
| ---------------------- | ---------- | --------------------------------------------------------- |
| `catchNode.exhaustive` | template   | a fallback around a source block — **the default choice** |
| `matchNode.exhaustive` | template   | a fallback rendered from an exception value or signal     |
| `catchTag.exhaustive`  | logic      | nothing renderable — call a service, log, …               |

Details on [Customization](/guide/components/customization#choosing-an-exception-utility).

## Why exhaustiveness is worth the ceremony

Because the set of reachable codes is a **type**, the compiler can compare it
against the set you handled. At the route level that comparison is an assertion
you place once per collection:

```typescript
assertExhaustiveRouteExceptions(demoRoutes);
```

A code that can be produced but isn't handled is a compile error. So is a
handler for a code nothing produces. Add a `craftException` to a guard six months
from now and the routes file tells you exactly which routes must decide what to
do about it.

The assertion itself is an unused call unless it stays in the file.
[Architecture tests](/guide/testing/architecture#assertroutediproofs) fail if a
collection omits it.

## Pitfalls

**Throwing instead of returning.** A thrown value is an _error_: it bypasses the
typed union and lands in the global error path. Return the `craftException`.

In the loader or the stream of a `query`, a `mutation` or an `asyncProcess`, the
thrown value goes to `CraftErrorHandler`, once, as it was thrown (`console.error`
by default). `status()` reads `'exception'` and `exceptions()` stays empty. A
thrown `craftException` is an error like any other thrown value. Nothing is
reported for an attempt that was replaced, cancelled or destroyed. Code that
reads `settledValue()` of the failed source still receives the error too.

A debug session records both kinds of failure, and its replay
[restores them](/guide/ai/recording-and-privacy#what-is-recorded).

**Reusing one code for two meanings.** The code is the identity the handlers
match on. Two different failures deserve two codes, with payloads carrying the
detail.

## See Also

- [Route exception handling](/guide/routing/exception-handling)
- [Architecture rules](/guide/testing/architecture) — `assertRouteDiProofs` keeps the exhaustiveness assert in place
- [query](/guide/state/server-state) — typed HTTP exception matchers
- [Form exception handling](/guide/forms/exceptions)
