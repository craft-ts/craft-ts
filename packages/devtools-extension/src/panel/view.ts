import type { SerializedPrimitive, TimelineEvent } from '../shared/protocol';
import { formatValue, previewValue } from '../shared/serialize';
import {
  buildTree,
  eventsFor,
  filterTree,
  flattenTree,
  primitivesUnder,
  type PanelAction,
  type PanelState,
  type TreeNode,
} from './model';

type Attributes = Readonly<Record<string, string | undefined>>;
type Child = Node | string | false | undefined;

/** Builds an element. Text always goes through text nodes, never HTML. */
function h(
  tag: string,
  attributes: Attributes = {},
  children: readonly Child[] = [],
): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined) element.setAttribute(name, value);
  }
  for (const child of children) {
    if (child === false || child === undefined) continue;
    element.append(child);
  }
  return element;
}

const TIMELINE_RENDERED = 200;
const RESOURCE_KINDS = new Set(['query', 'mutation', 'asyncProcess']);

const time = (at: number) => {
  const date = new Date(at);
  const pad = (value: number, size = 2) => String(value).padStart(size, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
};

const tagKind = (tag: string) =>
  tag.slice(0, Math.max(0, tag.indexOf(':'))) || 'host';
const tagName = (tag: string) => tag.slice(tag.indexOf(':') + 1);

export type PanelView = Readonly<{ update(state: PanelState): void }>;

/**
 * Mounts the panel into `root`: a header with the page and a filter, the
 * owner tree, the detail of the selected node and the event timeline. Values
 * are read only; `dispatch` only changes what the panel shows.
 */
export function mountPanel(
  root: HTMLElement,
  dispatch: (action: PanelAction) => void,
): PanelView {
  const status = h('p', {
    class: 'status',
    'data-role': 'status',
    role: 'status',
  });
  const url = h('span', { class: 'url', 'data-role': 'url' });
  const filter = h('input', {
    type: 'search',
    class: 'filter',
    placeholder: 'Filter by name',
    'aria-label': 'Filter the tree by name',
    'data-role': 'filter',
  }) as HTMLInputElement;
  filter.addEventListener('input', () =>
    dispatch({ type: 'filter', text: filter.value }),
  );
  const clear = h('button', { type: 'button', 'data-role': 'clear-timeline' }, [
    'Clear timeline',
  ]);
  clear.addEventListener('click', () => dispatch({ type: 'clear-timeline' }));

  const tree = h('ul', {
    class: 'tree',
    role: 'tree',
    'aria-label': 'Services, components and primitives',
    'data-role': 'tree',
  });
  const detail = h('section', {
    class: 'detail',
    'aria-label': 'Selection',
    'data-role': 'detail',
  });
  const timeline = h('ol', {
    class: 'timeline',
    'aria-label': 'Timeline',
    'data-role': 'timeline',
  });

  root.replaceChildren(
    h('header', { class: 'bar' }, [
      h('strong', {}, ['CraftTS']),
      url,
      filter,
      clear,
    ]),
    status,
    h('main', { class: 'layout' }, [
      h('nav', { class: 'tree-pane' }, [tree]),
      detail,
      h('section', { class: 'timeline-pane' }, [
        h('h2', {}, ['Timeline']),
        timeline,
      ]),
    ]),
  );

  const select = (key: string | undefined) => dispatch({ type: 'select', key });

  return {
    update(state) {
      const full = buildTree(state.primitives);
      const nodes = flattenTree(full);
      const byKey = new Map(nodes.map((node) => [node.key, node]));
      const keyOfId = new Map(
        nodes.flatMap((node) =>
          node.primitive ? [[node.primitive.id, node.key] as const] : [],
        ),
      );

      url.textContent = state.url ?? '';
      status.textContent = statusText(state);
      status.hidden = status.textContent === '';
      if (filter.value !== state.filter) filter.value = state.filter;

      tree.replaceChildren(
        ...filterTree(full, state.filter).map((node) =>
          renderNode(node, state, dispatch),
        ),
      );
      const selected =
        state.selected === undefined ? undefined : byKey.get(state.selected);
      detail.replaceChildren(
        ...(selected
          ? renderDetail(selected, state.events, byKey, select)
          : [
              h('p', { class: 'hint' }, [
                'Select a service, a component or a primitive.',
              ]),
            ]),
      );
      timeline.replaceChildren(
        ...state.events
          .slice(-TIMELINE_RENDERED)
          .reverse()
          .map((event) => renderEvent(event, keyOfId.get(event.id), select)),
      );
    },
  };
}

function statusText(state: PanelState): string {
  if (state.connection !== 'connected') return 'Connecting to the extension…';
  if (state.detected === undefined) return 'Waiting for the page…';
  if (!state.detected) {
    return 'No CraftTS application in development mode on this page. Add provideCraftDevTools() from @craft-ts/core/devtools to its providers.';
  }
  return '';
}

function badge(kind: string): HTMLElement {
  return h('span', { class: `badge kind-${kind}`, 'data-kind': kind }, [kind]);
}

function statusPill(status: string | undefined): HTMLElement | undefined {
  return status === undefined
    ? undefined
    : h(
        'span',
        { class: `pill status-${status}`, 'data-role': 'status-pill' },
        [status],
      );
}

function renderNode(
  node: TreeNode,
  state: PanelState,
  dispatch: (action: PanelAction) => void,
): HTMLElement {
  const primitive = node.primitive;
  const collapsed = state.collapsed.has(node.key) && state.filter.trim() === '';
  const kind = primitive?.kind ?? tagKind(node.tag);
  const row = h(
    'div',
    {
      class: `row${state.selected === node.key ? ' selected' : ''}`,
      'data-role': 'tree-row',
      'data-key': node.key,
    },
    [
      node.children.length > 0
        ? (() => {
            const toggle = h(
              'button',
              {
                type: 'button',
                class: 'toggle',
                'aria-label': collapsed ? 'Expand' : 'Collapse',
                'data-role': 'toggle',
              },
              [collapsed ? '▸' : '▾'],
            );
            toggle.addEventListener('click', (event) => {
              event.stopPropagation();
              dispatch({ type: 'toggle', key: node.key });
            });
            return toggle;
          })()
        : h('span', { class: 'toggle-space' }),
      badge(kind),
      h('span', { class: 'name' }, [
        primitive ? primitive.name : tagName(node.tag),
      ]),
      statusPill(primitive?.status),
      primitive?.value !== undefined &&
        h('span', { class: 'preview', 'data-role': 'preview' }, [
          previewValue(primitive.value),
        ]),
    ],
  );
  row.addEventListener('click', () =>
    dispatch({ type: 'select', key: node.key }),
  );
  return h(
    'li',
    {
      role: 'treeitem',
      'aria-selected': String(state.selected === node.key),
      ...(node.children.length > 0
        ? { 'aria-expanded': String(!collapsed) }
        : {}),
    },
    [
      row,
      node.children.length > 0 &&
        !collapsed &&
        h(
          'ul',
          { role: 'group' },
          node.children.map((child) => renderNode(child, state, dispatch)),
        ),
    ],
  );
}

function renderDetail(
  node: TreeNode,
  events: readonly TimelineEvent[],
  byKey: ReadonlyMap<string, TreeNode>,
  select: (key: string) => void,
): HTMLElement[] {
  const primitive = node.primitive;
  const link = (key: string, label: string) => {
    const button = h('button', { type: 'button', class: 'link' }, [label]);
    button.addEventListener('click', () => select(key));
    return button;
  };
  const sections: HTMLElement[] = [
    h('h2', { 'data-role': 'detail-title' }, [
      badge(primitive?.kind ?? tagKind(node.tag)),
      ' ',
      primitive ? primitive.name : tagName(node.tag),
    ]),
  ];

  // The owner chain: what this node depends on to exist.
  if (node.path.length > 0) {
    sections.push(
      h('h3', {}, ['Owners']),
      h(
        'ol',
        { class: 'owners', 'data-role': 'owners' },
        node.path.map((tag, index) => {
          const key = node.path.slice(0, index + 1).join(' / ');
          return h('li', {}, [byKey.has(key) ? link(key, tag) : tag]);
        }),
      ),
    );
  }

  if (primitive) sections.push(...renderPrimitive(primitive));

  if (node.children.length > 0) {
    sections.push(
      h('h3', {}, ['Owns']),
      h(
        'ul',
        { class: 'owned', 'data-role': 'owned' },
        node.children.map((child) =>
          h('li', {}, [
            badge(child.primitive?.kind ?? tagKind(child.tag)),
            ' ',
            link(child.key, child.primitive?.name ?? tagName(child.tag)),
            child.primitive?.status ? ' ' : '',
            statusPill(child.primitive?.status),
          ]),
        ),
      ),
    );
  }

  const owned = primitivesUnder(node);
  const resources = owned.filter((item) => RESOURCE_KINDS.has(item.kind));
  if (resources.length > 0) {
    sections.push(
      h('h3', {}, ['Queries and mutations']),
      h(
        'ul',
        { class: 'resources', 'data-role': 'resources' },
        resources.map((item) =>
          h('li', {}, [
            badge(item.kind),
            ' ',
            item.name,
            ' ',
            statusPill(item.status) ?? '',
          ]),
        ),
      ),
    );
  }

  const recent = eventsFor(events, new Set(owned.map((item) => item.id)));
  sections.push(
    h('h3', {}, ['Recent activity']),
    recent.length > 0
      ? h(
          'ol',
          { class: 'recent', 'data-role': 'recent' },
          recent.map((event) => h('li', {}, [describeEvent(event)])),
        )
      : h('p', { class: 'hint' }, ['Nothing yet.']),
  );
  return sections;
}

function renderPrimitive(primitive: SerializedPrimitive): HTMLElement[] {
  const sections: HTMLElement[] = [
    h('dl', { class: 'facts' }, [
      h('dt', {}, ['Address']),
      h('dd', { 'data-role': 'address' }, [primitive.id]),
      ...(primitive.status
        ? [
            h('dt', {}, ['Status']),
            h('dd', { 'data-role': 'status-value' }, [primitive.status]),
          ]
        : []),
    ]),
  ];
  if (primitive.value !== undefined) {
    sections.push(
      h('h3', {}, ['Value']),
      h('pre', { class: 'value', 'data-role': 'value' }, [
        formatValue(primitive.value),
      ]),
    );
  }
  if (primitive.error !== undefined) {
    sections.push(
      h('h3', {}, ['Error']),
      h('pre', { class: 'value error', 'data-role': 'error' }, [
        formatValue(primitive.error),
      ]),
    );
  }
  if (primitive.readError) {
    sections.push(
      h('p', { class: 'error', 'data-role': 'read-error' }, [
        `Unreadable: ${primitive.readError}`,
      ]),
    );
  }
  return sections;
}

function describeEvent(event: TimelineEvent): string {
  const transition =
    event.type === 'status'
      ? `${event.previousStatus ?? '–'} → ${event.status ?? '–'}`
      : event.type;
  return `${time(event.at)} ${event.kind} ${event.name} ${transition}${event.preview ? ` ${event.preview}` : ''}`;
}

function renderEvent(
  event: TimelineEvent,
  key: string | undefined,
  select: (key: string) => void,
): HTMLElement {
  const item = h(
    'li',
    {
      class: `event type-${event.type}`,
      'data-role': 'event',
      'data-type': event.type,
    },
    [
      h('time', {}, [time(event.at)]),
      badge(event.kind),
      h('span', { class: 'name' }, [event.name]),
      h('span', { class: 'event-type' }, [
        event.type === 'status'
          ? `${event.previousStatus ?? '–'} → ${event.status ?? '–'}`
          : event.type,
      ]),
      event.preview && h('span', { class: 'preview' }, [event.preview]),
    ],
  );
  if (key !== undefined) {
    item.classList.add('selectable');
    item.addEventListener('click', () => select(key));
  }
  return item;
}
