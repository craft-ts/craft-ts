import {
  DestroyRef,
  type CraftInjector,
  type Provider,
} from './host/craft-compat';
import { runCraftGenerator } from './craft-generator-runtime';

export type CraftTargetKind = 'component' | 'directive';

export type CraftTargetContext = Readonly<{
  target: unknown;
  kind: CraftTargetKind;
  name: string;
  ref: unknown;
  hostName: string;
  injector: CraftInjector;
}>;

export type CraftTargetContextOverrides = Readonly<{
  hostName?: string;
}>;

export type CraftTargetRelease = () => void;

export type CraftTargetWrapper = (
  context: CraftTargetContext,
  next: (
    overrides?: CraftTargetContextOverrides,
  ) => Generator<unknown, CraftTargetRelease, unknown>,
) => Generator<unknown, CraftTargetRelease, unknown>;

export const CRAFT_TARGET_WRAPPER = Object.freeze({});

/** Adds a wrapper around the lifecycle registration of Craft targets. */
export function provideCraftTargetWrapper(
  _warning: string,
  wrapper: CraftTargetWrapper,
): Provider {
  return { provide: CRAFT_TARGET_WRAPPER, useValue: wrapper, multi: true };
}

const EMPTY_RELEASE: CraftTargetRelease = () => undefined;
type CraftTargetWrapperRunner = (
  context: CraftTargetContext,
) => Generator<unknown, CraftTargetRelease, unknown>;

const NO_TARGET_WRAPPERS: readonly CraftTargetWrapper[] = [];

/** @internal The target wrappers visible from `injector`. */
export function ɵcraftTargetWrappers(
  injector: CraftInjector,
): readonly CraftTargetWrapper[] {
  return injector.get(CRAFT_TARGET_WRAPPER as never, NO_TARGET_WRAPPERS);
}

/**
 * @internal What registering a target amounts to where no wrapper exists:
 * the one no-op release. It releases nothing, so nothing is inscribed for it
 * in the owner's DestroyRef.
 */
export const ɵEMPTY_TARGET_RELEASE: CraftTargetRelease = EMPTY_RELEASE;

export function ɵrunCraftTargetWrappers(
  injector: CraftInjector,
  context: CraftTargetContext,
  autoCleanup: boolean,
  /** {@link ɵcraftTargetWrappers} of `injector`, when the caller has them. */
  wrappers: readonly CraftTargetWrapper[] = ɵcraftTargetWrappers(injector),
): CraftTargetRelease {
  // Without a wrapper the chain is one empty generator that returns
  // EMPTY_RELEASE: skip driving it and return that same release.
  if (wrappers.length === 0) {
    return EMPTY_RELEASE;
  }
  let next: CraftTargetWrapperRunner = function* () {
    return EMPTY_RELEASE;
  };

  for (let index = wrappers.length - 1; index >= 0; index -= 1) {
    const wrapper = wrappers[index]!;
    const inner = next;
    next = (current) =>
      (function* () {
        return yield* wrapper(current, (overrides) =>
          inner({ ...current, ...overrides }),
        );
      })();
  }

  const release = runCraftGenerator({
    iterator: next(context),
    injector,
    hostScope: 'function',
    invalidYieldErrorMessage:
      'Craft target wrappers can only yield Craft dependencies.',
    multipleAppStartErrorMessage:
      'Craft target wrappers cannot declare app-start hooks more than once.',
    onAppStartNotSupportedErrorMessage:
      'Craft target wrappers cannot declare app-start hooks.',
  }).value as CraftTargetRelease;
  if (autoCleanup) {
    injector.get(DestroyRef, null)?.onDestroy(release);
  }
  return release;
}
