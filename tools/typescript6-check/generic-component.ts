// TypeScript 6 compares the contract of a generic component with its own
// dependencies while the template is still open: only this check sees a
// regression there.
import {
  callProps,
  craftGenericComponent,
} from '../../libs/component/src/lib/generic-component';
import {
  craftComponent,
  div,
  forNode,
  li,
  sealComponent,
  ul,
  type Input,
  type Output,
} from '@craft-ts/component';

type Row = { readonly id: string };

export const DataTable = craftGenericComponent(
  'DataTable',
  <T extends Row>(inputs: {
    readonly rows: Input<readonly T[]>;
    readonly picked: Output<(row: T) => void>;
  }) => ul(forNode(inputs.rows, { track: (row) => row.id }, () => li('row'))),
  callProps,
);

const users = function* () {
  return [{ id: 'a', name: 'Ada' }];
};

export const Parent = craftComponent('Parent', () =>
  div([
    DataTable({ rows: users, picked: (row) => void row.name.length }),
    // @ts-expect-error a row of this table has no `age`.
    DataTable({ rows: users, picked: (row: Row & { age: number }) => row.age }),
  ]),
);

const Sealed = sealComponent(DataTable);

export const SealedParent = craftComponent('SealedParent', () =>
  div([
    Sealed({ rows: users, picked: (row) => void row.name.length }),
    // @ts-expect-error a row of this table has no `age`.
    Sealed({ rows: users, picked: (row: Row & { age: number }) => row.age }),
  ]),
);
