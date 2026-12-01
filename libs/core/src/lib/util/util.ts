import { effect, untracked, WritableSignal } from '../host/craft-compat';
import { ReadonlySource } from './source.type';

export const SourceBrand = Symbol('SourceBrand');

export const SourceBranded = {
  [SourceBrand]: true as const,
};

export type SourceBranded = {
  [SourceBrand]: true;
};

/**
 * Works for Source and ReadonlySource
 */
export function isSource(value: any): boolean {
  return (typeof value === 'object' && value !== null) ||
    typeof value === 'function'
    ? SourceBrand in value
    : false;
}

/**
 * What an insertion never exposes, even when it is in its exposure record: a
 * value whose static type is `SourceBranded` too, so that `FilterSource` drops
 * it from the exposed type — an `on$` listener, or the reader of
 * `afterRecomputation`, `signalSource`, `computedSource`, `linkedSource`,
 * `toSource`.
 *
 * The `source$` family (`source$`, `asReadonly()`, `preserveLastValue()`,
 * `fromEventToSource$`) carries the runtime brand but not the type brand: an
 * insertion that exposes one exposes it, with the shape its type gives.
 */
export function isHiddenSourceExposure(value: unknown): boolean {
  if (!isSource(value)) return false;
  const isSourceObject =
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { subscribe?: unknown }).subscribe === 'function';
  return !isSourceObject;
}

export type SourceBrand = typeof SourceBrand;

export function capitalize<S extends string>(str: S): Capitalize<S> {
  return (str.charAt(0).toUpperCase() + str.slice(1)) as Capitalize<S>;
}

export function createMethodHandlers<State>(
  methodsData:
    | Record<
        string,
        ((...args: any[]) => NoInfer<State>) | ReadonlySource<State>
      >
    | undefined,
  state: WritableSignal<State>,
  options?: {
    onStateChange?: (newValue: State) => void;
  },
) {
  const { methodsConnectedToSource, methods } = Object.entries(
    methodsData ?? {},
  ).reduce(
    (acc, [methodName, methodValue]) => {
      if (isSource(methodValue)) {
        acc.methodsConnectedToSource.push(
          methodValue as ReadonlySource<unknown>,
        );
        return acc;
      }
      acc.methods[methodName] = methodValue as Function;
      return acc;
    },
    {
      methodsConnectedToSource: [],
      methods: {},
    } as {
      methodsConnectedToSource: ReadonlySource<unknown>[];
      methods: Record<string, Function>;
    },
  );

  const finalMethods = Object.entries(methods ?? {}).reduce(
    (acc, [methodName, method]) => {
      acc[methodName] = (...args: any[]) => {
        const result = method(...args);
        state.set(result);
        options?.onStateChange?.(result);
      };
      return acc;
    },
    {} as Record<string, Function>,
  );

  methodsConnectedToSource.forEach((sourceSignal) => {
    effect(() => {
      const newValue = sourceSignal();
      untracked(() => {
        if (newValue !== undefined) {
          state.set(newValue as NoInfer<State>);
        }
      });
    });
  });
  return finalMethods;
}
