/**
 * What an element binds on its host node: event names, properties,
 * attributes, classes and styles (with their security checks), and the host
 * properties a component call forwards to its host element.
 */

import {
  trustedHtml,
  trustedScriptUrl,
  trustedUnsafeHtml,
} from '../trusted-types';
import {
  ɵrunCraftCleanups,
  ɵdestroyCraftOwner,
  ɵinjectCraftSecurityPolicy,
  ɵkeepTemplateFieldState,
} from '@craft-ts/core/internal';
import {
  isGenerator,
  type CraftDomEvent,
  type CraftDomEventHook,
  isCraftDevMode,
  runInCraftContext,
} from '@craft-ts/core';
import { ɵstyleValuesOfAttribute } from '@craft-ts/style';
import type { AsyncTiming } from '../../async-presence';
import { asyncPhaseBindings } from '../../async-phase';
import type { EffectRef } from '../../host-runtime';
import {
  isCraftMultiUrlAttribute,
  isCraftResourceUrlAttribute,
  isCraftSafeHtml,
  isCraftUnsafeHtml,
  isCraftBlockedAnimationTarget,
  isCraftUrlAttribute,
  safeUrl,
  safeUrlList,
  ɵsafeResourceUrlWithin,
  ɵisCraftLocalImageUrl,
  ɵsafeUrlListWithin,
  CraftDomSecurityError,
  ɵcheckEveryUrl,
  ɵisRefusedResourceOrigin,
} from '../../security';
import {
  ELEMENT_EVENT_NAMES,
  isComponentHostPropertyName,
} from '../host-properties';
import { domView, type NativeElement, type Renderer } from './host-nodes';
import type { RenderContext } from './render-context';
import { createRenderEffect, resolveTemplateValue } from './template-bindings';

const PROPERTY_NAMES = new Set([
  'checked',
  'disabled',
  'indeterminate',
  'multiple',
  'selected',
  'value',
  'innerHTML',
]);

export const NO_EVENT_NAMES: readonly string[] = [];

export function eventNameFor(key: string, value: unknown): string | undefined {
  if (typeof value !== 'function') {
    return undefined;
  }
  if (ELEMENT_EVENT_NAMES.has(key)) {
    return key;
  }
  if (/^on[A-Z]/.test(key)) {
    return `${key[2].toLowerCase()}${key.slice(3)}`;
  }
  return undefined;
}

export function interactionName(
  eventName: string,
  tag: string,
  localName: string | undefined,
  componentName: string | undefined,
): string {
  return [componentName, tag, localName, eventName]
    .filter((part): part is string => Boolean(part))
    .join(':');
}

export function executeDomEventHooks(
  hooks: readonly CraftDomEventHook[],
  interaction: CraftDomEvent,
  action: () => unknown,
): unknown {
  let current = action;
  for (let index = hooks.length - 1; index >= 0; index -= 1) {
    const hook = hooks[index];
    const next = current;
    current = () => hook(interaction, next);
  }
  return current();
}

// A prop name is one of a few literals written in templates: classified once.
const hostPropertyNames = new Map<string, boolean>();

function isHostProperty(key: string): boolean {
  const known = hostPropertyNames.get(key);
  if (known !== undefined) return known;
  const host = isComponentHostPropertyName(key);
  if (hostPropertyNames.size < 4096) hostPropertyNames.set(key, host);
  return host;
}

/** The properties of a component call that are its inputs, in order. */
export function inputKeys(props: object): string[] {
  const keys: string[] = [];
  for (const key in props) {
    if (
      Object.prototype.hasOwnProperty.call(props, key) &&
      !isHostProperty(key)
    ) {
      keys.push(key);
    }
  }
  return keys;
}

/** The inputs `props` gives a value to that the instance does not have. */
export function newInputKeys(
  props: Readonly<Record<string, unknown>>,
  mounted: readonly string[],
): readonly string[] | undefined {
  let added: string[] | undefined;
  for (const key in props) {
    if (
      props[key] !== undefined &&
      !mounted.includes(key) &&
      Object.prototype.hasOwnProperty.call(props, key) &&
      !isHostProperty(key)
    ) {
      (added ??= []).push(key);
    }
  }
  return added;
}

