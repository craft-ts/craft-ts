import { customElement } from '../hyperscript';
import type {
  CraftNodeChildren,
  CraftNodeChildrenDependencies,
  CraftNodeDependencies,
  ElementNode,
} from './vnode';
import {
  createCraftTestHost,
  type CraftTestElement,
  type CraftTestEvent,
  type CraftTestHost,
  type CraftTestNode,
} from './test-host';

/**
 * A host that draws to text, as a terminal would: same Craft components,
 * services and reactivity, another runtime. It shows its own vocabulary
 * (`box`, `row`, `text`) and refuses HTML, so an HTML component mounted on
 * it fails with `CraftHostElementError`.
 *
 * Layout: a `box` stacks its children, a `row` sets them side by side, a
 * `text` is one line. A box with `border` gets a frame, with its `title` in
 * the top edge, and with `fill` it takes the whole width it is given. A
 * `text` with `inverse` is shown between brackets, as a terminal shows a
 * highlighted line; its `color` is left to hosts that draw colour. A line
 * wider than its room is cut with `…`.
 *
 * @experimental Mounting on a custom host is an experiment: its behaviour
 * (cleanup, capabilities, input) may still change in a minor release.
 */
export interface CraftTextHost extends CraftTestHost {
  /** Its vocabulary, typed: mounting a component that renders another tag is a compile error. */
  readonly elements: ReadonlySet<CraftTextElement>;
  /**
   * The text the tree under `root` shows now, one string per line, in
   * `columns` columns when given (else as wide as the content).
   */
  frame(root: CraftTestNode, options?: { readonly columns?: number }): string[];
  /**
   * Presses `key`: a `keydown` on the focused element, else on the first
   * element under `root`, bubbling to its parents.
   */
  press(
    root: CraftTestNode,
    key: string,
  ): { readonly defaultPrevented: boolean };
}

export type CraftTextElement = 'box' | 'row' | 'text';

export const CRAFT_TEXT_ELEMENTS: ReadonlySet<CraftTextElement> = new Set([
  'box',
  'row',
  'text',
] as const);

type TextEvents = {
  readonly keydown?: (
    event: CraftTestEvent & { readonly key: string },
  ) => unknown;
  /** A left click on the terminal host, `column` and `row` on the screen. */
  readonly click?: (
    event: CraftTestEvent & { readonly column: number; readonly row: number },
  ) => unknown;
  /**
   * The wheel on the terminal host, `deltaY` -1 up, 1 down. Unless a handler
   * calls `preventDefault()`, it then scrolls the box under the pointer.
   */
  readonly wheel?: (
    event: CraftTestEvent & {
      readonly column: number;
      readonly row: number;
      readonly deltaY: number;
    },
  ) => unknown;
};

/** A value, or a reactive read of it (a function, or a generator over services). */
export type CraftTextBinding<Value> =
  | Value
  | (() => Value)
  | (() => Generator<unknown, Value, any>);

export type CraftTextBoxProps = TextEvents & {
  readonly border?: boolean;
  /** Takes the whole width it is given (the terminal's, at the root). */
  readonly fill?: boolean;
  /**
   * At most this many lines of content: the rest scrolls, keeping the
   * highlighted (`inverse`) line in view. A bordered box shows where it is
   * in its bottom edge (`3-5/9`). The wheel scrolls it on the terminal host.
   */
  readonly height?: number;
  /** The colour of its frame, on a host that draws colour. */
  readonly color?: CraftTextBinding<CraftTextColor>;
  readonly title?: CraftTextBinding<string>;
};

export type CraftTextLineProps = TextEvents & {
  readonly inverse?: CraftTextBinding<boolean>;
  readonly color?: CraftTextBinding<CraftTextColor>;
  /** The colour behind the line, on a host that draws colour. */
  readonly background?: CraftTextBinding<CraftTextColor>;
};

type TextNode<
  Tag extends CraftTextElement,
  Props extends object,
  Children extends CraftNodeChildren,
> = ElementNode<CraftNodeDependencies<Props, Children>, Tag, Props, Children>;

function textLine<const Children extends CraftNodeChildren>(
  children: Children,
): ElementNode<
  CraftNodeChildrenDependencies<Children>,
  'text',
  Record<never, never>,
  Children
>;
function textLine<
  const Props extends CraftTextLineProps,
  const Children extends CraftNodeChildren,
