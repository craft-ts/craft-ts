import {
  executeYieldable,
  isCraftDevMode,
  type CraftNodeDirectiveContext,
  type CraftPlatform,
} from '@craft-ts/core';
import {
  ɵinjectCraftPlatform,
  ɵisCraftReplaySession,
  ɵonCraftReplayModeChange,
  ɵrunCraftReplayTrigger,
} from '@craft-ts/core/internal';
import { ɵinjectCraftBrowserConfig } from '../browser-config';

/** @internal Call it while mounting: it injects. */
export function ɵisServer(
  // Annotated: the inferred type expands into core files no consumer can import.
  platform: CraftPlatform | null = ɵinjectCraftPlatform(),
): boolean {
  return (
    platform?.kind === 'server' || (!platform && typeof window === 'undefined')
  );
}

/**
 * @internal Runs `attach` while the application is live. A replay session
 * detaches it: nothing observes the browser while a recording plays.
 */
export function ɵattachWhenLive(attach: () => () => void): () => void {
  let detach: (() => void) | undefined;
  const sync = (replaying: boolean) => {
    detach?.();
    detach = replaying ? undefined : attach();
  };
  const stop = ɵonCraftReplayModeChange(sync);
  sync(ɵisCraftReplaySession());
  return () => {
    stop();
    detach?.();
    detach = undefined;
  };
}

/** @internal The observers an element directive needs. A `window` has them. */
export type ɵCraftObserverName = 'ResizeObserver' | 'IntersectionObserver';

function isConstructor<T>(value: unknown): value is T {
  return typeof value === 'function';
}

/**
 * @internal The observer constructor of the injected environment, or of the
 * window of the element. Call it while mounting: it injects.
 */
export function ɵobserverOf<T>(
  name: ɵCraftObserverName,
  element: Element,
): T | undefined {
  const environment: object | null =
    ɵinjectCraftBrowserConfig()?.environment ??
    element.ownerDocument.defaultView;
  const observer: unknown = environment
    ? Reflect.get(environment, name)
    : undefined;
  if (isConstructor<T>(observer)) return observer;
  if (isCraftDevMode())
    console.warn(
      `Craft: this browser has no ${name}; the element is not observed.`,
    );
  return undefined;
}

/**
 * @internal Calls a handler as one recorded gesture. A replay session records
 * nothing and, as nothing is observed there, calls nothing either.
 */
export function ɵemit<Args extends unknown[]>(
  context: Pick<CraftNodeDirectiveContext, 'element' | 'injector'>,
  name: string,
  detail: Readonly<Record<string, string | number | boolean>>,
  handler: (...args: Args) => unknown,
  args: Args,
): void {
  ɵrunCraftReplayTrigger(
    context.injector,
    { name, target: context.element, detail },
    () => executeYieldable(handler, args, context.injector),
  );
}
