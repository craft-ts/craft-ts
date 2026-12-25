import { ɵcraftAppState } from './host/craft-app-state';
import {
  CraftInjector,
  CraftToken,
  inject,
  isCraftDevMode,
  runInCraftContext,
} from './host/craft-compat';
import { craftWatch, untracked } from './host/craft-signal';
import { isCraftException } from './craft-exception';
import { CraftNotSettled } from './craft-settled';
import { pumpCraftProgramSync } from './craft-program-runtime';
import { type CraftServiceProvider } from './craft-service';

export type CraftJsonValue =
  | string
  | number
  | boolean
  | null
  | readonly CraftJsonValue[]
  | CraftJsonObject;

export type CraftJsonObject = {
  readonly [key: string]: CraftJsonValue | undefined;
};

/** What a route says about its document. Every field is optional. */
export type CraftRouteHead = {
  readonly title?: string;
  readonly description?: string;
  /** A path (`/animals/42`), completed with the public origin, or an absolute `http(s)` URL. */
  readonly canonical?: string;
  /** Language → path or absolute `http(s)` URL, one `<link rel="alternate">` each. */
  readonly alternates?: Readonly<Record<string, string>>;
  readonly jsonLd?: CraftJsonObject | readonly CraftJsonObject[];
  /**
   * The `og:*` tags, written only when a route of the page declares this field.
   * `title`, `description` and `url` default to the merged `title`,
   * `description` and `canonical`.
   */
  readonly openGraph?: {
    readonly type?: string;
    readonly title?: string;
    readonly description?: string;
    /** Like `canonical`: a path or an absolute `http(s)` URL. */
    readonly url?: string;
    /** A path or an absolute `http(s)` URL. */
    readonly image?: string;
    /** Written only with an `image`. */
    readonly imageAlt?: string;
    readonly siteName?: string;
  };
};

type OpenGraph = NonNullable<CraftRouteHead['openGraph']>;

/** The `head` of a route: a generator without parameter, like a `craftComputed`. */
export type CraftRouteHeadFactory = () => Generator<
  unknown,
  CraftRouteHead,
  unknown
>;

export type CraftRouteTitleFactory = () => string | Promise<string>;

/** One route of the page on screen, from the root to the leaf. */
export interface CraftHeadContribution {
  readonly path: string;
  readonly injector: CraftInjector;
  readonly title?: string | CraftRouteTitleFactory;
  readonly head?: CraftRouteHeadFactory;
}

/** Where the head goes: no `document` on the server, which renders it as a string. */
export interface CraftHeadEnvironment {
  readonly document: Document | null;
  readonly origin: string | null;
  readonly nonce: string | null;
}

type CraftHeadAttribute = readonly [name: string, value: string];

export interface CraftHeadTag {
  readonly tag: 'title' | 'meta' | 'link' | 'script';
  /** The first one is `data-craft-head`: what names the tag among those Craft manages. */
  readonly attributes: readonly [
    marker: CraftHeadAttribute,
    ...others: CraftHeadAttribute[],
  ];
  readonly text?: string;
}

const MARKER = 'data-craft-head';

// --- public origin ----------------------------------------------------------

const CRAFT_PUBLIC_ORIGIN = new CraftToken<string>('ɵCraftPublicOrigin');

/**
 * The origin the application is published at (`https://example.com`). A
 * `canonical` or an alternate written as a path is completed with it — never
 * with the `Host` header of the request, which the caller of the server chooses.
 */
export function provideCraftPublicOrigin(origin: string): CraftServiceProvider {
  const url = new URL(origin);
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      `provideCraftPublicOrigin expects an http(s) origin such as "https://example.com", received "${origin}".`,
    );
  }
  return { provide: CRAFT_PUBLIC_ORIGIN, useValue: url.origin };
}

export const ɵinjectCraftPublicOrigin = (): string | null =>
  inject(CRAFT_PUBLIC_ORIGIN, { optional: true }) ?? null;

// --- evaluation -------------------------------------------------------------

