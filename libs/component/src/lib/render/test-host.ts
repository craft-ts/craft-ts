import type { CraftHost } from '@craft-ts/core';

/**
 * A render target made of plain objects, for tests that need no DOM.
 *
 * Nodes are data: an element is its tag, attributes, properties, children and
 * listeners. Anchors stand where the DOM host writes comments. Events are
 * fired with `fire`, which builds a small synthetic event and bubbles it
 * through the parents. Nothing here reads a global: the host runs in Node
 * without jsdom.
 */
export type CraftTestNode =
  | CraftTestElement
  | CraftTestText
  | CraftTestAnchor
  | CraftTestFragment;

export type CraftTestParent = CraftTestElement | CraftTestFragment;

export interface CraftTestElement {
  readonly kind: 'element';
  readonly tag: string;
  readonly namespace: string | null;
  readonly attributes: Map<string, string>;
  readonly properties: Map<string, unknown>;
  /** Inline styles, by the name the template used (`color`, `--gap`). */
  readonly styles: Map<string, string>;
  readonly children: CraftTestNode[];
  readonly listeners: Map<string, Set<CraftTestListener>>;
  parent: CraftTestParent | null;
}

export interface CraftTestText {
  readonly kind: 'text';
  value: string;
  parent: CraftTestParent | null;
}

export interface CraftTestAnchor {
  readonly kind: 'anchor';
  readonly label: string;
  parent: CraftTestParent | null;
}

export interface CraftTestFragment {
  readonly kind: 'fragment';
  readonly children: CraftTestNode[];
  parent: null;
}

interface CraftTestListener {
  readonly handler: (event: CraftTestEvent) => unknown;
  readonly capture: boolean;
}

/** The event a handler receives on the test host. */
export interface CraftTestEvent {
  readonly type: string;
  readonly target: CraftTestElement;
  currentTarget: CraftTestElement;
  readonly bubbles: boolean;
  defaultPrevented: boolean;
  cancelBubble: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation(): void;
  readonly [field: string]: unknown;
}

/** What a test can do on the host besides rendering. */
export interface CraftTestHost extends CraftHost<CraftTestNode> {
  /** A detached element to mount a root into. */
  createRoot(tag?: string): CraftTestElement;
  /**
   * Fires `type` on `target` and bubbles it to the root. `init` adds fields
   * to the event, such as `key` for a keyboard event. Returns whether a
   * handler called `preventDefault`.
   */
  fire(
    target: CraftTestElement,
    type: string,
    init?: Readonly<Record<string, unknown>>,
  ): { readonly defaultPrevented: boolean };
  /** How many host operations ran, by name: what a patch cost. */
  readonly operations: Map<string, number>;
  /** Where `portalNode({ target: 'body' })` renders. */
  readonly body: CraftTestElement;
  /** The focused element, moved by `focus` (the host's or a test's). */
  readonly activeElement: CraftTestElement | null;
  /** Runs what waits for the host to be idle (`deferNode` on `idle`). */
  idle(): void;
  /** Shows `element`: runs what waits for it (`deferNode` on `viewport`). */
  reveal(element: CraftTestElement): void;
}

const BUBBLES_NOT = new Set([
  'focus',
  'blur',
  'mouseenter',
  'mouseleave',
  'load',
  'scroll',
  'close',
  'cancel',
]);

