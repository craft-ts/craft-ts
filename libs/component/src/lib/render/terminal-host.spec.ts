// @vitest-environment node
import { craftComputed, craftService, state } from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { ɵcreateCraftApplicationInjector } from '../bootstrap';
import { mountCraftComponentOnHost } from '../bridge';
import { craftComponent } from '../component';
import { forNode } from '../for-node';
import {
  createCraftTerminalHost,
  ɵcraftTerminalInput,
  ɵcraftTerminalKeys,
  ɵcraftTerminalView,
  type CraftTerminalInput,
} from './terminal-host';
import { textUi } from './text-host';

const { box, row, text } = textUi;

function fakeTerminal() {
  const writes: string[] = [];
  const listeners = new Set<(chunk: string | Uint8Array) => void>();
  const modes: boolean[] = [];
  const input: CraftTerminalInput = {
    on: (_event, listener) => listeners.add(listener),
    off: (_event, listener) => listeners.delete(listener),
    setRawMode: (raw) => modes.push(raw),
  };
  return {
    output: { write: (chunk: string) => writes.push(chunk) },
    input,
    writes,
    modes,
    listeners,
    type: (chunk: string) => {
      for (const listener of listeners) listener(chunk);
    },
    /** The screen after the last draw, escapes removed. */
    screen: () => {
      const draws = writes.filter((chunk) => chunk.startsWith('\x1b[H'));
      return (
        (draws.at(-1) ?? '')
          // eslint-disable-next-line no-control-regex -- ANSI escapes start with ESC
          .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
          .split('\r\n')
      );
    },
  };
}

