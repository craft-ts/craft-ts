import type { CraftBrowserEnvironment } from '../browser-config';

type FakeSize = Readonly<{ width: number; height: number }>;
type FakeIntersection = Readonly<{
  isIntersecting: boolean;
  intersectionRatio: number;
}>;
/** What an `IntersectionObserver` was created with. */
export type CraftFakeIntersectionOptions = Readonly<{
  root?: Element | null;
  rootMargin?: string;
  threshold?: number | number[];
}>;

export type CraftFakeElementBrowser = Readonly<{
  /** Pass it to `provideCraftBrowser({ environment })`. */
  environment: CraftBrowserEnvironment;
  /** Gives an element a size and notifies its resize observers. */
  resize(element: Element, size: FakeSize): void;
  /** Resize observers currently watching an element. */
  resizeObserverCount(element: Element): number;
  /** Makes an element enter or leave the view. */
  intersect(element: Element, isVisible: boolean, ratio?: number): void;
  /** Intersection observers currently watching an element. */
  intersectionObserverCount(element: Element): number;
  /** What each intersection observer was created with, in order. */
  readonly intersectionOptions: readonly CraftFakeIntersectionOptions[];
  /** Every `observe` call since the fake was created. */
  readonly observationCount: number;
}>;

/** Which callbacks watch which element, and the last state of each element. */
function createRegistry<State>() {
  const watchers = new Map<Element, Set<(state: State) => void>>();
  const states = new Map<Element, State>();
  let observations = 0;
  const watchersOf = (element: Element) => {
    let set = watchers.get(element);
    if (!set) watchers.set(element, (set = new Set()));
    return set;
  };
  return {
    watch(element: Element, watcher: (state: State) => void) {
      observations += 1;
      watchersOf(element).add(watcher);
      // Like a browser: observing reports the current state, asynchronously.
      queueMicrotask(() => {
        const state = states.get(element);
        if (state !== undefined && watchersOf(element).has(watcher))
          watcher(state);
      });
    },
    unwatch(element: Element, watcher: (state: State) => void) {
      watchersOf(element).delete(watcher);
    },
    set(element: Element, state: State) {
      states.set(element, state);
      for (const watcher of [...watchersOf(element)]) watcher(state);
    },
    count: (element: Element) => watchersOf(element).size,
    observations: () => observations,
  };
}

export function createFakeElementBrowser(): CraftFakeElementBrowser {
  const sizes = createRegistry<FakeSize>();

  class FakeResizeObserver {
    private readonly watched = new Map<Element, (size: FakeSize) => void>();
    private readonly callback: (entries: { contentRect: FakeSize }[]) => void;
    constructor(callback: (entries: { contentRect: FakeSize }[]) => void) {
      this.callback = callback;
    }
    observe(element: Element) {
      const watcher = (contentRect: FakeSize) =>
        this.callback([{ contentRect }]);
      this.watched.set(element, watcher);
      sizes.watch(element, watcher);
    }
    disconnect() {
      for (const [element, watcher] of this.watched)
        sizes.unwatch(element, watcher);
      this.watched.clear();
    }
  }

  const intersections = createRegistry<FakeIntersection>();
  const intersectionOptions: CraftFakeIntersectionOptions[] = [];

  class FakeIntersectionObserver {
    private readonly watched = new Map<
      Element,
      (state: FakeIntersection) => void
    >();
    private readonly callback: (entries: FakeIntersection[]) => void;
    constructor(
      callback: (entries: FakeIntersection[]) => void,
      options: CraftFakeIntersectionOptions = {},
    ) {
      this.callback = callback;
      intersectionOptions.push(options);
    }
    observe(element: Element) {
      const watcher = (state: FakeIntersection) => this.callback([state]);
      this.watched.set(element, watcher);
      intersections.watch(element, watcher);
    }
    disconnect() {
      for (const [element, watcher] of this.watched)
        intersections.unwatch(element, watcher);
      this.watched.clear();
    }
  }

  // `matchMedia` is named so the fake is a browser environment without it.
  const environment = {
    matchMedia: undefined,
    ResizeObserver: FakeResizeObserver,
    IntersectionObserver: FakeIntersectionObserver,
  };
  return {
    environment,
    get observationCount() {
      return sizes.observations() + intersections.observations();
    },
    intersectionOptions,
    intersect: (element, isVisible, ratio = isVisible ? 1 : 0) =>
      intersections.set(element, {
        isIntersecting: isVisible,
        intersectionRatio: ratio,
      }),
    intersectionObserverCount: intersections.count,
    resize: sizes.set,
    resizeObserverCount: sizes.count,
  };
}
