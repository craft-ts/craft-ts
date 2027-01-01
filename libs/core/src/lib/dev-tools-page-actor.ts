/**
 * The `page` MCP surface of a development tab: the named controls an AI can
 * read and act on. Secrets stay with the person: a sensitive field never shows
 * its value and refuses `fill`, so the AI hands that field back instead.
 */
import { ɵcraftNavigationWithin } from './craft-navigation-within';
import { isSensitiveFieldName } from './craft-sensitive-name';

/**
 * Which instance of a repeated control: `track` selects the row, `index` is
 * the control's `index` as `page` reports it (its position among all the
 * instances of the id). With both, the indexed instance is used when it is in
 * that row, otherwise the row's only instance.
 */
export type CraftPageMatch = Readonly<{ index?: number; track?: string }>;

export type CraftPageAction =
  | Readonly<{ goto: string }>
  | Readonly<{ id: string; fill: unknown; match?: CraftPageMatch }>
  | Readonly<{ id: string; press?: string; match?: CraftPageMatch }>
  | Readonly<{ id: string; match?: CraftPageMatch }>;

export type CraftPageControl = Readonly<{
  id: string;
  role: string;
  name: string;
  value?: unknown;
  /** Credentials, one-time codes, payment data: only the person fills it. */
  sensitive?: true;
  enabled: boolean;
  index: number;
  track?: string;
}>;

/** A message the page shows: an alert, a status, an error or notice text. */
export type CraftPageNotice = Readonly<{ role: string; text: string }>;

const INTERACTIVE_TAGS = new Set([
  'a',
  'button',
  'input',
  'select',
  'textarea',
]);
const NOTICE_SELECTOR =
  '[role="alert"], [role="status"], [aria-live]:not([aria-live="off"]), [class*="error" i], [class*="notice" i]';
/** The agent's own panels and the person's secrets are not page notices. */
const NOT_A_NOTICE =
  '[data-craft-guided-resume-chat], [data-craft-guided-resume-handoff], [data-craft-resume-checkpoint-notice], [data-craft-sensitive], #mcp-page-bridge-status';
const MAX_NOTICES = 10;
const MAX_NOTICE_LENGTH = 200;
/** No DOM change for this long after a navigation: the new route is there. */
const SETTLE_QUIET_MS = 150;
/** After a click or key press that did not navigate. */
const ACTION_QUIET_MS = 50;
const ACTION_SETTLE_MAX_MS = 500;
const DEFAULT_SETTLE_TIMEOUT_MS = 5_000;
const SENSITIVE_INPUT_TYPES = new Set(['password']);
const SENSITIVE_AUTOCOMPLETE =
  /(?:^|\s)(?:current-password|new-password|one-time-code|cc-[a-z-]+)(?:\s|$)/i;
export function isSensitiveControl(node: Element): boolean {
  if (node.closest('[data-craft-sensitive]')) return true;
  if (node instanceof HTMLInputElement && SENSITIVE_INPUT_TYPES.has(node.type))
    return true;
  const autocomplete = node.getAttribute('autocomplete');
  if (autocomplete && SENSITIVE_AUTOCOMPLETE.test(autocomplete)) return true;
  if (
    !(node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)
  )
    return false;
  return [
    node.getAttribute('data-craft-name'),
    node.getAttribute('name'),
    node.id,
  ].some((name) => name !== null && isSensitiveFieldName(name));
}

export function collectCraftPageControls(
  root: ParentNode,
): readonly CraftPageControl[] {
  const counts = new Map<string, number>();
  return namedInteractiveNodes(root).map((node) => {
    const id = node.getAttribute('data-craft-name') ?? '';
    const index = counts.get(id) ?? 0;
    counts.set(id, index + 1);
    const role = roleOf(node);
    const sensitive = isSensitiveControl(node);
    const value = sensitive ? undefined : valueOf(node, role);
    const track = trackOf(node);
    return {
      id,
      role,
      name: accessibleName(node),
      enabled: isEnabled(node),
      index,
      ...(value === undefined ? {} : { value }),
      ...(sensitive ? { sensitive: true as const } : {}),
      ...(track === undefined ? {} : { track }),
    };
  });
}

