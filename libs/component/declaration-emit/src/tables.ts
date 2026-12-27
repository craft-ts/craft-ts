import {
  callProps,
  craftGenericComponent,
} from '../../src/lib/generic-component';
import {
  div,
  forNode,
  li,
  sealComponent,
  ul,
  type Input,
  type Output,
} from '@craft-ts/component';
import { ThemeView } from './theme.ts';

/** A generic component: its `.d.ts` keeps the type parameter. */
export const DataTable = craftGenericComponent(
  'DataTable',
  function* <T extends { readonly id: string }>(inputs: {
    readonly rows: Input<readonly T[]>;
    readonly label: Input<(row: T) => string>;
    readonly picked: Output<(row: T) => void>;
  }) {
    yield* ThemeView();
    return div([
      ul(
        forNode(inputs.rows, { track: (row) => row.id }, (row) =>
          li(function* () {
            return (yield* inputs.label())(yield* row());
          }),
        ),
      ),
    ]);
  },
  callProps,
);

/** The same component, sealed at the public boundary. */
export const SealedDataTable = sealComponent(DataTable);
