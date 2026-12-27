import { CraftToken, type CraftInjector, type Provider } from './craft-compat';

/**
 * What a render target must provide so the interpreter can show a view: the
 * node operations it writes with, and the few structural reads it needs to
 * walk the ranges it placed.
 *
 * `Node` is the host's own node type. The interpreter never reads a node's
 * fields: every read of the tree (parent, next sibling, first child, kind)
 * goes through the host, so a host may use plain objects, terminal widgets or
 * anything else as nodes. Anchors are the invisible nodes the interpreter
 * brackets conditional and repeated ranges with (comments on the DOM).
 *
 * Nodes are objects: the interpreter keys what it remembers about a node
 * (replay indexes, owners) in `WeakMap`s, so a number or a string id cannot
 * be a node.
 *
 * `CraftDomAdapter` is this contract on the DOM's own types.
 */
export interface CraftHost<Node extends object> {
  /**
   * The tags this host can show, when it is not every tag: a terminal host
   * shows its own vocabulary, not HTML. Rendering another tag on it fails
   * with `CraftHostElementError`, naming the tag and what the host shows.
   */
  readonly elements?: ReadonlySet<string>;
  createElement(tag: string): Node;
  createElementNS(namespace: string, tag: string): Node;
  createText(value: string): Node;
  /** An invisible node that bounds a range. A comment on the DOM. */
  createComment(value: string): Node;
  /** A detached holder for nodes taken out of the tree. Never inserted itself. */
  createFragment(): Node;
  appendChild(parent: Node, child: Node): void;
  insertBefore(parent: Node, child: Node, before: Node | null): void;
  removeChild(parent: Node, child: Node): void;
  setAttribute(el: Node, name: string, value: string): void;
  removeAttribute(el: Node, name: string): void;
  setProperty(el: Node, name: string, value: unknown): void;
  setValue(node: Node, value: string): void;
  /**
   * Sets one inline style, or removes it when `value` is `null`. `name` is a
   * property name (`color`, `backgroundColor`) or a custom property (`--gap`).
   */
  setStyle(element: Node, name: string, value: string | null): void;
  listen(
    target: Node,
    event: string,
    handler: (event: any) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): () => void;
  // Structural reads.
  parentOf(node: Node): Node | null;
  nextOf(node: Node): Node | null;
  firstChildOf(node: Node): Node | null;
  isElement(node: Node): boolean;
  /** The namespace an element was created in, `null` for the default one. */
  namespaceOf(element: Node): string | null;
  /** The tag an element was created with, in lower case. */
  tagOf(element: Node): string;
  /** An attribute's current value, `null` when unset. */
  attributeOf(element: Node, name: string): string | null;
  // Optional capabilities. A host without one gets the fallback each names.
  /**
   * Runs `run` once the host is idle. Without it, or when it returns
   * `undefined`: a zero-delay timer of the Craft temporal runtime (which a
   * replay controls). Returns the cancel.
   */
  whenIdle?(near: Node, run: () => void): (() => void) | undefined;
  /**
   * Runs `run` once `element` is visible. Without it, or when it returns
   * `undefined`: the same timer as `whenIdle`. Returns the cancel.
   */
  whenVisible?(element: Node, run: () => void): (() => void) | undefined;
  /** Where `portalNode({ target: 'body' })` renders. Without it: refused. */
  bodyOf?(near: Node): Node | null;
  /**
   * Whether a portal target belongs to the declaring node's document. Without
   * it: every element of the host does.
   */
  sameDocument?(left: Node, right: Node): boolean;
  /** The focused element, so a boundary can restore it. Without it: none. */
  activeElementOf?(near: Node): Node | null;
  /** Moves the focus to `element`. Without it: nothing. */
  focus?(element: Node): void;
  /**
   * How a `dialog` element opens and closes. Without it: the `open` prop is
   * only written as the element's property, and a dialog is never modal.
   */
  dialog?: CraftHostDialog<Node>;
}

/**
 * The tags `Host` shows, when its `elements` is typed with them
 * (`ReadonlySet<'box' | 'row'>`); `string` when it shows every tag.
 */
export type CraftHostVocabularyOf<Host> = Host extends {
  readonly elements: ReadonlySet<infer Tag extends string>;
}
  ? Tag
  : string;

/** The node type of `Host`. */
export type CraftHostNodeOf<Host> =
  Host extends CraftHost<infer Node> ? Node : never;

