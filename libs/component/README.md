# @craft-ts/component

Functional components rendered from typed hyperscript descriptors.

## Installation

```bash
npm install @craft-ts/core@beta @craft-ts/component@beta
```

```ts
import {
  button,
  craftComponent,
  div,
  forNode,
  p,
  type Input,
  type Output,
} from '@craft-ts/component';
import { deepYieldable } from '@craft-ts/core';

type User = { id: string; name: string };

const UserCard = craftComponent(
  'UserCard',
  function* (inputs: {
    readonly user: Input<User>;
    readonly onPick: Output<(user: User) => void>;
  }) {
    const user = deepYieldable(inputs.user);
    return button(
      'pick',
      {
        type: 'button',
        *click() {
          inputs.onPick(yield* user());
        },
      },
      user.name,
    );
  },
);

export const UserList = craftComponent(
  'UserList',
  ({ users }: { readonly users: Input<User[]> }) =>
    div(
      forNode(
        users,
        { track: (user) => user.id, empty: () => p('No users') },
        (user) => UserCard({ user, onPick: console.log }),
      ),
    ),
);
```

The renderer separates structural effects from binding effects. Text,
attribute, property, class, and style bindings update only their existing DOM
node; `ifNode`, `forNode`, projections, and templates own their structural
effects. DOM is patched through the public renderer contract, without generated
instructions or private runtime APIs.

Pass a reader to the binding that should update granularly:

```ts
import { button, craftComponent, p, withProviders } from '@craft-ts/component';
import { craftComputed, craftService, state } from '@craft-ts/core';

const { CartView, provideCartView } = craftService(
  { name: 'cartView', providedIn: 'toProvide' },
  function* () {
    yield* state('items', [] as string[], function* ({ state }) {
      yield* craftComputed('totalLabel', function* () {
        return `${(yield* state()).length} items`;
      });
      yield* craftComputed('isEmpty', function* () {
        return (yield* state()).length === 0;
      });
    });
  },
);

export const Cart = craftComponent(
  'Cart',
  () => [
    p(CartView.items.totalLabel),
    button({ type: 'button', disabled: CartView.items.isEmpty }, 'Clear'),
  ],
).pipe(withProviders(() => [provideCartView()]));
```

A value read while the template is built — `p(craftUse(items.totalLabel()))`
— is a dependency of the surrounding structural template instead, and the
`require-reactive-template-bindings` ESLint rule rejects it.

Render callbacks must be pure: read signals and calculate a value, but do not
call `set`, `update`, or `mutate`. Writes belong in DOM events, outputs,
mutations, or explicit business effects. The optional
`craft-ts/no-render-writes` ESLint rule detects the common invalid patterns.

`Input<T>` values are yieldable reactive readers. `Output<T>` values are
yieldable callbacks.
Call-site props are inferred from the branded members of the object the
component's function takes: one parameter, one prop per key.

Mount a root component imperatively with `mountCraftComponent`, or use the
standalone `[craftComponentHost]` bridge directive from a host template.

Coding agents: [`llms.txt`](https://craft-ts.github.io/craft/llms.txt)
and the [coding agents](https://craft-ts.github.io/craft/resources/ai-agents)
guide. MCP: `npx -y @craft-ts/mcp@beta`.