export function hostPropsFromComponentProps(
  props: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const host: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    if (isHostProperty(key)) host[key] = props[key];
  }
  return host;
}

/** The same host properties, each with the same value. */
export function sameHostProps(
  previous: Readonly<Record<string, unknown>>,
  next: Readonly<Record<string, unknown>>,
): boolean {
  let count = 0;
  for (const key in next) {
    if (!Object.prototype.hasOwnProperty.call(next, key)) continue;
    if (
      !Object.prototype.hasOwnProperty.call(previous, key) ||
      !Object.is(previous[key], next[key])
    ) {
      return false;
    }
    count += 1;
  }
  for (const key in previous) {
    if (Object.prototype.hasOwnProperty.call(previous, key)) count -= 1;
  }
  return count === 0;
}

/**
 * The policy of the node being written. A binding re-runs outside any injection
 * context (after a batched handler, for instance), where an ambient lookup would
 * answer with the closed default.
 */
function securityPolicyOf(context: RenderContext) {
  return runInCraftContext(context.injector, () =>
    ɵinjectCraftSecurityPolicy(),
  );
}

export function className(value: unknown, context: RenderContext): string {
  if (typeof value === 'function') {
    return className(resolveTemplateValue(value, context), context);
  }
  if (Array.isArray(value)) {
    return value
      .flatMap((item) => className(item, context))
      .filter(Boolean)
      .join(' ');
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value)
      .filter(([, enabled]) => enabled)
      .map(([name]) => name)
      .join(' ');
  }
  return value == null ? '' : String(value);
}

export function containsRenderBinding(
  value: unknown,
  seen?: Set<object>,
): boolean {
  if (typeof value === 'function') return true;
  if (typeof value !== 'object' || value === null) return false;
  if (isGenerator(value)) return true;
  if (seen?.has(value)) return false;
  // Only an object can hold a cycle: nothing to remember for the common
  // absent, string or function value.
  const visited = seen ?? new Set<object>();
  visited.add(value);
  return Object.values(value).some((child) =>
    containsRenderBinding(child, visited),
  );
}

export function resolveStyleBindingValue(
  value: unknown,
  context: RenderContext,
): unknown {
  const resolved = resolveTemplateValue(value, context);
  if (typeof resolved !== 'object' || resolved === null) return resolved;
  return Object.fromEntries(
    Object.entries(resolved).map(([key, child]) => [
      key,
      resolveTemplateValue(child, context),
    ]),
  );
}

export function sameStyleValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (
    typeof left !== 'object' ||
    left === null ||
    typeof right !== 'object' ||
    right === null
  ) {
    return false;
  }
  const leftEntries = Object.entries(left);
  const rightEntries = Object.entries(right);
  const rightRecord = right as Record<string, unknown>;
  return (
    leftEntries.length === rightEntries.length &&
    leftEntries.every(([key, value]) => Object.is(value, rightRecord[key]))
  );
}

/** Attributes that show or play a resource: nothing in them can run code. */
const PASSIVE_RESOURCES: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['img', new Set(['src', 'srcset'])],
  ['source', new Set(['src', 'srcset'])],
  ['video', new Set(['src', 'poster'])],
  ['audio', new Set(['src'])],
  ['track', new Set(['src'])],
  ['input', new Set(['src'])],
]);

function isPassiveResource(tag: string, attribute: string): boolean {
  return (
    attribute === 'background' ||
    PASSIVE_RESOURCES.get(tag)?.has(attribute) === true
  );
}

/** A server renders the same page per request: each refusal is printed once. */
const refusalsByPolicy = new WeakMap<object, Set<string>>();
const MAX_REFUSALS_PER_POLICY = 50;

