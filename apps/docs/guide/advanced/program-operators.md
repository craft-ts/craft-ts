# Program operators

`.pipe(...)` composes, recovers and retries a [`craftGen`](/guide/concepts/generators)
program with Effect-inspired operators — without leaving the generator model.

**Use it when** a program should handle its own failures locally: retry a flaky
call, recover from one specific exception code and carry on.
**Not when** the failure should reach the route — let it propagate to
[route exception handling](/guide/routing/exception-handling) instead.

## Import

```typescript
import { catchTag, retry } from '@craft-ts/core';
import type { CraftProgramOperator, CraftRetryPolicy } from '@craft-ts/core';
```

## What it does

Every `craftGen` invocation is a **program**: a `yield*`-composable generator that carries three
typed channels:

- **`A`** — the success value returned through `yield*`
- **`E`** — the union of `craftException` codes it may short-circuit with (type-level only)
- **dependencies** — the craft service yields relayed to the surrounding driver

Invocations now expose `.pipe(...)`, which applies **program operators** left-to-right:

```typescript
const report =
  yield* loadSlowReport().pipe(
    catchTag('REPORT_EMPTY', function* () {
      return { generatedAt: 'n/a', totalUsers: 0 };
    }),
    retry({ times: 2, backoff: 'exponential', delayMs: 200 }),
  );
```

Existing code is untouched: `yield* myProgram(args)` without `.pipe` works exactly as before.

## Why it matters

Before operators, the **only** place a program's exception could be handled was the route
boundary (`handleExceptions`). Every reachable code forced a route-level handler, even when the
right answer was local ("fall back to an empty report", "retry the flaky call").

With `.pipe`:

- `catchTag` recovers a code **where the fallback is known** — the code leaves `E`, so the route
  no longer requires a handler for it
- `retry` re-executes the whole upstream chain on failure
- everything stays typed: `E` shrinks/grows through each operator, and route exhaustiveness keeps
  checking the **remaining** codes

## `catchTag(code, handler)`

Catches one exception code. The handler is a generator: its yields (craft services, nested
programs, `craftUntilSettled`) are relayed to the driver, so its dependencies stay tracked.

```typescript
const checkSubscription = craftGen(function* () {
  const { subscription } = yield* Billing();
  const current = yield* craftUntilSettled(subscription);
  return current.expired
    ? craftException({ _tag: 'SUBSCRIPTION_EXPIRED' })
    : current;
});

// In a route guard: SUBSCRIPTION_EXPIRED is recovered locally, so it is REMOVED
// from the route's exception union — `handleExceptions` does not need (and must
// not declare) a handler for it.
canActivate: function* () {
  return yield* checkSubscription().pipe(
    catchTag('SUBSCRIPTION_EXPIRED', function* () {
      return { plan: 'free', expired: true };
    }),
  );
},

// A route that holds on a query does not recover this way: the decision lives in
// the query's loader and the exception reaches `handleExceptions` (see
// /guide/routing/guards#hold-a-route-until-a-query-is-settled-holduntil).
```

Type effects:

- `E' = E \ code` plus whatever the handler itself may produce
- `A' = A | handler success value`
- the handler receives the caught exception: `_tag` and `payload` (there is no `code`)

The handler is written before the program is known, so its `payload` is typed only for the
exceptions the core raises itself (`CRAFT_PROMISE_REJECTED`, `CRAFT_LAZY_LOAD_ERROR`,
`CRAFT_ROUTE_LOAD_ERROR`). It is `unknown` for yours: narrow it before reading it.

A tag the program cannot raise is a **compile error** at the `.pipe` site, for `catchTag` and
for `retry({ while })`:

```typescript
// ⛔ compile error — 'NOT_FOUMD' is not a tag loadUser can raise
loadUser(userId).pipe(catchTag('NOT_FOUMD', fallback));
```

::: warning HTTP calls
`return yield* CraftHttpClient.get(…)` hands the request to the primitive, which raises its
exceptions after the program has returned: no operator can see them. Wrap the call in
`craftUntilSettled(…)` to raise them inside the program, then pipe it. A generic `HttpError`
(network, decoding) is rethrown as an error, not as an exception.
:::

A handler can also **re-enter** the exception channel by returning a `craftException` (the new
code is added to `E`):

```typescript
catchTag('HTTP_TIMEOUT', function* (exception) {
  const flags = yield* FeatureFlags();
  return (yield* flags.offlineMode())
    ? cachedFallback
    : craftException({ _tag: 'SERVICE_UNAVAILABLE' });
});
```

## `catchTag.exhaustive(handlerMap)`

Catches **every** reachable code through a map that must cover the program's exception union
exactly — a missing code or a handler for an unreachable code is a **compile error** at the
`.pipe` application site. Afterwards `E = never`.

