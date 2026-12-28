# `.tsrx` files (experimental)

::: warning Experimental
`.tsrx` is an optional way to write the view of a component. The compiler,
`@craft-ts/tsrx`, is private to this repository and not published. Its syntax and
options may change.
:::

A `.tsrx` file is a TypeScript module that may contain markup. It compiles to the
hyperscript of `@craft-ts/component`: services, state machines and styles stay in
`.ts` files and do not change.

```tsx
import { craftComponent } from '@craft-ts/component';
import { deepYieldable, withProviders } from '@craft-ts/core';
import { OrdersView, provideOrdersView } from './orders.service';
import { ui } from './orders.style';

export default craftComponent('orders', function* () {
  return <section class={ui.panel}>
    <heading>Recent orders</heading>
    <button node="refresh" type="button" click={OrdersView.orders.refresh}>
      Refresh
    </button>
    <ul>
      @for (const order of deepYieldable(OrdersView.orders.rows); key order.id) {
        <li>
          {order.detail}
          @if ('orderSent', order.sent) {
            <span>Sent</span>
          } @else {
            <span>Pending</span>
          }
        </li>
      } @empty {
        <li>No order</li>
      }
    </ul>
  </section>;
}).pipe(withProviders(() => [provideOrdersView()]));
```

## Blocks or plain JSX

Both writings are accepted in a `.tsrx` file, and may be mixed. They compile to
the same hyperscript, with the same type checks and lint rules.

| With blocks                                          | With plain JSX                                            |
| ---------------------------------------------------- | --------------------------------------------------------- |
| `@for (const t of tasks; key t.id) { <li /> }`       | `{forNode(tasks, { track: (t) => t.id }, (t) => <li />)}` |
| `@if ('sent', order.sent) { <a /> } @else { <b /> }` | `{ifNode('sent', order.sent, () => <a />, () => <b />)}`  |

The list above in plain JSX:

```tsx
<ul>
  {forNode(
    deepYieldable(OrdersView.orders.rows),
    { track: (order) => order.id, empty: () => <li>No order</li> },
    (order) => (
      <li>
        {order.detail}
        {ifNode(
          'orderSent',
          order.sent,
          () => <span>Sent</span>,
          () => <span>Pending</span>,
        )}
      </li>
    ),
  )}
</ul>
```

As in hyperscript, `condition ? <a /> : <b />` and `condition && <a />` are
rejected: use `@if` or `ifNode`.

`.tsx` files are not supported. TypeScript gives every tag the same
`JSX.Element` type, which would lose the dependencies and exceptions of the
component, so a missing provider would no longer be reported.

## Displayed text

Compute displayed text in the service (`craftComputed`) rather than composing it
in the view.

Two complete pages live in `apps/demo/src/app/examples/tsrx/`.

## Setup

In the tsconfig of each project that reads `.tsrx` files:

```json
{
  "contentMappers": [
    { "package": "@tsrx/content-mapper", "extensions": [".tsrx"] }
  ],
  "tsrx": { "compiler": "@craft-ts/tsrx" },
  "compilerOptions": {
    "jsx": "preserve",
    "rewriteRelativeImportExtensions": false
  }
}
```

In Vite, add `craftTsrx()` from `@craft-ts/tsrx/vite` to `plugins`.

Never declare `.tsrx` modules with `declare module '*.tsrx'`: every import would
be typed `any`. See
[`no-ambient-tsrx-module`](/guide/routing/oxlint-rules#ambient-tsrx-modules).

## Commands

A content mapper runs code of the project, so TypeScript and the Craft graph
tools only read `.tsrx` files when asked to:

```sh
node tools/tsc.mjs -p apps/demo/tsconfig.app.json --noEmit --runExternalCode
node dist/libs/dev-tools/src/bin/craft-architecture-check.js --root . --tsconfig apps/demo/tsconfig.graph.json --runExternalCode
node libs/tsrx/tools/lint-tsrx.mjs apps/demo
```

Without `--runExternalCode`, `craft-graph` and `craft-architecture-check` fail and
name the `.tsrx` file and the option.

Oxlint does not parse `.tsrx`. The lint script compiles each file into a temporary
directory, lints the produced TypeScript and reports positions in the `.tsrx`
file. `nx lint demo` runs it.

## Editor

In VS Code, install the
[TSRX extension](https://marketplace.visualstudio.com/items?itemName=TSRX.tsrx-vscode-plugin)
(`TSRX.tsrx-vscode-plugin`), recommended by the workspace. With TypeScript 6 it
needs the two `compilerOptions` above. Other editors need
`@tsrx/typescript-plugin` in `compilerOptions.plugins`; see its documentation.

## Limits

- `@switch`, `@try`, `<style>`, attribute and child spreads, and namespaced names
  are compile errors. Use `matchNode`, `asyncStateNode`, `catchNode` and
  `@craft-ts/style`.
- `{/* … */}` comments are not kept in the compiled code, so an
  `oxlint-disable` comment inside the markup has no effect on the lint script.
- The lint script does not type the imports from one `.tsrx` file to another.