export function createCraftTestHost(
  options: {
    /** The tags it shows, when not every tag (see `CraftHost.elements`). */
    readonly elements?: ReadonlySet<string>;
  } = {},
): CraftTestHost {
  const operations = new Map<string, number>();
  const count = (name: string) =>
    operations.set(name, (operations.get(name) ?? 0) + 1);

  const element = (tag: string, namespace: string | null): CraftTestElement => ({
    kind: 'element',
    tag: tag.toLowerCase(),
    namespace,
    attributes: new Map(),
    properties: new Map(),
    styles: new Map(),
    children: [],
    listeners: new Map(),
    parent: null,
  });

  const detach = (node: CraftTestNode) => {
    // A fragment is a holder: it is never inside a parent.
    if (node.kind === 'fragment' || !node.parent) return;
    const children = node.parent.children;
    const index = children.indexOf(node);
    if (index >= 0) children.splice(index, 1);
    node.parent = null;
  };

  const asParent = (node: CraftTestNode): CraftTestParent => {
    if (node.kind !== 'element' && node.kind !== 'fragment') {
      throw new TypeError(`A ${node.kind} node cannot hold children.`);
    }
    return node;
  };

  const insert = (
    parentNode: CraftTestNode,
    child: CraftTestNode,
    before: CraftTestNode | null,
  ) => {
    const parent = asParent(parentNode);
    if (child === before) return;
    if (child.kind === 'fragment') {
      // As on the DOM: inserting a fragment moves its children.
      for (const nested of [...child.children]) insert(parent, nested, before);
      return;
    }
    detach(child);
    const index = before === null ? -1 : parent.children.indexOf(before);
    if (before !== null && index < 0) {
      throw new Error('insertBefore: the anchor is not a child of the parent.');
    }
    if (index < 0) parent.children.push(child);
    else parent.children.splice(index, 0, child);
    child.parent = parent;
  };

  const body = element('body', null);
  let activeElement: CraftTestElement | null = null;
  const idleQueue = new Set<() => void>();
  const visibilityWaiters = new Map<CraftTestElement, Set<() => void>>();
  const modalDialogs = new Set<CraftTestElement>();

  const host: CraftTestHost = {
    ...(options.elements ? { elements: options.elements } : {}),
    operations,
    body,
    get activeElement() {
      return activeElement;
    },
    idle() {
      const queued = [...idleQueue];
      idleQueue.clear();
      for (const run of queued) run();
    },
    reveal(target) {
      const waiting = visibilityWaiters.get(target);
      if (!waiting) return;
      visibilityWaiters.delete(target);
      for (const run of waiting) run();
    },
    attributeOf: (node, name) => asElement(node).attributes.get(name) ?? null,
    whenIdle(_near, run) {
      idleQueue.add(run);
      return () => idleQueue.delete(run);
    },
    whenVisible(node, run) {
      const target = asElement(node);
      let waiting = visibilityWaiters.get(target);
      if (!waiting) visibilityWaiters.set(target, (waiting = new Set()));
      waiting.add(run);
      return () => waiting?.delete(run);
    },
    bodyOf: () => body,
    activeElementOf: () => activeElement,
    focus(node) {
      activeElement = asElement(node);
    },
    createElement(tag) {
      count('createElement');
      return element(tag, null);
    },
    createElementNS(namespace, tag) {
      count('createElement');
      return element(tag, namespace);
    },
    createText(value) {
      count('createText');
      return { kind: 'text', value, parent: null };
    },
    createComment(label) {
      count('createAnchor');
      return { kind: 'anchor', label, parent: null };
    },
    createFragment() {
      return { kind: 'fragment', children: [], parent: null };
    },
    appendChild(parent, child) {
      count('insert');
      insert(parent, child, null);
    },
    insertBefore(parent, child, before) {
      count('insert');
      insert(parent, child, before);
    },
    removeChild(parent, child) {
      count('remove');
      if (child.parent !== parent) {
        throw new Error('removeChild: the node is not a child of the parent.');
      }
      detach(child);
    },
    setAttribute(node, name, value) {
      count('setAttribute');
      asElement(node).attributes.set(name, value);
    },
    removeAttribute(node, name) {
      count('removeAttribute');
      asElement(node).attributes.delete(name);
    },
    setProperty(node, name, value) {
      count('setProperty');
      asElement(node).properties.set(name, value);
    },
    setStyle(node, name, value) {
      count('setStyle');
      const styles = asElement(node).styles;
      if (value === null) styles.delete(name);
      else styles.set(name, value);
    },
    dialog: {
      isOpen: (node) => asElement(node).properties.get('open') === true,
      isModal: (node) => modalDialogs.has(asElement(node)),
      showModal(node) {
        const dialog = asElement(node);
        dialog.properties.set('open', true);
        modalDialogs.add(dialog);
      },
      close(node) {
        const dialog = asElement(node);
        if (dialog.properties.get('open') !== true) return;
        dialog.properties.set('open', false);
        modalDialogs.delete(dialog);
        host.fire(dialog, 'close');
      },
    },
    setValue(node, value) {
      count('setText');
      if (node.kind !== 'text') throw new TypeError('setValue needs a text node.');
      node.value = value;
    },
    listen(target, type, handler, options) {
      const listeners = asElement(target).listeners;
      const capture =
        typeof options === 'boolean' ? options : (options?.capture ?? false);
      const entry: CraftTestListener = { handler, capture };
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(entry);
      return () => {
        set?.delete(entry);
      };
    },
    parentOf: (node) => node.parent,
    nextOf(node) {
      const parent = node.parent;
      if (!parent) return null;
      return parent.children[parent.children.indexOf(node) + 1] ?? null;
    },
    firstChildOf: (node) =>
      node.kind === 'element' || node.kind === 'fragment'
        ? (node.children[0] ?? null)
        : null,
    isElement: (node) => node.kind === 'element',
    namespaceOf: (node) => asElement(node).namespace,
    tagOf: (node) => asElement(node).tag,
    createRoot(tag = 'craft-root') {
      return element(tag, null);
    },
    fire(target, type, init = {}) {
      const path: CraftTestElement[] = [];
      for (
        let current: CraftTestParent | null = target;
        current && current.kind === 'element';
        current = current.parent
      ) {
        path.push(current);
      }
      const event: CraftTestEvent = {
        ...init,
        type,
        target,
        currentTarget: target,
        bubbles: !BUBBLES_NOT.has(type),
        defaultPrevented: false,
        cancelBubble: false,
        preventDefault() {
          event.defaultPrevented = true;
        },
        stopPropagation() {
          event.cancelBubble = true;
        },
        stopImmediatePropagation() {
          event.cancelBubble = true;
          stoppedImmediately = true;
        },
      };
      let stoppedImmediately = false;
      const run = (node: CraftTestElement, capture: boolean) => {
        const set = node.listeners.get(type);
        if (!set) return;
        event.currentTarget = node;
        for (const listener of [...set]) {
          if (listener.capture !== capture) continue;
          listener.handler(event);
          if (stoppedImmediately) return;
        }
      };
      for (const node of [...path].reverse()) {
        run(node, true);
        if (event.cancelBubble) return { defaultPrevented: event.defaultPrevented };
      }
      for (const node of event.bubbles ? path : path.slice(0, 1)) {
        run(node, false);
        if (event.cancelBubble) break;
      }
      return { defaultPrevented: event.defaultPrevented };
    },
  };
  return host;
}

