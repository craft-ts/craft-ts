import { CraftToken } from './craft-compat';
import { getCurrentCraftInjector, type CraftInjector } from './craft-injector';

/**
 * State one application owns, where a module would otherwise keep it for every
 * application of the process.
 *
 * Several applications share one process: a server renders every request in
 * it, a test file mounts one app after another. A counter, a registry or a
 * cache kept at module level is then read and written by all of them, so one
 * request sees another's ids or handlers. An app state is a root token: the
 * environment injector of each application builds it, lazily, the first time
 * that application asks, and drops it when the application is destroyed.
 */
export type ɵCraftAppState<T> = CraftToken<T>;

/** Declares a piece of per-application state, built by `create` on first use. */
export function ɵcraftAppState<T>(
  name: string,
  create: () => T,
): ɵCraftAppState<T> {
  return new CraftToken<T>(`ɵ${name}`, {
    providedIn: 'root',
    factory: create,
  });
}

/**
 * The state of the application `injector` belongs to — by default the
 * application of the current injection context.
 */
export function ɵinjectCraftAppState<T>(
  state: ɵCraftAppState<T>,
  injector: CraftInjector = getCurrentCraftInjector(),
): T {
  return injector.get(state);
}

/**
 * The state of the current application, or `undefined` outside every
 * injection context — for code that also runs where no application is known.
 */
export function ɵcurrentCraftAppState<T>(
  state: ɵCraftAppState<T>,
): T | undefined {
  let injector: CraftInjector;
  try {
    injector = getCurrentCraftInjector();
  } catch {
    return undefined;
  }
  return injector.destroyed ? undefined : injector.get(state);
}

/** Per-application sequence: ids it hands out never depend on other apps. */
export type ɵCraftAppSequence = { next(): number };

/** Declares a counter that restarts at zero for every application. */
export function ɵcraftAppSequence(
  name: string,
): ɵCraftAppState<ɵCraftAppSequence> {
  return ɵcraftAppState(name, () => {
    let value = 0;
    return { next: () => value++ };
  });
}
