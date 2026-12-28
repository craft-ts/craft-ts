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
the same hyperscript, with the same type checks and lint rules, except for one
[relaxed rule](#state-in-the-component).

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

## What the compiler keeps and refuses

- Type arguments on a component tag stay on the call:
  `<Row<Task> task={task} />` compiles to `Row<Task>({ task: task })`. They are
  refused on an element.
- A block accepts `const` declarations before its markup. A `const` cannot reuse
  the item or index name of its `@for`.
- `use={…}` passes one value to `.pipe(…)`.
- An attribute is written once. `onClick` and `click` are the same attribute.
- A name that the compiler writes (`ifNode`, `forNode`, an element,
  `CraftNodeChildren`) cannot be declared locally: rename your variable.

## State in the component

To get started, a component of a `.tsrx` file may hold its own data. No service
is needed:

```tsx
import { craftComponent } from '@craft-ts/component';
import { craftComputed, craftMethod, state } from '@craft-ts/core';

export const Counter = craftComponent('Counter', function* () {
  const count = yield* state('count', 0, function* ({ state: value, update }) {
    yield* craftMethod('increment', () => update((n) => n + 1));
    yield* craftComputed('double', function* () {
      return (yield* value()) * 2;
    });
  });

  return <section>
    <button node="increment" type="button" click={count.increment}>
      {count}
    </button>
    <p>{count.double}</p>
  </section>;
});
```

`state`, `craftComputed`, `query`, `mutation`, `asyncProcess` and `craftEffect`
are accepted there. Each instance of the component has its own, and loses them
when it is removed. Move them to a [service](/guide/app/craft-service) when
another component needs them or when you want to test them without a view.

`craftComputed` in a component is accepted in `.tsrx` files only: in hyperscript,
[`no-craft-computed-in-component`](/guide/routing/oxlint-rules#keep-derived-state-in-services) still asks for a
service.

Two things to know:

- Do not read a primitive in the body of the component that declares it
  (`const value = yield* count()`): the body would run again and create a new
  one. The lint refuses it. Bind the reader instead: `{count}`.
- `state('count', yield* inputs.start())` is accepted, but the state restarts
  from the new value, and local changes are lost, each time the input changes.

## Displayed text

Compute displayed text in a `craftComputed`, in the service or in the component,
rather than composing it in the view.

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