export interface CraftHostDialog<Node extends object> {
  isOpen(dialog: Node): boolean;
  isModal(dialog: Node): boolean;
  /** Opens the dialog modally, closing a non-modal opening first. */
  showModal(dialog: Node): void;
  /** Closes it; the host fires `close` as the DOM does. */
  close(dialog: Node): void;
}

export interface CraftDomAdapter {
  readonly elements?: ReadonlySet<string>;
  createElement(tag: string): Element;
  createElementNS(namespace: string, tag: string): Element;
  createText(value: string): Text;
  createComment(value: string): Comment;
  createFragment(): DocumentFragment;
  appendChild(parent: Node, child: Node): void;
  insertBefore(parent: Node, child: Node, before: Node | null): void;
  removeChild(parent: Node, child: Node): void;
  setAttribute(el: Element, name: string, value: string): void;
  removeAttribute(el: Element, name: string): void;
  setProperty(el: Element, name: string, value: unknown): void;
  setValue(node: Text, value: string): void;
  setStyle(element: Element, name: string, value: string | null): void;
  listen(
    target: EventTarget,
    event: string,
    handler: EventListener,
    options?: boolean | AddEventListenerOptions,
  ): () => void;
  parentOf(node: Node): Node | null;
  nextOf(node: Node): Node | null;
  firstChildOf(node: Node): Node | null;
  isElement(node: Node): node is Element;
  namespaceOf(element: Element): string | null;
  tagOf(element: Element): string;
  attributeOf(element: Element, name: string): string | null;
  whenIdle?(near: Node, run: () => void): (() => void) | undefined;
  whenVisible?(element: Element, run: () => void): (() => void) | undefined;
  bodyOf?(near: Node): Node | null;
  sameDocument?(left: Node, right: Node): boolean;
  activeElementOf?(near: Node): Element | null;
  focus?(element: Element): void;
  dialog?: CraftHostDialog<Element>;
}

/** Writes one inline style on a `CSSStyleDeclaration`, as `setStyle` describes. */
export function ɵwriteCssStyle(
  style: CSSStyleDeclaration,
  name: string,
  value: string | null,
): void {
  if (name.startsWith('--')) {
    if (value === null) style.removeProperty(name);
    else style.setProperty(name, value);
  } else {
    (style as unknown as Record<string, unknown>)[name] = value ?? '';
  }
}

/** The DOM's dialogs. `:modal` is missing from some DOM implementations. */
export const ɵdomDialog: CraftHostDialog<Element> = {
  isOpen: (dialog) => (dialog as HTMLDialogElement).open === true,
  isModal(dialog) {
    try {
      return dialog.matches(':modal');
    } catch {
      return (dialog as HTMLDialogElement).open === true;
    }
  },
  showModal(dialog) {
    const element = dialog as HTMLDialogElement;
    if (typeof element.showModal !== 'function') return;
    // `open` written as an attribute opens a dialog non-modally, and
    // `showModal()` would then never run: close that first.
    if (element.open) element.removeAttribute('open');
    element.showModal();
  },
  close(dialog) {
    const element = dialog as HTMLDialogElement;
    if (typeof element.close === 'function') element.close();
  },
};

/**
 * A `<select>` only accepts a `value` that matches one of its `<option>`s, so
 * a value written before the options exist (options rendered after the fact by
 * a list, a condition, a load) is dropped and the control falls back to the
 * first option, silently disagreeing with the state it shows. The adapter
 * remembers the value last written to each select and re-asserts it when an
 * option arrives — only when it matches one, so a value with no option yet
 * leaves the current selection alone.
 */
function reassertSelectValue(
  pending: WeakMap<Element, unknown>,
  parent: Node,
): void {
  const container = parent as Element;
  const select =
    container.localName === 'optgroup' ? container.parentElement : container;
  if (select?.localName !== 'select' || !pending.has(select)) return;
  const element = select as HTMLSelectElement;
  const wanted = String(pending.get(select));
  if (element.value === wanted) return;
  const before = element.selectedIndex;
  element.value = wanted;
  if (element.selectedIndex === -1) element.selectedIndex = before;
}

