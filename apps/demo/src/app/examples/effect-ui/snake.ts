/**
 * Effect UI "Snake": the classic game, driven by a clock and the keyboard.
 *
 * Effect UI answers two outside worlds with Subscriptions: a `gameClock`
 * (a `Stream.tick` whose period depends on the score) and `shortcuts` for the
 * keys. In Craft the same two worlds are streams consumed by `on$` inside the
 * state they change. The clock is rebuilt with `switchMap` whenever the game
 * starts, pauses or speeds up, and the keyboard listener lives exactly as long
 * as the page does. The rules themselves stay in `snake-domain.ts`.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/snake
 */
import {
  craftComponent,
  div,
  forNode,
  heading,
  p,
  section,
  span,
} from '@craft-ts/component';
import {
  BrowserWindow,
  craftComputed,
  CraftRandomRuntime,
  craftService,
  insertDeepYieldable,
  insertStatePipe,
  on$,
  state,
} from '@craft-ts/core';
import {
  distinctUntilChanged,
  fromEvent,
  interval,
  map,
  never,
  switchMap,
  toStream,
} from '@craft-ts/stream';
import { example } from '../shared/example.style';
import {
  boardCells,
  GAME_STATE_TEXT,
  newGame,
  pressKey,
  tick,
  tickInterval,
} from './snake-domain';
import { snake } from './snake.style';

export const { EffectSnakeView, provideEffectSnakeView } = craftService(
  { name: 'effectSnakeView', providedIn: 'toProvide' },
  function* () {
    const random = yield* CraftRandomRuntime();
    const next = () => random.next();
    // The window through its boundary service: a test provides its own target.
    const keyboard = yield* BrowserWindow.eventTarget();

    yield* state(
      'game',
      newGame(next, 0),
      insertStatePipe(
        insertDeepYieldable(),
        function* ({ update, state: current }) {
          return {
            // The keyboard: every key goes through the rules.
            press: on$(
              fromEvent<KeyboardEvent>(keyboard, 'keydown').pipe(
                map((event) => event.key),
              ),
              (key) => update((value) => pressKey(value, key, next)),
            ),
            // The clock: a new period, or none, whenever the game changes pace.
            advance: on$(
              toStream(current).pipe(
                map(tickInterval),
                distinctUntilChanged(),
                switchMap((period) =>
                  period > 0 ? interval(period) : never(),
                ),
              ),
              () => update((value) => tick(value, next)),
            ),
            cells: yield* craftComputed('cells', function* () {
              return boardCells(yield* current());
            }),
            statusText: yield* craftComputed('statusText', function* () {
              return GAME_STATE_TEXT[(yield* current()).status];
            }),
          };
        },
      ),
    );
  },
);

const EffectSnake = craftComponent(
  'EffectSnake',
  { providers: [provideEffectSnakeView()] },
  () =>
    section({ class: example.page, 'data-testid': 'effect-snake' }, [
      heading({ class: example.title }, 'Snake'),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        'Arrow keys or WASD to move, SPACE to start or pause, R to restart.',
      ),
      div({ class: example.row }, [
        span(['Score: ', EffectSnakeView.game.points]),
        span(['High score: ', EffectSnakeView.game.highScore]),
      ]),
      p({ class: example.text }, EffectSnakeView.game.statusText),
      div(
        { class: snake.board, 'data-testid': 'snake-board' },
        forNode(
          EffectSnakeView.game.cells,
          { track: (cell) => cell.index },
          (cell) =>
            div({
              class: snake.cell,
              'data-snakeCell': function* () {
                return (yield* cell()).kind;
              },
            }),
        ),
      ),
    ]),
);

export default EffectSnake;