const warned = new WeakMap<object, Set<string>>();

/** Once per route and reason: `head` is reactive and may fail again at each change. */
function warnOnce(owner: object, message: string, detail?: unknown): void {
  if (!isCraftDevMode()) return;
  const messages = warned.get(owner) ?? new Set<string>();
  warned.set(owner, messages);
  if (messages.has(message)) return;
  messages.add(message);
  console.warn(`[craft head] ${message}`, ...(detail ? [detail] : []));
}

interface HeadValue {
  readonly head: CraftRouteHead | null;
  /** The result of a function `title`. */
  readonly title?: string;
  /** Something it reads is not there yet. */
  readonly pending: boolean;
  /** A function `title` still resolving. */
  readonly resolving?: Promise<void>;
}

const NOTHING: HeadValue = { head: null, pending: false };

function evaluateHead(contribution: CraftHeadContribution): HeadValue {
  const { head, injector, path } = contribution;
  if (!head) return NOTHING;
  const skipped = (reason: string, detail?: unknown) =>
    warnOnce(
      head,
      `The head of the route "${path}" is not published: ${reason}. The head of the route above applies.`,
      detail,
    );
  const notReady = () => {
    skipped(
      'a value it reads is not ready (hold the page for its query with `holdUntil`)',
    );
    return { head: null, pending: true };
  };
  try {
    const step = runInCraftContext(injector, () =>
      pumpCraftProgramSync(head(), injector, {
        invalidYieldErrorMessage: 'A route head received an invalid yield.',
      }),
    );
    if (step.kind === 'await') return notReady();
    if (step.kind === 'shortCircuit') {
      skipped('it ended on an exception', step.exception);
      return NOTHING;
    }
    const value: unknown = step.value;
    if (isCraftException(value)) {
      skipped('it ended on an exception', value);
      return NOTHING;
    }
    return { head: (value ?? null) as CraftRouteHead | null, pending: false };
  } catch (error) {
    if (error instanceof CraftNotSettled) return notReady();
    skipped('it failed', error);
    return NOTHING;
  }
}

function evaluate(contribution: CraftHeadContribution): HeadValue {
  const value = evaluateHead(contribution);
  const { title, injector, path } = contribution;
  if (typeof title !== 'function') return value;
  const failed = (error: unknown) =>
    warnOnce(title, `The title of the route "${path}" failed.`, error);
  try {
    const result = runInCraftContext(injector, () => title());
    if (typeof result === 'string') return { ...value, title: result };
    const state: { title?: string } = {};
    const resolving = Promise.resolve(result).then((resolved) => {
      state.title = resolved;
    }, failed);
    return {
      head: value.head,
      pending: true,
      resolving,
      get title() {
        return state.title;
      },
    };
  } catch (error) {
    failed(error);
    return value;
  }
}

// --- merge ------------------------------------------------------------------

interface MergedHead {
  title?: string;
  description?: string;
  canonical?: string;
  alternates?: Readonly<Record<string, string>>;
  openGraph?: OpenGraph;
  /** Accumulated from the parent to the child. */
  readonly jsonLd: CraftJsonObject[];
}

/** The deepest route wins field by field; `jsonLd` accumulates. */
function merge(
  contributions: readonly {
    readonly contribution: CraftHeadContribution;
    readonly value: HeadValue;
  }[],
): MergedHead {
  const merged: MergedHead = { jsonLd: [] };
  for (const { contribution, value } of contributions) {
    const { head } = value;
    const title =
      head?.title ??
      value.title ??
      (typeof contribution.title === 'string' ? contribution.title : undefined);
    if (title !== undefined) merged.title = title;
    if (head?.description !== undefined) merged.description = head.description;
    if (head?.canonical !== undefined) merged.canonical = head.canonical;
    if (head?.alternates !== undefined) merged.alternates = head.alternates;
    if (head?.openGraph !== undefined) {
      merged.openGraph = {
        ...merged.openGraph,
        ...Object.fromEntries(
          Object.entries(head.openGraph).filter(
            ([, value]) => value !== undefined,
          ),
        ),
      };
    }
    if (head?.jsonLd !== undefined) {
      merged.jsonLd.push(...([head.jsonLd].flat() as CraftJsonObject[]));
    }
  }
  return merged;
}