function asElement(node: CraftTestNode): CraftTestElement {
  if (node.kind !== 'element') {
    throw new TypeError(`Expected an element, got a ${node.kind} node.`);
  }
  return node;
}

/** The text a node shows: its own text, or its descendants' in order. */
export function craftTestText(node: CraftTestNode): string {
  switch (node.kind) {
    case 'text':
      return node.value;
    case 'anchor':
      return '';
    default:
      return node.children.map(craftTestText).join('');
  }
}

/** Every element under `root` (not `root` itself) that matches, in order. */
export function craftTestFindAll(
  root: CraftTestNode,
  match: string | ((element: CraftTestElement) => boolean),
): CraftTestElement[] {
  const predicate =
    typeof match === 'string'
      ? (element: CraftTestElement) => element.tag === match
      : match;
  const found: CraftTestElement[] = [];
  const walk = (node: CraftTestNode) => {
    if (node.kind !== 'element' && node.kind !== 'fragment') return;
    for (const child of node.children) {
      if (child.kind === 'element' && predicate(child)) found.push(child);
      walk(child);
    }
  };
  walk(root);
  return found;
}

export function craftTestFind(
  root: CraftTestNode,
  match: string | ((element: CraftTestElement) => boolean),
): CraftTestElement | undefined {
  return craftTestFindAll(root, match)[0];
}

/** Like {@link craftTestFind}, but throws when no element matches. */
export function craftTestGet(
  root: CraftTestNode,
  match: string | ((element: CraftTestElement) => boolean),
): CraftTestElement {
  const element = craftTestFind(root, match);
  if (!element) {
    throw new Error(
      `No element matches ${typeof match === 'string' ? `<${match}>` : 'the predicate'} under this root.`,
    );
  }
  return element;
}

/**
 * A compact markup of a node, for assertions: elements with their attributes
 * in name order, text as is, anchors left out unless `anchors` is set.
 */
export function craftTestMarkup(
  node: CraftTestNode,
  options: { readonly anchors?: boolean } = {},
): string {
  switch (node.kind) {
    case 'text':
      return node.value;
    case 'anchor':
      return options.anchors ? `<!--${node.label}-->` : '';
    case 'fragment':
      return node.children.map((child) => craftTestMarkup(child, options)).join('');
    case 'element': {
      const styles = [...node.styles]
        .map(([name, value]) => `${name}: ${value}`)
        .join('; ');
      const attributes = [
        ...node.attributes,
        ...(styles ? ([['style', styles]] as const) : []),
      ]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([name, value]) => ` ${name}="${value}"`)
        .join('');
      const children = node.children
        .map((child) => craftTestMarkup(child, options))
        .join('');
      return `<${node.tag}${attributes}>${children}</${node.tag}>`;
    }
  }
}
