import type {
  PanelInbound,
  SerializedPrimitive,
  TimelineEvent,
} from '../shared/protocol';
import type { PanelConnectionStatus } from './connection';

export const TIMELINE_LIMIT = 500;

export type PanelState = Readonly<{
  connection: PanelConnectionStatus;
  /** `undefined` until the page answered; `false` when no hook was found. */
  detected?: boolean;
  url?: string;
  primitives: readonly SerializedPrimitive[];
  /** Oldest first, at most {@link TIMELINE_LIMIT}. */
  events: readonly TimelineEvent[];
  /** The key of the selected tree node. */
  selected?: string;
  filter: string;
  collapsed: ReadonlySet<string>;
}>;

export const initialPanelState: PanelState = {
  connection: 'connecting',
  primitives: [],
  events: [],
  filter: '',
  collapsed: new Set(),
};

export type PanelAction =
  | Readonly<{ type: 'inbound'; message: PanelInbound }>
  | Readonly<{ type: 'connection'; status: PanelConnectionStatus }>
  | Readonly<{ type: 'select'; key: string | undefined }>
  | Readonly<{ type: 'toggle'; key: string }>
  | Readonly<{ type: 'filter'; text: string }>
  | Readonly<{ type: 'clear-timeline' }>;

export function reducePanel(
  state: PanelState,
  action: PanelAction,
): PanelState {
  switch (action.type) {
    case 'connection':
      return { ...state, connection: action.status };
    case 'select':
      return { ...state, selected: action.key };
    case 'filter':
      return { ...state, filter: action.text };
    case 'clear-timeline':
      return { ...state, events: [] };
    case 'toggle': {
      const collapsed = new Set(state.collapsed);
      if (!collapsed.delete(action.key)) collapsed.add(action.key);
      return { ...state, collapsed };
    }
    case 'inbound':
      return receive(state, action.message);
  }
}

function receive(state: PanelState, message: PanelInbound): PanelState {
  switch (message.type) {
    case 'hello':
      // Another page in the tab: what the panel shows belonged to the old one.
      return message.url !== state.url || !message.detected
        ? {
            ...state,
            detected: message.detected,
            url: message.url,
            primitives: [],
          }
        : { ...state, detected: message.detected };
    case 'snapshot':
      return { ...state, detected: true, primitives: message.primitives };
    case 'events': {
      const events = [...state.events, ...message.events];
      return {
        ...state,
        events:
          events.length > TIMELINE_LIMIT
            ? events.slice(-TIMELINE_LIMIT)
            : events,
      };
    }
    case 'content/disconnected':
      return { ...state, detected: undefined, primitives: [] };
  }
}

/** One row of the tree: an owner (service, component, route…) or a primitive. */
export type TreeNode = {
  readonly key: string;
  /** The host tag, `service:Cart#1`, or the primitive's `kind:name`. */
  readonly tag: string;
  /** The owner chain, outermost first. */
  readonly path: readonly string[];
  primitive?: SerializedPrimitive;
  readonly children: TreeNode[];
};

const ownTag = (primitive: SerializedPrimitive) =>
  `${primitive.kind}:${primitive.name}`;

/**
 * Groups primitives under their owners. A primitive that scopes insertions (a
 * `state` with its methods and computeds) is itself the owner of those: its
 * node sits where its own tag extends its host chain.
 */
export function buildTree(
  primitives: readonly SerializedPrimitive[],
): TreeNode[] {
  const roots: TreeNode[] = [];
  const owners = new Map<string, TreeNode>();
  const ownerAt = (path: readonly string[]): TreeNode | undefined => {
    if (path.length === 0) return undefined;
    const key = path.join(' / ');
    let node = owners.get(key);
    if (!node) {
      node = {
        key,
        tag: path.at(-1) ?? key,
        path: path.slice(0, -1),
        children: [],
      };
      owners.set(key, node);
      const parent = ownerAt(path.slice(0, -1));
      (parent ? parent.children : roots).push(node);
    }
    return node;
  };
  for (const primitive of primitives) {
    const path = [...primitive.hostTags, ownTag(primitive)];
    const key = path.join(' / ');
    const existing = owners.get(key);
    if (existing && !existing.primitive) {
      existing.primitive = primitive;
      continue;
    }
    const node: TreeNode = {
      key: existing ? primitive.id : key,
      tag: ownTag(primitive),
      path: primitive.hostTags,
      primitive,
      children: [],
    };
    if (!existing) owners.set(key, node);
    const parent = ownerAt(primitive.hostTags);
    (parent ? parent.children : roots).push(node);
  }
  const sort = (nodes: TreeNode[]) => {
    // Owners first, then primitives, each in a stable order.
    nodes.sort(
      (a, b) =>
        Number(Boolean(a.primitive) && a.children.length === 0) -
          Number(Boolean(b.primitive) && b.children.length === 0) ||
        a.tag.localeCompare(b.tag),
    );
    nodes.forEach((node) => sort(node.children));
    return nodes;
  };
  return sort(roots);
}

/** Every node of the tree, depth first. */
export function flattenTree(nodes: readonly TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) => [node, ...flattenTree(node.children)]);
}

/**
 * The tree reduced to nodes whose tag, name or owner matches `text`, with the
 * owners leading to them.
 */
export function filterTree(
  nodes: readonly TreeNode[],
  text: string,
): TreeNode[] {
  const needle = text.trim().toLowerCase();
  if (!needle) return [...nodes];
  return nodes.flatMap((node) => {
    if (node.tag.toLowerCase().includes(needle)) return [node];
    const children = filterTree(node.children, needle);
    return children.length > 0 ? [{ ...node, children }] : [];
  });
}

/** The primitives a node owns, transitively — its own included. */
export function primitivesUnder(node: TreeNode): SerializedPrimitive[] {
  return [
    ...(node.primitive ? [node.primitive] : []),
    ...node.children.flatMap(primitivesUnder),
  ];
}

/** The latest events of the given primitives, newest first. */
export function eventsFor(
  events: readonly TimelineEvent[],
  ids: ReadonlySet<string>,
  limit = 20,
): TimelineEvent[] {
  const result: TimelineEvent[] = [];
  for (
    let index = events.length - 1;
    index >= 0 && result.length < limit;
    index -= 1
  ) {
    const event = events[index];
    if (event && ids.has(event.id)) result.push(event);
  }
  return result;
}