```typescript
const user =
  yield* loadUser(userId).pipe(
    catchTag.exhaustive({
      NOT_FOUND: function* () {
        return GUEST_USER;
      },
      FORBIDDEN: function* () {
        const audit = yield* Audit();
        audit.report('forbidden-user-access');
        return GUEST_USER;
      },
    }),
  );
// `user` can no longer fail: E = never
```

```typescript
// ⛔ compile error — missing handler for 'FORBIDDEN'
loadUser(userId).pipe(
  catchTag.exhaustive({
    NOT_FOUND: function* () {
      return GUEST_USER;
    },
  }),
);

// ⛔ compile error — 'TEAPOT' is not a reachable code
loadUser(userId).pipe(
  catchTag.exhaustive({
    NOT_FOUND: function* () {
      return GUEST_USER;
    },
    FORBIDDEN: function* () {
      return GUEST_USER;
    },
    TEAPOT: function* () {
      return GUEST_USER;
    },
  }),
);
```

::: tip Where the check happens
The exception union is only known once the operator is applied to a program, so exhaustiveness is
verified at the `.pipe` call site — not when `catchTag.exhaustive({...})` is built. The handler
parameter is typed `AnyCraftException & { _tag }` (payload `unknown`): narrow the payload yourself
if you need it.
:::

## `retry(policy)`

Re-executes the program when it fails with a matched `craftException`, up to `times` extra
attempts, then rethrows. Each attempt **replays the whole upstream `.pipe` chain** from the source
invocation.

```typescript
canActivate: function* () {
  return yield* slowAccessGuard().pipe(
    retry({ times: 2, backoff: 'linear', delayMs: 250 }),
  );
},
```

```typescript
export type CraftRetryPolicy<Tag extends string = string> = {
  times: number; // max RE-executions after the initial attempt
  while?: Tag[]; // only retry these tags (all when omitted), checked at `.pipe`
  backoff?: 'none' | 'linear' | 'exponential';
  delayMs?: number; // 'none' → flat, 'linear' → delayMs * attempt,
  //                   'exponential' → delayMs * 2^(attempt-1)
  schedule?: CraftTemporalSchedule; // replaces times/backoff/delayMs when given
};
```

Notes:

- `E` and `A` are unchanged — retry may exhaust and rethrow the same exception
- a non-zero `delayMs` suspends between attempts (an internal await-request), so it needs an
  async driver: a route chain or a primitive loader. In a purely synchronous context the usual
  await-not-supported behaviour of that driver applies
- only re-invocable programs can be retried (a `craftGen` invocation or a `.pipe` stage); passing
  a hand-built bare generator raises an explicit error on the first needed retry

## Programs inside `query` / `mutation` / `asyncProcess` loaders

The three primitives drive their generator loaders with the same async pump as route guards, so
loaders can suspend on `craftUntilSettled` and compose programs:

<<< @/tests/snippets/guide/advanced/program-operators/program-operators.spec.ts#loader

An **uncaught** program exception does not crash the loader: it feeds the primitive's exception
channel, which a consuming service reads here —

<<< @/tests/snippets/guide/advanced/program-operators/program-operators.spec.ts#read

— and the loader's reachable program exceptions are folded into the primitive's typed
`exception()` union.

## Custom operators

An operator is just a function from one program generator to another. Type yours with
`CraftProgramOperator`:

```typescript
import type { CraftProgramOperator } from '@craft-ts/core';

// Measures the program duration; passes everything else through unchanged.
const timed =
  (label: string): CraftProgramOperator<unknown, unknown, unknown, unknown> =>
  (program) =>
    (function* () {
      const start = performance.now();
      try {
        return yield* program;
      } finally {
        console.debug(`${label}: ${performance.now() - start}ms`);
      }
    })();
```

Guidelines:

- always consume the received program with `yield*` (a generator that is never driven does
  nothing)
- relay foreign yields untouched so dependency tracking keeps working
- let `CraftGenShortCircuit` propagate unless handling exceptions is the operator's purpose

## How it behaves

- Operators are plain generator wrappers: no driver knows about them, and `E` travels only at the
  type level (the runtime signal is a thrown `CraftGenShortCircuit`)
- `.pipe` folds left-to-right; each stage is itself a program, so operators after it can replay it
  (that is how `retry` after `catchTag` re-runs the recovery too)
- `catchTag.exhaustive` rethrows a code outside its typed map (runtime safety net for exceptions
  that escaped the types)

## See Also

- [`craftGen`](/guide/concepts/generators) — building programs
- [`Route Guards`](/guide/routing/guards) — where guard programs run
- [`Exception Handling`](/guide/concepts/exceptions) — the route-boundary
  counterpart (`handleExceptions`)
- [`query`](/guide/state/server-state) — loaders as programs
