/**
 * What the AI tools may send of the page. Everything that leaves through
 * **Send** or a copied prompt goes through this file: the selected elements,
 * the DOM capture, the recorded events and the app snapshot.
 *
 * The rule is an allow list. The structure of the page stays (tags, classes,
 * roles, types, `data-craft-name`, `data-testid`, computed styles) with the
 * texts that name things: buttons, headings, field labels, tabs and menu
 * entries. Every other text and value is replaced by `[REDACTED]`. Under
 * `data-craft-sensitive`, and in a sensitive field, nothing is kept.
 *
 * A DOM subtree is masked on an inert copy of the tree, never on its HTML text.
 */
import type { SnapshotReport } from '@craft-ts/core';
import {
  isSensitiveRecordedField,
  redactSensitiveQuery,
  WITHHELD_VALUE,
} from './debug-session-sensitive';
import { maskTextForAgent } from './guided-resume-agent-view';
import type {
  SendContextEvent,
  SendContextTarget,
} from './send-context-session';

export type SendContextMaskOptions = Readonly<{
  /**
   * Send the texts and values of the page instead of masking them. Sensitive
   * areas and fields, email addresses and secrets stay masked.
   */
  captureTextContent?: boolean;
}>;

/** Told to the agent, so a masked text is not taken for the app's own. */
export const MASKED_TEXT_NOTICE =
  'Some texts and values were withheld before this report was sent: they are shown as "[REDACTED]" (or "[REDACTED_EMAIL]"). The app does show them; do not read the marker as its content.';

/** Adds the notice to a prompt that holds a withheld text. */
export function withMaskingNotice(prompt: string): string {
  return prompt.includes('[REDACTED')
    ? `${prompt}\n\n# Withheld texts\n${MASKED_TEXT_NOTICE}`
    : prompt;
}

const AI_OVERLAY = '[data-craft-ai-overlay]';
const TEXT_LIMIT = 500;
const HTML_LIMIT = 2000;

/** Elements whose text names something on the page. */
const NAMING =
  'button, h1, h2, h3, h4, h5, h6, label, legend, summary, [role="button"], [role="heading"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], nav a, [role="menu"] a, [role="menubar"] a, [role="tablist"] a';
/** Elements whose content is a value, even inside a label. */
const VALUE_CONTAINER =
  'textarea, select, option, [contenteditable]:not([contenteditable="false"])';
/** Elements whose `title`, `alt` and `aria-label` name a control. */
const CONTROL =
  'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="checkbox"], [role="radio"], [role="switch"], [role="combobox"], [role="slider"]';
const BUTTON_INPUT =
  'button, input[type="button"], input[type="submit"], input[type="reset"]';

const STRUCTURAL_ATTRIBUTES = new Set(
  (
    'accept autocomplete checked class cols colspan contenteditable data-craft-name data-craft-sensitive data-testid dir disabled draggable for height hidden id inert inputmode lang loading max maxlength method min minlength multiple name open part readonly rel required role rows rowspan selected size slot span spellcheck step tabindex target type width wrap ' +
    // SVG geometry and paint: an icon stays an icon.
    'cx cy d fill focusable points preserveaspectratio r rx ry stroke stroke-linecap stroke-linejoin stroke-width transform viewbox x x1 x2 xmlns y y1 y2'
  ).split(' '),
);
/** Kept under `data-craft-sensitive`: enough to locate the element. */
const LOCATING_ATTRIBUTES = new Set([
  'class',
  'data-craft-name',
  'data-craft-sensitive',
  'data-testid',
  'id',
  'name',
  'role',
  'type',
]);
const ID_REFERENCES = new Set([
  'aria-activedescendant',
  'aria-controls',
  'aria-describedby',
  'aria-errormessage',
  'aria-labelledby',
  'aria-owns',
]);
const URL_ATTRIBUTES = new Set([
  'action',
  'background',
  'cite',
  'data',
  'formaction',
  'href',
  'manifest',
  'ping',
  'poster',
  'src',
  'xlink:href',
]);
const ARIA_STATE =
  /^(?:true|false|mixed|page|step|location|date|time|polite|assertive|off|menu|listbox|dialog|grid|tree|-?\d+)$/;

