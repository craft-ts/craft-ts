/**
 * Effect UI "Canvas Art": click to spawn a bouncing ball.
 *
 * Effect UI draws shapes on a `<canvas>` and spawns each ball through a
 * `GenerateBall` Command that rolls the dice. Craft has no canvas to draw on,
 * and does not need one: the balls are plain state, and the board renders one
 * element per ball, placed by variables the sheet declares. Randomness comes
 * from the Craft random runtime, so a recording can replay the same balls, and
 * the animation is the clock stream, started and stopped with `running`.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/canvas-art
 */
import {
  button,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  p,
  section,
  span,
} from '@craft-ts/component';
import {
  craftComputed,
  CraftRandomRuntime,
  craftService,
  on$,
  state,
} from '@craft-ts/core';
import { interval, never, switchMap, toStream } from '@craft-ts/stream';
import { assign, unit } from '@craft-ts/style';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import {
  advance,
  type Ball,
  FRAME_MS,
  shapeOf,
  spawnBall,
} from '../effect-ui/canvas-art-domain';
import { ballColor, ballVars, canvasArt } from '../effect-ui/canvas-art.style';
import { canvasPosition } from '../effect-ui/event-position';

const NO_BALLS: readonly Ball[] = [];

/** One ball as the typed values its variables take. */
const ballValues = (ball: Ball) => {
  const { left, top, size, colorIndex } = shapeOf(ball);
  return {
    id: ball.id,
    left: unit.pct(left),
    top: unit.pct(top),
    size: unit.pct(size),
    color: ballColor(colorIndex),
  };
};

export const { DirectCanvasArtView, provideDirectCanvasArtView } =
  craftService(
    { name: 'directCanvasArtView', providedIn: 'toProvide' },
    function* () {
      const random = yield* CraftRandomRuntime();
      const next = () => random.next();

      const running = yield* state('running', true, ({ update }) => ({
        toggle: () => update((isRunning) => !isRunning),
      }));

      yield* state(
        'balls',
        NO_BALLS,
        function* ({ set, update, state: balls }) {
          return {
            spawn: (event: PointerEvent) => {
              const at = canvasPosition(event);
              if (at === undefined) return;
              update((current) => [
                ...current,
                spawnBall(random.uuid(), at.x, at.y, next),
              ]);
            },
            clear: () => set(NO_BALLS),
            // The animation: one step per frame while the board is running.
            animate: on$(
              toStream(running).pipe(
                switchMap((isRunning) =>
                  isRunning ? interval(FRAME_MS) : never(),
                ),
              ),
              () =>
                update((current) =>
                  current.map((ball) => advance(ball, FRAME_MS)),
                ),
            ),
            shapes: yield* craftComputed('shapes', function* () {
              return (yield* balls()).map(ballValues);
            }),
            count: yield* craftComputed('count', function* () {
              return (yield* balls()).length;
            }),
          };
        },
      );
    },
  );

const DirectCanvasArt = craftComponent(
  'DirectCanvasArt',
  { providers: [provideDirectCanvasArtView()] },
  () =>
    section({ class: example.page, 'data-testid': 'direct-canvas-art' }, [
      heading({ class: example.title }, 'Canvas art'),
      p(
        { class: example.text, 'data-exampleText': 'muted' },
        'Click the board to spawn a ball. Each one gets its own direction, speed, size and colour.',
      ),
      button('direct-canvas-board',
        {
          type: 'button',
          class: canvasArt.board,
          'aria-label': 'Canvas art: click to spawn a ball',
          pointerdown: DirectCanvasArtView.balls.spawn,
        },
        forNode(
          DirectCanvasArtView.balls.shapes,
          { track: (shape) => shape.id },
          (shape) =>
            span({
              class: canvasArt.ball,
              style: function* () {
                const { left, top, size, color } = yield* shape();
                return {
                  ...assign(ballVars.left, left),
                  ...assign(ballVars.top, top),
                  ...assign(ballVars.size, size),
                  ...assign(ballVars.color, color),
                };
              },
            }),
        ),
      ),
      div({ class: example.row }, [
        button('direct-toggle-play',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'primary',
            click: DirectCanvasArtView.running.toggle,
          },
          ifNode(
            DirectCanvasArtView.running,
            () => 'Pause',
            () => 'Play',
          ),
        ),
        button('direct-clear-balls',
          {
            type: 'button',
            class: buttonUi.root,
            'data-variant': 'secondary',
            click: DirectCanvasArtView.balls.clear,
          },
          'Clear',
        ),
        span({ class: example.hint }, [
          DirectCanvasArtView.balls.count,
          ' balls',
        ]),
      ]),
    ]),
);

export default DirectCanvasArt;
