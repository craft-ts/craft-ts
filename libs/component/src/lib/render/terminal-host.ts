import type { CraftTestElement, CraftTestNode } from './test-host';
import {
  createCraftTextHost,
  ɵcraftTextFocusTarget,
  ɵcraftTextHitAt,
  ɵcraftTextIsHighlighted,
  ɵcraftTextScroll,
  ɵcraftTextScrollBy,
  ɵcraftTextScrollKept,
  ɵlayoutCraftTextLines,
  type CraftTextColor,
  type CraftTextLine,
  type CraftTextHost,
  type CraftTextLook,
} from './text-host';

/** Where the terminal host draws: `process.stdout`, or anything with `write`. */
export interface CraftTerminalOutput {
  write(chunk: string): unknown;
  /** The terminal's width. Without it, the screen is as wide as its content. */
  readonly columns?: number;
  /**
   * Its height. A screen taller than it is cut to it, scrolled so that the
   * highlighted (`inverse`) line stays in view.
   */
  readonly rows?: number;
  /** `resize` is when `columns` or `rows` change: the host redraws. */
  on?(event: 'resize', listener: () => void): unknown;
  off?(event: 'resize', listener: () => void): unknown;
}

/** Where it reads keys: `process.stdin`, or anything that emits `data`. */
export interface CraftTerminalInput {
  on(event: 'data', listener: (chunk: string | Uint8Array) => void): unknown;
  off?(event: 'data', listener: (chunk: string | Uint8Array) => void): unknown;
  /** Present on a TTY: keys then arrive one by one, unechoed. */
  setRawMode?(raw: boolean): unknown;
  resume?(): unknown;
  pause?(): unknown;
}

export interface CraftTerminalHostOptions {
  readonly output: CraftTerminalOutput;
  /** Without it, the host only draws. */
  readonly input?: CraftTerminalInput;
  /**
   * Ctrl+C. Without it, the host closes itself. Raw mode stops the terminal
   * from turning Ctrl+C into a signal, so the host is the one to handle it.
   */
  readonly onInterrupt?: () => void;
  /**
   * Reads left clicks, fired as `click` on the element under the pointer
   * (with its `column` and `row`). On by default when there is an input.
   */
  readonly mouse?: boolean;
}

/**
 * The text host, drawn on a real terminal with ANSI escapes: the same Craft
 * components, services and reactivity, on a screen of characters.
 *
 * Mount into `root` (`bootstrapCraftOnHost(App, { host, root: host.root })`).
 * The screen is as wide as the terminal (`output.columns`), redrawn when it
 * is resized; lines too long are cut with `…`, a screen too tall is cut to
 * `output.rows` around the highlighted line. `text` colours are drawn.
 * Every change to the tree redraws the screen once, a microtask later, so a
 * patch that touches several nodes draws once. Keys typed in the terminal are
 * pressed on the focused element, else the first one, as `keydown` events
 * with the DOM's key names (`ArrowDown`, `Enter`, `Escape`, `a`…).
 *
 * @experimental Mounting on a custom host is an experiment: its behaviour
 * (cleanup, capabilities, input) may still change in a minor release.
 */
export interface CraftTerminalHost
  extends Omit<
    CraftTextHost,
    'whenIdle' | 'whenVisible' | 'dialog' | 'idle' | 'reveal' | 'body'
  > {
  /** The node to mount the app into. */
  readonly root: CraftTestElement;
  /** Draws the screen now. */
  draw(): void;
  /** Stops reading keys and gives the terminal back as it was. */
  close(): void;
}

const ENTER_SCREEN = '\x1b[?1049h\x1b[?25l';
const LEAVE_SCREEN = '\x1b[?25h\x1b[?1049l';
// Button presses and releases, reported as `ESC [ < b ; x ; y M`.
const MOUSE_ON = '\x1b[?1000h\x1b[?1006h';
const MOUSE_OFF = '\x1b[?1006l\x1b[?1000l';
const HOME = '\x1b[H';
const CLEAR_LINE_END = '\x1b[K';
const CLEAR_BELOW = '\x1b[J';
const COLORS: Readonly<Record<CraftTextColor, number>> = {
  red: 31,
  green: 32,
  yellow: 33,
  blue: 34,
  magenta: 35,
  cyan: 36,
  gray: 90,
};

const ansi: CraftTextLook = {
  // Reverse video, padded so the line keeps the width of the text frame's `[…]`.
  inverse: (line) => `\x1b[7m ${line} \x1b[27m`,
  color: (line, color) => `\x1b[${COLORS[color]}m${line}\x1b[39m`,
  // Background codes are the foreground ones plus 10.
  background: (line, color) => `\x1b[${COLORS[color] + 10}m${line}\x1b[49m`,
};

