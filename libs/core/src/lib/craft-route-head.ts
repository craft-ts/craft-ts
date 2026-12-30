import { craftWatch, untracked } from './host/craft-signal';
import {
  CraftToken,
  inject,
  isCraftDevMode,
  runInCraftContext,
} from './host/craft-compat';
import { type CraftServiceProvider } from './craft-service';
import { getCraftRouteMeta } from './craft-route-meta';
import { sliceCraftMatchForOutlet } from './host/craft-router-runtime';
import { ɵinjectCraftCspNonce } from './craft-security';
import { isCraftException } from './craft-exception';
import { trustedJsonLd } from './trusted-json-ld';
import { CraftNotSettled } from './craft-settled';
import { pumpCraftProgramSync } from './craft-program-runtime';
import {
  type CraftHeadContribution,
  type CraftHeadEntry,
  type CraftHeadEnvironment,
  type CraftHeadPage,
  type CraftHeadRender,
  type CraftHeadTag,
  type CraftJsonObject,
  type CraftRouteHead,
  type CraftRouteHeadDefinition,
  type ɵCraftHeadEngine,
  type ɵCraftHeadStore,
} from './craft-route-head-host';

type OpenGraph = NonNullable<CraftRouteHead['openGraph']>;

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

// --- contributions ----------------------------------------------------------

/**
 * The routes of an outlet, from the root to the leaf. A `refused` route and
 * those below say nothing, but for the static `title` of the one that refused.
 */
function contributionsOf({
  match,
  levels,
  refused,
  injector: outlet,
}: CraftHeadPage): CraftHeadContribution[] {
  const { activated, child } = sliceCraftMatchForOutlet(match);
  const last = child
    ? match.routes.indexOf(activated.route)
    : match.routes.length - 1;
  let injector = outlet;
  const contributions: CraftHeadContribution[] = [];
  for (const route of match.routes.slice(0, last + 1)) {
    injector =
      levels.find((level) => level.route === route)?.injector ?? injector;
    const { path, title } = route;
    const head =
      route === refused ? undefined : getCraftRouteMeta(route.data)?.head;
    contributions.push({
      path,
      injector,
      ...(title === undefined ? {} : { title }),
      ...(head ? { head } : {}),
    });
    if (route === refused) break;
  }
  return contributions;
}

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

/** What the engine last read of one route. */
interface CraftHeadValue {
  readonly head: CraftRouteHead | null;
  /** Something it reads is not there yet. */
  readonly pending: boolean;
}

/** What is followed of the page of one outlet. */
interface FollowedEntry {
  readonly page: CraftHeadPage;
  readonly contributions: readonly CraftHeadContribution[];
  readonly values: CraftHeadValue[];
  watches: { destroy(): void }[];
}

const NOTHING: CraftHeadValue = { head: null, pending: false };

function evaluate(contribution: CraftHeadContribution): CraftHeadValue {
  const { injector, path } = contribution;
  const head = contribution.head?.factory;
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

// --- merge ------------------------------------------------------------------

interface MergedHead {
  title?: string;
  lang?: string;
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
    readonly value: CraftHeadValue;
  }[],
): MergedHead {
  const merged: MergedHead = { jsonLd: [] };
  for (const { contribution, value } of contributions) {
    const { head } = value;
    const title = head?.title ?? contribution.title;
    if (title !== undefined) merged.title = title;
    if (head?.lang) merged.lang = head.lang;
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

/** `null`: the document had no `lang` attribute. */
function writeLang(element: Element, lang: string | null): void {
  if (element.getAttribute('lang') === lang) return;
  if (lang === null) element.removeAttribute('lang');
  else element.setAttribute('lang', lang);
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
      // Only the JSON-LD has a text: the title is written above.
      element.textContent = trustedJsonLd(text);
    }
    if (created) document.head.appendChild(element);
  }
  for (const element of existing.values()) element.remove();
}

// --- engine -----------------------------------------------------------------

class HeadEngine implements ɵCraftHeadEngine {
  /** What is in the document was written here and has to be kept up to date. */
  private managing = false;
  private readonly followed = new WeakMap<CraftHeadEntry, FollowedEntry>();
  private environment: CraftHeadEnvironment | null = null;
  private scheduled = false;
  /** What `<html lang>` held before a route gave one: set while it does. */
  private originalLang: string | null | undefined;
  /** The document holds a head rendered by the server, not taken over yet. */
  private adopting: boolean | undefined;

  private readonly store: ɵCraftHeadStore;

  constructor(store: ɵCraftHeadStore) {
    this.store = store;
  }

  ownsTitle(): boolean {
    return (
      this.managing ||
      [...this.store.entries.values()].some((entry) =>
        this.contributions(entry).some(({ head }) => head),
      )
    );
  }

