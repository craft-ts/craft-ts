/**
 * Host tree primitives of the interpreter: the opaque host node types, the
 * DOM-facing views of them, and the insert / remove / move operations the
 * rendered nodes perform through the host.
 */

import { CraftDomSecurityError } from '../../security';
import {
  CraftHostElementError,
  type CraftDomAdapter,
  type CraftHost,
} from '@craft-ts/core';

declare const HOST_NODE: unique symbol;
/**
 * A node of the host the tree renders on. Opaque: the interpreter only hands
 * it back to the host, which alone knows what it is (a DOM node, a plain
 * object of the test host, a string-DOM node on the server).
 */
export type NativeNode = { readonly [HOST_NODE]: true };
export type NativeParent = NativeNode;
export type NativeElement = NativeNode;
export type NativeText = NativeNode;
/** The invisible node that bounds a range: a comment on the DOM. */
export type NativeAnchor = NativeNode;
/** A detached holder for nodes taken out of the tree. */
export type NativeHolder = NativeNode;
export type Renderer = CraftHost<NativeNode>;

/**
 * The DOM's view of a host node, for the APIs that are DOM-facing by
 * contract (event hooks, node directives, locators, field directives). On
 * another host they receive that host's node.
 */
export function domView(node: NativeNode): Element;
export function domView(
  node: NativeNode | null | undefined,
): Element | undefined;
export function domView(
  node: NativeNode | null | undefined,
): Element | undefined {
  return (node ?? undefined) as unknown as Element | undefined;
}

/** The host as the DOM-facing APIs type it (`CraftNodeDirectiveContext`). */
export function domAdapterView(renderer: Renderer): CraftDomAdapter {
  return renderer as unknown as CraftDomAdapter;
}

/** Any host, as the interpreter drives it. */
export function asRenderer(host: CraftHost<any>): Renderer {
  return host as Renderer;
}

/**
 * Orders two nodes of the same tree as a depth-first walk meets them: a
 * negative number when `left` comes first. Read through the host, so it holds
 * on every host.
 */
export function compareTreeOrder(
  renderer: Renderer,
  left: NativeNode,
  right: NativeNode,
): number {
  if (left === right) return 0;
  const chain = (node: NativeNode) => {
    const nodes: NativeNode[] = [];
    for (let current: NativeNode | null = node; current; ) {
      nodes.unshift(current);
      current = renderer.parentOf(current);
    }
    return nodes;
  };
  const leftChain = chain(left);
  const rightChain = chain(right);
  let depth = 0;
  while (
    depth < leftChain.length &&
    depth < rightChain.length &&
    leftChain[depth] === rightChain[depth]
  ) {
    depth += 1;
  }
  // One contains the other: the ancestor comes first.
  if (depth === leftChain.length) return -1;
  if (depth === rightChain.length) return 1;
  const leftBranch = leftChain[depth];
  const rightBranch = rightChain[depth];
  for (
    let current: NativeNode | null = renderer.nextOf(leftBranch);
    current;
    current = renderer.nextOf(current)
  ) {
    if (current === rightBranch) return -1;
  }
  return 1;
}

/** The host node behind an element a DOM-facing caller handed in. */
export function hostNode(node: Node): NativeNode;
export function hostNode(node: Node | null | undefined): NativeNode | undefined;
export function hostNode(
  node: Node | null | undefined,
): NativeNode | undefined {
  return (node ?? undefined) as unknown as NativeNode | undefined;
}

export function insertBefore(
  renderer: Renderer,
  parent: NativeParent,
  node: NativeNode,
  before: NativeNode | null,
): void {
  // A route replacement can resolve after its previous view was torn down.
  // Ignore a stale anchor and append instead of forwarding an invalid DOM
  // reference to insertBefore.
  renderer.insertBefore(
    parent,
    node,
    before && renderer.parentOf(before) === parent ? before : null,
  );
}

export function removeNode(renderer: Renderer, node: NativeNode): void {
  const parent = renderer.parentOf(node);
  if (parent) {
    renderer.removeChild(parent, node);
  }
}

/** Is `node` `ancestor` or below it, as the host sees the tree? */
export function containsNode(
  renderer: Renderer,
  ancestor: NativeNode,
  node: NativeNode,
): boolean {
  for (
    let current: NativeNode | null = node;
    current;
    current = renderer.parentOf(current)
  ) {
    if (current === ancestor) return true;
  }
  return false;
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

export function createNativeElement(
  renderer: Renderer,
  tag: string,
  parent: NativeParent,
): NativeElement {
  if (renderer.elements && !renderer.elements.has(tag)) {
    throw new CraftHostElementError(tag, renderer.elements);
  }
  if (tag.length === 4 && tag.toLowerCase() === 'base') {
    throw new CraftDomSecurityError(
      'CRAFT_DOM_BASE_BLOCKED',
      '<base> is not allowed in a template: it moves every relative URL of the page, scripts included.',
    );
  }
  const parentElement = parent as NativeElement;
  const svg =
    tag === 'svg' ||
    (renderer.isElement(parentElement) &&
      renderer.namespaceOf(parentElement) === SVG_NAMESPACE &&
      renderer.tagOf(parentElement) !== 'foreignObject');
  return svg
    ? renderer.createElementNS(SVG_NAMESPACE, tag)
    : renderer.createElement(tag);
}

/**
 * Detaches a mounted DOM range into a holder fragment, keeping every node (and
 * therefore every binding) alive. Both boundaries hide their subtree this way:
 * destroying it would take with it the bindings that report recovery.
 *
 * The nodes go into a real `DocumentFragment` rather than a plain array so that
 * a NESTED boundary can still insert relative to its own markers while an outer
 * boundary holds them detached — the markers keep a parent to insert into.
 */
export function detachRange(
  renderer: Renderer,
  first: NativeNode,
  last: NativeNode,
): NativeHolder {
  const holder = renderer.createFragment();
  let current: NativeNode | null = first;
  const nodes: NativeNode[] = [];
  while (current) {
    nodes.push(current);
    if (current === last) break;
    current = renderer.nextOf(current);
  }
  nodes.forEach((node) => {
    removeNode(renderer, node);
    renderer.appendChild(holder, node);
  });
  return holder;
}

/** Re-inserts a detached range before `anchor`, in whatever parent it now has. */
export function reattachRange(
  renderer: Renderer,
  holder: NativeHolder,
  anchor: NativeNode,
  fallbackParent: NativeParent,
): void {
  const parent = renderer.parentOf(anchor) ?? fallbackParent;
  for (
    let node = renderer.firstChildOf(holder);
    node !== null;
    node = renderer.firstChildOf(holder)
  ) {
    removeNode(renderer, node);
    insertBefore(renderer, parent, node, anchor);
  }
}