const KEYS: Readonly<Record<string, string>> = {
  '\x1b[A': 'ArrowUp',
  '\x1b[B': 'ArrowDown',
  '\x1b[C': 'ArrowRight',
  '\x1b[D': 'ArrowLeft',
  '\x1b[H': 'Home',
  '\x1b[F': 'End',
  '\x1b': 'Escape',
  '\r': 'Enter',
  '\n': 'Enter',
  '\t': 'Tab',
  '\x7f': 'Backspace',
  ' ': ' ',
};
const INTERRUPT = '\x03';

/** What the terminal sent: a key by its DOM name, or a left click. */
export type CraftTerminalInputEvent =
  | { readonly type: 'key'; readonly key: string }
  | { readonly type: 'interrupt' }
  /** `column` and `row` from 0, on the screen. */
  | { readonly type: 'click'; readonly column: number; readonly row: number }
  /** `deltaY`: -1 up, 1 down. */
  | {
      readonly type: 'wheel';
      readonly column: number;
      readonly row: number;
      readonly deltaY: number;
    };

/** The events in one chunk read from the terminal, taken as complete. */
export function ɵcraftTerminalInput(chunk: string): CraftTerminalInputEvent[] {
  return parseTerminalInput(chunk, true).events;
}

// The start of an escape sequence that more bytes may finish: `ESC`,
// `ESC [`, `ESC [ < 0 ; 12`…
// eslint-disable-next-line no-control-regex -- ANSI escapes start with ESC
const UNFINISHED_SEQUENCE = /^\x1b(\[[0-9;<]*)?$/;

function parseTerminalInput(
  chunk: string,
  final: boolean,
): { events: CraftTerminalInputEvent[]; rest: string } {
  const events: CraftTerminalInputEvent[] = [];
  let index = 0;
  while (index < chunk.length) {
    const rest = chunk.slice(index);
    // A sequence cut by the end of the chunk waits for the next one.
    if (!final && UNFINISHED_SEQUENCE.test(rest)) return { events, rest };
    // eslint-disable-next-line no-control-regex -- ANSI escapes start with ESC
    const mouse = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/.exec(rest);
    if (mouse) {
      // Left button pressed, or the wheel; releases and other buttons are
      // ignored.
      const at = { column: Number(mouse[2]) - 1, row: Number(mouse[3]) - 1 };
      if (mouse[4] === 'M' && mouse[1] === '0') {
        events.push({ type: 'click', ...at });
      } else if (mouse[4] === 'M' && (mouse[1] === '64' || mouse[1] === '65')) {
        events.push({
          type: 'wheel',
          ...at,
          deltaY: mouse[1] === '64' ? -1 : 1,
        });
      }
      index += mouse[0].length;
      continue;
    }
    // An escape sequence (`ESC [ A`), else one character.
    // eslint-disable-next-line no-control-regex -- ANSI escapes start with ESC
    const sequence = /^\x1b\[[0-9;]*[A-Za-z~]/.exec(rest);
    const raw = sequence ? sequence[0] : [...rest][0];
    events.push(
      raw === INTERRUPT
        ? { type: 'interrupt' }
        : { type: 'key', key: KEYS[raw] ?? raw },
    );
    index += raw.length;
  }
  return { events, rest: '' };
}

/**
 * Reads the terminal's input chunk by chunk. A key can arrive split across
 * two `data` events (an arrow's `ESC` in one, `[B` in the next) and so can a
 * UTF-8 character: both are kept until the rest arrives. An `ESC` alone is
 * the Escape key or the start of a sequence; `flush` settles it as Escape
 * when nothing followed.
 */
export interface CraftTerminalReader {
  read(chunk: string | Uint8Array): CraftTerminalInputEvent[];
  /** Whether bytes are held, waiting for the rest of a sequence. */
  readonly pending: boolean;
  /** Takes what is held as complete. */
  flush(): CraftTerminalInputEvent[];
}

export function ɵcraftTerminalReader(): CraftTerminalReader {
  const decoder = new TextDecoder();
  let held = '';
  return {
    read(chunk) {
      const text =
        typeof chunk === 'string'
          ? chunk
          : decoder.decode(chunk, { stream: true });
      const { events, rest } = parseTerminalInput(held + text, false);
      held = rest;
      return events;
    },
    get pending() {
      return held !== '';
    },
    flush() {
      const { events } = parseTerminalInput(held, true);
      held = '';
      return events;
    },
  };
}

/** The DOM key names of one chunk read from the terminal. */
export function ɵcraftTerminalKeys(chunk: string): string[] {
  return ɵcraftTerminalInput(chunk).flatMap((event) =>
    event.type === 'key' ? [event.key] : [],
  );
}

const INVERSE_START = '\x1b[7m';

/**
 * The `rows` lines of `lines` to show: from the top, or scrolled so the
 * first highlighted line sits in the middle when it would be off screen.
 */
export function ɵcraftTerminalView(
  lines: readonly string[],
  rows: number | undefined,
): readonly string[] {
  const start = ɵcraftTextScroll(lines, rows, (line) =>
    line.includes(INVERSE_START),
  );
  return rows === undefined || start === undefined
    ? lines
    : lines.slice(start, start + rows);
}

const WRITES = [
  'appendChild',
  'insertBefore',
  'removeChild',
  'setAttribute',
  'removeAttribute',
  'setProperty',
  'setValue',
  'setStyle',
] as const;

/**
 * @experimental Mounting on a custom host is an experiment: its behaviour
 * (cleanup, capabilities, input) may still change in a minor release.
 */
export function createCraftTerminalHost(
  options: CraftTerminalHostOptions,
): CraftTerminalHost {
  const host = createCraftTextHost();
  const root = host.createRoot('box');
  // Capabilities of the test host that nothing on a terminal fires: without
  // them the interpreter falls back (an `idle` defer starts on a timer, a
  // `viewport` one at once). A portal to `body` renders at the end of the
  // screen, where the terminal draws it.
  const capabilities = host as Partial<CraftTextHost>;
  delete capabilities.whenIdle;
  delete capabilities.whenVisible;
  delete capabilities.dialog;
  delete capabilities.idle;
  delete capabilities.reveal;
  host.bodyOf = () => root;
  let scheduled = false;
  let closed = false;

  // What the screen shows now, for clicks.
  let shown: readonly CraftTextLine[] = [];

  const draw = () => {
    scheduled = false;
    if (closed) return;
    // A pseudo-terminal nobody sized reports 0 columns: no width, then.
    const columns = options.output.columns;
    const lines = ɵlayoutCraftTextLines(
      root,
      ansi,
      columns !== undefined && columns > 0 ? columns : undefined,
    );
    const rows = options.output.rows;
    const start = ɵcraftTextScrollKept(
      root,
      lines,
      rows,
      ɵcraftTextIsHighlighted,
    );
    shown =
      start === undefined || rows === undefined
        ? lines
        : lines.slice(start, start + rows);
    options.output.write(
      HOME +
        shown.map((line) => line.text + CLEAR_LINE_END).join('\r\n') +
        CLEAR_BELOW,
    );
  };
  const schedule = () => {
    if (scheduled || closed) return;
    scheduled = true;
    queueMicrotask(draw);
  };

  // Every write to the tree schedules one redraw.
  for (const name of WRITES) {
    const write = host[name] as (...args: unknown[]) => unknown;
    (host as unknown as Record<string, unknown>)[name] = (
      ...args: unknown[]
    ) => {
      const result = write.apply(host, args);
      schedule();
      return result;
    };
  }

  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(escapeTimer);
    options.input?.off?.('data', onData);
    options.input?.setRawMode?.(false);
    options.input?.pause?.();
    options.output.off?.('resize', schedule);
    options.output.write((mouse ? MOUSE_OFF : '') + LEAVE_SCREEN);
  };
  const interrupt = options.onInterrupt ?? close;

  const reader = ɵcraftTerminalReader();
  // How long an `ESC` alone waits for the rest of a sequence before it is
  // taken as the Escape key.
  const ESCAPE_WAIT_MS = 30;
  let escapeTimer: ReturnType<typeof setTimeout> | undefined;

  function onData(chunk: string | Uint8Array) {
    clearTimeout(escapeTimer);
    handle(reader.read(chunk));
    if (reader.pending && !closed) {
      escapeTimer = setTimeout(() => handle(reader.flush()), ESCAPE_WAIT_MS);
    }
  }

  function handle(events: readonly CraftTerminalInputEvent[]) {
    for (const event of events) {
      if (closed) return;
      if (event.type === 'interrupt') interrupt();
      else if (event.type === 'key') host.press(root, event.key);
      else if (event.type === 'wheel') wheel(event);
      else {
        // On the deepest element under the pointer; it bubbles from there.
        const target = ɵcraftTextHitAt(shown[event.row], event.column);
        if (!target) continue;
        // A click gives the keys to the nearest element that takes them.
        const focus = ɵcraftTextFocusTarget(target);
        if (focus) host.focus?.(focus);
        host.fire(target, 'click', { ...event });
      }
    }
  }

  // A wheel the app did not cancel scrolls the nearest scrolled box under
  // the pointer, else the screen.
  function wheel(event: { column: number; row: number; deltaY: number }) {
    const target = ɵcraftTextHitAt(shown[event.row], event.column);
    if (target && host.fire(target, 'wheel', { ...event }).defaultPrevented) {
      return;
    }
    for (
      let current: CraftTestNode | null = target ?? null;
      current;
      current = current.parent
    ) {
      if (ɵcraftTextScrollBy(current, event.deltaY)) return schedule();
    }
    if (ɵcraftTextScrollBy(root, event.deltaY)) schedule();
  }

  const mouse = options.input !== undefined && options.mouse !== false;
  options.output.write(ENTER_SCREEN + (mouse ? MOUSE_ON : ''));
  options.output.on?.('resize', schedule);
  if (options.input) {
    options.input.setRawMode?.(true);
    options.input.on('data', onData);
    options.input.resume?.();
  }

  return Object.assign(host, { root, draw, close });
}
