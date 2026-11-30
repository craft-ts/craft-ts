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
            return `Tasks · ${yield* Tasks.progress()}`;
          },
          // The state is read when the key arrives, not when the board was
          // drawn: two keys in one chunk (↓ then ⏎) come before any redraw.
          keydown: function* (event) {
            const last = (yield* Tasks.tasks()).length - 1;
            if (event.key === 'ArrowDown') yield* Tasks.selected.down(last);
            else if (event.key === 'ArrowUp') yield* Tasks.selected.up();
            else if (event.key === 'Enter') {
              yield* Tasks.tasks.toggle(yield* Tasks.selected());
            }
          },
        },
        [
          forNode(Tasks.lines, { track: (line) => line.index }, (line) =>
            text(
              {
                // A click on a line selects it. In a generator handler the
                // action is run with `yield*`, not returned.
                click: function* () {
                  yield* Tasks.selected.select((yield* line()).index);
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
