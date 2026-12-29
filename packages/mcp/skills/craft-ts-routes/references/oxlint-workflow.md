# Oxlint workflow — keep route checks in sync

The exception asserts, child mount checks and their imports are maintained by the
project's Oxlint rules. An Oxlint error is not a TypeScript compile error, so run Oxlint after editing
routes or a component's dependency shape.

## Routing-relevant rules

Enable these in `oxlint.config.mts` (plugin exposed as `@craft-ts/dev-tools/oxlint-rules`):

| Rule                                         | Keeps in sync                                                                       |
| -------------------------------------------- | ----------------------------------------------------------------------------------- |
| `require-assert-exhaustive-route-exceptions` | adds `assertExhaustiveRouteExceptions(xRoutes)` per collection                      |
| `require-child-route-mount-check`            | adds `assertChildRouteMounts(xRoutes)` for collections mounting lazy `loadChildren` |
| `global-exception-registry-match`            | mirrors `globalError()` codes into `CraftGlobalExceptionRegistry`                   |

## The loop

1. **Edit a routed component or route**; write no DI proof.
2. **Run Oxlint `--fix`** on the changed route file. Exception and child-mount
   bookkeeping is added or refreshed.
3. **Read the remaining TypeScript errors** — the call that starts the app reports the real gaps
   (`Missing provider for…`, `Input "y" is not provided…`).

```bash
oxlint --fix src/app/feature/feature.routes.ts
```

## Gotchas

- Exception asserts are per file: a parent file does not cover a `loadChildren` collection.
- Quick fixes are per-file. Run them on each route file you changed.
- Do not commit a green build with a red Oxlint result: a missing or unarmed check can otherwise pass
  TypeScript while the architecture test catches it only later.

`no-unchecked-app-config-outside-tests` keeps the start check on outside test files.
