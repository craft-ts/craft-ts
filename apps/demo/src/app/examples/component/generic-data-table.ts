import {
  button,
  callProps,
  caption,
  craftGenericComponent,
  forNode,
  table,
  tbody,
  td,
  tr,
  type Input,
  type Output,
} from '@craft-ts/component';
import {
  craftComputed,
  craftService,
  emitOutput,
  type CraftServiceInput,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { componentUi, projectionDemo } from './component-demos.style';

const { DataTableContext, provideDataTableContext } = craftService(
  { name: 'DataTableContext', providedIn: 'toProvide' },
  function* (inputs: { $provided: { title: CraftServiceInput<string> } }) {
    yield* craftComputed('title', function* () {
      return yield* inputs.$provided.title();
    });
  },
);

/** A table that knows nothing of its rows: `Row` is inferred at each call. */
export const DataTable = craftGenericComponent(
  'DataTable',
  <Row extends { readonly id: string; readonly name: string }>(inputs: {
    readonly tableTitle: Input<string>;
    readonly rows: Input<readonly Row[]>;
    readonly picked: Output<(row: Row) => void>;
  }) =>
    table({ class: projectionDemo.card }, [
      caption(DataTableContext.title),
      tbody(
        forNode(inputs.rows, { track: (row) => row.id }, (row) =>
          tr(
            td(
              { class: componentUi.list },
              button(
                'pickRow',
                {
                  type: 'button',
                  class: buttonUi.root,
                  'data-variant': 'secondary',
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
    ]),
  callProps,
  {
    providers: ({ tableTitle }) => [
      provideDataTableContext({ title: tableTitle }),
    ],
  },
);
