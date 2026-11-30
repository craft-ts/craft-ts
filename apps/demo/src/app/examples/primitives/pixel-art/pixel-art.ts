import {
  button,
  craftComponent,
  div,
  forNode,
  scheduleFor,
  header,
  p,
  section,
  span,
  heading,
} from '@craft-ts/component';
import {
  craftService,
  insertStoragePersister,
  craftUnique,
  insertSelect,
  insertStatePipe,
  craftComputed,
  state,
} from '@craft-ts/core';
import { assign } from '@craft-ts/style';
import { example } from '../../shared/example.style';
import { pixel, pixelColor, pixelVars } from './pixel.style';
import { buttonUi } from '@craft-ts/ui/style';

const DEFAULT_GRID_SIZE = 16;
const EMPTY_COLOR = '#f8fafc';
const COLORS = ['#0f172a', '#ef4444', '#22c55e', '#3b82f6', '#eab308'];
const COLOR_SWATCHES = COLORS.map((color) => ({
  color,
  fill: pixelColor(color),
}));
const benchmarkParams =
  typeof globalThis.location !== 'undefined'
    ? new URLSearchParams(globalThis.location.search)
    : undefined;
const CELL_COUNT = Math.max(
  1,
  Number(benchmarkParams?.get('cells')) || DEFAULT_GRID_SIZE ** 2,
);
const SCHEDULE_MODE =
  benchmarkParams?.get('schedule') === 'sync' ? 'sync' : 'frame';
const INDEXES = Array.from({ length: CELL_COUNT }, (_, index) => index);

export const { PixelArtView, providePixelArtView } = craftService(
  { name: 'pixelArtView', providedIn: 'toProvide' },
  function* () {
    const ui = yield* state(
      'ui',
      { activeColor: COLORS[0] },
      insertStatePipe(
        ({ update }) => ({
          setActiveColor: (activeColor: string) =>
            update(() => ({ activeColor })),
        }),
        insertStoragePersister(
          craftUnique({
            key: 'pixel-art-ui-state',
            storeName: 'pixel-art-ui',
          }),
        ),
      ),
    );
    yield* state(
      'cells',
      INDEXES.map((index) => ({
        index,
        color: EMPTY_COLOR,
        paintCount: 0,
      })),
      insertStatePipe(
        insertStoragePersister(
          craftUnique({
            key: 'pixel-art-cells-state',
            storeName: 'pixel-art-cells',
          }),
        ),
        insertSelect('cell', function* ({ update }) {
          return {
            paint: function* () {
              const currentUi = yield* ui();
              return yield* update((cell) => ({
                ...cell,
                color:
                  cell.color === currentUi.activeColor
                    ? EMPTY_COLOR
                    : currentUi.activeColor,
                paintCount: cell.paintCount + 1,
              }));
            },
          };
        }),
        function* ({ state, update, insertions }) {
          return {
            paintCell: function* (index: number) {
              const cell = insertions.selectCell(index);
              if (!cell) return;
              yield* cell.paint();
            },
            clearAll: () =>
              update((current) =>
                current.map((cell) => ({ ...cell, color: EMPTY_COLOR })),
              ),
            paintedCount: yield* craftComputed(
              'paintedCount',
              function* () {
                return (yield* state()).filter(
                  ({ color }) => color !== EMPTY_COLOR,
                ).length;
              },
            ),
            totalPaintActions: yield* craftComputed(
              'totalPaintActions',
              function* () {
                return (yield* state()).reduce(
                  (total, { paintCount }) => total + paintCount,
                  0,
                );
              },
            ),
            displayCells: yield* craftComputed(
              'displayCells',
              function* () {
                return (yield* state()).map((cell) => ({
                  ...cell,
                  fill: pixelColor(cell.color),
                }));
              },
            ),
          };
        },
      ),
    );
  },
);

const PixelArt = craftComponent(
  'PixelArt',
  {
    providers: [providePixelArtView()],
  },
  () =>
    section({ class: example.card }, [
      header({ class: example.stack }, [
        heading({ class: example.title }, 'Pixel Art Workshop'),
        p(
          { class: example.text, 'data-exampleText': 'muted' },
          `Click to paint one of ${CELL_COUNT} cells. This example focuses on per-cell state and insertions.`,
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
              return `Choose ${(yield* swatch()).color}`;
            },
            *click() {
              yield* PixelArtView.ui.setActiveColor((yield* swatch()).color);
            },
          }),
        ),
      ),
      button(
        'clear',
        {
          type: 'button',
          class: buttonUi.root, 'data-variant': 'secondary',
          click: PixelArtView.cells.clearAll,
        },
        'Clear',
      ),
      p({ class: example.row }, [
        span(function* () {
          return `Painted cells: ${yield* PixelArtView.cells.paintedCount()}/${INDEXES.length}`;
        }),
        span(function* () {
          return ` · Clicks: ${yield* PixelArtView.cells.totalPaintActions()}`;
        }),
      ]),
      div(
        { class: pixel.grid, role: 'grid' },
        forNode(
          PixelArtView.cells.displayCells,
          { track: (cell) => cell.index },
          (cell) =>
            button('cell', {
              type: 'button',
              class: pixel.cell,
              'data-testid': 'pixel-cell',
              style: function* () {
                return assign(pixelVars.fill, (yield* cell()).fill);
              },
              title: function* () { return `Cell ${(yield* cell()).index + 1}`; },
              *click() {
                yield* PixelArtView.cells.paintCell((yield* cell()).index);
              },
            }),
        ).pipe(
          scheduleFor({
            enabled: SCHEDULE_MODE === 'frame',
            strategy: 'frame',
            frameBudgetMs: 4,
          }),
        ),
      ),
    ]),
);

export default PixelArt;