/**
 * The visible messages of the page, outermost first: `role="alert"` /
 * `role="status"`, live regions, and elements whose class names an error or a
 * notice. A class match holding form fields is a wrapper, not a message.
 */
export function collectCraftPageNotices(
  root: ParentNode,
): readonly CraftPageNotice[] {
  const notices: CraftPageNotice[] = [];
  const kept: Element[] = [];
  const seen = new Set<string>();
  for (const node of Array.from(root.querySelectorAll(NOTICE_SELECTOR))) {
    if (notices.length >= MAX_NOTICES) break;
    if (node.closest(NOT_A_NOTICE) || !isVisible(node)) continue;
    if (kept.some((outer) => outer.contains(node))) continue;
    const role = noticeRole(node);
    if (
      (role === 'error' || role === 'notice') &&
      node.querySelector('input, select, textarea')
    )
      continue;
    const text = visibleText(node).replace(/\s+/g, ' ').trim();
    if (text.length === 0 || seen.has(text)) continue;
    seen.add(text);
    kept.push(node);
    notices.push({
      role,
      text:
        text.length > MAX_NOTICE_LENGTH
          ? `${text.slice(0, MAX_NOTICE_LENGTH - 1)}…`
          : text,
    });
  }
  return notices;
}

/**
 * Runs the actions in order and stops at the first that fails. `goto` goes
 * through `navigate` (the app's router when there is one) and is awaited.
 *
 * With `wait`, each action waits for the page it led to before the next one
 * runs (see {@link settleAfter}), and an action whose control is not there yet
 * waits for it to render. One `timeoutMs` bounds all of these waits.
 */
export async function applyCraftPageActions(
  root: ParentNode,
  act: readonly CraftPageAction[],
  navigate: (url: string) => Promise<unknown>,
  wait?: Readonly<{ timeoutMs?: number }>,
): Promise<Readonly<{ error?: string }>> {
  const pageDocument =
    wait && ((root as Node).ownerDocument ?? (root as Document));
  const deadline = Date.now() + (wait?.timeoutMs ?? DEFAULT_SETTLE_TIMEOUT_MS);
  const settle = async (run: () => unknown, goto: boolean) => {
    if (pageDocument) await settleAfter(pageDocument, run, goto, deadline);
    else await run();
  };
  const findControl = async (id: string, match: CraftPageMatch | undefined) => {
    for (;;) {
      const node = resolveControl(root, id, match);
      if (node) return node;
      if (!pageDocument || Date.now() >= deadline)
        throw new Error(`control "${id}" is not available`);
      await nextFrame(pageDocument);
    }
  };
  for (const action of act) {
    try {
      if ('goto' in action) {
        // Half of the time left at most, to keep some for what follows.
        const answerLimit = Math.max(0, deadline - Date.now()) / 2;
        await settle(
          () =>
            ɵcraftNavigationWithin(
              navigate(toAppPath(action.goto)),
              answerLimit,
            ),
          true,
        );
        continue;
      }
      const node = await findControl(action.id, action.match);
      await settle(() => applyAction(node, action), false);
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
  return {};
}

export function isCraftPageAction(value: unknown): value is CraftPageAction {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record['goto'] === 'string' || typeof record['id'] === 'string';
}

/** A path inside the app: an absolute URL keeps only its path, query and hash. */
function toAppPath(target: string): string {
  const trimmed = target.trim();
  if (trimmed.length === 0) throw new Error('goto url is empty');
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const url = new URL(trimmed);
    return `${url.pathname}${url.search}${url.hash}` || '/';
  } catch {
    return `/${trimmed}`;
  }
}

/**
 * Runs `run` and waits for the page it led to. The watch starts before the
 * action, so a route the router renders before resolving counts. A navigation
 * (a URL that changes) is settled once the DOM changed, then stayed quiet,
 * with nothing `aria-busy`: a router can resolve at the URL commit, before its
 * outlet keeps, blanks and swaps the page. A `goto` to the route already shown
 * only needs that quiet. Otherwise a short quiet period lets a click's effects
 * (a notice, an error) show. Never past `deadline`.
 */
async function settleAfter(
  pageDocument: Document,
  run: () => unknown,
  goto: boolean,
  deadline: number,
): Promise<void> {
  const href = () => pageDocument.defaultView?.location.href ?? '';
  const hrefBefore = href();
  let lastChange = Date.now();
  let changes = 0;
  const observer = new MutationObserver(() => {
    lastChange = Date.now();
    changes++;
  });
  observer.observe(pageDocument.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    characterData: true,
  });
  try {
    await run();
    const acted = Date.now();
    /** The changes counted when the URL changed: the new route comes after. */
    let changesAtNavigation = goto && href() !== hrefBefore ? 0 : undefined;
    while (Date.now() < deadline) {
      await nextFrame(pageDocument);
      const now = Date.now();
      if (changesAtNavigation === undefined && href() !== hrefBefore) {
        changesAtNavigation = changes;
        lastChange = now;
      }
      const busy = pageDocument.querySelector('[aria-busy="true"]') !== null;
      if (changesAtNavigation === undefined) {
        if (goto) {
          if (!busy && now - lastChange >= SETTLE_QUIET_MS) return;
          continue;
        }
        if (now - lastChange >= ACTION_QUIET_MS) return;
        if (now - acted >= ACTION_SETTLE_MAX_MS) return;
        continue;
      }
      if (
        !busy &&
        changes > changesAtNavigation &&
        now - lastChange >= SETTLE_QUIET_MS
      )
        return;
    }
  } finally {
    observer.disconnect();
  }
}