function reportRefusedResource(
  context: RenderContext,
  tag: string,
  attribute: string,
  error: CraftDomSecurityError,
): void {
  const policy = securityPolicyOf(context);
  let reported = refusalsByPolicy.get(policy);
  if (!reported) refusalsByPolicy.set(policy, (reported = new Set()));
  // `error.message` cites the origin only: the full URL may carry a token.
  const message = `${error.message} "${attribute}" was removed from <${tag}> and nothing was loaded. To allow it, add the origin to provideCraftSecurityPolicy({ dom: { allowedResourceOrigins: [...] } }).`;
  if (reported.size >= MAX_REFUSALS_PER_POLICY || reported.has(message)) return;
  reported.add(message);
  console.warn(message);
}

const reportedBooleans = new Set<string>();

/**
 * A boolean writes `data-x=""` or removes the attribute, so it never matches an
 * axis that opens on `[data-x='true']` or `'false'`. The written value stays:
 * applications rely on it.
 */
function reportUnmatchedBoolean(attribute: string, value: boolean): void {
  if (!isCraftDevMode() || reportedBooleans.has(attribute)) return;
  if (!ɵstyleValuesOfAttribute(attribute)?.has(String(value))) return;
  reportedBooleans.add(attribute);
  const written = value ? `writes ${attribute}=""` : 'removes the attribute';
  console.warn(
    `[craft style] "${attribute}" is bound to ${value}, which ${written}. A style axis expects ${attribute}="${value}", so its rules never apply. Bind '${value}' or undefined instead.`,
  );
}

function setStyleValue(
  renderer: Renderer,
  element: NativeElement,
  key: string,
  value: unknown,
  context: RenderContext,
): void {
  value = resolveTemplateValue(value, context);
  try {
    ɵassertSafeStyleValue(
      value,
      securityPolicyOf(context).dom.allowedResourceOrigins,
    );
  } catch (error) {
    if (!ɵisRefusedResourceOrigin(error)) throw error;
    reportRefusedResource(context, renderer.tagOf(element), 'style', error);
    renderer.setStyle(element, key, null);
    return;
  }
  renderer.setStyle(
    element,
    key,
    value === null || value === undefined || value === false
      ? null
      : String(value),
  );
}

export function applyStyles(
  renderer: Renderer,
  element: NativeElement,
  previous: unknown,
  next: unknown,
  context: RenderContext,
): void {
  previous = resolveTemplateValue(previous, context);
  next = resolveTemplateValue(next, context);
  if (typeof previous === 'object' && previous !== null) {
    for (const key of Object.keys(previous)) {
      if (typeof next !== 'object' || next === null || !(key in next)) {
        setStyleValue(renderer, element, key, null, context);
      }
    }
  } else if (typeof previous === 'string' && previous !== next) {
    renderer.removeAttribute(element, 'style');
  }

  if (typeof next === 'string') {
    try {
      ɵassertSafeStyleValue(
        next,
        securityPolicyOf(context).dom.allowedResourceOrigins,
      );
    } catch (error) {
      if (!ɵisRefusedResourceOrigin(error)) throw error;
      reportRefusedResource(context, renderer.tagOf(element), 'style', error);
      renderer.removeAttribute(element, 'style');
      return;
    }
    renderer.setAttribute(element, 'style', next);
  } else if (typeof next === 'object' && next !== null) {
    for (const [key, value] of Object.entries(next)) {
      setStyleValue(renderer, element, key, value, context);
    }
  } else {
    renderer.removeAttribute(element, 'style');
  }
}

const NO_ATTRIBUTES: ReadonlyMap<string, unknown> = new Map();

export function flattenAttributes(
  props: Readonly<Record<string, unknown>>,
  context: RenderContext,
): ReadonlyMap<string, unknown> {
  let attributes: Map<string, unknown> | undefined;
  for (const key of Object.keys(props)) {
    const value = props[key];
    if (key === 'attrs' && typeof value === 'object' && value !== null) {
      const nested = value as Record<string, unknown>;
      for (const attribute of Object.keys(nested)) {
        (attributes ??= new Map()).set(attribute, nested[attribute]);
      }
    } else if (key === 'asyncPhase' || key === 'observePhase') {
      if (value !== undefined && value !== null) {
        const bound = asyncPhaseBindings(
          value,
          context,
          props['asyncTiming'] as AsyncTiming | undefined,
        );
        (attributes ??= new Map()).set('data-async-phase', bound.phase);
        (attributes ??= new Map()).set('data-async-slow', bound.slow);
      }
    } else if (
      key !== 'class' &&
      key !== 'style' &&
      key !== 'directives' &&
      key !== 'labelledBy' &&
      key !== 'asyncTiming' &&
      key !== 'onClose' &&
      !eventNameFor(key, value)
    ) {
      (attributes ??= new Map()).set(key, value);
    }
  }
  return attributes ?? NO_ATTRIBUTES;
}

