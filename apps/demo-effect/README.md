# EffectTS + CraftTS demo

Application dedicated to concrete EffectTS and CraftTS integration examples.

## Serve

From the repository root:

```bash
npx nx serve demo-effect
```

The application starts at `http://localhost:4201` and presents a small
mocked users-and-access journey. The Effect bridge is installed globally in
`src/app/app.config.ts`; loaders return their `Effect<A, E, R>`.

The home page (`/`) demonstrates a support agent consulting a user profile.
The business outcomes are a found profile, a missing profile, an expired
session and a technical database failure. Typed Effect errors and defects are
kept distinct.

The `/access` example checks a user's access level through a shared mocked
`AccessPolicyService`. The component only calls `checkUserAccess`; the
application Layer satisfies the service requirement.

The `/team` example loads a mocked team overview. Its business operation uses
the global session Layer from `app.config.ts` and the route-scoped team Layer
from the route's `providers`. The query returns a `TeamOverview`, not the
services used to build it.

The `/effect-function` example runs a standalone `getData` Effect program from a
`queryEffect` loader. `getData` yields the `Database` capability directly; the route
provides its in-memory Layer. The demo intentionally delays and fails the connection so
the template shows the `asyncStateNode` loading state first, then renders the typed
`DatabaseConnectionError`.

The `/sync-members` example also exposes the synchronous cart-total Effect
program as a callable Craft method through `methodEffect`, alongside
`computedEffect` and `queryEffect`.

Use `queryEffect`, `mutationEffect`, and `asyncProcessEffect` at the boundary
between an Effect domain and a Craft primitive whose work **suspends**: only
`loader` may run a suspending Effect.

For business calculations that never suspend, declare the member with `SyncOp`
and use `computedEffect` (a value, like `craftComputed`) or `syncEffect(...)` in
a `params`, a `craftMethod` or a `state` updater. See the `sync-members` route.
The Effect ESLint rule keeps every undeclared Effect out of those callbacks.
There is intentionally no `stateEffect`.
Direct
`runEffect(effect)` remains available for low-level cases and allows an
explicit `assertNoRequirements`; adapters resolve `R` through the nearest
`provideLayer(...)`.

Typed `E` errors become Craft exceptions based on their `_tag`. Defects
(`Effect.die`) remain technical errors, and interruption remains cancellation.

```ts
const userQuery =
  yield* queryEffect('userQuery', {
    params: request,
    loader: ({ params }) => loadUser(params.scenario),
  });

const saveUser =
  yield* mutationEffect('saveUser', {
    method: (user: UserInput) => user,
    loader: ({ params }) => persistUser(params),
  });

const refresh =
  yield* asyncProcessEffect('refresh', {
    method: (id: string) => id,
    loader: ({ params }) => refreshUser(params),
  });
```

Synchronous derivations continue to use `craftComputed`. Reactive parameters
remain synchronous and native to Craft: `stateEffect` does not exist.

## Verification

```bash
npx nx typecheck demo-effect
npx nx typecheck-spec demo-effect
npx nx test demo-effect
npx nx build demo-effect
npx nx architecture demo-effect
npx nx typecheck-architecture demo-effect
```

The application's static graph is analysed from `tsconfig.graph.json`. From
the repository root, `npm run graph:update` refreshes the
`craft-dependency-graph.demo-effect.{json,mmd,html}` artifacts. For
architecture only, `npx nx architecture demo-effect` runs the Vitest rules
grouped in `architecture/architecture.spec.ts`, without starting the application. The
TypeScript graph is therefore only built once.