/** What an element inherits from its ancestors. */
type Scope = Readonly<{
  sensitive: boolean;
  /** Its direct text names something. */
  named: boolean;
  /** Inside a field's content or an editable area. */
  value: boolean;
  control: boolean;
}>;

const PAGE_SCOPE: Scope = {
  sensitive: false,
  named: false,
  value: false,
  control: false,
};

function scopeOf(element: Element, parent: Scope): Scope {
  const value = parent.value || element.matches(VALUE_CONTAINER);
  return {
    sensitive:
      parent.sensitive ||
      element.hasAttribute('data-craft-sensitive') ||
      (element.matches('input, select, textarea') &&
        isSensitiveRecordedField(element)),
    value,
    named: !value && (parent.named || element.matches(NAMING)),
    control: parent.control || element.matches(CONTROL),
  };
}

function ancestorScope(element: Element): Scope {
  const ancestors: Element[] = [];
  for (
    let current = element.parentElement;
    current;
    current = current.parentElement
  )
    ancestors.unshift(current);
  return ancestors.reduce(
    (scope, ancestor) => scopeOf(ancestor, scope),
    PAGE_SCOPE,
  );
}

/**
 * A masked copy of an element, in a document that loads nothing. Its element
 * tree is the same as the original one; comments are removed.
 */
export function maskElementForAi(
  element: Element,
  options: SendContextMaskOptions = {},
): Element {
  const copy = element.ownerDocument.implementation
    .createHTMLDocument('')
    .importNode(element, true);
  maskElement(element, copy, ancestorScope(element), options);
  return copy;
}

function maskElement(
  source: Element,
  copy: Element,
  parent: Scope,
  options: SendContextMaskOptions,
): void {
  const scope = scopeOf(source, parent);
  for (const { name, value } of Array.from(copy.attributes)) {
    const masked = maskAttribute(source, name, value, scope, options);
    if (masked !== value) copy.setAttribute(name, masked);
  }
  if (
    source instanceof HTMLTemplateElement &&
    copy instanceof HTMLTemplateElement
  )
    maskChildren(source.content, copy.content, scope, options);
  maskChildren(source, copy, scope, options);
}

function maskChildren(
  source: Node,
  copy: Node,
  scope: Scope,
  options: SendContextMaskOptions,
): void {
  const originals = Array.from(source.childNodes);
  Array.from(copy.childNodes).forEach((child, index) => {
    const original = originals[index];
    if (original instanceof Element && child instanceof Element) {
      maskElement(original, child, scope, options);
      return;
    }
    if (child.nodeType === Node.COMMENT_NODE) {
      copy.removeChild(child);
      return;
    }
    const text = child.textContent ?? '';
    if (text.trim().length === 0) return;
    child.textContent =
      !scope.sensitive && (scope.named || options.captureTextContent === true)
        ? maskTextForAgent(text)
        : WITHHELD_VALUE;
  });
}

function maskAttribute(
  source: Element,
  name: string,
  value: string,
  scope: Scope,
  options: SendContextMaskOptions,
): string {
  if (value === '') return value;
  const kept = (): string => maskTextForAgent(value);
  if (scope.sensitive)
    return LOCATING_ATTRIBUTES.has(name) ? kept() : WITHHELD_VALUE;
  if (name === 'style') return maskStyleUrls(value, options);
  if (URL_ATTRIBUTES.has(name)) return maskUrlForAi(value, options);
  if (name === 'srcset')
    return value
      .split(',')
      .map((candidate) => {
        const [url = '', ...descriptor] = candidate.trim().split(/\s+/);
        return [maskUrlForAi(url, options), ...descriptor].join(' ');
      })
      .join(', ');
  if (options.captureTextContent === true) return kept();
  if (STRUCTURAL_ATTRIBUTES.has(name) || ID_REFERENCES.has(name)) return kept();
  if (name === 'aria-label' || name === 'title' || name === 'alt')
    return scope.control || scope.named ? kept() : WITHHELD_VALUE;
  if (name === 'value')
    return source.matches(BUTTON_INPUT) ? kept() : WITHHELD_VALUE;
  if (name.startsWith('aria-') && !name.startsWith('aria-value'))
    return ARIA_STATE.test(value) ? value : WITHHELD_VALUE;
  return value === 'true' || value === 'false' ? value : WITHHELD_VALUE;
}

