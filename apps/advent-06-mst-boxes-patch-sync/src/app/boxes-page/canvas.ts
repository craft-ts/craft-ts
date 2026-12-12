/**
 * Upstream `stores/domain-state.js`: the `Box`, `Arrow` and `Store` models, as
 * plain values and pure functions.
 *
 * MST models are mutable trees with identifiers and references. Here the
 * canvas is one immutable JSON value: boxes are keyed by id (`types.map`),
 * arrows and the selection hold ids (`types.reference`) and are resolved when
 * they are read. Every action is a function `Canvas → Canvas` that returns the
 * same object when nothing changes, so its patches are empty.
 */
import {
  applyJsonPatches,
  describePatch,
  type Json,
  type JsonPatch,
} from '../json-patch';

export type Box = {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
};

/** `types.reference(Box)` on both ends: the ids of two boxes. */
export type Arrow = {
  readonly id: string;
  readonly from: string;
  readonly to: string;
};

export type Canvas = {
  readonly boxes: { readonly [id: string]: Box };
  readonly arrows: readonly Arrow[];
  /** `types.maybeNull(types.reference(Box))` */
  readonly selection: string | null;
};

/** Size of the drawing area. Upstream draws on the whole window. */
export const CANVAS_WIDTH = 960;
export const CANVAS_HEIGHT = 540;

/** A box as the template draws it: upstream `BoxView`. */
export type BoxView = {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly selected: boolean;
};

/** An arrow as the template draws it: upstream `ArrowView`. */
export type ArrowView = { readonly id: string; readonly d: string };

/** Upstream `generateStuff(20)`, behind the `!` button. */
export const GENERATED_COUNT = 20;

/** Upstream `Store.create({...})`: Rotterdam → Bratislava. */
export const INITIAL_CANVAS: Canvas = {
  boxes: {
    'ce9131ee-f528-4952-a012-543780c5e66d': {
      id: 'ce9131ee-f528-4952-a012-543780c5e66d',
      name: 'Rotterdam',
      x: 100,
      y: 100,
    },
    '14194d76-aa31-45c5-a00c-104cc550430f': {
      id: '14194d76-aa31-45c5-a00c-104cc550430f',
      name: 'Bratislava',
      x: 650,
      y: 300,
    },
  },
  arrows: [
    {
      id: '7b5d33c1-5e12-4278-b1c5-e4ae05c036bd',
      from: 'ce9131ee-f528-4952-a012-543780c5e66d',
      to: '14194d76-aa31-45c5-a00c-104cc550430f',
    },
  ],
  selection: null,
};

/** Upstream view `Box.width`. */
export function boxWidth(box: Box): number {
  return box.name.length * 15;
}

/** Upstream `Store.setSelection`. A reference to a missing box is no selection. */
export function selectBox(canvas: Canvas, id: string | null): Canvas {
  const selection = id !== null && id in canvas.boxes ? id : null;
  return selection === canvas.selection ? canvas : { ...canvas, selection };
}

function withBox(canvas: Canvas, box: Box): Canvas {
  return { ...canvas, boxes: { ...canvas.boxes, [box.id]: box } };
}

/**
 * Upstream `Box.move(dx, dy)`, written as the position the drag has reached:
 * the drag reports its offset from where the pointer went down, not the step
 * since the last event.
 */
export function placeBox(
  canvas: Canvas,
  id: string,
  x: number,
  y: number,
): Canvas {
  const box = canvas.boxes[id];
  if (!box || (box.x === x && box.y === y)) return canvas;
  return withBox(canvas, { ...box, x, y });
}

/** Upstream `Box.setName`. */
export function renameBox(canvas: Canvas, id: string, name: string): Canvas {
  const box = canvas.boxes[id];
  if (!box || box.name === name) return canvas;
  return withBox(canvas, { ...box, name });
}

/** Upstream `Store.addArrow`. */
function addArrow(canvas: Canvas, arrow: Arrow): Canvas {
  return { ...canvas, arrows: [...canvas.arrows, arrow] };
}

export type NewBox = Box & { readonly arrowId: string };

/**
 * Upstream `Store.createBox(name, x, y, source)`: add the box, select it, and
 * draw an arrow from the box that was selected before, if any.
 */
export function createBox(canvas: Canvas, box: NewBox): Canvas {
  const { arrowId, ...created } = box;
  const source = canvas.selection;
  const added = selectBox(withBox(canvas, created), created.id);
  return source === null
    ? added
    : addArrow(added, { id: arrowId, from: source, to: created.id });
}

export type RandomSource = {
  readonly next: () => number;
  readonly uuid: () => string;
};

