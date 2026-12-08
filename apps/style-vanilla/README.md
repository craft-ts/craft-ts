# style-vanilla

Proof that `@craft-ts/style` and the style attestation work in an application
with no CraftTS renderer: a plain DOM badge, styled by a `*.style.ts` sheet,
built by Vite with `craftStyle()`.

Nothing here imports `@craft-ts/core` or `@craft-ts/component`, and the tests
check it.

```sh
npx nx test style-vanilla --skipSync   # emitted CSS, bundle contents, styled element
npx nx e2e style-vanilla --skipSync    # produce and verify an attestation in Chromium
npx nx serve style-vanilla --skipSync
```

React is the natural host for this proof, but `react-dom` is not installed in
the workspace; the DOM API stands in for it. Any framework that sets
`className` works the same way.

Guide: [`apps/docs/guide/style/without-craft.md`](../docs/guide/style/without-craft.md).