/**
 * The URL a `<link>` may carry: an absolute `http(s)` URL, or a path completed
 * with the public origin. Anything else (`javascript:`, `//other.host`, a
 * relative path) is refused.
 */
function headUrl(value: string, origin: string | null): string | null {
  const refuse = (reason: string) => {
    warnOnce(refusedUrls, `The URL "${value}" is not published: ${reason}.`);
    return null;
  };
  try {
    if (value.startsWith('/')) {
      if (!origin) {
        return refuse(
          'a path needs `provideCraftPublicOrigin("https://…")` in the application providers',
        );
      }
      const url = new URL(value, origin);
      return url.origin === origin
        ? url.href
        : refuse('it leaves the public origin');
    }
    if (!/^https?:\/\//i.test(value)) {
      return refuse('only a path or an http(s) URL is accepted');
    }
    return new URL(value).href;
  } catch {
    return refuse('it is not a valid URL');
  }
}

const refusedUrls = {};

const JSON_LD_ESCAPES: Readonly<Record<string, string>> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/** JSON that cannot close the `<script>` it is written in. */
function jsonLdText(value: CraftJsonObject): string | null {
  try {
    return JSON.stringify(value).replace(
      /[<>&\u2028\u2029]/g,
      (character) => JSON_LD_ESCAPES[character] ?? character,
    );
  } catch (error) {
    warnOnce(refusedUrls, 'A jsonLd value cannot be serialized.', error);
    return null;
  }
}

function toTags(
  head: MergedHead,
  { origin, nonce }: CraftHeadEnvironment,
): CraftHeadTag[] {
  const tags: CraftHeadTag[] = [];
  if (head.title !== undefined) {
    tags.push({
      tag: 'title',
      attributes: [[MARKER, 'title']],
      text: head.title,
    });
  }
  if (head.description !== undefined) {
    tags.push({
      tag: 'meta',
      attributes: [
        [MARKER, 'description'],
        ['name', 'description'],
        ['content', head.description],
      ],
    });
  }
  const canonical =
    head.canonical === undefined ? null : headUrl(head.canonical, origin);
  if (canonical) {
    tags.push({
      tag: 'link',
      attributes: [
        [MARKER, 'canonical'],
        ['rel', 'canonical'],
        ['href', canonical],
      ],
    });
  }
  for (const [language, value] of Object.entries(head.alternates ?? {})) {
    const href = headUrl(value, origin);
    if (!href) continue;
    tags.push({
      tag: 'link',
      attributes: [
        [MARKER, `alternate:${language}`],
        ['rel', 'alternate'],
        ['hreflang', language],
        ['href', href],
      ],
    });
  }
  if (head.openGraph) tags.push(...openGraphTags(head, head.openGraph, origin));
  head.jsonLd.forEach((value, index) => {
    const text = jsonLdText(value);
    if (text === null) return;
    tags.push({
      tag: 'script',
      attributes: [
        [MARKER, `jsonld:${index}`],
        ['type', 'application/ld+json'],
        ...(nonce ? ([['nonce', nonce]] as const) : []),
      ],
      text,
    });
  });
  return tags;
}

function openGraphTags(
  head: MergedHead,
  openGraph: OpenGraph,
  origin: string | null,
): CraftHeadTag[] {
  const url = openGraph.url ?? head.canonical;
  const image =
    openGraph.image === undefined ? null : headUrl(openGraph.image, origin);
  const properties: readonly (readonly [string, string | null | undefined])[] =
    [
      ['og:type', openGraph.type],
      ['og:title', openGraph.title ?? head.title],
      ['og:description', openGraph.description ?? head.description],
      ['og:url', url === undefined ? null : headUrl(url, origin)],
      ['og:image', image],
      ['og:image:alt', image ? openGraph.imageAlt : null],
      ['og:site_name', openGraph.siteName],
    ];
  return properties.flatMap(([property, content]) =>
    content === undefined || content === null
      ? []
      : [
          {
            tag: 'meta' as const,
            attributes: [
              [MARKER, property],
              ['property', property],
              ['content', content],
            ] as const,
          },
        ],
  );
}