/** `img[src]` only: every other target keeps the URL checks. */
function isAllowedLocalImage(
  renderer: Renderer,
  element: NativeElement,
  attribute: string,
  value: unknown,
  context: RenderContext,
): boolean {
  return (
    attribute === 'src' &&
    ɵisCraftLocalImageUrl(value) &&
    securityPolicyOf(context)?.dom.allowLocalImages === true &&
    renderer.tagOf(element) === 'img'
  );
}

export function applyAttribute(
  renderer: Renderer,
  element: NativeElement,
  key: string,
  value: unknown,
  context: RenderContext,
): void {
  value = resolveTemplateValue(value, context);
  const normalizedKey = key.toLowerCase();
  if (value === null || value === undefined) {
    if (normalizedKey === 'srcdoc' || normalizedKey.startsWith('on')) {
      renderer.removeAttribute(element, key);
      return;
    }
    if (key === 'innerHTML') {
      renderer.setProperty(element, key, trustedHtml(''));
      return;
    }
  }
  if (normalizedKey === 'srcdoc') {
    throw new CraftDomSecurityError(
      'CRAFT_DOM_SRCDOC_BLOCKED',
      'srcdoc is not supported by the secure renderer.',
    );
  }
  if (normalizedKey.startsWith('on')) {
    throw new CraftDomSecurityError(
      'CRAFT_DOM_EVENT_ATTRIBUTE_BLOCKED',
      `Inline event attribute "${key}" is not allowed.`,
    );
  }
  if (normalizedKey === 'http-equiv' && value !== null && value !== undefined) {
    throw new CraftDomSecurityError(
      'CRAFT_DOM_HTTP_EQUIV_BLOCKED',
      'http-equiv is not allowed in a template: it can navigate or change the policy of the page. Send an HTTP header instead.',
    );
  }
  if (
    normalizedKey === 'attributename' &&
    isCraftBlockedAnimationTarget(renderer.tagOf(element), value)
  ) {
    throw new CraftDomSecurityError(
      'CRAFT_DOM_ANIMATED_URL_BLOCKED',
      `An SVG animation cannot write "${String(value)}": the URL it sets would not be checked.`,
    );
  }
  if (
    isCraftUrlAttribute(normalizedKey) &&
    value !== null &&
    value !== undefined &&
    !isAllowedLocalImage(renderer, element, normalizedKey, value, context)
  ) {
    const policy = securityPolicyOf(context);
    const urlOptions = {
      allowedSchemes: policy?.dom.allowedUrlSchemes ?? undefined,
    };
    const resourceOrigins = policy?.dom.allowedResourceOrigins ?? [];
    const tag = renderer.tagOf(element);
    // An SVG script names its file with `href`: it loads code, not a page.
    const resource =
      isCraftResourceUrlAttribute(normalizedKey) || tag === 'script';
    const passive = resource && isPassiveResource(tag, normalizedKey);
    const resourceOptions = { ...urlOptions, originPatterns: passive };
    try {
      value = isCraftMultiUrlAttribute(normalizedKey)
        ? resource
          ? ɵsafeUrlListWithin(value, resourceOrigins, resourceOptions)
          : safeUrlList(value, false, urlOptions)
        : resource
          ? ɵsafeResourceUrlWithin(value, resourceOrigins, resourceOptions)
          : safeUrl(value, urlOptions);
    } catch (error) {
      if (!passive || !ɵisRefusedResourceOrigin(error)) throw error;
      reportRefusedResource(context, tag, normalizedKey, error);
      // Removed, not left as it was: an update must not keep the former one.
      renderer.removeAttribute(element, key);
      return;
    }
    if (tag === 'script' && value !== null) {
      renderer.setAttribute(element, key, trustedScriptUrl(String(value)));
      return;
    }
  }
  // The one reserved attribute the renderer writes through props: the box a
  // slot feedback lives in (`ASYNC_SLOT_ATTRIBUTE` of `@craft-ts/style`).
  if (key.startsWith('data-craft-') && key !== 'data-craft-async-slot') {
    if (isCraftDevMode()) {
      throw new Error(
        'data-craft-* attributes are reserved for the Craft renderer.',
      );
    }
  }
  // A bound field may be imposing its own on this attribute.
  if (ɵkeepTemplateFieldState(element, normalizedKey, value)) return;
  if (key === 'htmlFor') {
    renderer.setProperty(element, key, value ?? '');
    if (value === null || value === undefined || value === false) {
      renderer.removeAttribute(element, 'for');
    }
    return;
  }
  if (key === 'innerHTML') {
    const security = securityPolicyOf(context);
    if (isCraftSafeHtml(value)) {
      renderer.setProperty(element, key, trustedHtml(value.value));
    } else if (isCraftUnsafeHtml(value) && security?.dom.allowUnsafeHtml) {
      renderer.setProperty(element, key, trustedUnsafeHtml(value.value));
    } else {
      throw new CraftDomSecurityError(
        'CRAFT_DOM_RAW_HTML_BLOCKED',
        'Use sanitizedHtml(...) or an explicit, audited unsafeHtml(...) policy.',
      );
    }
    return;
  }
  if (PROPERTY_NAMES.has(key)) {
    renderer.setProperty(element, key, value ?? false);
    if (value === null || value === undefined || value === false) {
      renderer.removeAttribute(element, key);
    }
    return;
  }

  if (value === null || value === undefined) {
    renderer.removeAttribute(element, key);
  } else if (key.startsWith('aria-') && typeof value === 'boolean') {
    renderer.setAttribute(element, key, value ? 'true' : 'false');
  } else if (value === false) {
    reportUnmatchedBoolean(key, value);
    renderer.removeAttribute(element, key);
  } else {
    if (value === true) reportUnmatchedBoolean(key, value);
    renderer.setAttribute(element, key, value === true ? '' : String(value));
  }
}

