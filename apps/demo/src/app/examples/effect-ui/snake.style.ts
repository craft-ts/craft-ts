/** The Snake board: a square grid whose cells are told apart by `data-snakeCell`. */
import {
  bg,
  blockSize,
  borderColor,
  borderStyle,
  borderWidth,
  craftStyles,
  defineStateAxis,
  display,
  gridTemplateColumns,
  inlineSize,
  lineWidth,
  math,
  marginInline,
  radii,
  radius,
  tracks,
  unit,
  when,
} from '@craft-ts/style';
import { theme } from '@craft-ts/ui/style';

/** What a cell holds. Drives `data-snakeCell`; an empty cell has no style. */
const cellKind = defineStateAxis('snakeCell', [
  'empty',
  'head',
  'body',
  'apple',
]);

// The board is 20 cells wide: `GRID_SIZE` in `snake-domain.ts`.
export const snake = craftStyles('snake', {
  board: [
    display.grid,
    gridTemplateColumns(tracks.equal(20)),
    inlineSize(math.min(unit.pct(100), unit.rem(30))),
    marginInline.auto,
    borderWidth(lineWidth.hairline),
    borderStyle.solid,
    borderColor(theme.lineStrong),
    radius(radii.xl),
    bg(theme.navHover),
  ],
  cell: [
    blockSize(unit.rem(1.4)),
    when(cellKind.head, [bg(theme.action)]),
    when(cellKind.body, [bg(theme.decor)]),
    when(cellKind.apple, [bg(theme.danger), radius(radii.xl)]),
  ],
});