/** Writes the tags into `<head>`, reusing those already there. Untagged ones are never touched. */
function reconcile(document: Document, tags: readonly CraftHeadTag[]): void {
  const existing = new Map<string, Element>();
  for (const element of document.head.querySelectorAll(`[${MARKER}]`)) {
    const key = element.getAttribute(MARKER) ?? '';
    // The title is written through `document.title`: its element is not ours to move.
    if (key === 'title') continue;
    if (existing.has(key)) element.remove();
    else existing.set(key, element);
  }
  for (const { tag, attributes, text } of tags) {
    if (tag === 'title') continue;
    const key = attributes[0][1];
    let element = existing.get(key);
    existing.delete(key);
    if (element && element.localName !== tag) {
      element.remove();
      element = undefined;
    }
    const created = !element;
    element ??= document.createElement(tag);
    for (const [name, value] of attributes) {
      // A browser hides the nonce of a parsed element: nothing to update.
      if (name === 'nonce' && !created) continue;
      if (element.getAttribute(name) !== value) {
        element.setAttribute(name, value);
      }
    }
    if (text !== undefined && element.textContent !== text) {
      element.textContent = text;
    }
    if (created) document.head.appendChild(element);
  }
  for (const element of existing.values()) element.remove();
}

// --- store ------------------------------------------------------------------

interface HeadEntry {
  /** The child match of the route this outlet sits in, `null` at the top. */
  readonly within: object | null;
  /** Whether an outlet given this child match sits inside this one. */
  readonly holds: (childMatch: object) => boolean;
  contributions: readonly CraftHeadContribution[];
  values: HeadValue[];
  watches: { destroy(): void }[];
}

/**
 * The head of one application: what each outlet shows, merged from the outer
 * outlet to the inner one (the order they registered in).
 */
export class ɵCraftHeadStore {
  private readonly entries = new Map<object, HeadEntry>();
  private environment: CraftHeadEnvironment | null = null;
  /** Whether what is in the document was written here and has to be kept up to date. */
  private managing = false;
  private scheduled = false;
  /** The document holds a head rendered by the server, not taken over yet. */
  private adopting: boolean | undefined;
  private originalTitle: string | undefined;
  /** The page is still claiming the server HTML: not all of it has published. */
  private hydrating = false;

  beginHydration(): void {
    this.hydrating = true;
  }

  endHydration(): void {
    this.hydrating = false;
    this.schedule();
  }

  register(
    key: object,
    within: HeadEntry['within'],
    holds: HeadEntry['holds'],
  ): void {
    this.entries.set(key, {
      within,
      holds,
      contributions: [],
      values: [],
      watches: [],
    });
  }

  unregister(key: object): void {
    this.remove(key);
    this.entries.delete(key);
  }