/** Exporté pour la suite de non-régression sécurité. */
export function ɵassertSafeStyleValue(
  value: unknown,
  resourceOrigins: readonly string[] = [],
): void {
  if (value === null || value === undefined || value === false) return;
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new CraftDomSecurityError(
      'CRAFT_DOM_STYLE_INVALID',
      'Style values must be strings or numbers.',
    );
  }
  const text = String(value);
  if (
    /expression\s*\(|behaviou?r\s*:|-moz-binding|@import|<\s*\/style/i.test(
      text,
    )
  ) {
    throw new CraftDomSecurityError(
      'CRAFT_DOM_STYLE_BLOCKED',
      'Potentially executable CSS is not allowed.',
    );
  }
  // Chaque url() passe par le même garde-fou que les attributs d'URL, ce qui
  // écarte les schémas exécutables comme les chargements protocol-relative.
  ɵcheckEveryUrl(
    [...text.matchAll(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\)/gi)],
    (match) => {
      const url = (match[1] ?? match[2] ?? match[3] ?? '').trim();
      if (url === '') return;
      ɵsafeResourceUrlWithin(url, resourceOrigins, { originPatterns: true });
    },
  );
}

export const NO_PROPS: Readonly<Record<string, unknown>> = Object.freeze({});

// An attribute name is one of a few literals written in templates: the key
// of its binding and the name of its effect are built once.
const attributeNameCache = new Map<
  string,
  { readonly binding: string; readonly effect: string }
>();

export function attributeNames(key: string): {
  readonly binding: string;
  readonly effect: string;
} {
  let names = attributeNameCache.get(key);
  if (names === undefined) {
    names = {
      binding: `attribute:${key}`,
      effect: `element-attribute:${key}-binding`,
    };
    if (attributeNameCache.size < 4096) attributeNameCache.set(key, names);
  }
  return names;
}