function maskStyleUrls(style: string, options: SendContextMaskOptions): string {
  return style.replace(
    /url\(\s*(["']?)(.*?)\1\s*\)/gi,
    (_match, quote: string, url: string) =>
      `url(${quote}${maskUrlForAi(url, options)}${quote})`,
  );
}

/** The path of a URL stays; its parameters and credentials do not. */
export function maskUrlForAi(
  url: string,
  options: SendContextMaskOptions = {},
): string {
  const scheme = /^\s*(data|mailto|tel|sms|javascript|blob):/i.exec(url)?.[1];
  if (scheme) return `${scheme}:${WITHHELD_VALUE}`;
  const bare = url.replace(/\/\/[^/?#\s]*@/, '//');
  if (options.captureTextContent === true)
    return maskTextForAgent(redactSensitiveQuery(bare));
  const start = bare.search(/[?#]/);
  const path = (start < 0 ? bare : bare.slice(0, start))
    // An email address written with `%40`.
    .replace(/[^/]*%40[^/]*/gi, WITHHELD_VALUE);
  const rest = start < 0 ? '' : bare.slice(start);
  return (
    maskTextForAgent(path) +
    rest.replace(
      /([?&#])([^?&#]*)/g,
      (_match, separator: string, part: string) => {
        const equals = part.indexOf('=');
        if (equals >= 0)
          return `${separator}${part.slice(0, equals)}=${WITHHELD_VALUE}`;
        // An anchor or a hash route is part of the structure.
        return separator === '#' && /^[\w/-]*$/.test(part)
          ? `${separator}${part}`
          : `${separator}${part && WITHHELD_VALUE}`;
      },
    )
  );
}

function withoutAiOverlay(element: Element): Element {
  for (const overlay of element.querySelectorAll(AI_OVERLAY)) overlay.remove();
  return element;
}

/** The masked HTML of an element, cut after masking. */
export function outerHtmlForAi(
  element: Element,
  options: SendContextMaskOptions = {},
): string {
  return withoutAiOverlay(maskElementForAi(element, options)).outerHTML.slice(
    0,
    HTML_LIMIT,
  );
}

/** What the person selected, as it is shown to them and sent. */
export function describeElementForAi(
  element: Element,
  options: SendContextMaskOptions = {},
): { tagName: string; textContent: string; outerHTML: string } {
  const copy = withoutAiOverlay(maskElementForAi(element, options));
  return {
    tagName: element.tagName.toLowerCase(),
    textContent: (copy.textContent ?? '').trim().slice(0, TEXT_LIMIT),
    outerHTML: copy.outerHTML.slice(0, HTML_LIMIT),
  };
}

/** Keys of recorded data whose value describes the app, not its user. */
const STRUCTURAL_KEYS = new Set([
  '_tag',
  'action',
  'address',
  'behavior',
  'componentPath',
  'eventName',
  'host',
  'hostTags',
  'interactionName',
  'kind',
  'method',
  'primitiveKind',
  'runtimeId',
  'selector',
  'source',
  'stability',
  'stage',
  'status',
  'tag',
  'tagName',
  'type',
]);
const URL_KEYS = new Set(['href', 'path', 'route', 'url']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Masks a recorded value: numbers and booleans stay, texts do not. */
function maskData(
  value: unknown,
  options: SendContextMaskOptions,
  key = '',
  ancestors = new WeakSet<object>(),
): unknown {
  if (typeof value === 'string') {
    if (value === '') return value;
    if (URL_KEYS.has(key)) return maskUrlForAi(value, options);
    return options.captureTextContent === true || STRUCTURAL_KEYS.has(key)
      ? maskTextForAgent(value)
      : WITHHELD_VALUE;
  }
  if (!isRecord(value) || value instanceof Date) return value;
  if (ancestors.has(value)) return '[Circular]';
  ancestors.add(value);
  try {
    if (value instanceof Error)
      return {
        name: value.name,
        message: maskData(value.message, options, 'message', ancestors),
      };
    if (Array.isArray(value))
      return value.map((entry) => maskData(entry, options, key, ancestors));
    return Object.fromEntries(
      Object.entries(value).map(([name, entry]) => [
        maskTextForAgent(name),
        // A typed character spells the value of the field it went to.
        options.captureTextContent !== true &&
        typeof entry === 'string' &&
        ((name === 'key' && entry.length === 1) ||
          (name === 'code' && /^(?:Key|Digit|Numpad)/.test(entry)))
          ? WITHHELD_VALUE
          : maskData(entry, options, name, ancestors),
      ]),
    );
  } finally {
    ancestors.delete(value);
  }
}

function maskTarget(
  target: SendContextTarget,
  options: SendContextMaskOptions,
): SendContextTarget {
  return {
    tagName: target.tagName,
    ...(target.selector === undefined
      ? {}
      : { selector: maskTextForAgent(target.selector) }),
    ...(target.textContent === undefined
      ? {}
      : {
          textContent: String(
            maskData(target.textContent, options, 'textContent'),
          ),
        }),
    ...(target.outerHTML === undefined
      ? {}
      : {
          outerHTML: String(maskData(target.outerHTML, options, 'outerHTML')),
        }),
  };
}

/** Recorded events as they may leave: the recording itself is not changed. */
export function maskEventsForAi(
  events: readonly SendContextEvent[],
  options: SendContextMaskOptions = {},
): SendContextEvent[] {
  return events.map((event) => ({
    ...event,
    ...(event.name === undefined ? {} : { name: maskTextForAgent(event.name) }),
    ...(event.payload === undefined
      ? {}
      : { payload: maskEventPayload(event, options) }),
    ...(event.response === undefined
      ? {}
      : { response: maskData(event.response, options) }),
    ...(event.state === undefined
      ? {}
      : { state: maskData(event.state, options) }),
    ...(event.targets === undefined
      ? {}
      : {
          targets: event.targets.map((target) => maskTarget(target, options)),
        }),
  }));
}

/** A DOM event names its target: kept when the element is one that names. */
function maskEventPayload(
  event: SendContextEvent,
  options: SendContextMaskOptions,
): unknown {
  const masked = maskData(event.payload, options);
  if (event.kind !== 'dom' || !isRecord(event.payload) || !isRecord(masked))
    return masked;
  const target = event.payload['target'];
  const maskedTarget = masked['target'];
  if (!isRecord(target) || !isRecord(maskedTarget)) return masked;
  const names = /^(?:button|h[1-6]|label|legend|summary)$/.test(
    event.targets?.[0]?.tagName ?? '',
  );
  const { name } = target;
  return {
    ...masked,
    target: {
      ...maskedTarget,
      ...(names && typeof name === 'string'
        ? { name: maskTextForAgent(name) }
        : {}),
    },
  };
}

/** App snapshot reports as they may leave. */
export function maskSnapshotForAi(
  reports: readonly SnapshotReport[],
  options: SendContextMaskOptions = {},
): SnapshotReport[] {
  return reports.map((report) => ({
    source: maskTextForAgent(report.source),
    from: report.from.map(maskTextForAgent),
    state: maskData(report.state, options),
  }));
}