// Lets the app's scheduler and the host's redraw run.
const settle = async () => {
  for (let index = 0; index < 10; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

describe('terminal host', () => {
  it('reads arrow keys as the DOM names them', () => {
    expect(ɵcraftTerminalKeys('\x1b[B\x1b[Aq\r\x1b')).toEqual([
      'ArrowDown',
      'ArrowUp',
      'q',
      'Enter',
      'Escape',
    ]);
  });

  it('draws an app with ANSI, redraws after a key, and gives the terminal back', async () => {
    const { TerminalTasks, provideTerminalTasks } = craftService(
      { name: 'terminalTasks', providedIn: 'toProvide' },
      function* () {
        const tasks = yield* state(
          'tasks',
          ['Wire the host', 'Ship it'],
          () => ({}),
        );
        const selected = yield* state('selected', 0, ({ update }) => ({
          down: () => update((index) => Math.min(index + 1, 1)),
          up: () => update((index) => Math.max(index - 1, 0)),
        }));
        yield* craftComputed('taskLines', function* () {
          const current = yield* selected();
          return (yield* tasks()).map((label, index) => ({
            label,
            selected: index === current,
          }));
        });
      },
    );
    const board = craftComponent(
      'TerminalTaskBoard',
      { providers: [provideTerminalTasks()] },
      () =>
        box(
          {
            border: true,
            title: 'Tasks',
            keydown: (event) =>
              event.key === 'ArrowDown'
                ? TerminalTasks.selected.down()
                : event.key === 'ArrowUp'
                  ? TerminalTasks.selected.up()
                  : undefined,
          },
          [
            forNode(
              TerminalTasks.taskLines,
              { track: (task) => task.label },
              (task) =>
                text(
                  {
                    inverse: function* () {
                      return (yield* task()).selected;
                    },
                  },
                  function* () {
                    return (yield* task()).label;
                  },
                ),
            ),
            row([text('↑↓: move'), text('^C: quit')]),
          ],
        ),
    );
    const terminal = fakeTerminal();
    const host = createCraftTerminalHost(terminal);
    const mounted = mountCraftComponentOnHost(
      board,
      host,
      host.root,
      ɵcreateCraftApplicationInjector({ providers: [] }),
    );
    await settle();

    expect(terminal.modes).toEqual([true]);
    // Alternate screen, cursor hidden, mouse clicks reported.
    expect(terminal.writes[0]).toBe(
      '\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h',
    );
    expect(terminal.screen()).toEqual([
      '┌ Tasks ────────────┐',
      '│  Wire the host    │',
      '│ Ship it           │',
      '│ ↑↓: move ^C: quit │',
      '└───────────────────┘',
    ]);
    // The highlighted line is drawn in reverse video.
    expect(terminal.writes.at(-1)).toContain('\x1b[7m Wire the host \x1b[27m');

    const drawsBefore = terminal.writes.length;
    terminal.type('\x1b[B');
    await settle();
    expect(terminal.screen().slice(1, 3)).toEqual([
      '│ Wire the host     │',
      '│  Ship it          │',
    ]);
    // One patch, one draw.
    expect(terminal.writes.length - drawsBefore).toBe(1);

    terminal.type('\x03');
    expect(terminal.modes).toEqual([true, false]);
    expect(terminal.writes.at(-1)).toBe(
      '\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l',
    );
    expect(terminal.listeners.size).toBe(0);
    mounted.destroy();
  });

  it('fills the terminal width, redraws on resize, and draws colours', async () => {
    const resizeListeners = new Set<() => void>();
    const terminal = fakeTerminal();
    const output = {
      ...terminal.output,
      columns: 20,
      on: (_event: 'resize', listener: () => void) =>
        resizeListeners.add(listener),
      off: (_event: 'resize', listener: () => void) =>
        resizeListeners.delete(listener),
    };
    const host = createCraftTerminalHost({ output });
    const status = craftComponent('TerminalStatus', {}, () =>
      box({ border: true, fill: true, title: 'Build' }, [
        text({ color: 'green' }, 'passed'),
        text({ color: 'gray', background: 'red' }, 'lint'),
      ]),
    );
    const mounted = mountCraftComponentOnHost(
      status,
      host,
      host.root,
      ɵcreateCraftApplicationInjector({ providers: [] }),
    );
    await settle();
    expect(terminal.screen()).toEqual([
      '┌ Build ───────────┐',
      '│ passed           │',
      '│ lint             │',
      '└──────────────────┘',
    ]);
    expect(terminal.writes.at(-1)).toContain('\x1b[32mpassed\x1b[39m');
    // Foreground inside, background around it.
    expect(terminal.writes.at(-1)).toContain(
      '\x1b[41m\x1b[90mlint\x1b[39m\x1b[49m',
    );

    output.columns = 14;
    for (const listener of resizeListeners) listener();
    await settle();
    expect(terminal.screen()).toEqual([
      '┌ Build ─────┐',
      '│ passed     │',
      '│ lint       │',
      '└────────────┘',
    ]);

    host.close();
    expect(resizeListeners.size).toBe(0);
    mounted.destroy();
  });

  it('cuts a screen taller than the terminal around the highlighted line', () => {
    const lines = ['top', 'a', 'b', 'c', '\x1b[7m d \x1b[27m', 'e', 'bottom'];
    // Highlighted line already in view: from the top.
    expect(ɵcraftTerminalView(lines, 5)).toEqual(lines.slice(0, 5));
    // Off screen: scrolled so it sits in the middle.
    expect(ɵcraftTerminalView(lines, 3)).toEqual(lines.slice(3, 6));
    // Never past the end.
    expect(
      ɵcraftTerminalView(['\x1b[7m x \x1b[27m', ...lines.slice(1)], 3),
    ).toEqual(['\x1b[7m x \x1b[27m', 'a', 'b']);
    expect(ɵcraftTerminalView(lines, undefined)).toEqual(lines);
  });

  it('reads a left click and the wheel, and ignores releases', () => {
    expect(
      ɵcraftTerminalInput(
        '\x1b[<0;5;3M\x1b[<0;5;3m\x1b[<64;1;1M\x1b[<65;2;4M\x1b[<2;1;1Mx',
      ),
    ).toEqual([
      { type: 'click', column: 4, row: 2 },
      { type: 'wheel', column: 0, row: 0, deltaY: -1 },
      { type: 'wheel', column: 1, row: 3, deltaY: 1 },
      { type: 'key', key: 'x' },
    ]);
  });

  it('fires a click on the element under the pointer, and it bubbles', async () => {
    const clicks: string[] = [];
    const menu = craftComponent('TerminalMenu', {}, () =>
      box(
        {
          border: true,
          title: 'Menu',
          click: () => {
            clicks.push('box');
          },
        },
        [
          row([
            text(
              {
                click: (event) => {
                  clicks.push(`open@${event.column},${event.row}`);
                },
              },
              'Open',
            ),
            text(
              {
                click: () => {
                  clicks.push('save');
                },
              },
              'Save',
            ),
          ]),
        ],
      ),
    );
    const terminal = fakeTerminal();
    const host = createCraftTerminalHost(terminal);
    const mounted = mountCraftComponentOnHost(
      menu,
      host,
      host.root,
      ɵcreateCraftApplicationInjector({ providers: [] }),
    );
    await settle();
    expect(terminal.screen()).toEqual([
      '┌ Menu ─────┐',
      '│ Open Save │',
      '└───────────┘',
    ]);
    // Rows and columns from 1 on the wire: `O` of Open is column 3, row 2.
    terminal.type('\x1b[<0;3;2M');
    terminal.type('\x1b[<0;8;2M');
    // On the border: only the box.
    terminal.type('\x1b[<0;1;1M');
    // Off the drawing: nothing.
    terminal.type('\x1b[<0;30;9M');
    expect(clicks).toEqual(['open@2,1', 'box', 'save', 'box', 'box']);
    host.close();
    mounted.destroy();
  });

  it('gives the keys to the box a click lands in', async () => {
    const keys: string[] = [];
    const panes = craftComponent('TerminalPanes', {}, () =>
      row([
        box(
          {
            border: true,
            keydown: (event) => {
              keys.push(`left:${event.key}`);
            },
          },
          [text('Left')],
        ),
        box(
          {
            border: true,
            keydown: (event) => {
              keys.push(`right:${event.key}`);
            },
          },
          [text('Right')],
        ),
      ]),
    );
    const terminal = fakeTerminal();
    const host = createCraftTerminalHost(terminal);
    const mounted = mountCraftComponentOnHost(
      panes,
      host,
      host.root,
      ɵcreateCraftApplicationInjector({ providers: [] }),
    );
    await settle();
    expect(terminal.screen()).toEqual([
      '┌──────┐ ┌───────┐',
      '│ Left │ │ Right │',
      '└──────┘ └───────┘',
    ]);
    // Before any click: the first element.
    terminal.type('a');
    // A click on `Right`: the right box takes the keys.
    terminal.type('\x1b[<0;12;2M');
    terminal.type('b');
    terminal.type('\x1b[<0;3;2M');
    terminal.type('c');
    expect(keys).toEqual(['left:a', 'right:b', 'left:c']);
    host.close();
    mounted.destroy();
  });

  it('scrolls the box under the wheel, unless the app takes the wheel', async () => {
    const wheels: number[] = [];
    let takeWheel = false;
    const log = craftComponent('TerminalLog', {}, () =>
      box(
        {
          border: true,
          height: 2,
          color: 'cyan',
          wheel: (event) => {
            wheels.push(event.deltaY);
            if (takeWheel) event.preventDefault();
          },
        },
        [text('line 1'), text('line 2'), text('line 3'), text('line 4')],
      ),
    );
    const terminal = fakeTerminal();
    const host = createCraftTerminalHost(terminal);
    const mounted = mountCraftComponentOnHost(
      log,
      host,
      host.root,
      ɵcreateCraftApplicationInjector({ providers: [] }),
    );
    await settle();
    expect(terminal.screen()).toEqual([
      '┌────────┐',
      '│ line 1 │',
      '│ line 2 │',
      '└─ 1-2/4 ┘',
    ]);
    // The frame is drawn in the box's colour.
    expect(terminal.writes.at(-1)).toContain('\x1b[36m┌────────┐\x1b[39m');

    terminal.type('\x1b[<65;3;2M');
    await settle();
    expect(terminal.screen().slice(1, 3)).toEqual(['│ line 2 │', '│ line 3 │']);
    terminal.type('\x1b[<65;3;2M\x1b[<65;3;2M\x1b[<65;3;2M');
    await settle();
    // Stops at the end.
    expect(terminal.screen().slice(1, 3)).toEqual(['│ line 3 │', '│ line 4 │']);

    takeWheel = true;
    terminal.type('\x1b[<64;3;2M');
    await settle();
    expect(terminal.screen().slice(1, 3)).toEqual(['│ line 3 │', '│ line 4 │']);
    expect(wheels).toEqual([1, 1, 1, 1, -1]);
    host.close();
    mounted.destroy();
  });
});