/** Properties the user edits: the DOM changes them without the state knowing. */
const CONTROLLED_PROPERTIES: ReadonlySet<string> = new Set([
  'value',
  'checked',
  'indeterminate',
]);

/**
 * A number input can show more than its `value` says: for `1.` or `-` the
 * property reads '', and any write to it, even of the same text, erases what is
 * on screen. So it is left alone when it already holds the state, and while the
 * person is typing something that is not a number yet.
 */
function numberTextToKeep(element: Element, next: unknown): boolean {
  const field = element as Partial<HTMLInputElement>;
  if (field.type !== 'number') return false;
  const text =
    next === null || next === undefined || next === false ? '' : String(next);
  if (field.value === text) return true;
  // `1.0` or `1e3` on screen already say the number the state holds.
  if (
    typeof next === 'number' &&
    field.value !== '' &&
    Number(field.value) === next
  ) {
    return true;
  }
  return field.validity?.badInput === true && element.matches(':focus');
}

function textOf(event: Event): unknown {
  return (event.target as { readonly value?: unknown } | null)?.value;
}

// The HTML attributes some element has no property of the same name for, on
// that element or at all. Hyphenated ones are left out: a hyphen is enough.
const HTML_ATTRIBUTES = new Set(
  `abbr about accept accesskey action align allow allowfullscreen alpha alt archive
  as async autocapitalize autocomplete autocorrect autofocus autoplay axis bgcolor
  blocking border capture cellpadding cellspacing char charoff charset checked
  cite class classid closedby code codebase codetype color colorspace cols
  colspan command commandfor content contenteditable controls controlslist coords
  credentialless crossorigin csp data datatype datetime declare decoding default
  defer dir dirname disabled disablepictureinpicture disableremoteplayback
  download draggable elementtiming enctype enterkeyhint exportparts fetchpriority
  for form formaction formenctype formmethod formnovalidate formtarget frameborder
  headers height hidden high href hreflang id imagesizes imagesrcset incremental
  inert inlist inputmode integrity is ismap itemid itemprop itemref itemscope
  itemtype kind label lang language list loading loop low marginheight marginwidth
  max maxlength media method min minlength multiple muted name nomodule nonce
  novalidate nowrap open optimum part pattern ping placeholder playsinline popover
  popovertarget popovertargetaction poster prefix preload profile property
  readonly referrerpolicy rel required resource rev reversed role rows rowspan
  sandbox scheme scope scrolling selected shadowrootclonable
  shadowrootcustomelementregistry shadowrootdelegatesfocus shadowrootmode
  shadowrootreferencetarget shadowrootserializable shape size sizes slot span
  spellcheck src srcdoc srclang srcset standby start step style summary tabindex
  target title translate type typeof usemap valign value valuetype version vocab
  width wrap writingsuggestions xmlns`.split(/\s+/),
);

// One verdict per tag and key: a list asks the same question on every row.
const examinedCallbackKeys = new Set<string>();

/**
 * `div({ advance: () => … })` types, since any attribute name does: the function
 * is read as the attribute's value, so it runs while rendering. A key the element
 * has no property for, and a reader returning nothing, is a callback somebody
 * expected to be called later.
 */
function reportCallbackAsAttribute(element: NativeElement, key: string): void {
  // A hyphen or a colon is an attribute; a custom element or SVG has its own
  // names.
  if (key.includes('-') || key.includes(':')) return;
  if (typeof HTMLElement === 'undefined') return;
  if (!(element instanceof HTMLElement) || element.localName.includes('-')) {
    return;
  }
  const place = `"${key}" on <${element.localName}>`;
  if (examinedCallbackKeys.has(place)) return;
  examinedCallbackKeys.add(place);
  const lowerKey = key.toLowerCase();
  if (HTML_ATTRIBUTES.has(lowerKey) || key in element) return;
  for (const property in element) {
    if (property.toLowerCase() === lowerKey) return;
  }
  console.warn(
    `[craft render] ${place} is not an event or a property of this element, so its function ran while rendering, to give the value of an attribute, and returned nothing. Name an event (\`click\`, \`onClick\`) to run it later, or return null if it is an attribute to remove.`,
  );
}

