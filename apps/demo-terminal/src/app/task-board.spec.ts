/**
 * The app, run without a terminal: on the text host, where a spec reads the
 * screen as strings and presses keys, then on the terminal host with fake
 * streams, to check what it writes and how it quits.
 */
import {
  bootstrapCraftOnHost,
  craftTestFindAll,
  createCraftTerminalHost,
  createCraftTestHost,
  createCraftTextHost,
  type CraftTerminalInput,
} from '@craft-ts/component';
import { describe, expect, it } from 'vitest';
import { TaskBoard } from './task-board';

// Lets the app's scheduler and the host's redraw run.
const settle = async () => {
  for (let index = 0; index < 10; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

function onTextHost() {
  const host = createCraftTextHost();
  const root = host.createRoot('box');
  const app = bootstrapCraftOnHost(TaskBoard, { host, root });
  return { host, root, app, frame: () => host.frame(root, { columns: 32 }) };
}

describe('the task board on the text host', () => {
  it('draws the first five tasks in a box as wide as the screen', async () => {
    const { frame, app } = onTextHost();
    await settle();
    expect(frame()).toEqual([
      '┌ Tasks · 2/8 done ────────────┐',
      '│ [✔ Wire the host]            │',
      '│ ✔ Draw with ANSI             │',
      '│ · Read the keys              │',
      '│ · Click with the mouse       │',
      '│ · Scroll inside a box        │',
      '└─────────────────────── 1-5/8 ┘',
      // Too long for 32 columns: cut with `…`.
      '↑↓ or click: select ⏎ done ^C q…',
    ]);
    app.destroy();
  });

  it('moves the selection with the arrows and marks a task done with Enter', async () => {
    const { host, root, frame, app } = onTextHost();
    await settle();
    host.press(root, 'ArrowDown');
    host.press(root, 'ArrowDown');
    host.press(root, 'Enter');
    await settle();
    expect(frame()[0]).toContain('3/8 done');
    expect(frame()[3]).toContain('[✔ Read the keys]');
    host.press(root, 'Enter');
    await settle();
    expect(frame()[0]).toContain('2/8 done');
    app.destroy();
  });

  it('scrolls the box to follow the selection past its height', async () => {
    const { host, root, frame, app } = onTextHost();
    await settle();
    for (let index = 0; index < 7; index += 1) host.press(root, 'ArrowDown');
    await settle();
    expect(frame().join('\n')).toContain('[· Ship it]');
    expect(frame().join('\n')).not.toContain('Wire the host');
    app.destroy();
  });

  it('selects a task on click', async () => {
    const { host, root, frame, app } = onTextHost();
    await settle();
    const lines = craftTestFindAll(root, 'text');
    host.fire(lines[4]!, 'click', { column: 2, row: 5 });
    await settle();
    expect(frame()[5]).toContain('[· Scroll inside a box]');
    app.destroy();
  });

  it('is refused at compile time by a host that shows HTML only', () => {
    const html = createCraftTestHost({ elements: new Set(['div', 'span']) });
    const htmlOnly = html as typeof html & {
      readonly elements: ReadonlySet<'div' | 'span'>;
    };
    // The board renders `box`, `row` and `text`, which this host cannot show:
    // a type error here, and `CraftHostElementError` at run time.
    expect(() =>
      bootstrapCraftOnHost(
        // @ts-expect-error -- a host without the text vocabulary.
        TaskBoard,
        { host: htmlOnly, root: htmlOnly.createRoot('div') },
      ),
    ).toThrow(/box/);
  });
});

describe('the task board on the terminal host', () => {
  function fakeTerminal() {
    const writes: string[] = [];
    const listeners = new Set<(chunk: string | Uint8Array) => void>();
    const input: CraftTerminalInput = {
      on: (_event, listener) => listeners.add(listener),
      off: (_event, listener) => listeners.delete(listener),
      setRawMode: () => undefined,
    };
    return {
      output: { write: (chunk: string) => writes.push(chunk), columns: 32 },
      input,
      writes,
      type: (chunk: string) => {
        for (const listener of listeners) listener(chunk);
      },
    };
  }

  it('draws with ANSI colours, reads keys, and quits on Ctrl+C', async () => {
    const terminal = fakeTerminal();
    let quit = 0;
    const host = createCraftTerminalHost({
      output: terminal.output,
      input: terminal.input,
      onInterrupt: () => {
        quit += 1;
        app.destroy();
        host.close();
      },
    });
    const app = bootstrapCraftOnHost(TaskBoard, { host, root: host.root });
    await settle();
    const screen = terminal.writes.at(-1)!;
    // The frame in cyan, a done task in green, the selection in reverse video.
    expect(screen).toContain('\x1b[36m┌');
    expect(screen).toContain('\x1b[32m✔ Draw with ANSI');
    expect(screen).toContain('\x1b[7m');

    // Three keys in one chunk, read before any redraw: ↓ ↓ then ⏎ marks
    // the third task done.
    terminal.type('\x1b[B\x1b[B\r');
    await settle();
    expect(terminal.writes.at(-1)).toContain('3/8 done');

    terminal.type('\x03');
    expect(quit).toBe(1);
    // The terminal is given back: cursor shown, main screen restored.
    expect(terminal.writes.at(-1)).toContain('\x1b[?1049l');
  });
});