function applyAction(
  node: Element,
  action: Exclude<CraftPageAction, Readonly<{ goto: string }>>,
): void {
  if (!isEnabled(node)) throw new Error(`control "${action.id}" is disabled`);
  if ('fill' in action) {
    if (isSensitiveControl(node))
      throw new Error(
        `control "${action.id}" is sensitive: the person fills it (app.handoff).`,
      );
    fillControl(node, action.fill);
    return;
  }
  if ('press' in action && action.press !== undefined) {
    node.dispatchEvent(
      new KeyboardEvent('keydown', { key: action.press, bubbles: true }),
    );
    node.dispatchEvent(
      new KeyboardEvent('keyup', { key: action.press, bubbles: true }),
    );
    if (action.press === 'Enter') {
      const form = node.closest('form');
      if (form && !(node instanceof HTMLTextAreaElement)) form.requestSubmit();
    }
    return;
  }
  (node as HTMLElement).click();
}

function fillControl(node: Element, value: unknown): void {
  const role = roleOf(node);
  if (
    node instanceof HTMLInputElement &&
    (node.type === 'checkbox' || node.type === 'radio')
  ) {
    node.checked = Boolean(value);
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  if (node instanceof HTMLSelectElement) {
    node.value = String(value);
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
    node.value = String(value);
    node.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        data: String(value),
        inputType: 'insertText',
      }),
    );
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  throw new Error(`fill is not supported on role "${role}"`);
}

function resolveControl(
  root: ParentNode,
  id: string,
  match: CraftPageMatch | undefined,
): Element | undefined {
  const nodes = namedInteractiveNodes(root).filter(
    (node) => node.getAttribute('data-craft-name') === id,
  );
  const inRow = (node: Element) =>
    match?.track === undefined || trackOf(node) === match.track;
  const tracked = nodes.filter(inRow);
  const indexed = match?.index === undefined ? undefined : nodes[match.index];
  const node =
    indexed && inRow(indexed)
      ? indexed
      : tracked.length === 1
        ? tracked[0]
        : undefined;
  if (node || tracked.length <= 1) return node;
  throw new Error(
    `control "${id}" is ambiguous (${tracked.length} instances); pass match.index or match.track`,
  );
}

