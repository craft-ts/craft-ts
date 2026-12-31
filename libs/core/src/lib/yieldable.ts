import {
  isSignal,
  runInCraftContext,
  type CraftInjector,
  type Signal,
} from './host/craft-compat';
import {
  isGenerator,
  runCraftGenerator,
  ɵexecuteFactoryIn,
  type ResolveGeneratorResult,
} from './craft-generator-runtime';
import type { FnFactoryAdapter } from './fn-wrapper';
import {
  YIELDABLE_METHOD,
  YIELDABLE_VALUE,
  type NamedYieldableValue,
  type YieldableReactiveProperties,
  type YieldableReactiveValue,
} from './reactive-read';

export {
  YIELDABLE_METHOD,
  YIELDABLE_VALUE,
  type NamedYieldableValue,
  type YieldableValueName,
} from './reactive-read';

/** Brand used by insertion-owned synchronous selectors/read helpers. */
export const NON_YIELDABLE_INSERTION_METHOD = Symbol(
  'craft-non-yieldable-insertion-method',
);

/**
 * Brand of a `craftMethod`: named like a reader, yet an action, so a shortcut
 * call onto it runs it, like any other method.
 */
export const CRAFT_METHOD = Symbol('craft-method');

export function markCraftMethod<Fn extends (...args: any[]) => any>(
  fn: Fn,
): Fn {
  Object.defineProperty(fn, CRAFT_METHOD, { value: true });
  return fn;
}

export function isCraftMethod(value: unknown): boolean {
  return typeof value === 'function' && CRAFT_METHOD in value;
}

/** A signal whose template projection can be consumed with `yield*`. */
export type YieldableSignal<Name extends string, Value> = NamedYieldableValue<
  Name,
  Signal<Value>
>;

/** Projects every exposed reactive property to the public reader contract. */
export type BrandReactiveProperties<Shape> = YieldableReactiveProperties<Shape>;

/**
 * {@link BrandReactiveProperties} of what a service exposes. A service hands its
 * members out as they are: a `reload` or `refresh` of its own keeps its type,
 * instead of being read as the lazy action of a resource.
 */
export type BrandServiceReactiveProperties<Output> = [
  Extract<keyof Output, 'reload' | 'refresh'>,
] extends [never]
  ? BrandReactiveProperties<Output>
  : {
      [Key in keyof BrandReactiveProperties<Output>]: Key extends
        | 'reload'
        | 'refresh'
        ? Key extends keyof Output
          ? Output[Key]
          : BrandReactiveProperties<Output>[Key]
        : BrandReactiveProperties<Output>[Key];
    };

export type Yieldable<
  Args extends unknown[] = unknown[],
  Result = unknown,
  Yielded = unknown,
> = (...args: Args) => Generator<Yielded, Result, unknown>;

/**
 * A normal callable carrying the yieldable contract as a phantom property.
 * The normal call signature is intentionally preserved so existing imperative
 * consumers keep type-checking; templates project this brand to `Yieldable`.
 */
export type YieldableMethod<
  Args extends unknown[] = unknown[],
  Result = unknown,
  Yielded = unknown,
> = ((...args: Args) => Result) & {
  readonly [YIELDABLE_METHOD]: {
    readonly args?: Args;
    readonly result?: Result;
    readonly yielded?: Yielded;
  };
};

/** A primitive trigger invocation consumed with `yield*`. */
export type YieldableInvocation<
  Yielded = unknown,
  Result = unknown,
> = Generator<Yielded, Result, unknown>;

/**
 * A method exposed by an insertion. Calling it returns an invocation which can
 * be delegated with `yield*`.
 */
export type YieldableInsertionMethod<
  Args extends unknown[] = unknown[],
  Result = unknown,
  Yielded = unknown,
> = ((...args: Args) => YieldableInvocation<Yielded, Result>) & {
  readonly [YIELDABLE_METHOD]?: {
    readonly args?: Args;
    readonly result?: Result;
    readonly yielded?: Yielded;
  };
};

export type NonYieldableInsertionMethod<
  Args extends unknown[] = unknown[],
  Result = unknown,
> = ((...args: Args) => Result) & {
  readonly [NON_YIELDABLE_INSERTION_METHOD]: true;
};

/**
 * What a method that returns its result asks for: the yields its brand carries,
 * nothing without one. `unknown` would absorb every other need of the generator
 * that calls it.
 */
type YieldsOfMethod<Fn> = Fn extends {
  readonly [YIELDABLE_METHOD]: { readonly yielded?: infer Yielded };
}
  ? unknown extends Yielded
    ? never
    : Exclude<Yielded, undefined>
  : never;

