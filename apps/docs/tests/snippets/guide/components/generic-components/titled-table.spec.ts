// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { renderCraftComponent } from '@craft-ts/component/testing';
import { craftComponent } from '@craft-ts/component';

// #region providers
import {
  callProps,
  caption,
  craftGenericComponent,
  forNode,
  table,
  tbody,
  td,
  tr,
  type Input,
} from '@craft-ts/component';
import {
  craftComputed,
  craftService,
  type CraftServiceInput,
} from '@craft-ts/core';

const { TableTitle, provideTableTitle } = craftService(
  { name: 'TableTitle', providedIn: 'toProvide' },
  function* (inputs: { $provided: { subject: CraftServiceInput<string> } }) {
    yield* craftComputed('title', function* () {
      return `All ${yield* inputs.$provided.subject()}`;
    });
  },
);

export const TitledTable = craftGenericComponent(
  'TitledTable',
  <Row extends { readonly id: string }>(inputs: {
    readonly rows: Input<readonly Row[]>;
    readonly subject: Input<string>;
  }) =>
    table([
      caption(TableTitle.title),
      tbody(
        forNode(inputs.rows, { track: (row) => row.id }, (row) =>
          tr(
            td(function* () {
              return (yield* row()).id;
            }),
          ),
        ),
      ),
    ]),
  callProps,
  { providers: ({ subject }) => [provideTableTitle({ subject })] },
);
// #endregion providers

const TitledUsers = craftComponent('TitledUsers', () =>
  TitledTable({
    rows: function* () {
      return [{ id: 'u1' }];
    },
    subject: function* () {
      return 'users';
    },
  }),
);

it('builds its providers from the inputs', async () => {
  const rendered = await renderCraftComponent(TitledUsers);
  expect(rendered.element.querySelector('caption')?.textContent).toBe(
    'All users',
  );
  rendered.destroy();
});
