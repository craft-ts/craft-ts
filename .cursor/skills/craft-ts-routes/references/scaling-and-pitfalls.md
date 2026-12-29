# Scaling routes

The start call checks every route, so there is nothing to thread between files. Never annotate the
compiled list as `CraftCompiledRoute[]` to lighten it: the start call refuses it. On the demo app the
full list costs about 25% more type instantiations and 15% more memory than the annotated one, with
the same duration. When a route file gets too heavy, split it into child collections.

## Child collections

The start call follows `loadChildren`. It sees the providers of the parent routes, not those of a
parent route's component: declare those on the parent route. Do not cast away a DI error with `any`
or `@ts-ignore`.
