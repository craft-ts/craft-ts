# Snippet spec template

Harness helper: `apps/docs/tests/snippets/snippet-harness.ts` (`useSnippetHarness`).
Snippet tests use the Craft testing harness from `apps/docs/tests/snippets/snippet-harness.ts`.

Relative import to the harness: one `../` per directory under `tests/snippets/` (not counting the file name).

- `tests/snippets/learn/01-first-state/tasks-component.spec.ts` → `../../snippet-harness`
- `tests/snippets/guide/app/expose-api/current-user.spec.ts` → `../../../snippet-harness`

## Component (template test)

```ts
// @vitest-environment jsdom
import { CraftTestBed } from '@craft-ts/core/testing';
import { setupCraftComponentTemplateTest } from '@craft-ts/component';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// #region usercard
import {
  Input,
  Output,
  button,
  craftComponent,
  div,
  span,
} from '@craft-ts/component';
import { deepYieldable, emitOutput } from '@craft-ts/core';

type User = { name: string };

const UserCard = craftComponent(
  'UserCard',
  function* (inputs: {
    readonly user: Input<User>;
    readonly onRemove: Output<(user: User) => void>;
  }) {
    const user = deepYieldable(inputs.user);
    const { onRemove } = inputs;

    return div([
      span(user.name),
      button(
        'remove',
        {
          type: 'button',
          *click() {
            yield* emitOutput(onRemove, yield* user());
          },
        },
        'Remove',
      ),
    ]);
  },
);
// #endregion usercard

beforeEach(() => {
  CraftTestBed.resetTestingModule();
});

describe('guide/components/index.md #usercard', () => {
  it('reads the user input and hands it back to the output', async () => {
    const onRemove = vi.fn();
    const template = await setupCraftComponentTemplateTest(UserCard, {
      inputs: {
        user: function* () {
          return { name: 'Ada' };
        },
        onRemove,
      },
      register: {},
    });

    try {
      expect(template.nativeElement.textContent).toContain('Ada');
      template.getByRole('button', { name: 'Remove' }).click();
      expect(onRemove).toHaveBeenCalledWith({ name: 'Ada' });
    } finally {
      template.destroy();
    }
  });
});
```

`useSnippetHarness()` is enough instead of the `beforeEach` reset when the test does not need extra `CraftTestBed` config.

## Service (register test)

```ts
// @vitest-environment jsdom
import { craftUse } from '@craft-ts/core';
import { setupCraftServiceTestingByRegister } from '@craft-ts/core/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region current-user
import { craftExpose, craftService, state } from '@craft-ts/core';

const { UsersApi } = craftService(
  { name: 'UsersApi', providedIn: 'global' },
  function* () {
    yield* state('currentUser', {
      id: '1',
      name: 'Ada',
    });
    yield* craftExpose('updateUser', (user: { id: string; name: string }) =>
      Promise.resolve(user),
    );
  },
);

const { CurrentUser } = craftService(
  { name: 'CurrentUser', providedIn: 'global' },
  function* () {
    yield* UsersApi.currentUser();
  },
);
// #endregion current-user

describe('guide/app/expose-api.md #current-user', () => {
  it('tracks only the currentUser property shortcut', async () => {
    const { sut } = await setupCraftServiceTestingByRegister(CurrentUser, {
      CurrentUser: 'real',
      UsersApi: 'real',
    });

    expect(craftUse(sut.currentUser())).toEqual({ id: '1', name: 'Ada' });
  });
});
```

Host services used only by the test (e.g. `CounterHost` that yields `Counter.count(...)`) stay **outside** the region so the docs do not show them.

## Markdown

```markdown
<<< @/tests/snippets/guide/app/expose-api/current-user.spec.ts#current-user
```

Do not wrap `<<<` in a ` ``` ` fence. A blank line after the import is fine.

## Pitfalls

- `#endregion` without the region name → the whole file is printed, harness included.
- Two fences on one page both named `counter` → the second spec overwrites the first; Markdown then shows the wrong example. Use `counter-nested` / `counter-auth`.
- Putting `it()` / `useSnippetHarness` inside the region → it appears on the site.
- Extracting a `signal()` example to silence the update → lint fails (`prefer-craft-state`). Rewrite to `state()` first.
- `state('x', null as SomeObject | null)` → runtime proxy error. Use a real object seed, or `null as string | null` for primitives.
