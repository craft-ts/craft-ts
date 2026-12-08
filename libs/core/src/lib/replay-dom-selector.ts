/**
 * Stable DOM addresses for recorded native events. The renderer and `source$`
 * record replayable DOM events with them; a debug-session replay resolves the
 * same selectors against the replayed page.
 */
const capturedReplayDomEvents = new WeakSet<Event>();

/** @internal Prevent the same native event from being recorded twice. */
export function ɵwasReplayDomEventCaptured(event: Event): boolean {
  return capturedReplayDomEvents.has(event);
}

/** @internal Mark a native event after recording its replay step. */
export function ɵmarkReplayDomEventCaptured(event: Event): void {
  capturedReplayDomEvents.add(event);
}

export function ɵstableReplaySelector(element: Element): string {
  if (element === document.body) return 'body';
  if (element === document.documentElement) return 'html';

  const named = element.closest('[data-craft-name]');
  if (named?.getAttribute('data-craft-name')) {
    const rawName = named.getAttribute('data-craft-name')!;
    const value =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(rawName)
        : rawName.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
    const namedSelector = `[data-craft-name="${value}"]${pathFromAncestor(element, named)}`;
    const ancestor = findUniqueReplayAncestor(element);
    if (ancestor) {
      const scoped = `${ancestor.selector} > ${pathFromAncestor(element, ancestor.element)}`;
      if (isUniqueReplaySelector(scoped)) return scoped;
    }
    if (isUniqueReplaySelector(namedSelector)) return namedSelector;
  }
  if (element.id) {
    const escapedId =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(element.id)
        : element.id.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
    return `#${escapedId}`;
  }
  const parts: string[] = [];
  let current: Element | null = element;
  while (current && current !== document.body && parts.length < 6) {
    const siblings = current.parentElement
      ? Array.from(current.parentElement.children).filter(
          (child) => child.tagName === current!.tagName,
        )
      : [];
    parts.unshift(
      `${current.tagName.toLowerCase()}:nth-of-type(${siblings.indexOf(current) + 1})`,
    );
    current = current.parentElement;
  }
  // A path cut before reaching `body` starts below it, not right under it.
  const reachedBody = current === null || current === document.body;
  return `body${reachedBody ? ' > ' : ' '}${parts.join(' > ')}`;
}

export function ɵreplayScrollAncestors(element: Element): readonly Readonly<{
  selector: string;
  scrollLeft: number;
  scrollTop: number;
}>[] {
  const ancestors: Array<{
    selector: string;
    scrollLeft: number;
    scrollTop: number;
  }> = [];
  let current = element.parentElement;
  while (current && current !== document.body && ancestors.length < 8) {
    if (
      current instanceof HTMLElement &&
      (current.scrollLeft !== 0 || current.scrollTop !== 0)
    ) {
      ancestors.push({
        selector: ɵstableReplaySelector(current),
        scrollLeft: current.scrollLeft,
        scrollTop: current.scrollTop,
      });
    }
    current = current.parentElement;
  }
  return ancestors;
}

/** Add a unique row identity when a named control is repeated in a list. */
function findUniqueReplayAncestor(
  element: Element,
): Readonly<{ element: Element; selector: string }> | undefined {
  const stableAttributes = [
    'data-testid',
    'data-user-id',
    'data-item-id',
    'id',
  ] as const;
  let ancestor = element.parentElement;
  while (ancestor && ancestor !== document.body) {
    for (const attribute of stableAttributes) {
      const value = ancestor.getAttribute(attribute);
      if (value === null) continue;
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(value)
          : value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
      const selector =
        attribute === 'id' ? `#${escaped}` : `[${attribute}="${escaped}"]`;
      if (isUniqueReplaySelector(selector))
        return { element: ancestor, selector };
    }
    ancestor = ancestor.parentElement;
  }
  return undefined;
}

/** Build a stable child path with sibling positions under a unique container. */
function pathFromAncestor(element: Element, ancestor: Element): string {
  const parts: string[] = [];
  let current: Element | null = element;
  while (current && current !== ancestor) {
    const siblings = current.parentElement
      ? Array.from(current.parentElement.children).filter(
          (child) => child.tagName === current!.tagName,
        )
      : [];
    parts.unshift(
      `${current.tagName.toLowerCase()}:nth-of-type(${siblings.indexOf(current) + 1})`,
    );
    current = current.parentElement;
  }
  return parts.join(' > ');
}

function isUniqueReplaySelector(selector: string): boolean {
  try {
    return document.querySelectorAll(selector).length === 1;
  } catch {
    // Ignore malformed selectors from app-provided attributes.
    return false;
  }
}