/**
 * Upstream `generateStuff(number)`: `number` boxes named `#0`, `#1`…, then
 * `number` arrows between random boxes, the existing ones included.
 */
export function generateStuff(
  canvas: Canvas,
  count: number,
  random: RandomSource,
): Canvas {
  const boxes = Array.from({ length: count }, (_, index) => ({
    id: random.uuid(),
    name: `#${index}`,
    x: Math.round(random.next() * CANVAS_WIDTH * 0.5),
    y: Math.round(random.next() * (CANVAS_HEIGHT - 60)),
  }));
  const withBoxes = boxes.reduce(withBox, canvas);
  const ids = Object.keys(withBoxes.boxes);
  const pick = () => ids[Math.floor(random.next() * ids.length)] ?? '';
  return Array.from({ length: count }).reduce<Canvas>(
    (current) =>
      addArrow(current, { id: random.uuid(), from: pick(), to: pick() }),
    withBoxes,
  );
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBox(value: unknown, id: string): value is Box {
  return (
    isRecord(value) &&
    value['id'] === id &&
    typeof value['name'] === 'string' &&
    typeof value['x'] === 'number' &&
    typeof value['y'] === 'number'
  );
}

function isArrow(value: unknown): value is Arrow {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['from'] === 'string' &&
    typeof value['to'] === 'string'
  );
}

/** MST checks a patched tree against its types; this is the same check. */
export function isCanvas(value: unknown): value is Canvas {
  if (!isRecord(value)) return false;
  const { boxes, arrows, selection } = value;
  return (
    isRecord(boxes) &&
    Object.entries(boxes).every(([id, box]) => isBox(box, id)) &&
    Array.isArray(arrows) &&
    arrows.every(isArrow) &&
    (selection === null || typeof selection === 'string')
  );
}

/** Upstream `applyPatch(store, patches)`: a batch that does not type-check is refused. */
export function applyCanvasPatches(
  canvas: Canvas,
  patches: readonly JsonPatch[],
): Canvas {
  const patched: Json | undefined = applyJsonPatches(canvas, patches);
  return isCanvas(patched) ? patched : canvas;
}

export function boxViews(canvas: Canvas): readonly BoxView[] {
  return Object.values(canvas.boxes).map((box) => ({
    ...box,
    width: boxWidth(box),
    selected: canvas.selection === box.id,
  }));
}

/** Upstream `ArrowView`: `if (!from || !to) return null`, then a straight path. */
export function arrowViews(canvas: Canvas): readonly ArrowView[] {
  return canvas.arrows.flatMap(({ id, from, to }) => {
    const start = canvas.boxes[from];
    const end = canvas.boxes[to];
    if (!start || !end) return [];
    const x1 = start.x + boxWidth(start) / 2;
    const x2 = end.x + boxWidth(end) / 2;
    return [{ id, d: `M${x1} ${start.y + 30} L${x2} ${end.y + 30}` }];
  });
}

export function selectedBox(canvas: Canvas): Box | undefined {
  return canvas.selection === null ? undefined : canvas.boxes[canvas.selection];
}

/** Which way a message went: upstream `socket.send` or `socket.onmessage`. */
export type Direction = 'sent' | 'received';

export type JournalEntry = {
  readonly seq: number;
  readonly direction: Direction;
  readonly lines: readonly string[];
};

export type Journal = {
  readonly sent: number;
  readonly received: number;
  readonly entries: readonly JournalEntry[];
};

export const EMPTY_JOURNAL: Journal = { sent: 0, received: 0, entries: [] };

/** The journal keeps the last messages; upstream's server logs every one. */
export const JOURNAL_SIZE = 6;

/** Lines shown per message: a generated batch carries forty patches. */
const LINES_PER_ENTRY = 3;

export function record(
  journal: Journal,
  direction: Direction,
  patches: readonly JsonPatch[],
): Journal {
  const sent = journal.sent + (direction === 'sent' ? 1 : 0);
  const received = journal.received + (direction === 'received' ? 1 : 0);
  const shown = patches.slice(0, LINES_PER_ENTRY).map(describePatch);
  const hidden = patches.length - shown.length;
  const entry: JournalEntry = {
    seq: sent + received,
    direction,
    lines: hidden > 0 ? [...shown, `… ${hidden} autres patchs`] : shown,
  };
  return {
    sent,
    received,
    entries: [entry, ...journal.entries].slice(0, JOURNAL_SIZE),
  };
}

export function journalSummary(journal: Journal): string {
  return `${journal.sent} envoyé(s) · ${journal.received} reçu(s)`;
}