>(props: Props, children: Children): TextNode<'text', Props, Children>;
function textLine(
  propsOrChildren: CraftTextLineProps | CraftNodeChildren,
  children?: CraftNodeChildren,
): ElementNode {
  // The overloads above type the node; here its children are not known yet.
  return customElement(
    'text',
    children === undefined ? {} : (propsOrChildren as Record<string, unknown>),
    children === undefined ? (propsOrChildren as CraftNodeChildren) : children,
  ) as unknown as ElementNode;
}

/**
 * The vocabulary of the text host. Each node keeps its tag in its type, so a
 * mount on a {@link CraftTextHost} checks the component renders only these.
 *
 * @experimental Mounting on a custom host is an experiment: its behaviour
 * (cleanup, capabilities, input) may still change in a minor release.
 */
export const textUi = {
  box: <
    const Props extends CraftTextBoxProps,
    const Children extends CraftNodeChildren = [],
  >(
    props: Props,
    children: Children = [] as unknown as Children,
  ) =>
    customElement(
      'box',
      props as Record<string, unknown>,
      children as CraftNodeChildren,
    ) as unknown as TextNode<'box', Props, Children>,
  row: <const Children extends CraftNodeChildren>(children: Children) =>
    customElement(
      'row',
      {},
      children as CraftNodeChildren,
    ) as unknown as ElementNode<
      CraftNodeChildrenDependencies<Children>,
      'row',
      Record<never, never>,
      Children
    >,
  text: textLine,
};

/**
 * @experimental Mounting on a custom host is an experiment: its behaviour
 * (cleanup, capabilities, input) may still change in a minor release.
 */
export function createCraftTextHost(): CraftTextHost {
  const host = createCraftTestHost({ elements: CRAFT_TEXT_ELEMENTS });
  return Object.assign(host, {
    elements: CRAFT_TEXT_ELEMENTS,
    frame: (root: CraftTestNode, options: { readonly columns?: number } = {}) =>
      ɵlayoutCraftText(root, plainLook, options.columns),
    press(root: CraftTestNode, key: string) {
      // The focused element while it is still on screen, else the first
      // one that takes keys, else the first one.
      const focused = host.activeElement;
      const target =
        (focused && isInside(root, focused) ? focused : undefined) ??
        firstTakingKeys(root) ??
        firstElement(root) ??
        (root as CraftTestElement);
      return host.fire(target, 'keydown', { key });
    },
  });
}

function isInside(root: CraftTestNode, node: CraftTestNode): boolean {
  for (
    let current: CraftTestNode | null = node;
    current;
    current = current.parent
  ) {
    if (current === root) return true;
  }
  return false;
}

/**
 * The element a click gives the keys to: the nearest one, from `element`
 * up, that listens to `keydown` or has a `tabindex`, as the DOM focuses the
 * nearest focusable element.
 */
export function ɵcraftTextFocusTarget(
  element: CraftTestElement,
): CraftTestElement | undefined {
  for (
    let current: CraftTestNode | null = element;
    current;
    current = current.parent
  ) {
    if (current.kind === 'element' && takesKeys(current)) return current;
  }
  return undefined;
}

const takesKeys = (element: CraftTestElement) =>
  (element.listeners.get('keydown')?.size ?? 0) > 0 ||
  element.attributes.has('tabindex');

function firstTakingKeys(node: CraftTestNode): CraftTestElement | undefined {
  if (node.kind === 'element' && takesKeys(node)) return node;
  if (node.kind !== 'element' && node.kind !== 'fragment') return undefined;
  for (const child of node.children) {
    const found = firstTakingKeys(child);
    if (found) return found;
  }
  return undefined;
}

function firstElement(node: CraftTestNode): CraftTestElement | undefined {
  if (node.kind !== 'element' && node.kind !== 'fragment') return undefined;
  for (const child of node.children) {
    if (child.kind === 'element') return child;
  }
  return undefined;
}

function flag(element: CraftTestElement, name: string): boolean {
  if (element.attributes.has(name))
    return element.attributes.get(name) !== 'false';
  return element.properties.get(name) === true;
}

function value(element: CraftTestElement, name: string): string | undefined {
  const attribute = element.attributes.get(name);
  if (attribute !== undefined) return attribute;
  const property = element.properties.get(name);
  return typeof property === 'string' ? property : undefined;
}

