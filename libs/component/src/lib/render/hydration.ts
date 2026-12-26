export type HydrationMismatchReason =
  | 'element-absent'
  | 'tag-mismatch'
  | 'text-absent'
  | 'text-mismatch'
  | 'boundary-absent';

export class HydrationMismatchError extends Error {
  readonly key: string;
  readonly expected: string;
  readonly actual: string | null;
  readonly reason: HydrationMismatchReason;
  readonly actualNode: Node | null;

  constructor(
    options: Readonly<{
      key: string;
      expected: string;
      actual: string | null;
      reason: HydrationMismatchReason;
      actualNode?: Node | null;
    }>,
  ) {
    super(
      `Craft hydration mismatch at "${options.key}": expected ${options.expected}, received ${options.actual ?? 'nothing'} (${options.reason}).`,
    );
    this.name = 'HydrationMismatchError';
    this.key = options.key;
    this.expected = options.expected;
    this.actual = options.actual;
    this.reason = options.reason;
    this.actualNode = options.actualNode ?? null;
  }
}

export type HydrationCursor = Readonly<{
  claimElement(key: string, tag: string): Element;
  claimText(key: string, expected?: string): Text;
  claimBoundary(key: string, label: string): Comment;
  recordMismatch(error: HydrationMismatchError): void;
  /**
   * True once `finish()` ran. A node created after that — a branch that turns on, a
   * slot that is drawn again — is a new node, not a server one: it must not claim
   * what the server left, which by then belongs to nodes that already exist.
   */
  readonly finished: boolean;
  finish(): void;
}>;

type TextClaim = Readonly<{
  text: Text;
  start: Comment;
  end: Comment;
}>;

export function createHydrationCursor(
  host: Element,
  onMismatch?: (error: HydrationMismatchError) => void,
  rootKey: string | null = host.getAttribute('data-craft-hk'),
): HydrationCursor {
  const elements = new Map<string, Element>();
  const boundaries = new Map<string, Comment>();
  const text = new Map<string, TextClaim>();
  const claimed = new Set<Node>();
  const mismatches: HydrationMismatchError[] = [];
  let finished = false;

  // Portal ranges belong to this app's hydration identity even though their
  // DOM is outside its host. Index only those ranges, never other app roots.
  const remoteNodes: Node[] = [];
  const body = host.ownerDocument.body;
  if (rootKey && body)
    walkComments(body, (comment) => {
      const marker = parseMarker(comment.data);
      if (
        marker?.label !== 'craft-portal-content:start' ||
        !(marker.key === rootKey || marker.key.startsWith(`${rootKey}/`))
      )
        return;
      const range: Node[] = [];
      let current: Node | null = comment;
      while (current) {
        range.push(current);
        const end =
          current.nodeType === Node.COMMENT_NODE
            ? parseMarker((current as Comment).data)
            : null;
        if (
          end?.label === 'craft-portal-content:end' &&
          end.key === marker.key
        ) {
          remoteNodes.push(...range);
          return;
        }
        current = current.nextSibling;
      }
      throw new HydrationMismatchError({
        key: marker.key,
        expected: 'craft-portal-content:end',
        actual: null,
        reason: 'boundary-absent',
      });
    });
  // Before anything is indexed or claimed: the tree must be the client's.
  for (const root of [host, ...remoteNodes]) {
    if (root.nodeType === Node.ELEMENT_NODE) {
      removeImpliedTableSections(root as Element);
    }
  }
  const indexedElements = new Set(
    host.querySelectorAll<Element>('[data-craft-hk]'),
  );
  for (const node of remoteNodes) {
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const root = node as Element;
    if (root.hasAttribute('data-craft-hk')) indexedElements.add(root);
    for (const child of root.querySelectorAll<Element>('[data-craft-hk]'))
      indexedElements.add(child);
  }
  for (const element of indexedElements) {
    const key = element.getAttribute('data-craft-hk');
    if (key) elements.set(key, element);
  }

  const indexComment = (comment: Comment): void => {
    const marker = parseMarker(comment.data);
    if (!marker) return;
    if (marker.label === 'craft-text:start') {
      const end = nextComment(
        comment.nextSibling,
        'craft-text:end',
        marker.key,
      );
      if (!end) return;
      let value = comment.nextSibling;
      if (value === end) {
        value = host.ownerDocument.createTextNode('');
        end.parentNode?.insertBefore(value, end);
      }
      if (value?.nodeType === Node.TEXT_NODE) {
        text.set(marker.key, {
          text: value as Text,
          start: comment,
          end,
        });
      }
      return;
    }
    if (marker.label !== 'craft-text:end') {
      boundaries.set(boundaryAddress(marker.key, marker.label), comment);
    }
  };
  walkComments(host, indexComment);
  for (const node of remoteNodes) {
    if (node.nodeType === Node.COMMENT_NODE) indexComment(node as Comment);
    walkComments(node, indexComment);
  }

  const cursor: HydrationCursor = {
    claimElement(key, tag) {
      const element = elements.get(key);
      if (!element) {
        throw new HydrationMismatchError({
          key,
          expected: `<${tag}>`,
          actual: null,
          reason: 'element-absent',
        });
      }
      if (element.tagName.toLowerCase() !== tag.toLowerCase()) {
        throw new HydrationMismatchError({
          key,
          expected: `<${tag}>`,
          actual: `<${element.tagName.toLowerCase()}>`,
          reason: 'tag-mismatch',
          actualNode: element,
        });
      }
      claimed.add(element);
      return element;
    },
    claimText(key, expected) {
      const entry = text.get(key);
      if (!entry) {
        throw new HydrationMismatchError({
          key,
          expected: expected === undefined ? 'text' : JSON.stringify(expected),
          actual: null,
          reason: 'text-absent',
        });
      }
      if (expected !== undefined && entry.text.nodeValue !== expected) {
        throw new HydrationMismatchError({
          key,
          expected: JSON.stringify(expected),
          actual: JSON.stringify(entry.text.nodeValue),
          reason: 'text-mismatch',
          actualNode: entry.text,
        });
      }
      claimed.add(entry.text);
      claimed.add(entry.start);
      claimed.add(entry.end);
      return entry.text;
    },
    claimBoundary(key, label) {
      const comment = boundaries.get(boundaryAddress(key, label));
      if (!comment) {
        throw new HydrationMismatchError({
          key,
          expected: `<!--${label}-->`,
          actual: null,
          reason: 'boundary-absent',
        });
      }
      claimed.add(comment);
      return comment;
    },
    recordMismatch(error) {
      mismatches.push(error);
      onMismatch?.(error);
    },
    get finished() {
      return finished;
    },
    finish() {
      finished = true;
      for (const entry of text.values()) {
        if (claimed.has(entry.text)) {
          entry.start.remove();
          entry.end.remove();
        } else {
          entry.start.remove();
          entry.text.remove();
          entry.end.remove();
        }
      }
      for (const element of elements.values()) {
        if (!claimed.has(element) && element.parentNode) element.remove();
      }
      for (const comment of boundaries.values()) {
        if (!claimed.has(comment) && comment.parentNode) comment.remove();
      }
      if (mismatches.length > 0 && isDevelopment()) {
        console.warn(
          `Craft hydrated with ${mismatches.length} local remount${mismatches.length === 1 ? '' : 's'}.`,
          mismatches,
        );
      }
    },
  };

  return cursor;
}