/**
 * An attribute bound to a template value: its effect resolves the value and
 * writes the attribute when it changed.
 *
 * A bound `value` / `checked` / `indeterminate` is a *controlled* property: the state, not the
 * DOM, is the truth. {@link resync} puts it back after an event the state did
 * not follow (a refused keystroke, an unchecked box), and a text control keeps
 * the user's text untouched while an IME composition is under way.
 *
 * Browsers disagree on what ends a composition. Chromium and WebKit fire the
 * last `input` before `compositionend`; Firefox fires it after, so writing the
 * state on `compositionend` would erase the text that `input` is about to read.
 * When no `input` has seen the final text yet, the write waits for the
 * {@link resync} that follows that `input`, or for the next task.
 */
export class AttributeBinding {
  readonly source: unknown;
  readonly effectRef: EffectRef;
  private readonly element: NativeElement;
  private readonly key: string;
  private readonly context: RenderContext;
  private initialized = false;
  private previous: unknown = undefined;
  private composing = false;
  /** The text the latest `input` of the current composition could read. */
  private inputText: unknown = undefined;
  /** Set while a composition ended but its last `input` is still to come. */
  private release: ReturnType<typeof setTimeout> | undefined = undefined;

  constructor(
    element: NativeElement,
    key: string,
    source: unknown,
    context: RenderContext,
    effectName: string,
    textControl = false,
  ) {
    this.element = element;
    this.key = key;
    this.source = source;
    this.context = context;
    const effectRef = createRenderEffect(
      context,
      effectName,
      () => {
        const value = resolveTemplateValue(this.source, this.context);
        if (value === undefined && !this.initialized) {
          reportCallbackAsAttribute(this.element, this.key);
        }
        if (!this.initialized || !Object.is(this.previous, value)) {
          this.previous = value;
          this.initialized = true;
          if (!this.composing) this.apply();
        }
      },
      // A binding that suspends or short-circuits clears what it wrote, so
      // the DOM never keeps the value of an answer that no longer holds.
      () => {
        if (this.initialized)
          applyAttribute(
            this.context.renderer,
            this.element,
            this.key,
            undefined,
            this.context,
          );
        this.initialized = false;
      },
    );
    const renderer = context.renderer;
    const stops =
      textControl && key === 'value'
        ? [
            renderer.listen(element, 'compositionstart', () => {
              this.cancelRelease();
              this.composing = true;
              this.inputText = undefined;
            }),
            renderer.listen(element, 'input', (event: Event) => {
              if (this.composing) this.inputText = textOf(event);
            }),
            renderer.listen(element, 'compositionend', (event: Event) => {
              if (Object.is(this.inputText, textOf(event))) {
                this.endComposition();
                return;
              }
              // A task, not a microtask: microtasks run between the two events.
              // The host's own timer, which a replay's virtual clock ignores.
              this.release = setTimeout(() => this.endComposition(), 0);
            }),
          ]
        : [];
    this.effectRef = {
      destroy: () => {
        this.cancelRelease();
        stops.forEach((stop) => stop());
        effectRef.destroy();
      },
    };
  }

  /** Writes the state's current value to the DOM again, whatever the DOM holds. */
  resync(): void {
    // The handler of the `input` a composition was waiting for has just run.
    if (this.release !== undefined) {
      this.endComposition();
    } else if (!this.composing && CONTROLLED_PROPERTIES.has(this.key)) {
      if (this.initialized) this.apply();
    }
  }

  private endComposition(): void {
    this.cancelRelease();
    this.composing = false;
    if (this.initialized) this.apply();
  }

  private cancelRelease(): void {
    if (this.release === undefined) return;
    clearTimeout(this.release);
    this.release = undefined;
  }

  private apply(): void {
    if (
      this.key === 'value' &&
      numberTextToKeep(domView(this.element), this.previous)
    ) {
      return;
    }
    applyAttribute(
      this.context.renderer,
      this.element,
      this.key,
      this.previous,
      this.context,
    );
  }
}

export class HostPropertyBindings {
  private props: Readonly<Record<string, unknown>> = {};
  private readonly bindings = new Map<
    string,
    { readonly source: unknown; readonly effectRef: EffectRef }
  >();