function namedInteractiveNodes(root: ParentNode): Element[] {
  return Array.from(root.querySelectorAll('[data-craft-name]')).filter((node) =>
    INTERACTIVE_TAGS.has(node.tagName.toLowerCase()),
  );
}

function roleOf(node: Element): string {
  const explicit = node.getAttribute('role');
  if (explicit) return explicit;
  const tag = node.tagName.toLowerCase();
  if (tag === 'a') return 'link';
  if (tag === 'button') return 'button';
  if (tag === 'select') return 'combobox';
  if (tag === 'textarea') return 'textbox';
  if (node instanceof HTMLInputElement) {
    if (node.type === 'checkbox' || node.type === 'radio') return node.type;
    if (['submit', 'button', 'reset'].includes(node.type)) return 'button';
    return 'textbox';
  }
  return tag;
}

function accessibleName(node: Element): string {
  const labelledBy = node.getAttribute('aria-labelledby');
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => node.ownerDocument.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim();
    if (text) return text;
  }
  const ariaLabel = node.getAttribute('aria-label')?.trim();
  if (ariaLabel) return ariaLabel;
  if (
    (node instanceof HTMLInputElement ||
      node instanceof HTMLTextAreaElement ||
      node instanceof HTMLSelectElement) &&
    node.labels?.[0]?.textContent?.trim()
  )
    return node.labels[0].textContent.trim();
  return (
    node.textContent?.trim() || (node.getAttribute('data-craft-name') ?? '')
  );
}

function valueOf(node: Element, role: string): unknown {
  if (node instanceof HTMLInputElement) {
    if (node.type === 'checkbox') return node.checked;
    if (node.type === 'radio') return node.checked ? node.value : undefined;
    return role === 'button' ? undefined : node.value;
  }
  if (node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement)
    return node.value;
  return undefined;
}

function isEnabled(node: Element): boolean {
  if (node.hasAttribute('disabled')) return false;
  return node.getAttribute('aria-disabled') !== 'true';
}

function noticeRole(node: Element): string {
  const role = node.getAttribute('role');
  if (role === 'alert' || role === 'status') return role;
  const live = node.getAttribute('aria-live');
  if (live === 'assertive') return 'alert';
  if (live !== null && live !== 'off') return 'status';
  return /error/i.test(node.getAttribute('class') ?? '') ? 'error' : 'notice';
}

/** The text a person reads: sensitive and hidden descendants stay out. */
function visibleText(node: Element): string {
  let text = '';
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) text += child.textContent ?? '';
    else if (
      child instanceof Element &&
      !child.matches(
        '[data-craft-sensitive], [hidden], [aria-hidden="true"]',
      ) &&
      isVisible(child)
    )
      text += visibleText(child);
  }
  return text;
}

function isVisible(node: Element): boolean {
  if (node.closest('[hidden], [aria-hidden="true"]')) return false;
  if (typeof node.checkVisibility === 'function')
    return node.checkVisibility({ visibilityProperty: true });
  const view = node.ownerDocument.defaultView;
  for (
    let current: Element | null = node;
    current;
    current = current.parentElement
  ) {
    const style = view?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden')
      return false;
  }
  return true;
}

function nextFrame(pageDocument: Document): Promise<void> {
  // A hidden tab does not paint: a timer stands in for the frame there.
  return new Promise((resolve) => {
    const view = pageDocument.defaultView;
    if (
      view?.requestAnimationFrame &&
      pageDocument.visibilityState === 'visible'
    ) {
      const timer = setTimeout(resolve, 50);
      view.requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      });
      return;
    }
    setTimeout(resolve, 16);
  });
}

function trackOf(node: Node): string | undefined {
  for (let current: Node | null = node; current; current = current.parentNode) {
    for (
      let sibling = current.previousSibling;
      sibling;
      sibling = sibling.previousSibling
    ) {
      if (sibling.nodeType !== 8) continue;
      const match = /^craft-for:(.+):start$/.exec(sibling.textContent ?? '');
      if (match?.[1] !== undefined) return match[1];
    }
  }
  return undefined;
}
