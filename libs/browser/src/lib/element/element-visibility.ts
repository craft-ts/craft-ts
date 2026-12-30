import {
  craftNodeDirective,
  isCraftDevMode,
  type CraftCallbackYields,
  type CraftNodeDirective,
  type CraftNodeDirectiveYieldsCarrier,
} from '@craft-ts/core';
import {
  ɵattachWhenLive,
  ɵemit,
  ɵisServer,
  ɵobserverOf,
} from './element-directive';

export type CraftElementVisibility = Readonly<{
  isVisible: boolean;
  /** The visible share of the element, from 0 to 1. */
  ratio: number;
}>;

export type CraftVisibilityOptions = Readonly<{
  /** Selects the scrolling ancestor to measure against; the viewport if absent. */
  rootSelector?: string;
  /** Grows or shrinks the root, as in CSS: `'200px 0px'`. */
  rootMargin?: string;
  /** The visible shares that count as a change. */
  threshold?: number | number[];
}>;

/** @internal */
export type ɵIntersectionObserverConstructor = new (
  callback: (
    entries: readonly Readonly<{
      isIntersecting: boolean;
      intersectionRatio: number;
    }>[],
  ) => void,
  options: Readonly<{
    root: Element | null;
    rootMargin?: string;
    threshold?: number | number[];
  }>,
) => Readonly<{
  observe(element: Element): void;
  disconnect(): void;
}>;

function invalidOption(
  directive: ɵVisibilityDirectiveName,
  option: keyof CraftVisibilityOptions,
  value: string | number | number[] | undefined,
  cause: unknown,
): Error {
  const shown = Array.isArray(value)
    ? `[${value.join(', ')}]`
    : typeof value === 'string'
      ? JSON.stringify(value)
      : String(value);
  return new Error(
    `Craft: ${directive} received an invalid ${option}: ${shown}.`,
    { cause },
  );
}

/** @internal The directives that observe a visibility. */
export type ɵVisibilityDirectiveName = 'elementVisibility' | 'reachEnd';

function closestRoot(
  directive: ɵVisibilityDirectiveName,
  element: Element,
  rootSelector: string,
): Element | null {
  try {
    return element.closest(rootSelector);
  } catch (cause) {
    throw invalidOption(directive, 'rootSelector', rootSelector, cause);
  }
}

/**
 * The observer refuses its options without saying which in a portable way: each
 * one is tried alone to name it.
 */
function createObserver(
  directive: ɵVisibilityDirectiveName,
  Observer: ɵIntersectionObserverConstructor,
  callback: ConstructorParameters<ɵIntersectionObserverConstructor>[0],
  root: Element | null,
  { rootMargin, threshold }: CraftVisibilityOptions,
): InstanceType<ɵIntersectionObserverConstructor> {
  const margin = rootMargin === undefined ? {} : { rootMargin };
  const shares = threshold === undefined ? {} : { threshold };
  const refuses = (
    options: Readonly<{
      rootMargin?: string;
      threshold?: number | number[];
    }>,
  ) => {
    try {
      new Observer(() => undefined, { root, ...options }).disconnect();
      return false;
    } catch {
      return true;
    }
  };
  try {
    return new Observer(callback, { root, ...margin, ...shares });
  } catch (cause) {
    if (rootMargin !== undefined && refuses(margin))
      throw invalidOption(directive, 'rootMargin', rootMargin, cause);
    if (threshold !== undefined && refuses(shares))
      throw invalidOption(directive, 'threshold', threshold, cause);
    throw cause;
  }
}

/**
 * @internal Observes one element once it has been inserted, so that its root
 * can be found among its ancestors. Returns the function that stops.
 */
export function ɵobserveVisibility(
  directive: ɵVisibilityDirectiveName,
  Observer: ɵIntersectionObserverConstructor,
  element: Element,
  options: CraftVisibilityOptions,
  onChange: (visibility: CraftElementVisibility) => void,
): () => void {
  let observer: InstanceType<ɵIntersectionObserverConstructor> | undefined;
  let stopped = false;
  queueMicrotask(() => {
    if (stopped) return;
    const { rootSelector } = options;
    const root = rootSelector
      ? closestRoot(directive, element, rootSelector)
      : null;
    if (rootSelector && !root && isCraftDevMode())
      console.warn(
        `Craft: no ancestor matches "${rootSelector}"; the viewport is used.`,
      );
    observer = createObserver(
      directive,
      Observer,
      (entries) => {
        const entry = entries.at(-1);
        if (entry)
          onChange({
            isVisible: entry.isIntersecting,
            ratio: entry.intersectionRatio,
          });
      },
      root,
      options,
    );
    observer.observe(element);
  });
  return () => {
    stopped = true;
    observer?.disconnect();
  };
}

/**
 * Calls `onElementVisibility` with whether its element is in view, first at once
 * and then on each change.
 *
 * ```ts
 * div({}).pipe(
 *   elementVisibility({ onElementVisibility: ({ isVisible }) => isVisible }),
 * );
 * ```
 */
export function elementVisibility<VisibilityResult>(
  options: CraftVisibilityOptions &
    Readonly<{
      onElementVisibility: (
        visibility: CraftElementVisibility,
        element: Element,
      ) => VisibilityResult;
    }>,
): CraftNodeDirective<Readonly<Record<never, never>>> &
  CraftNodeDirectiveYieldsCarrier<CraftCallbackYields<VisibilityResult>> {
  return craftNodeDirective('elementVisibility', [], (context) => {
    if (ɵisServer()) return;
    const { element } = context;
    const Observer = ɵobserverOf<ɵIntersectionObserverConstructor>(
      'IntersectionObserver',
      element,
    );
    if (!Observer) return;
    let delivered: CraftElementVisibility | undefined;

    return ɵattachWhenLive(() =>
      ɵobserveVisibility(
        'elementVisibility',
        Observer,
        element,
        options,
        (visibility) => {
          if (
            delivered?.isVisible === visibility.isVisible &&
            delivered.ratio === visibility.ratio
          )
            return;
          delivered = visibility;
          ɵemit(
            context,
            'elementVisibility',
            visibility,
            options.onElementVisibility,
            [visibility, element],
          );
        },
      ),
    );
  });
}
