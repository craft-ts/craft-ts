// @vitest-environment node
import {
  CraftHostElementError,
  craftComputed,
  craftService,
  DestroyRef,
  markYieldableValue,
  state,
  craftMethod,
} from '@craft-ts/core';
import { ɵinject as inject, ɵCRAFT_APP_START } from '@craft-ts/core/internal';
import { describe, expect, it, vi } from 'vitest';
import {
  bootstrapCraftOnHost,
  ɵcreateCraftApplicationInjector,
} from '../bootstrap';
import { mountCraftComponentOnHost } from '../bridge';
import { craftComponent } from '../component';
import { deferNode } from '../defer-node';
import { forNode } from '../for-node';
import { div } from '../hyperscript';
import { ifNode } from '../if-node';
import { portalNode } from '../portal-node';
import { signal } from '../host-runtime';
import {
  createCraftTerminalHost,
  ɵcraftTerminalInput,
  ɵcraftTerminalKeys,
  ɵcraftTerminalReader,
  ɵcraftTerminalView,
  type CraftTerminalInput,
} from './terminal-host';
import { createCraftTextHost, textUi } from './text-host';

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
          function* () {
            // An insertion exposing nothing.
          },
        );
        const selected = yield* state('selected', 0, function* ({ update }) {
          yield* craftMethod('down', () =>
            update((index) => Math.min(index + 1, 1)),
          );
          yield* craftMethod('up', () =>
            update((index) => Math.max(index - 1, 0)),
          );
        });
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

describe('terminal host: what the app writes stays text', () => {
  it('turns line breaks into spaces and drops control characters', async () => {
    const terminal = fakeTerminal();
    const host = createCraftTerminalHost({
      output: { ...terminal.output, columns: 30, rows: 1 },
    });
    const board = craftComponent('UnsafeText', {}, () =>
      box({ title: 'a\nb\x1b[2J' }, [
        text('one\ntwo\r\nthree'),
        text('\x1b]0;owned\x07bell\u009b31m'),
      ]),
    );
    const mounted = mountCraftComponentOnHost(
      board,
      host,
      host.root,
      ɵcreateCraftApplicationInjector({ providers: [] }, []),
    );
    await settle();
    const draw = terminal.writes.at(-1)!;
    // One line on a one-row screen: the newline did not add a second one.
    expect(draw.split('\r\n')).toHaveLength(1);
    expect(terminal.screen()).toEqual(['one two three']);
    // Only the host's own escapes are left: no OSC title, no clear screen.
    expect(draw).not.toContain('\x1b]');
    expect(draw).not.toContain('\x07');
    expect(draw).not.toContain('\u009b');
    expect(draw).not.toContain('\x1b[2J');
    host.close();
    mounted.destroy();
  });

  it('draws a box title and an unknown colour as plain text', () => {
    const host = createCraftTextHost();
    const root = host.createRoot('box');
    const panel = craftComponent('UnsafeTitle', {}, () =>
      box({ border: true, title: 'x\ty\x1b[31m' }, [
        text({ color: 'nope' as never }, 'body'),
      ]),
    );
    const mounted = mountCraftComponentOnHost(
      panel,
      host,
      root,
      ɵcreateCraftApplicationInjector({ providers: [] }, []),
    );
    // ESC is dropped: what is left of the sequence is visible text, not a
    // colour.
    expect(host.frame(root)).toEqual([
      '┌ x y[31m ──┐',
      '│ body      │',
      '└───────────┘',
    ]);
    mounted.destroy();
  });
});

describe('terminal host: input split across reads', () => {
  it('keeps an arrow cut between two chunks', () => {
    const reader = ɵcraftTerminalReader();
    expect(reader.read('\x1b')).toEqual([]);
    expect(reader.read('[')).toEqual([]);
    expect(reader.read('Bq')).toEqual([
      { type: 'key', key: 'ArrowDown' },
      { type: 'key', key: 'q' },
    ]);
    expect(reader.pending).toBe(false);
  });

  it('keeps a mouse report cut in the middle', () => {
    const reader = ɵcraftTerminalReader();
    expect(reader.read('\x1b[<0;3')).toEqual([]);
    expect(reader.read(';2M')).toEqual([{ type: 'click', column: 2, row: 1 }]);
  });

  it('keeps a UTF-8 character cut between two buffers', () => {
    const reader = ɵcraftTerminalReader();
    const bytes = new TextEncoder().encode('é日');
    expect(reader.read(bytes.slice(0, 1))).toEqual([]);
    expect(reader.read(bytes.slice(1, 3))).toEqual([{ type: 'key', key: 'é' }]);
    expect(reader.read(bytes.slice(3))).toEqual([{ type: 'key', key: '日' }]);
  });

  it('takes an ESC alone as Escape once nothing follows', async () => {
    const terminal = fakeTerminal();
    const host = createCraftTerminalHost(terminal);
    const keys: string[] = [];
    const panel = craftComponent('EscapePanel', {}, () =>
      box({ keydown: (event) => void keys.push(event.key) }, [text('x')]),
    );
    const mounted = mountCraftComponentOnHost(
      panel,
      host,
      host.root,
      ɵcreateCraftApplicationInjector({ providers: [] }, []),
    );
    terminal.type('\x1b');
    expect(keys).toEqual([]);
    await vi.waitFor(() => expect(keys).toEqual(['Escape']));
    terminal.type('\x1b');
    terminal.type('[A');
    expect(keys).toEqual(['Escape', 'ArrowUp']);
    host.close();
    mounted.destroy();
  });
});