/**
 * Text from the app, made safe to lay out and draw: line breaks and tabs
 * become spaces, and control characters are dropped. A host that writes to a
 * terminal would otherwise pass them on as commands (an `ESC [` sequence, a
 * newline that breaks the screen's height), and they have no width to count.
 */
export function ɵcraftTextSafe(text: string): string {
  return (
    text
      .replace(/\r\n|[\n\r\t\v\f\u2028\u2029]/g, ' ')
      // C0 controls, DEL and C1 controls (`\u009b` is a one-byte CSI).
      // oxlint-disable-next-line no-control-regex -- the point is to remove them
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
  );
}

/** A colour prop, when it is one the hosts know; anything else is ignored. */
function colorOf(
  element: CraftTestElement,
  name: 'color' | 'background',
): CraftTextColor | undefined {
  const color = value(element, name);
  return color !== undefined && CRAFT_TEXT_COLORS.has(color as CraftTextColor)
    ? (color as CraftTextColor)
    : undefined;
}

function textOf(node: CraftTestNode): string {
  if (node.kind === 'text') return ɵcraftTextSafe(node.value);
  if (node.kind === 'anchor') return '';
  return node.children.map(textOf).join('');
}

/** The colours a `text` line can have; a host without colour ignores them. */
export type CraftTextColor =
  | 'red'
  | 'green'
  | 'yellow'
  | 'blue'
  | 'magenta'
  | 'cyan'
  | 'gray';

const CRAFT_TEXT_COLORS: ReadonlySet<CraftTextColor> = new Set([
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'gray',
]);

/**
 * How a host draws what is more than characters. All must keep the layout:
 * `inverse` adds exactly two visible columns, `color` and `background` none.
 */
export interface CraftTextLook {
  inverse(line: string): string;
  color(line: string, color: CraftTextColor): string;
  background(line: string, color: CraftTextColor): string;
}

const plainLook: CraftTextLook = {
  inverse: (line) => `[${line}]`,
  color: (line) => line,
  background: (line) => line,
};

