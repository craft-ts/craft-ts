// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { renderCraftComponent } from '@craft-ts/component/testing';
import { craftComponent, p } from '@craft-ts/component';
import { craftMethod, emitOutput, state } from '@craft-ts/core';

// #region table
import {
  button,
  callProps,
  craftGenericComponent,
  forNode,
  table,
  tbody,
  td,
  tr,
  type Input,
  type Output,
} from '@craft-ts/component';

export const Table = craftGenericComponent(
  'Table',
  <Row extends { readonly id: string; readonly name: string }>(inputs: {
    readonly rows: Input<readonly Row[]>;
    readonly picked: Output<(row: Row) => void>;
  }) =>
    table(
      tbody(
        forNode(inputs.rows, { track: (row) => row.id }, (row) =>
          tr(
            td(
              button(
                'pick',
                {
                  type: 'button',
                  *click() {
                    yield* emitOutput(inputs.picked, yield* row());
                  },
                },
                function* () {
                  return (yield* row()).name;
                },
              ),
            ),
          ),
        ),
      ),
    ),
  callProps,
);
// #endregion table

// #region host
interface User {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

const users: readonly User[] = [
  { id: 'u1', name: 'Ada', email: 'ada@example.com' },
];

const UsersTable = craftComponent('UsersTable', function* () {
  const rows = yield* state('rows', users);
  const email = yield* state('email', '', function* ({ set }) {
    yield* craftMethod('pick', (user: User) => set(user.email));
  });
  return [
    Table({
      rows,
      // Passed as is, `rows` does not fix `Row`: annotate the callback.
      picked: function* (user: User) {
        yield* email.pick(user);
      },
    }),
    p({ 'data-testid': 'email' }, email),
  ];
});
// #endregion host

it('renders a generic table through a host', async () => {
  // #region test
  const rendered = await renderCraftComponent(UsersTable);
  const cell = rendered.element.querySelector('button')!;
  expect(cell.textContent).toBe('Ada');

  cell.click();
  await rendered.flush();
  expect(
    rendered.element.querySelector('[data-testid="email"]')?.textContent,
  ).toBe('ada@example.com');
  // #endregion test
  rendered.destroy();
});

it('refuses an output that reads another row', () => {
  Table({
    // @ts-expect-error these rows have no `price`, which `picked` reads
    rows: function* () {
      return users;
    },
    picked: function* (row: { id: string; name: string; price: number }) {
      void row.price;
    },
  });
});
