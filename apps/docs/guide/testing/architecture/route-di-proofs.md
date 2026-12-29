# Route exception coverage

`assertRouteDiProofs` checks that every `craftRoutes` collection, lazy
`loadChildren` collections included, is followed by
`assertExhaustiveRouteExceptions`:

<<< @/tests/snippets/guide/testing/architecture/route-di-proofs.spec.ts#example

## What it prevents

`assertExhaustiveRouteExceptions(appRoutes)` makes the type check refuse a
reachable exception code with no handler. Delete the line and the project still
compiles. This assertion fails instead, with the collection, the file and the
line:

```text
Route collection adminRoutes is missing assertExhaustiveRouteExceptions. (src/app/admin/admin.routes.ts:4)
```

## Providers are checked at the start call

The name is historical: the function no longer asks for a DI proof. Services and
inputs are checked by
[the start call](/guide/routing/setup#_1-start-the-app-the-routes-are-checked-there),
for every route, screen and root component. You write nothing for it, so there
is nothing to delete by mistake.

Hand-written `CanRun` proofs of routes keep compiling and can be removed.
`CanRun` is still the way to
[check a child component mounted alone](/guide/testing/components).

## See also

- [Routing setup](/guide/routing/setup)
- [Route providers](/guide/routing/route-providers)
- [Route exception handling](/guide/routing/exception-handling)
