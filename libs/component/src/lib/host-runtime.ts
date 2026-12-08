import {
  DestroyRef as CraftDestroyRef,
  CraftInjector as CraftInjectorToken,
  runInCraftContext as coreRunInCraftContext,
  craftSignal,
  craftUntracked,
  type CraftInjector as CoreCraftInjector,
  type EffectRef as CoreEffectRef,
  type Provider as CoreProvider,
} from '@craft-ts/core';
import {
  ɵcomputed,
  ɵcreateCraftChildInjector,
  ɵEffectScheduler as CraftEffectScheduler,
  ɵHostElementRef,
  ɵCRAFT_INJECTOR_SCOPE as CraftInjectorScope,
  ɵinject,
} from '@craft-ts/core/internal';

export type EffectRef = CoreEffectRef;
export type Provider = CoreProvider;
export type DestroyRef = InstanceType<typeof CraftDestroyRef>;
export type CraftInjector = CoreCraftInjector;
export type HostElementRef<T = HTMLElement> = InstanceType<
  typeof ɵHostElementRef
> & {
  nativeElement: T;
};

export const computed = ɵcomputed;
export const createCraftChildInjector = ɵcreateCraftChildInjector;
export const DestroyRef = CraftDestroyRef;
export const HostElementRef = ɵHostElementRef;
export const CraftInjector: typeof CraftInjectorToken = CraftInjectorToken;
export const inject = ɵinject;
export const runInCraftContext = coreRunInCraftContext;
export const signal = craftSignal;
export const untracked = craftUntracked;
export const ɵEffectScheduler: typeof CraftEffectScheduler =
  CraftEffectScheduler;
export const ɵCRAFT_INJECTOR_SCOPE: typeof CraftInjectorScope =
  CraftInjectorScope;