export function createBrowserDomAdapter(document: Document): CraftDomAdapter {
  const selectValues = new WeakMap<Element, unknown>();
  return {
    createElement: (tag) => document.createElement(tag),
    createElementNS: (namespace, tag) =>
      document.createElementNS(namespace, tag),
    createText: (value) => document.createTextNode(value),
    createComment: (value) => document.createComment(value),
    createFragment: () => document.createDocumentFragment(),
    appendChild: (parent, child) => {
      parent.appendChild(child);
      reassertSelectValue(selectValues, parent);
    },
    insertBefore: (parent, child, before) => {
      // A reorder, where the browser can do it: taken out and put back, the row
      // that holds the focus loses it.
      const holder = parent as Node & {
        moveBefore?: (node: Node, child: Node | null) => void;
      };
      if (
        holder.moveBefore &&
        child.parentNode === parent &&
        parent.isConnected
      ) {
        holder.moveBefore(child, before);
      } else {
        parent.insertBefore(child, before);
      }
      reassertSelectValue(selectValues, parent);
    },
    removeChild: (parent, child) => parent.removeChild(child),
    setAttribute: (element, name, value) => element.setAttribute(name, value),
    removeAttribute: (element, name) => element.removeAttribute(name),
    setProperty: (element, name, value) => {
      if (name === 'value' && element.localName === 'select') {
        selectValues.set(element, value);
      }
      (element as unknown as Record<string, unknown>)[name] = value;
    },
    setValue: (node, value) => {
      node.nodeValue = value;
    },
    setStyle: (element, name, value) =>
      ɵwriteCssStyle(
        (element as Element & { readonly style: CSSStyleDeclaration }).style,
        name,
        value,
      ),
    dialog: ɵdomDialog,
    listen: (target, event, handler, options) => {
      target.addEventListener(event, handler, options);
      return () => target.removeEventListener(event, handler, options);
    },
    parentOf: (node) => node.parentNode,
    nextOf: (node) => node.nextSibling,
    firstChildOf: (node) => node.firstChild,
    isElement: (node): node is Element => node.nodeType === 1,
    namespaceOf: (element) => element.namespaceURI,
    tagOf: (element) => element.localName,
    attributeOf: (element, name) => element.getAttribute(name),
    whenIdle: (near, run) => {
      const view = near.ownerDocument?.defaultView as
        | (Window & {
            requestIdleCallback?: (callback: () => void) => number;
            cancelIdleCallback?: (handle: number) => void;
          })
        | null
        | undefined;
      if (view?.requestIdleCallback) {
        const handle = view.requestIdleCallback(run);
        return () => view.cancelIdleCallback?.(handle);
      }
      return undefined;
    },
    whenVisible: (element, run) => {
      if (typeof IntersectionObserver === 'undefined') return undefined;
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          run();
        }
      });
      observer.observe(element);
      return () => observer.disconnect();
    },
    bodyOf: (near) => near.ownerDocument?.body ?? null,
    sameDocument: (left, right) => left.ownerDocument === right.ownerDocument,
    activeElementOf: (near) => near.ownerDocument?.activeElement ?? null,
    focus: (element) => {
      if (typeof (element as HTMLElement).focus === 'function') {
        (element as HTMLElement).focus();
      }
    },
  };
}

/**
 * The host the interpreter mounts on, when it is not the DOM of the host
 * element's document. Read by every mount, so a test or another target swaps
 * the whole render with one provider.
 */
export const CRAFT_HOST = new CraftToken<CraftHost<object>>('CRAFT_HOST');

/** Mounts every component under this injector on `host` instead of the DOM. */
export function provideCraftHost<Node extends object>(
  host: CraftHost<Node>,
): Provider {
  return { provide: CRAFT_HOST, useValue: host };
}

/**
 * The host provided under `injector`, or `undefined` when none is: the
 * caller then uses the DOM.
 */
export function ɵinjectCraftHost(
  injector: CraftInjector,
): CraftHost<object> | undefined {
  return injector.get(CRAFT_HOST, null) ?? undefined;
}

/** A tag rendered on a host that does not show it. */
export class CraftHostElementError extends Error {
  readonly tag: string;
  readonly elements: ReadonlySet<string>;

  constructor(tag: string, elements: ReadonlySet<string>) {
    super(
      `This host cannot show <${tag}>: it shows ${[...elements]
        .map((name) => `<${name}>`)
        .join(', ')}. Render this component on a host whose vocabulary has it.`,
    );
    this.name = 'CraftHostElementError';
    this.tag = tag;
    this.elements = elements;
  }
}
