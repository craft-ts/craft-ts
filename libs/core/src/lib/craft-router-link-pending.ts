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
}>;

export type PendingLink = Readonly<{
  href: () => string | undefined;
  element: Element;
  set(pending: boolean): void;
}>;

type WaitingSource = Readonly<{
  subscribeWaiting(listener: (waiting: boolean) => void): () => void;
}>;

const registries = new WeakMap<WaitingSource, PendingLinks>();

export function ɵcraftPendingLinks(
  tracker: WaitingSource,
  router: Readonly<{ url: string }>,
): PendingLinks {
  const existing = registries.get(tracker);
  if (existing) return existing;

  const links = new Set<PendingLink>();
  /** The links this registry marked: an application's own value is not one. */
  const marked = new WeakSet<PendingLink>();
  /** The address shown as pending. */
  let shown: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const sync = (link: PendingLink) => {
    const href = link.href();
    const pending =
      shown !== undefined && href !== undefined && comparable(href) === shown;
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
  };
  registries.set(tracker, registry);
  return registry;
}

/** Path, parameters (in any order) and fragment. */
function comparable(value: string): string {
  const url = new URL(value, 'http://craft-router.local');
  url.searchParams.sort();
  return `${url.pathname}${url.search}${url.hash}`;
}