export type YieldableInsertionMethodOf<Fn> =
  Fn extends NonYieldableInsertionMethod<any, any>
    ? Fn
    : Fn extends YieldableReactiveValue<any, any, unknown>
      ? Fn
      : Fn extends Signal<any>
        ? Fn
        : Fn extends {
              emit: (...args: infer Args) => infer Result;
              subscribe: (...args: any[]) => any;
              value: unknown;
            }
          ? // A source$ keeps its `emit`/`subscribe`/`value` shape once
            // projected, so without this guard a second pass (a nested
            // `insertSelect` inside `craftPipe`, say) wraps the invocation in
            // another invocation and the two contexts stop matching.
            Fn['emit'] extends YieldableInsertionMethod<any, any, any>
            ? Fn
            : Omit<Fn, 'emit'> & {
                readonly emit: YieldableInsertionMethod<Args, Result>;
              } & // `Omit` drops call signatures, and a source$ is itself callable
                // (`paintCell$('red')` yields the emit generator), so put it back.
                (Fn extends (...callArgs: infer CallArgs) => infer CallResult
                  ? (...callArgs: CallArgs) => CallResult
                  : unknown)
          : Fn extends YieldableInsertionMethod<any, any, any>
            ? Fn
            : Fn extends (...args: infer Args) => infer Result
              ? Result extends Generator<infer Yielded, infer Output, unknown>
                ? YieldableInsertionMethod<Args, Output, Yielded>
                : YieldableInsertionMethod<Args, Result, YieldsOfMethod<Fn>>
              : Fn;

/** Maps callable insertion outputs to methods consumed with `yield*`. */
export type YieldableInsertionMethods<Shape> = Shape extends (
  ...args: infer Args
) => infer Result
  ? ((...args: Args) => Result) & YieldableInsertionMethodsOf<Shape>
  : YieldableInsertionMethodsOf<Shape>;

/** The members of {@link YieldableInsertionMethods}; its own alias for declaration files. */
export type YieldableInsertionMethodsOf<Shape> = {
  [Key in keyof Shape]: YieldableInsertionMethodOf<Shape[Key]>;
};

/**
 * Keeps an already-resolved primitive trigger result composable with `yield*`.
 * Primitive methods still resolve their parameters at call time so existing
 * imperative triggers keep their execution timing; the returned invocation is
 * the dependency-tracking boundary consumed by generator hosts.
 */
export function yieldableInvocation<Yielded = never, Result = unknown>(
  result: Result,
): YieldableInvocation<Yielded, Result> {
  return new SettledInvocation(result) as unknown as YieldableInvocation<
    Yielded,
    Result
  >;
}

/**
 * What a generator that only returns `result` would be to `yield*` and to the
 * generator hosts: an iterator that is done at its first `next()`. It is its
 * own result, so reading a settled value allocates one object instead of a
 * generator and its closure.
 */
class SettledInvocation<Result> {
  readonly done = true;
  readonly value: Result;

  constructor(value: Result) {
    this.value = value;
  }

  next(): this {
    return this;
  }

  return(value: Result): { done: true; value: Result } {
    return { done: true, value };
  }

  throw(error: unknown): never {
    throw error;
  }

  [Symbol.iterator](): this {
    return this;
  }
}

/**
 * A reader of a value that is known when it is read, where a
 * `function* () { return value; }` used to be: `yield* reader()` and
 * `craftUse(reader())` get the value, and a read creates one small object
 * instead of a generator.
 *
 * It carries the tag of a generator function, which is what every host asks
 * to recognise one, so it goes wherever such a function went: an input of a
 * component, the parameters of a primitive, a function wrapper. What it hands
 * back is not a generator object: it is done at its first `next()`, and says
 * so again with the same value if it is asked twice.
 */
export function ɵsettledReader<Value>(
  read: () => Value,
): () => Generator<never, Value, unknown> {
  const reader = () => new SettledInvocation(read());
  return tagAsGeneratorFunction(reader);
}

/** {@link ɵsettledReader} of a value that does not change. */
export function ɵsettledValueReader<Value>(
  value: Value,
): () => Generator<never, Value, unknown> {
  const reader = () => new SettledInvocation(value);
  return tagAsGeneratorFunction(reader);
}

function tagAsGeneratorFunction<Value>(
  reader: () => SettledInvocation<Value>,
): () => Generator<never, Value, unknown> {
  (reader as unknown as Record<symbol, unknown>)[Symbol.toStringTag] =
    'GeneratorFunction';
  return reader as unknown as () => Generator<never, Value, unknown>;
}

export type YieldableInsertionRuntimeOptions = Readonly<{
  injector: CraftInjector;
  invalidYieldErrorMessage: string;
  multipleAppStartErrorMessage: string;
  onAppStartNotSupportedErrorMessage: string;
}>;

/**
 * Wraps an insertion method while preserving the existing eager Craft method
 * execution semantics. The resolved result is exposed as a generator so the
 * caller must explicitly consume the action with `yield*`.
 */
export function createYieldableInsertionMethod<
  Fn extends (...args: any[]) => any,
