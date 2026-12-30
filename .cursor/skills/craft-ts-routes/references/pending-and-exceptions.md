# Pending UI, view transitions & exhaustive exceptions

## Pending and error screen dependencies

The call that starts the app checks them. Write no proof: provide what its message names
(`... in the pending component of path: "..."`).

## View transitions and exhaustive exceptions

Use `viewTransitionPayload<T>()` for a typed transition payload. A route whose guard, matcher, or
resolver can produce a typed exception must handle exactly those codes; use
`assertExhaustiveRouteExceptions(routes)` as the collection-level safety net.
