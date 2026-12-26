import {
  button,
  circle,
  craftComponent,
  div,
  g,
  h,
  path,
  rect,
  svg,
} from '@craft-ts/component';
import {
  craftMethod,
  craftService,
  state,
  withProviders,
} from '@craft-ts/core';
import { sessionLoopUi } from './session-loop.style.ts';

const { SessionLoopView, provideSessionLoopView } = craftService(
  { name: 'sessionLoopView', providedIn: 'toProvide' },
  function* () {
    yield* state('sessionLoopPaused', false, function* ({ update }) {
      yield* craftMethod('toggle', () => update((paused) => !paused));
    });
  },
);

/** The word the `paused` axis matches: a bare `true` would be written as `""`. */
const pausedMark = function* () {
  return (yield* SessionLoopView.sessionLoopPaused()) ? 'true' : undefined;
};

/** The three steps share the columns of the drawing. */
const STEPS = [
  {
    x: 72,
    name: 'Search',
    press: sessionLoopUi.press1,
    recorded: sessionLoopUi.recorded1,
    replayed: sessionLoopUi.replayed1,
  },
  {
    x: 180,
    name: 'Add',
    press: sessionLoopUi.press2,
    recorded: sessionLoopUi.recorded2,
    replayed: sessionLoopUi.replayed2,
  },
  {
    x: 288,
    name: 'Pay',
    press: sessionLoopUi.press3,
    recorded: sessionLoopUi.recorded3,
    replayed: sessionLoopUi.replayed3,
  },
] as const;

const caption = (x: number, y: number, words: string) =>
  h(
    'text',
    { class: sessionLoopUi.label, x, y, 'text-anchor': 'middle' },
    words,
  );

const panel = (y: number, height: number) =>
  rect({ class: sessionLoopUi.panel, x: 8, y, width: 344, height, rx: 10 });

const keyShape = (x: number) => ({
  x: x - 42,
  y: 48,
  width: 84,
  height: 32,
  rx: 7,
});

const track = (y: number) =>
  path({ class: sessionLoopUi.track, d: `M40 ${y} H320` });

/**
 * What CraftTS does, in one drawing: three clicks, the session they leave, and
 * the agent that replays it after a change.
 */
export const SessionLoop = craftComponent('SessionLoop', () =>
  div({ class: sessionLoopUi.root }, [
    svg(
      {
        class: sessionLoopUi.drawing,
        viewBox: '0 0 360 324',
        role: 'img',
        'aria-label':
          'Users click through an app, CraftTS records the session, and an AI agent replays it after each change.',
      },
      [
        panel(8, 112),
        ...[24, 38, 52].map((cx) =>
          circle({ class: sessionLoopUi.dot, cx, cy: 27, r: 4 }),
        ),
        ...STEPS.flatMap(({ x, name, press }) => [
          rect({ class: sessionLoopUi.button, ...keyShape(x) }),
          caption(x, 69, name),
          g({ class: press, 'data-paused': pausedMark }, [
            rect({ class: sessionLoopUi.pressed, ...keyShape(x) }),
            h(
              'text',
              {
                class: sessionLoopUi.pressedLabel,
                x,
                y: 69,
                'text-anchor': 'middle',
              },
              name,
            ),
          ]),
        ]),
        caption(180, 107, '1. Users click through your app'),

        panel(144, 74),
        track(170),
        ...STEPS.map(({ x, recorded }) =>
          g(
            {
              class: recorded,
              'data-paused': pausedMark,
            },
            [
              path({ class: sessionLoopUi.link, d: `M${x} 124 V160` }),
              circle({ class: sessionLoopUi.event, cx: x, cy: 170, r: 8 }),
            ],
          ),
        ),
        circle({
          class: sessionLoopUi.replayer,
          'data-paused': pausedMark,
          cx: 72,
          cy: 170,
          r: 14,
        }),
        caption(180, 206, '2. CraftTS records the session'),

        panel(242, 74),
        track(268),
        ...STEPS.map(({ x, replayed }) =>
          g(
            {
              class: replayed,
              'data-paused': pausedMark,
            },
            [
              path({ class: sessionLoopUi.replayLink, d: `M${x} 222 V256` }),
              circle({ class: sessionLoopUi.check, cx: x, cy: 268, r: 11 }),
              path({
                class: sessionLoopUi.tick,
                d: `M${x - 5} 268 l3.5 3.5 l6.5 -7`,
              }),
            ],
          ),
        ),
        caption(180, 304, '3. An agent replays it after each change'),

        path({
          class: sessionLoopUi.pointer,
          'data-paused': pausedMark,
          d: 'M96 68 l0 19 l4.6 -4.2 l3 7 l3.6 -1.6 l-3 -6.8 l6.2 -0.6 Z',
        }),
      ],
    ),
    // A drawing that never stops needs a way to stop it.
    button(
      'sessionLoopToggle',
      {
        class: sessionLoopUi.toggle,
        type: 'button',
        click: SessionLoopView.sessionLoopPaused.toggle,
      },
      function* () {
        return (yield* SessionLoopView.sessionLoopPaused()) ? 'Play' : 'Pause';
      },
    ),
  ]),
).pipe(withProviders(() => [provideSessionLoopView()]));
