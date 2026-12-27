import { type Signal } from './host/craft-compat';
import { CraftResourceRef } from './util/craft-resource-ref';
import { craftResource, type CraftResourceOptions } from './craft-resource';
import { runCraftCleanups } from './lifecycle';
import {
  CRAFT_SIGNAL,
  craftBatch,
  craftComputed,
  craftSignal,
  craftWatch,
  untracked,
  type CraftWritableSignal,
} from './host/craft-signal';

export function preservedResource<T, R>(
  config: CraftResourceOptions<T, R>,
): CraftResourceRef<T | undefined, R> {
  const original = craftResource(config);
  const raw = original as unknown as {
    __craftRawValue: Signal<T | undefined>;
    __craftRawStatus: Signal<string>;
    __craftCaptureParams: () => () => boolean;
  };
  const preserved = craftSignal<T | undefined>(config.defaultValue);
  // True once a real value (resolved, local, or set by the user) is kept. The
  // initial `defaultValue` is not a previous value: the first load stays
  // `'loading'`.
  const keepsPrevious = craftSignal(false);
  // Whether the params in force are still those of the kept value.
  let isForSameParams = (): boolean => true;
  const publish = (value: T | undefined, real = true): void => {
    isForSameParams = raw.__craftCaptureParams();
    craftBatch(() => {
      preserved.set(value);
      keepsPrevious.set(real && value !== undefined);
    });
  };
  const preserveWatch = craftWatch(() => {
    const status = raw.__craftRawStatus();
    if (status === 'error') {
      // A failed reload keeps what it was refreshing. A failed load for other
      // params has nothing of its own to show.
      if (!untracked(isForSameParams)) publish(undefined);
    } else if (status !== 'loading' && status !== 'reloading') {
      publish(raw.__craftRawValue(), status !== 'idle');
    }
  });
  const value = (() => {
    return preserved();
  }) as CraftWritableSignal<T | undefined>;
  value.set = publish;
  value.update = (update) => publish(update(untracked(preserved)));
  Object.defineProperty(value, CRAFT_SIGNAL, {
    value: true,
    enumerable: false,
  });
  // A run that starts while a previous value is kept is a reload: the raw
  // resource says `'loading'` (it wipes its own value), the public status says
  // `'reloading'`. `isLoading` is true in both cases and is left untouched.
  const status = craftComputed(() => {
    const current = original.status();
    return current === 'loading' && keepsPrevious() ? 'reloading' : current;
  });
  const state = craftComputed(() => value());
  const hasValue = (() =>
    original.hasValue() || value() !== undefined) as CraftResourceRef<
    T | undefined,
    R
  >['hasValue'];
  let destroyed = false;
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    runCraftCleanups([
      () => original.destroy(),
      () => publish(config.defaultValue),
      () => preserveWatch.destroy(),
    ]);
  };
  const resourceRef = {
    value,
    // `resource.hasValue()` becomes false as soon as a reload starts, even
    // though `preserved` still exposes the last resolved value to consumers.
    // Reflect the public value here so guards such as `ifNode(hasValue)` do
    // not hide preserved content during a reload.
    hasValue,
    snapshot: original.snapshot,
    status,
    // Internal channel only: not part of the CraftResourceRef surface, kept at
    // runtime for `craftUntilSettled` (see craft-resource.ts).
    error: (
      original as unknown as {
        error: Signal<Error | undefined>;
      }
    ).error,
    isLoading: original.isLoading,
    reload: original.reload.bind(original),
    cancelLoading: original.cancelLoading.bind(original),
    destroy,
    update: original.update.bind(original),
    set: original.set.bind(original),
    // A restored value is readable at once. Left to the watch, `status` would
    // say `resolved` while `value` is still empty, and a hydration rendering in
    // between would draw the loading slot over the server's content.
    restore: (next: T | undefined) => {
      craftBatch(() => {
        (
          original as unknown as { restore: (value: T | undefined) => void }
        ).restore(next);
        publish(next);
      });
    },
    restoreError: (
      original as unknown as { restoreError: (error: unknown) => void }
    ).restoreError.bind(original),
    asReadonly: () => resourceRef,
    paramSrc: config.params as Signal<R | undefined>,
    state,
  };
  return resourceRef as unknown as CraftResourceRef<T | undefined, R>;
}