describe('terminal host: capabilities', () => {
  it('declares none it never fires', () => {
    const host = createCraftTerminalHost(fakeTerminal());
    expect('whenIdle' in host).toBe(false);
    expect('whenVisible' in host).toBe(false);
    expect('dialog' in host).toBe(false);
    host.close();
  });

  it.each(['idle', 'viewport'] as const)(
    'loads a deferNode on %s through the fallback',
    async (trigger) => {
      const terminal = fakeTerminal();
      const host = createCraftTerminalHost(terminal);
      const lazy = craftComponent(`TerminalLazy_${trigger}`, {}, () =>
        box({}, [
          deferNode(async () => 'Loaded', {
            trigger,
            resolve: (value) => text(value),
            placeholder: () => text('Later'),
          }),
        ]),
      );
      const mounted = mountCraftComponentOnHost(
        lazy,
        host,
        host.root,
        ɵcreateCraftApplicationInjector({ providers: [] }, []),
      );
      await vi.waitFor(async () => {
        await settle();
        expect(terminal.screen()).toEqual(['Loaded']);
      });
      host.close();
      mounted.destroy();
    },
  );

  it('draws a portal to body at the end of the screen', async () => {
    const terminal = fakeTerminal();
    const host = createCraftTerminalHost(terminal);
    const open = signal(true);
    const isOpen = markYieldableValue(() => open(), 'isOpen');
    const menu = craftComponent('TerminalPortal', {}, () =>
      box({}, [
        text('Page'),
        ifNode(isOpen, () => portalNode('body', text('Menu'))),
      ]),
    );
    const mounted = mountCraftComponentOnHost(
      menu,
      host,
      host.root,
      ɵcreateCraftApplicationInjector({ providers: [] }, []),
    );
    await settle();
    expect(terminal.screen()).toEqual(['Page', 'Menu']);
    open.set(false);
    await settle();
    expect(terminal.screen()).toEqual(['Page']);
    host.close();
    mounted.destroy();
  });
});

describe('a mount the host refuses', () => {
  it('takes back what it inserted and runs the boot cleanup', () => {
    const host = createCraftTextHost();
    const root = host.createRoot('box');
    const cleaned = vi.fn();
    const broken = craftComponent('HalfMounted', {}, () =>
      box({}, [text('first'), div('not a text tag')]),
    );
    expect(() =>
      bootstrapCraftOnHost(
        // @ts-expect-error -- `div` is not in the text vocabulary.
        broken,
        {
          host,
          root,
          providers: [
            {
              provide: ɵCRAFT_APP_START,
              multi: true,
              useValue: () => inject(DestroyRef).onDestroy(cleaned),
            },
          ],
        },
      ),
    ).toThrow(CraftHostElementError);
    // The sibling mounted before the refusal is gone, and the cleanup ran.
    expect(root.children).toEqual([]);
    expect(cleaned).toHaveBeenCalledTimes(1);
  });

  it('leaves what the root held before', () => {
    const host = createCraftTextHost();
    const root = host.createRoot('box');
    const kept = host.createElement('text');
    host.appendChild(root, kept);
    const broken = craftComponent('HalfMountedAgain', {}, () =>
      box({}, [text('first'), div('no')]),
    );
    expect(() =>
      mountCraftComponentOnHost(
        // @ts-expect-error -- `div` is not in the text vocabulary.
        broken,
        host,
        root,
        ɵcreateCraftApplicationInjector({ providers: [] }, []),
      ),
    ).toThrow(CraftHostElementError);
    expect(root.children).toEqual([kept]);
  });
});