/**
 * The HTML parser adds a `<tbody>` around the rows written directly in a
 * `<table>`, and a `<colgroup>` around a `<col>`. That cuts the rows from the
 * markers of their block, so a list would later insert at the wrong place. The
 * client render has neither: taking them out gives back the tree it builds.
 */
function removeImpliedTableSections(root: Element): void {
  const tables = [...root.querySelectorAll('table[data-craft-hk]')];
  if (root.matches('table[data-craft-hk]')) tables.push(root);
  for (const table of tables) {
    for (const section of [...table.children]) {
      // A section of the template has its key; one inside trusted HTML holds
      // nothing of ours and stays as the browser parses it.
      if (
        (section.localName !== 'tbody' && section.localName !== 'colgroup') ||
        section.hasAttribute('data-craft-hk') ||
        !section.querySelector('[data-craft-hk]')
      ) {
        continue;
      }
      while (section.firstChild) {
        table.insertBefore(section.firstChild, section);
      }
      section.remove();
    }
  }
}

function walkComments(parent: Node, visit: (comment: Comment) => void): void {
  for (const child of [...parent.childNodes]) {
    if (child.nodeType === Node.COMMENT_NODE) visit(child as Comment);
    walkComments(child, visit);
  }
}

function nextComment(
  node: Node | null,
  label: string,
  key: string,
): Comment | null {
  let current = node;
  while (current) {
    if (current.nodeType === Node.COMMENT_NODE) {
      const marker = parseMarker((current as Comment).data);
      if (marker?.label === label && marker.key === key) {
        return current as Comment;
      }
    }
    current = current.nextSibling;
  }
  return null;
}

function parseMarker(value: string): { label: string; key: string } | null {
  const separator = value.lastIndexOf('|hk:');
  if (separator === -1) return null;
  return {
    label: value.slice(0, separator),
    key: value.slice(separator + 4),
  };
}

function boundaryAddress(key: string, label: string): string {
  return `${key}\u0000${label}`;
}

function isDevelopment(): boolean {
  const processRef = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  return (
    processRef === undefined || processRef.env?.['NODE_ENV'] !== 'production'
  );
}
