# Oxlint workflow — keep route checks in sync

The exception asserts, child mount checks and their imports are maintained by the project's Oxlint rules.
An Oxlint error is not a TypeScript compile error, so run Oxlint after editing routes or a component's
dependency shape.

| Rule                                         | Keeps in sync                                                  |
| -------------------------------------------- | -------------------------------------------------------------- |
| `require-assert-exhaustive-route-exceptions` | adds `assertExhaustiveRouteExceptions(xRoutes)` per collection |
| `require-child-route-mount-check`            | adds `assertChildRouteMounts(xRoutes)` for lazy `loadChildren` |

Run the fixer on each changed route file, then resolve the remaining TypeScript errors:

```bash
oxlint --fix src/app/feature/feature.routes.ts
```

Exception asserts are per file: a parent file does not cover a `loadChildren` collection.

`no-unchecked-app-config-outside-tests` keeps the start check on outside test files.
