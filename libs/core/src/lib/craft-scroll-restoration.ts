import { decodeUrlPart } from './host/craft-router-runtime';
import type { CraftRouter } from './craft-router';
import type { CraftRouteActivationEvent } from './craft-route-activation';

const CRAFT_SCROLL_RESTORATION_FEATURE = Symbol('craft-scroll-restoration');

/** Router feature that remembers scroll positions and gives them back on Back/Forward. */
export interface CraftScrollRestorationFeature {
  readonly [CRAFT_SCROLL_RESTORATION_FEATURE]: true;
}

/**
 * Restores scroll on history navigation (Back/Forward): the window, and every
 * scrollable element marked `data-scroll-restoration-id="<unique id>"`. A new
 * navigation to another path scrolls the window to the top (to the `#hash`
 * target when there is one); a change of search params alone keeps the scroll.
 * Positions live in memory, per URL (without its hash). The position is applied
 * when the route of the new page activates, i.e. once its DOM is in place.
 *
 * ```ts
 * provideCraftRouter(routes, withScrollRestoration())
 * ```
 */
export function withScrollRestoration(): CraftScrollRestorationFeature {
  return { [CRAFT_SCROLL_RESTORATION_FEATURE]: true };
}

export function isCraftScrollRestorationFeature(
  value: unknown,
): value is CraftScrollRestorationFeature {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<symbol, unknown>)[CRAFT_SCROLL_RESTORATION_FEATURE] ===
      true
  );
}

type Position = { readonly x: number; readonly y: number };
type Pending = {
  readonly key: string;
  readonly history: boolean;
  readonly url: string;
};

const WINDOW = 'window';
const ID_ATTRIBUTE = 'data-scroll-restoration-id';
const keyOf = (url: string): string => url.split('#')[0] ?? url;
const pathOf = (url: string): string => keyOf(url).split('?')[0] ?? url;

/** Wires the scroll memory to a router; returns what stops it. */
export function installCraftScrollRestoration(
  router: CraftRouter,
  win: Window,
  onActivation: (
    listener: (event: CraftRouteActivationEvent) => void,
  ) => () => void,
): () => void {
  const doc = win.document;
  const positions = new Map<string, Map<string, Position>>();
  let pending: Pending | null = null;
  let lastUrl = router.url;
  // The page whose route activated last: its DOM is in place. The activation
  // may come before or after the router events of the same navigation.
  let activatedKey: string | undefined;

  const bucket = (key: string) => {
    let entry = positions.get(key);
    if (!entry) positions.set(key, (entry = new Map()));
    return entry;
  };
  const remember = (key: string, target: EventTarget | null): void => {
    if (target === win || target === doc || target === doc.documentElement) {
      bucket(key).set(WINDOW, { x: win.scrollX, y: win.scrollY });
    } else if (target instanceof (win as Window & typeof globalThis).Element) {
      const element = target as Element;
      const id = element.getAttribute(ID_ATTRIBUTE);
      if (id) {
        bucket(key).set(id, { x: element.scrollLeft, y: element.scrollTop });
      }
    }
  };

  const onScroll = (event: Event): void =>
    remember(keyOf(router.url), event.target);
  win.addEventListener('scroll', onScroll, { capture: true, passive: true });
  const previousMode = win.history.scrollRestoration;
  try {
    win.history.scrollRestoration = 'manual';
  } catch {
    // Not every history implementation lets the page take over.
  }

  const apply = (): void => {
    if (!pending || keyOf(router.url) !== pending.key) return;
    const { key, history, url } = pending;
    if (history) {
      const saved = positions.get(key);
      const top = saved?.get(WINDOW);
      if (top) win.scrollTo(top.x, top.y);
      for (const element of doc.querySelectorAll(`[${ID_ATTRIBUTE}]`)) {
        const position = saved?.get(element.getAttribute(ID_ATTRIBUTE)!);
        if (position) {
          element.scrollLeft = position.x;
          element.scrollTop = position.y;
        }
      }
      return;
    }
    const hash = url.includes('#') ? decodeUrlPart(url.split('#')[1]!) : '';
    if (hash) doc.getElementById(hash)?.scrollIntoView();
    else win.scrollTo(0, 0);
  };
  const navigation = router.events.subscribe((event) => {
    if (event.type === 'NavigationStart') {
      // `router.url` still names the page being left (programmatic navigation).
      if (event.trigger !== 'history') remember(keyOf(router.url), win);
      pending = null;
      return;
    }
    const history = event.trigger === 'history';
    const key = keyOf(event.url);
    const samePath = pathOf(event.url) === pathOf(lastUrl);
    lastUrl = event.url;
    // A change of search params alone keeps the window where it is.
    pending =
      history || !samePath || event.url.includes('#')
        ? { key, history, url: event.url }
        : null;
    // The activation of a route is published once its page is in the DOM:
    // that is the moment to restore, whether it came before or after the end
    // of the navigation. Without a new page (same path), the DOM is already
    // there.
    if (pending && (samePath || activatedKey === key)) apply();
  });
  const activation = onActivation((event) => {
    if (event.outcome !== 'activated') return;
    activatedKey = keyOf(event.url);
    apply();
  });

  return () => {
    win.removeEventListener('scroll', onScroll, { capture: true });
    navigation.unsubscribe();
    activation();
    try {
      win.history.scrollRestoration = previousMode;
    } catch {
      // See above.
    }
  };
}
