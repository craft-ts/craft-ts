/**
 * What the router, the outlets and the renderers need of `head`, and nothing of
 * how it is written: that engine comes with `craftRouteHead`, so an application
 * that declares no `head` does not ship it.
 */
import { ɵcraftAppState } from './host/craft-app-state';
import { type CraftInjector } from './host/craft-compat';
import { getCraftRouteMeta } from './craft-route-meta';
import {
  type CraftCompiledRoute,
  type CraftMatch,
} from './host/craft-router-runtime';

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
  /** `<html lang>`. An empty string says nothing, like no `lang`. */
  readonly lang?: string;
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

/** The generator of a `head`: no parameter, like a `craftComputed`. */
export type CraftRouteHeadFactory = () => Generator<
  unknown,
  CraftRouteHead,
  unknown
>;

/** What `craftRouteHead` returns: the generator, and the engine that runs it. */
export interface CraftRouteHeadDefinition<
  Factory extends CraftRouteHeadFactory = CraftRouteHeadFactory,
> {
  readonly factory: Factory;
  readonly ɵengine: (store: ɵCraftHeadStore) => ɵCraftHeadEngine;
}

/** What an outlet shows: the routes of `match`, down to its own leaf. */
export interface CraftHeadPage {
  readonly match: CraftMatch;
  readonly levels: readonly {
    readonly route: CraftCompiledRoute;
    readonly injector: CraftInjector;
  }[];
  /** The route that refused: its head, and those below, are not published. */
  readonly refused: CraftCompiledRoute | undefined;
  /** The injector of the outlet, where the application providers are read. */
  readonly injector: CraftInjector;
}

/** One route of the page on screen, from the root to the leaf. */
export interface CraftHeadContribution {
  readonly path: string;
  readonly injector: CraftInjector;
  readonly title?: string;
  readonly head?: CraftRouteHeadDefinition;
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

// --- host -------------------------------------------------------------------

/** What the server render says of the pages on screen. */
export interface CraftHeadRender {
  readonly tags: readonly CraftHeadTag[];
  /** Of `<html>`, which the application writes: not escaped. */
  readonly lang: string | undefined;
}

export interface CraftHeadEntry {
  /** The child match of the route this outlet sits in, `null` at the top. */
  readonly within: object | null;
  /** Whether an outlet given this child match sits inside this one. */
  readonly holds: (childMatch: object) => boolean;
  page: CraftHeadPage | null;
}

export interface ɵCraftHeadEngine {
  /** Whether the title is written here, once the page is shown. */
  ownsTitle(): boolean;
  publish(entry: CraftHeadEntry, document: Document | null): void;
  /** Stops following the values, which are kept: their routes are being released. */
  freeze(entry: CraftHeadEntry | undefined): void;
  /**
   * An outlet left its page: what it shows, and what the outlets inside it show,
   * no longer follows the address until the next page appears. An outlet beside
   * it may keep its page: it goes on following.
   */
  freezeWithin(entry: CraftHeadEntry | undefined): void;
  /** What is on screen changed. */
  schedule(): void;
  /** The head of the pages on screen, evaluated now: for the server render. */
  render(environment: CraftHeadEnvironment): CraftHeadRender;
}

/**
 * The head of one application: what each outlet shows, from the outer outlet to
 * the inner one (the order they registered in). It writes nothing itself: the
 * first route shown with a `head` brings the engine.
 */
export class ɵCraftHeadStore {
  readonly entries = new Map<object, CraftHeadEntry>();
  /** The page is still claiming the server HTML: not all of it has published. */
  hydrating = false;
  /** What a route without a title goes back to. */
  originalTitle: string | undefined;
  private engine: ɵCraftHeadEngine | null = null;

  beginHydration(): void {
    this.hydrating = true;
  }

  endHydration(): void {
    this.hydrating = false;
    this.engine?.schedule();
  }

  register(
    key: object,
    within: CraftHeadEntry['within'],
    holds: CraftHeadEntry['holds'],
  ): void {
    this.entries.set(key, { within, holds, page: null });
  }

  unregister(key: object): void {
    this.remove(key);
    this.entries.delete(key);
  }

  /** The page of an outlet appeared: this is what it shows. */
  publish(key: object, page: CraftHeadPage, document: Document | null): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.page = page;
    this.engine ??=
      page.match.routes
        .map(({ data }) => getCraftRouteMeta(data)?.head)
        .find(Boolean)
        ?.ɵengine(this) ?? null;
    this.engine?.publish(entry, document);
  }

  freeze(key: object): void {
    this.engine?.freeze(this.entries.get(key));
  }

  freezeWithin(key: object): void {
    this.engine?.freezeWithin(this.entries.get(key));
  }

  remove(key: object): void {
    const entry = this.entries.get(key);
    if (!entry?.page) return;
    this.engine?.freeze(entry);
    entry.page = null;
    this.engine?.schedule();
  }

  /**
   * Whether the title of a navigation is written once the page is shown,
   * instead of as soon as the address changes. `hasHead`: of the routes to show.
   */
  ownsTitle(hasHead: boolean): boolean {
    return hasHead || !!this.engine?.ownsTitle();
  }

  /** Called before anything writes a title. */
  rememberTitle(title: string | undefined): void {
    this.originalTitle ??= title;
  }

  render(environment: CraftHeadEnvironment): CraftHeadRender {
    return this.engine?.render(environment) ?? { tags: [], lang: undefined };
  }
}

export const ɵCRAFT_HEAD_STORE = ɵcraftAppState(
  'CraftHeadStore',
  () => new ɵCraftHeadStore(),
);
