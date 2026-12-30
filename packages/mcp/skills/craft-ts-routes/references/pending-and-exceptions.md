# Pending components and route exceptions

The call that starts the app checks the pending and error screens with the routes. Write no proof:
provide what its message names (`... in the pending component of path: "..."`). The error screen of a
child route displayed by its parent is not verified.

Use route handlers or `assertExhaustiveRouteExceptions` to account for every typed exception.
