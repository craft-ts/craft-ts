import {
  button,
  craftComponent,
  div,
  forNode,
  header,
  p,
  section,
  heading,
} from '@craft-ts/component';
import {
  withProviders,
  craftComputed,
  craftService,
  LONG_PRESS_DURATION_MS,
  longPress,
  state,
  craftMethod,
} from '@craft-ts/core';
import { assign } from '@craft-ts/style';
import { example } from '../../shared/example.style';
import { pixel, pixelColor, pixelVars } from '../pixel-art/pixel.style';
import { buttonUi } from '@craft-ts/ui/style';

type Cell = {
  readonly id: number;
  readonly color: string;
  readonly count: number;
};
const SIZE = 16;
const EMPTY = '#f8fafc';
const COLORS = ['#0f172a', '#ef4444', '#22c55e', '#3b82f6', '#eab308'];
const COLOR_SWATCHES = COLORS.map((color) => ({
  color,
  fill: pixelColor(color),
  chooseLabel: `Color ${color}`,
}));
// One past the highest id in the grid: ids stay unique without a counter
// living outside the state.
const nextCellId = (rows: readonly (readonly Cell[])[]) =>
  rows.reduce(
    (highest, row) =>
      row.reduce((rowHighest, cell) => Math.max(rowHighest, cell.id), highest),
    -1,
  ) + 1;

const trackGridRow = (row: Cell[]) => row[0]?.id ?? row.length;

const makeGrid = (): Cell[][] =>
  Array.from({ length: SIZE }, (_, row) =>
    Array.from({ length: SIZE }, (_, column) => ({
      id: row * SIZE + column,
      color: EMPTY,
      count: 0,
    })),
  );

export const { PixelArtMatrixView, providePixelArtMatrixView } = craftService(
  { name: 'pixelArtMatrixView', providedIn: 'toProvide' },
  function* () {
    const activeColor = yield* state(
      'activeColor',
      COLORS[0],
      function* ({ set }) {
        yield* craftMethod('setColor', (color: string) => set(color));
      },
    );
    yield* state('grid', makeGrid(), function* ({ state, set, update }) {
      yield* craftMethod(
        'paint',
        function* (rowIndex: number, columnIndex: number) {
          const activeColorValue = yield* activeColor();
          return yield* update((rows) =>
            rows.map((row, r) =>
              r === rowIndex
                ? row.map((cell, c) =>
                    c === columnIndex
                      ? {
                          ...cell,
                          color:
                            cell.color === activeColorValue
                              ? EMPTY
                              : activeColorValue,
                          count: cell.count + 1,
                        }
                      : cell,
                  )
                : row,
            ),
          );
        },
      );
      yield* craftMethod('paintRow', (rowIndex: number, color: string) =>
        update((rows) =>
          rows.map((row, r) =>
            r === rowIndex
              ? row.map((cell) => ({
                  ...cell,
                  color,
                  count: cell.count + 1,
                }))
              : row,
          ),
        ),
      );
      yield* craftMethod('paintColumn', (columnIndex: number, color: string) =>
        update((rows) =>
          rows.map((row) =>
            row.map((cell, c) =>
              c === columnIndex
                ? {
                    ...cell,
                    color,
                    count: cell.count + 1,
                  }
                : cell,
            ),
          ),
        ),
      );
      yield* craftMethod('addRow', () =>
        update((rows) => [
          ...rows,
          Array.from({ length: rows[0]?.length ?? SIZE }, (_, index) => ({
            id: nextCellId(rows) + index,
            color: EMPTY,
            count: 0,
          })),
        ]),
      );
      yield* craftMethod('addCell', (rowIndex: number) =>
        update((rows) =>
          rows.map((row, r) =>
            r === rowIndex
              ? [...row, { id: nextCellId(rows), color: EMPTY, count: 0 }]
              : row,
          ),
        ),
      );
      yield* craftMethod('reset', () => set(makeGrid()));
      yield* craftComputed('displayGrid', function* () {
        return (yield* state()).map((row, rowIndex) =>
          row.map((cell, columnIndex) => ({
            ...cell,
            fill: pixelColor(cell.color),
            positionLabel: `Cell ${rowIndex + 1}, ${columnIndex + 1}`,
          })),
        );
      });
    });
  },
);

const PixelArtMatrix = craftComponent('PixelArtMatrix', () =>
  section({ class: example.card }, [
    header({ class: example.stack }, [
      heading({ class: example.title }, 'Pixel Art Workshop (Matrix)'),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        `Click a cell to paint it. Right-click it to copy its color across the row; press and hold for ${LONG_PRESS_DURATION_MS} ms to copy its color down the column.`,
      ),
    ]),
    div(
      { class: pixel.palette },
      forNode(COLOR_SWATCHES, { track: (swatch) => swatch.color }, (swatch) =>
        button('color', {
          type: 'button',
          class: pixel.swatch,
          style: function* () {
            return assign(pixelVars.fill, (yield* swatch()).fill);
          },
          'aria-label': function* () {
            return (yield* swatch()).chooseLabel;
          },
          *click() {
            yield* PixelArtMatrixView.activeColor.setColor(
              (yield* swatch()).color,
            );
          },
        }),
      ),
    ),
    button(
      'reset',
      {
        type: 'button',
        class: buttonUi.root,
        'data-variant': 'secondary',
        click: PixelArtMatrixView.grid.reset,
      },
      'Reset',
    ),
    div(
      { class: pixel.matrix },
      forNode(
        PixelArtMatrixView.grid.displayGrid,
        { track: trackGridRow },
        (row, rowIndex) =>
          div({ class: pixel.row, 'data-testid': 'matrix-row' }, [
            forNode(row, { track: (cell) => cell.id }, (cell, columnIndex) =>
              button('pixelArtMatrixCell', {
                type: 'button',
                class: pixel.matrixCell,
                'data-testid': 'matrix-cell',
                style: function* () {
                  return assign(pixelVars.fill, (yield* cell()).fill);
                },
                'aria-label': function* () {
                  return (yield* cell()).positionLabel;
                },
                longPressDuration: LONG_PRESS_DURATION_MS,
                *onLongPress() {
                  yield* PixelArtMatrixView.grid.paintColumn(
                    yield* columnIndex(),
                    (yield* cell()).color,
                  );
                },
                *click() {
                  yield* PixelArtMatrixView.grid.paint(
                    yield* rowIndex(),
                    yield* columnIndex(),
                  );
                },
                *contextmenu(event: MouseEvent) {
                  event.preventDefault();
                  yield* PixelArtMatrixView.grid.paintRow(
                    yield* rowIndex(),
                    (yield* cell()).color,
                  );
                },
              }).pipe(longPress),
            ),
            button(
              'addCell',
              {
                type: 'button',
                class: pixel.addCell,
                *click() {
                  yield* PixelArtMatrixView.grid.addCell(yield* rowIndex());
                },
              },
              '+',
            ),
          ]),
      ),
    ),
    button(
      'addRow',
      {
        type: 'button',
        class: buttonUi.root,
        'data-variant': 'secondary',
        click: PixelArtMatrixView.grid.addRow,
      },
      'Add row',
    ),
  ]),
).pipe(withProviders(() => [providePixelArtMatrixView()]));

export default PixelArtMatrix;