  /** Read once per page: an outlet may have published before the engine came. */
  private contributions(
    entry: CraftHeadEntry,
  ): readonly CraftHeadContribution[] {
    const { page } = entry;
    if (!page) return [];
    const followed = this.followed.get(entry);
    return followed?.page === page
      ? followed.contributions
      : contributionsOf(page);
  }

  freeze(entry: CraftHeadEntry | undefined): void {
    if (!entry) return;
    const followed = this.followed.get(entry);
    if (!followed) return;
    const { watches } = followed;
    followed.watches = [];
    for (const watch of watches) watch.destroy();
  }

  freezeWithin(outer: CraftHeadEntry | undefined): void {
    if (!outer) return;
    this.freeze(outer);
    for (const inner of this.store.entries.values()) {
      if (inner.within && outer.holds(inner.within)) this.freezeWithin(inner);
    }
  }

  publish(entry: CraftHeadEntry, document: Document | null): void {
    this.freeze(entry);
    const { page } = entry;
    if (!page) return;
    const followed: FollowedEntry = {
      page,
      contributions: contributionsOf(page),
      values: [],
      watches: [],
    };
    this.followed.set(entry, followed);
    // Without a document nothing follows the values: `render` reads them once,
    // when the data of the request is there.
    if (!document) return;
    this.environment = runInCraftContext(page.injector, () => ({
      document,
      origin: ɵinjectCraftPublicOrigin(),
      nonce: ɵinjectCraftCspNonce(),
    }));
    followed.contributions.forEach((contribution, index) => {
      if (!contribution.head) return;
      followed.watches.push(
        craftWatch(() => {
          const value = evaluate(contribution);
          untracked(() => {
            if (this.followed.get(entry) !== followed) return;
            followed.values[index] = value;
            this.schedule();
          });
        }),
      );
    });
    this.schedule();
  }

  /** In a microtask: a page and the outlets inside it change in one go. */
  schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.write();
    });
  }

  render(environment: CraftHeadEnvironment): CraftHeadRender {
    const contributions = [...this.store.entries.values()].flatMap((entry) =>
      this.contributions(entry),
    );
    if (!contributions.some(({ head }) => head)) {
      return { tags: [], lang: undefined };
    }
    const merged = merge(
      contributions.map((contribution) => ({
        contribution,
        value: untracked(() => evaluate(contribution)),
      })),
    );
    return { tags: toTags(merged, environment), lang: merged.lang };
  }

  private write(): void {
    const environment = this.environment;
    const document = environment?.document;
    if (!environment || !document) return;
    const shown = [...this.store.entries.values()].flatMap((entry) =>
      this.contributions(entry).map((contribution, index) => ({
        contribution,
        value: this.followed.get(entry)?.values[index] ?? NOTHING,
      })),
    );
    const dynamic = shown.some(({ contribution }) => contribution.head);
    // No head anywhere: titles stay with the router, the document is untouched.
    if (!dynamic && !this.managing) return;
    // Nothing on screen yet (or between two pages): what is there stays.
    if (shown.length === 0) return;
    // A head that only gives a `lang` leaves no tag behind on the server.
    this.adopting ??=
      this.store.hydrating || !!document.head.querySelector(`[${MARKER}]`);
    // What the server rendered stays until the browser knows as much: an outer
    // page publishes before a lazy page inside it has arrived.
    if (
      this.adopting &&
      (this.store.hydrating || shown.some(({ value }) => value.pending))
    ) {
      return;
    }
    const adopted = this.adopting;
    this.adopting = false;

    const merged = merge(shown);
    const tags = toTags(merged, environment);
    // The title of a server rendered document is not the one to go back to.
    if (!adopted) this.store.rememberTitle(document.title);
    const title =
      tags.find(({ tag }) => tag === 'title')?.text ?? this.store.originalTitle;
    if (title !== undefined && document.title !== title) {
      document.title = title;
    }
    reconcile(document, tags);
    const root = document.documentElement;
    if (merged.lang !== undefined) {
      if (this.originalLang === undefined) {
        this.originalLang = root.getAttribute('lang');
      }
      writeLang(root, merged.lang);
    } else if (this.originalLang !== undefined) {
      writeLang(root, this.originalLang);
      this.originalLang = undefined;
    }
    this.managing = dynamic;
  }
}

const createHeadEngine = (store: ɵCraftHeadStore) => new HeadEngine(store);

/**
 * The `head` of a route: `head: craftRouteHead(function* () { ... })`. Calling it
 * is what brings the code that writes the head into the application.
 */
export function craftRouteHead<Yielded>(
  factory: () => Generator<Yielded, CraftRouteHead, unknown>,
): CraftRouteHeadDefinition<() => Generator<Yielded, CraftRouteHead, unknown>> {
  return { factory, ɵengine: createHeadEngine };
}
