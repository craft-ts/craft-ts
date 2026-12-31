import type { CraftRouter } from './craft-router';
import { untracked } from './host/craft-signal';

/**
 * Which address the application is waiting to show, shared by all the
 * `CraftRouterLink`s of one application: one subscription to the route
 * activation tracker, whatever the number of links.
 */
type PendingLinks = Readonly<{
  /** `href`: the internal URL the link leads to, `undefined` without one. */
  register(link: PendingLink): () => void;
  /** Call when the address of a registered link changes. */
  sync(link: PendingLink): void;
  /**
   * A link sent the browser back: the page that comes is the one all the
   * history-back links open, whatever the address they show.
   */
  followBack(browser: Window | null): void;
}>;

export type PendingLink = Readonly<{
  href: () => string | undefined;
  /** Whether a click goes to the previous page rather than to `href`. */
  goesBack?: () => boolean;
  element: Element;
  set(pending: boolean): void;
}>;

type WaitingSource = Readonly<{
  subscribeWaiting(listener: (waiting: boolean) => void): () => void;
}>;

const registries = new WeakMap<WaitingSource, PendingLinks>();

export function ɵcraftPendingLinks(
  tracker: WaitingSource,
  router: Pick<CraftRouter, 'url' | 'events'>,
): PendingLinks {
  const existing = registries.get(tracker);
  if (existing) return existing;

  const links = new Set<PendingLink>();
  /** The links this registry marked: an application's own value is not one. */
  const marked = new WeakSet<PendingLink>();
  /** The address shown as pending. */
  let shown: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** A link asked for the previous page; then: that page is on its way. */
  let backAsked = false;
  let goingBack = false;

  const sync = (link: PendingLink) => {
    const href = link.href();
    const pending =
      shown !== undefined &&
      ((goingBack && link.goesBack?.() === true) ||
        (href !== undefined && comparable(href) === shown));
    const current = link.element.getAttribute('data-status');
    if (pending) {
      if (current !== null) return;
      marked.add(link);
      link.set(true);
    } else if (marked.delete(link) && current === 'pending') {
      link.set(false);
    }
  };
  const show = (url: string | undefined) => {
    if (shown === url) return;
    shown = url;
    for (const link of links) sync(link);
  };

  router.events.subscribe((event) => {
    if (event.type !== 'NavigationStart') return;
    goingBack = backAsked && event.trigger === 'history';
    backAsked = false;
  });
  tracker.subscribeWaiting((waiting) => {
    clearTimeout(timer);
    const url = waiting ? comparable(untracked(() => router.url)) : undefined;
    if (url === shown) return;
    show(undefined);
    // A page shown at once ends the wait before this runs: no flicker.
    if (url !== undefined) timer = setTimeout(() => show(url));
  });

  const registry: PendingLinks = {
    register(link) {
      links.add(link);
      sync(link);
      return () => {
        links.delete(link);
      };
    },
    sync,
    followBack(browser) {
      backAsked = true;
      // The router listens since before: it has let the move through by then, or
      // refused it. Either way the next move is not the one this link asked for.
      browser?.addEventListener('popstate', () => (backAsked = false), {
        once: true,
      });
    },
  };
  registries.set(tracker, registry);
  return registry;
}

/** Path, parameters (in any order) and fragment. */
function comparable(value: string): string {
  // Appended to the host: resolved against it, `//[` would name a host and throw.
  const origin = 'http://craft-router.local';
  const url = new URL(value.startsWith('/') ? origin + value : value, origin);
  url.searchParams.sort();
  return `${url.pathname}${url.search}${url.hash}`;
}