  private readonly host: NativeElement;
  private readonly context: RenderContext;

  constructor(host: NativeElement, context: RenderContext) {
    this.host = host;
    this.context = context;
  }

  patch(next: Readonly<Record<string, unknown>>): void {
    const renderer = this.context.renderer;
    const previousAttributes = flattenAttributes(this.props, this.context);
    const nextAttributes = flattenAttributes(next, this.context);

    for (const key of previousAttributes.keys()) {
      if (!nextAttributes.has(key)) {
        this.destroyBinding(`attribute:${key}`);
        applyAttribute(renderer, this.host, key, null, this.context);
      }
    }
    for (const [key, value] of nextAttributes) {
      if (typeof value === 'function' || isGenerator(value)) {
        this.updateBinding(
          `attribute:${key}`,
          value,
          () => resolveTemplateValue(value, this.context),
          (resolved) =>
            applyAttribute(renderer, this.host, key, resolved, this.context),
        );
      } else {
        this.destroyBinding(`attribute:${key}`);
        if (
          !Object.is(previousAttributes.get(key), value) ||
          typeof previousAttributes.get(key) === 'function' ||
          isGenerator(previousAttributes.get(key))
        ) {
          applyAttribute(renderer, this.host, key, value, this.context);
        }
      }
    }

    if (containsRenderBinding(next['class'])) {
      this.updateBinding(
        'class',
        next['class'],
        () => className(next['class'], this.context),
        (value) => {
          if (value) {
            renderer.setAttribute(this.host, 'class', String(value));
          } else {
            renderer.removeAttribute(this.host, 'class');
          }
        },
      );
    } else {
      this.destroyBinding('class');
      if (
        !Object.is(this.props['class'], next['class']) ||
        containsRenderBinding(this.props['class'])
      ) {
        const value = className(next['class'], this.context);
        if (value) {
          renderer.setAttribute(this.host, 'class', value);
        } else {
          renderer.removeAttribute(this.host, 'class');
        }
      }
    }

    if (containsRenderBinding(next['style'])) {
      this.updateBinding(
        'style',
        next['style'],
        () => resolveStyleBindingValue(next['style'], this.context),
        (value) => {
          renderer.removeAttribute(this.host, 'style');
          applyStyles(renderer, this.host, undefined, value, this.context);
        },
        sameStyleValue,
      );
    } else {
      this.destroyBinding('style');
      if (
        !Object.is(this.props['style'], next['style']) ||
        containsRenderBinding(this.props['style'])
      ) {
        if (containsRenderBinding(this.props['style'])) {
          renderer.removeAttribute(this.host, 'style');
        }
        applyStyles(
          renderer,
          this.host,
          containsRenderBinding(this.props['style'])
            ? undefined
            : this.props['style'],
          next['style'],
          this.context,
        );
      }
    }

    this.props = next;
  }

  destroy(): void {
    ɵdestroyCraftOwner(this, [
      () => {
        ɵrunCraftCleanups(
          Array.from(
            this.bindings.values(),
            ({ effectRef }) =>
              () =>
                effectRef.destroy(),
          ),
        );
      },
      () => {
        this.bindings.clear();
      },
    ]);
  }

  private updateBinding(
    key: string,
    source: unknown,
    evaluate: () => unknown,
    apply: (value: unknown) => void,
    equals: (left: unknown, right: unknown) => boolean = Object.is,
  ): void {
    const current = this.bindings.get(key);
    if (current?.source === source) return;
    current?.effectRef.destroy();

    let initialized = false;
    let previous: unknown;
    const effectRef = createRenderEffect(
      this.context,
      `host-${key}-binding`,
      () => {
        const value = evaluate();
        if (!initialized || !equals(previous, value)) {
          apply(value);
          previous = value;
          initialized = true;
        }
      },
      () => {
        if (initialized) apply(undefined);
        initialized = false;
      },
    );
    this.bindings.set(key, { source, effectRef });
  }

  private destroyBinding(key: string): void {
    this.bindings.get(key)?.effectRef.destroy();
    this.bindings.delete(key);
  }
}