>(
  fn: Fn,
  options: YieldableInsertionRuntimeOptions,
): YieldableInsertionMethodOf<Fn> {
  const method = (...args: Parameters<Fn>) => {
    const result = runInCraftContext(options.injector, () => {
      const value = fn(...args);
      if (!isGenerator(value)) {
        return value;
      }

      return runCraftGenerator({
        iterator: value,
        injector: options.injector,
        hostScope: 'function',
        invalidYieldErrorMessage: options.invalidYieldErrorMessage,
        multipleAppStartErrorMessage: options.multipleAppStartErrorMessage,
        onAppStartNotSupportedErrorMessage:
          options.onAppStartNotSupportedErrorMessage,
      }).value;
    });

    return yieldableInvocation(result);
  };

  return markYieldableMethod(
    method,
  ) as unknown as YieldableInsertionMethodOf<Fn>;
}

export type YieldableMethodOf<Fn> = Fn extends (
  ...args: infer Args
) => infer Result
  ? YieldableMethod<Args, Result>
  : Fn;

export type YieldableMethods<Shape> = {
  [Key in keyof Shape]: Shape[Key] extends (...args: infer Args) => infer Result
    ? YieldableMethod<Args, Result>
    : Shape[Key];
};

export function markYieldableMethod<Fn extends (...args: any[]) => any>(
  fn: Fn,
): Fn & { readonly [YIELDABLE_METHOD]: true } {
  Object.defineProperty(fn, YIELDABLE_METHOD, { value: true });
  return fn as Fn & { readonly [YIELDABLE_METHOD]: true };
}

export function markNonYieldableInsertionMethod<
  Fn extends (...args: any[]) => any,
>(fn: Fn): Fn & { readonly [NON_YIELDABLE_INSERTION_METHOD]: true } {
  Object.defineProperty(fn, NON_YIELDABLE_INSERTION_METHOD, { value: true });
  return fn as Fn & { readonly [NON_YIELDABLE_INSERTION_METHOD]: true };
}

export function markYieldableValue<Name extends string, Value>(
  value: Value,
  name: Name,
): NamedYieldableValue<Name, Value> {
  if (!isYieldableValue(value)) {
    Object.defineProperty(value as object, YIELDABLE_VALUE, {
      value: name,
      enumerable: false,
    });
  }
  return value as NamedYieldableValue<Name, Value>;
}

export function isYieldableValue(value: unknown): value is NamedYieldableValue {
  return (
    (typeof value === 'function' ||
      (typeof value === 'object' && value !== null)) &&
    YIELDABLE_VALUE in value
  );
}

/** Brands direct reactive members of a runtime value with their property names. */
export function markNamedReactiveProperties<Value>(value: Value): Value {
  if (
    value === null ||
    (typeof value !== 'object' && typeof value !== 'function')
  ) {
    return value;
  }

  for (const key of Reflect.ownKeys(value as object)) {
    const child = Reflect.get(value as object, key);
    if (typeof child !== 'function') continue;

    if (isSignal(child)) {
      if (!isYieldableValue(child)) {
        markYieldableValue(child, String(key));
      }
    }
  }

  return value;
}

export function isYieldableMethod(value: unknown): boolean {
  return typeof value === 'function' && YIELDABLE_METHOD in value;
}

export function isNonYieldableInsertionMethod(value: unknown): boolean {
  return typeof value === 'function' && NON_YIELDABLE_INSERTION_METHOD in value;
}

/** Wraps a sync callback while relaying an already-yieldable result unchanged. */
export function toYieldable<Args extends unknown[], Result, Yielded = unknown>(
  fn: (...args: Args) => Result | Generator<Yielded, Result, unknown>,
): Yieldable<Args, Result, Yielded> {
  return function* yieldableCallback(...args: Args) {
    const result = fn(...args);
    return isGenerator(result) ? yield* result : (result as Result);
  };
}

/** Drives a yieldable callback with the same generator runtime as Craft hosts. */
export function executeYieldable<Args extends unknown[], Result>(
  callback: (...args: Args) => Result,
  args: Args,
  injector: CraftInjector,
  /** `injectFnWrapper()` in `injector`, when the caller already has it. */
  fnAdapter?: FnFactoryAdapter,
): ResolveGeneratorResult<Result> {
  return ɵexecuteFactoryIn(
    callback,
    undefined,
    args,
    injector,
    YIELDABLE_MESSAGES,
    fnAdapter,
  );
}

const YIELDABLE_MESSAGES = {
  invalidYieldErrorMessage:
    'Craft template callbacks can only yield Craft dependencies or yieldable methods.',
  multipleAppStartErrorMessage:
    'Craft template callbacks cannot declare onAppStart(...) more than once.',
  onAppStartNotSupportedErrorMessage:
    'Craft template callbacks do not support onAppStart(...).',
};