// Escape sequences take no room on screen.
// oxlint-disable-next-line no-control-regex -- ANSI escapes start with ESC
const ESCAPES = /\x1b\[[0-9;?]*[A-Za-z]/g;

/**
 * The cells a character takes on a terminal: 2 for East Asian wide and
 * full-width characters and emoji, 0 for combining marks, zero-width joiners
 * and variation selectors, 1 otherwise. The ranges a terminal draws wide,
 * kept short on purpose rather than the whole Unicode table.
 */
export function ɵcraftTextCellWidth(character: string): number {
  const code = character.codePointAt(0) ?? 0;
  if (
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0xfe00 && code <= 0xfe0f)
  ) {
    return 0;
  }
  if (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3041 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f64f) ||
    (code >= 0x1f680 && code <= 0x1f6ff) ||
    (code >= 0x1f900 && code <= 0x1f9ff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

const cells = (text: string) =>
  [...text].reduce((sum, character) => sum + ɵcraftTextCellWidth(character), 0);

const visibleLength = (line: string) => cells(line.replace(ESCAPES, ''));

const width = (lines: readonly string[]) =>
  lines.reduce((max, line) => Math.max(max, visibleLength(line)), 0);

const pad = (line: string, size: number) =>
  line + ' '.repeat(Math.max(0, size - visibleLength(line)));

/** Cuts plain text to `size` columns, ending with `…` when it had to cut. */
const truncate = (line: string, size: number) => {
  if (cells(line) <= size) return line;
  if (size <= 0) return '';
  // Keep what fits in `size - 1` cells, then `…`: a wide character that
  // would straddle the edge goes too.
  let kept = '';
  let used = 0;
  for (const character of line) {
    const width = ɵcraftTextCellWidth(character);
    if (used + width > size - 1) break;
    kept += character;
    used += width;
  }
  return kept + '…';
};

/** The element a span of a line shows, in visible columns `[from, to)`. */
export interface CraftTextHit {
  readonly from: number;
  readonly to: number;
  readonly element: CraftTestElement;
}

/** One line of the screen, with the elements its columns show. */
export interface CraftTextLine {
  readonly text: string;
  /** Outer elements first: the last hit holding a column is the deepest. */
  readonly hits: readonly CraftTextHit[];
}

/**
 * The lines the tree under `node` shows, drawn with `look`, in `columns`
 * columns when given (else as wide as the content).
 */
export function ɵlayoutCraftText(
  node: CraftTestNode,
  look: CraftTextLook = plainLook,
  columns?: number,
): string[] {
  return layout(node, look, columns).map((line) => line.text);
}

/** {@link ɵlayoutCraftText}, with where each element is on the screen. */
export function ɵlayoutCraftTextLines(
  node: CraftTestNode,
  look: CraftTextLook = plainLook,
  columns?: number,
): CraftTextLine[] {
  return layout(node, look, columns);
}

/** The deepest element shown at `column` of `line`, if any. */
export function ɵcraftTextHitAt(
  line: CraftTextLine | undefined,
  column: number,
): CraftTestElement | undefined {
  const hits = line?.hits ?? [];
  for (let index = hits.length - 1; index >= 0; index -= 1) {
    const hit = hits[index];
    if (column >= hit.from && column < hit.to) return hit.element;
  }
  return undefined;
}

const plain = (text: string): CraftTextLine => ({ text, hits: [] });

/** Whether `line` shows a highlighted (`inverse`) `text`. */
export function ɵcraftTextIsHighlighted(line: CraftTextLine): boolean {
  return line.hits.some(
    (hit) => hit.element.tag === 'text' && flag(hit.element, 'inverse'),
  );
}

/**
 * The first of `lines` to show in `rows` rows: the top, or scrolled so the
 * first highlighted line sits in the middle when it would be out of view.
 * `undefined` when everything fits.
 */
export function ɵcraftTextScroll<Line>(
  lines: readonly Line[],
  rows: number | undefined,
  isHighlighted: (line: Line) => boolean,
): number | undefined {
  if (rows === undefined || rows <= 0 || lines.length <= rows) return undefined;
  const highlighted = lines.findIndex(isHighlighted);
  return highlighted < rows
    ? 0
    : Math.min(highlighted - Math.floor(rows / 2), lines.length - rows);
}

interface ScrollMemory {
  readonly start: number;
  readonly highlighted: number;
  readonly total: number;
  readonly rows: number;
}

// Where each scrolled view is, by the element (or root) it belongs to.
const scrollMemory = new WeakMap<object, ScrollMemory>();

/**
 * {@link ɵcraftTextScroll}, remembered under `key` from one drawing to the
 * next: the view stays where it was and moves only as far as needed to show
 * the highlighted line, and only when that line moved, so a view scrolled by
 * the wheel stays put until the selection changes.
 */
export function ɵcraftTextScrollKept<Line>(
  key: object,
  lines: readonly Line[],
  rows: number | undefined,
  isHighlighted: (line: Line) => boolean,
): number | undefined {
  if (rows === undefined || rows <= 0 || lines.length <= rows) {
    scrollMemory.delete(key);
    return undefined;
  }
  const last = lines.length - rows;
  const highlighted = lines.findIndex(isHighlighted);
  const previous = scrollMemory.get(key);
  let start = previous?.start ?? 0;
  if (highlighted >= 0 && highlighted !== previous?.highlighted) {
    if (highlighted < start) start = highlighted;
    else if (highlighted >= start + rows) start = highlighted - rows + 1;
  }
  start = Math.max(0, Math.min(start, last));
  scrollMemory.set(key, { start, highlighted, total: lines.length, rows });
  return start;
}

/**
 * Moves the view remembered under `key` by `delta` lines. Returns whether it
 * moved: `false` when `key` has no scrolled view or it is already at an end.
 */
export function ɵcraftTextScrollBy(key: object, delta: number): boolean {
  const memory = scrollMemory.get(key);
  if (!memory) return false;
  const start = Math.max(
    0,
    Math.min(memory.start + delta, memory.total - memory.rows),
  );
  if (start === memory.start) return false;
  scrollMemory.set(key, { ...memory, start });
  return true;
}

const shift = (hits: readonly CraftTextHit[], by: number) =>
  hits.map((hit) => ({ ...hit, from: hit.from + by, to: hit.to + by }));

/** Gives `element` the whole of each line, under the hits already there. */
const own = (
  element: CraftTestElement,
  lines: readonly CraftTextLine[],
): CraftTextLine[] =>
  lines.map((line) => ({
    text: line.text,
    hits: [{ from: 0, to: visibleLength(line.text), element }, ...line.hits],
  }));

function layout(
  node: CraftTestNode,
  look: CraftTextLook,
  available: number | undefined,
): CraftTextLine[] {
  switch (node.kind) {
    case 'anchor':
      return [];
    case 'text': {
      const text = ɵcraftTextSafe(node.value);
      if (text === '') return [];
      return [
        plain(available === undefined ? text : truncate(text, available)),
      ];
    }
    case 'fragment':
      return node.children.flatMap((child) => layout(child, look, available));
    case 'element':
      break;
  }
  const children = (room: number | undefined) =>
    node.children.flatMap((child) => layout(child, look, room));
  if (node.tag === 'text') {
    const inverse = flag(node, 'inverse');
    let line = textOf(node);
    if (available !== undefined) {
      line = truncate(line, available - (inverse ? 2 : 0));
    }
    const color = colorOf(node, 'color');
    if (color) line = look.color(line, color);
    const background = colorOf(node, 'background');
    if (background) line = look.background(line, background);
    return own(node, [plain(inverse ? look.inverse(line) : line)]);
  }
  if (node.tag === 'row') {
    // Each column gets the room the previous ones left.
    const columns: CraftTextLine[][] = [];
    let used = 0;
    for (const child of node.children) {
      const gap = columns.length ? 1 : 0;
      const room = available === undefined ? undefined : available - used - gap;
      if (room !== undefined && room <= 0) break;
      const lines = layout(child, look, room);
      if (!lines.length) continue;
      used += gap + width(lines.map((line) => line.text));
      columns.push(lines);
    }
    const height = Math.max(0, ...columns.map((lines) => lines.length));
    return own(
      node,
      Array.from({ length: height }, (_, index) => {
        let text = '';
        const hits: CraftTextHit[] = [];
        columns.forEach((lines, column) => {
          if (column > 0) text += ' ';
          const line = lines[index] ?? plain('');
          hits.push(...shift(line.hits, visibleLength(text)));
          text += pad(line.text, width(lines.map((each) => each.text)));
        });
        return { text: text.trimEnd(), hits };
      }),
    );
  }
  const fill = node.tag === 'box' && flag(node, 'fill');
  const height =
    node.tag === 'box' ? Number(value(node, 'height') ?? NaN) : NaN;
  // The content lines a `height` lets through, and where they start.
  const scrolled = (all: CraftTextLine[]) => {
    const start = ɵcraftTextScrollKept(
      node,
      all,
      Number.isFinite(height) ? height : undefined,
      ɵcraftTextIsHighlighted,
    );
    return start === undefined
      ? { lines: all, position: undefined }
      : {
          lines: all.slice(start, start + height),
          position: `${start + 1}-${Math.min(start + height, all.length)}/${all.length}`,
        };
  };
  if (node.tag !== 'box' || !flag(node, 'border')) {
    const inner = scrolled(children(available)).lines;
    return own(
      node,
      fill && available !== undefined
        ? inner.map((line) => ({ ...line, text: pad(line.text, available) }))
        : inner,
    );
  }
  // `│ ` and ` │` take four columns.
  const room = available === undefined ? undefined : Math.max(0, available - 4);
  const { lines: inner, position } = scrolled(children(room));
  const rawTitle = value(node, 'title');
  let title = rawTitle === undefined ? undefined : ɵcraftTextSafe(rawTitle);
  if (title && room !== undefined) title = truncate(title, room - 2);
  const content = Math.max(
    width(inner.map((line) => line.text)),
    title ? visibleLength(title) + 2 : 0,
  );
  const size =
    room === undefined ? content : fill ? room : Math.min(content, room);
  // The frame takes the box's colour; its content keeps its own.
  const color = colorOf(node, 'color');
  const paint = (edge: string) => (color ? look.color(edge, color) : edge);
  const top = title
    ? `┌ ${title} ${'─'.repeat(Math.max(0, size - visibleLength(title)))}┐`
    : `┌${'─'.repeat(size + 2)}┐`;
  return own(node, [
    plain(paint(top)),
    ...inner.map((line) => ({
      text: `${paint('│')} ${pad(line.text, size)} ${paint('│')}`,
      hits: shift(line.hits, 2),
    })),
    plain(
      paint(
        position && visibleLength(position) <= size
          ? `└${'─'.repeat(size - visibleLength(position))} ${position} ┘`
          : `└${'─'.repeat(size + 2)}┘`,
      ),
    ),
  ]);
}
