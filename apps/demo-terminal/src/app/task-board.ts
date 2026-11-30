/**
 * The app's view, written with the text vocabulary (`box`, `row`, `text`)
 * instead of HTML. Any host that shows that vocabulary can mount it: the
 * terminal (`main.ts`), the text host in the specs, or one you write. A host
 * that cannot show these tags refuses it at compile time.
 */
import { craftComponent, forNode, textUi } from '@craft-ts/component';
import { provideTasks, Tasks } from './tasks';

const { box, row, text } = textUi;

export const TaskBoard = craftComponent(
  'TerminalTaskBoard',
  { providers: [provideTasks()] },
  () =>
    box({}, [
      box(
        {
          border: true,
          fill: true,
          // Five tasks at a time; the box follows the selection, and the
          // wheel scrolls it.
          height: 5,
          color: 'cyan',
          title: function* () {
            return `Tasks · ${yield* Tasks.board.progress()}`;
          },
          // One gesture, one action: the board works out what the key means.
          keydown: function* (event) {
            yield* Tasks.board.press(event.key);
          },
        },
        [
          forNode(Tasks.board.lines, { track: (line) => line.index }, (line) =>
            text(
              {
                // A click on a line selects it. In a generator handler the
                // action is run with `yield*`, not returned.
                click: function* () {
                  yield* Tasks.board.select((yield* line()).index);
                },
                inverse: function* () {
                  return (yield* line()).selected;
                },
                color: function* () {
                  return (yield* line()).color;
                },
              },
              function* () {
                return (yield* line()).label;
              },
            ),
          ),
        ],
      ),
      row([text('↑↓ or click: select'), text('⏎ done'), text('^C quit')]),
    ]),
);
