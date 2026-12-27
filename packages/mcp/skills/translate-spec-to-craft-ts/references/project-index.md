# Project Index

Use installed packages and published docs. Do not assume you have the CraftTS
monorepo checked out.

## Public API

- `node_modules/@craft-ts/core`
- `node_modules/@craft-ts/component`

Confirm exported symbol names there before recommending an API.

## High-value documentation

Prefer MCP `search_documentation` / `get_documentation_page`, or the markdown
siblings of:

- https://craft-ts.github.io/craft/guide/concepts/mental-model
- https://craft-ts.github.io/craft/guide/state/local-state
- https://craft-ts.github.io/craft/guide/state/server-state
- https://craft-ts.github.io/craft/guide/state/mutations
- https://craft-ts.github.io/craft/guide/state/async-process
- https://craft-ts.github.io/craft/guide/state/url-state
- https://craft-ts.github.io/craft/guide/concepts/insertions
- https://craft-ts.github.io/craft/guide/state/react-on-mutation
- https://craft-ts.github.io/craft/guide/state/pagination-placeholder
- https://craft-ts.github.io/craft/guide/state/collections
- https://craft-ts.github.io/craft/guide/state/persistence
- https://craft-ts.github.io/craft/guide/state/select
- https://craft-ts.github.io/craft/guide/app/craft-service
- https://craft-ts.github.io/craft/guide/testing/services
- https://craft-ts.github.io/craft/guide/reactivity/on
- https://craft-ts.github.io/craft/guide/reactivity/source
- https://craft-ts.github.io/craft/guide/forms/
- https://craft-ts.github.io/craft/resources/examples

## Best examples

The [examples](https://craft-ts.github.io/craft/resources/examples) page
lists the demo routes (pagination, full user management, forms). Open those
StackBlitz links when you need a complete composition.

MCP `find_examples` searches the same Learn + examples corpus.

## Notes

- Favor symbol names from the installed package over older or shorter doc titles.
- The public insertion names are `insertQueryCache` for a `query` and `insertPersisted` for a `state`, a `mutation` or an `asyncProcess`.
- Reach for advanced exports such as `toSource`, `computedSource`, `signalSource`,
  `linkedSource`, and `resourceById` only when the request is
  explicitly about infrastructure or source plumbing.