  /** The page of an outlet appeared: these routes are what it shows. */
  publish(
    key: object,
    contributions: readonly CraftHeadContribution[],
    environment: CraftHeadEnvironment,
  ): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.freeze(key);
    this.environment = environment;
    entry.contributions = contributions;
    entry.values = contributions.map(() => NOTHING);
    // Without a document nothing follows the values: `render` reads them once,
    // when the data of the request is there.
    if (!environment.document) return;
    contributions.forEach((contribution, index) => {
      if (!isDynamic(contribution)) return;
      entry.watches.push(
        craftWatch(() => {
          const value = evaluate(contribution);
          untracked(() => {
            if (entry.contributions !== contributions) return;
            entry.values[index] = value;
            this.schedule();
            void value.resolving?.then(() => {
              if (entry.values[index] !== value) return;
              entry.values[index] = { ...value, pending: false };
              this.schedule();
            });
          });
        }),
      );
    });
    this.schedule();
  }

  /** Stops following the values, which are kept: their routes are being released. */
  freeze(key: object): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    const watches = entry.watches;
    entry.watches = [];
    for (const watch of watches) watch.destroy();
  }

  /**
   * An outlet left its page: what it shows, and what the outlets inside it show,
   * no longer follows the address until the next page appears. An outlet beside
   * it may keep its page: it goes on following.
   */
  freezeWithin(key: object): void {
    const outer = this.entries.get(key);
    if (!outer) return;
    this.freeze(key);
    for (const [inner, { within }] of this.entries) {
      if (within && outer.holds(within)) this.freezeWithin(inner);
    }
  }

  remove(key: object): void {
    const entry = this.entries.get(key);
    if (!entry || entry.contributions.length === 0) return;
    this.freeze(key);
    entry.contributions = [];
    entry.values = [];
    this.schedule();
  }

  /**
   * Whether the title of a navigation to these routes is written once the page
   * is shown, instead of as soon as the address changes.
   */
  ownsTitle(
    routes: readonly { readonly head?: unknown; readonly title?: unknown }[],
  ): boolean {
    return (
      this.managing ||
      this.hasDynamicEntry() ||
      routes.some(({ head, title }) => !!head || typeof title === 'function')
    );
  }

  /** Called before anything writes a title: what a route without one goes back to. */
  rememberTitle(title: string | undefined): void {
    this.originalTitle ??= title;
  }

  /** The head of the pages on screen, evaluated now: for the server render. */
  async render(
    environment: CraftHeadEnvironment,
  ): Promise<readonly CraftHeadTag[]> {
    const contributions = [...this.entries.values()].flatMap(
      (entry) => entry.contributions,
    );
    const evaluated = contributions.map((contribution) => ({
      contribution,
      value: untracked(() => evaluate(contribution)),
    }));
    await Promise.all(evaluated.map(({ value }) => value.resolving));
    return toTags(merge(evaluated), environment);
  }

  private hasDynamicEntry(): boolean {
    for (const { contributions } of this.entries.values()) {
      if (contributions.some(isDynamic)) return true;
    }
    return false;
  }

  /** In a microtask: a page and the outlets inside it change in one go. */
  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.write();
    });
  }

  private write(): void {
    const environment = this.environment;
    const document = environment?.document;
    if (!environment || !document) return;
    const dynamic = this.hasDynamicEntry();
    // No head anywhere: titles stay with the router, the document is untouched.
    if (!dynamic && !this.managing) return;
    const shown = [...this.entries.values()].flatMap((entry) =>
      entry.contributions.map((contribution, index) => ({
        contribution,
        value: entry.values[index] ?? NOTHING,
      })),
    );
    // Nothing on screen yet (or between two pages): what is there stays.
    if (shown.length === 0) return;
    this.adopting ??= !!document.head.querySelector(`[${MARKER}]`);
    // What the server rendered stays until the browser knows as much: an outer
    // page publishes before a lazy page inside it has arrived.
    if (
      this.adopting &&
      (this.hydrating || shown.some(({ value }) => value.pending))
    ) {
      return;
    }
    const adopted = this.adopting;
    this.adopting = false;

    const tags = toTags(merge(shown), environment);
    // The title of a server rendered document is not the one to go back to.
    if (!adopted) this.rememberTitle(document.title);
    const title =
      tags.find(({ tag }) => tag === 'title')?.text ?? this.originalTitle;
    if (title !== undefined && document.title !== title) {
      document.title = title;
    }
    reconcile(document, tags);
    this.managing = dynamic;
  }
}

function isDynamic({ head, title }: CraftHeadContribution): boolean {
  return !!head || typeof title === 'function';
}

export const ɵCRAFT_HEAD_STORE = ɵcraftAppState(
  'CraftHeadStore',
  () => new ɵCraftHeadStore(),
);
