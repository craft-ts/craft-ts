/**
 * Service inputs at runtime: `toValue`, the input readers and the proxy a
 * factory reads its inputs through.
 */

import { isSignal, type Signal } from '../host/craft-compat';
import { isGenerator } from '../craft-generator-runtime';
import {
  createYieldableReactiveValue,
  isYieldableReactiveValue,
  rawReactiveValue,
  type ReactiveReadRequest,
  type YieldableReactiveValue,
} from '../reactive-read';
import { SERVICE_PROVIDED_INPUT_KEY } from '../craft-service.shared';
import {
  markYieldableMethod,
  yieldableInvocation,
  type Yieldable,
} from '../yieldable';
import { PROVIDED_ELSEWHERE, SERVICE_INPUT_SOURCE } from './service-symbols';

/**
 * A value supplied to a craft service factory.
 *
 * Service inputs are consumed as readers so a service can preserve the
 * reactive-read edge of the value it was given:
 *
 * ```ts
 * function* (inputs: { userId: CraftServiceInput<string> }) {
 *   const userId = yield* inputs.userId();
 *   // ...
 * }
 * ```
 *
 * The public service helper accepts a resolved value, a Craft signal, or
 * another Craft reader for this input.
 */
// The reader yields a reactive read request. It must not default to
// `unknown`: that yield would absorb the service's whole `Yielded` union, and
// with it the named primitives the service exposes.
export type CraftServiceInput<
  Value,
  Yielded = ReactiveReadRequest<Value>,
> = Yieldable<[], Value, Yielded>;

export type MaybeSignal<T> =
  | T
  | Signal<T>
  | YieldableReactiveValue<T>
  | CraftServiceInput<T>;

type ServiceInputReader = CraftServiceInput<unknown> & {
  readonly [SERVICE_INPUT_SOURCE]?: unknown;
};

export function toValue<T>(value: MaybeSignal<T>): T {
  if (isServiceInputReader(value)) {
    return resolveServiceInputSource(value[SERVICE_INPUT_SOURCE]) as T;
  }
  if (isYieldableReactiveValue(value)) {
    return rawReactiveValue(value)() as T;
  }
  if (isSignal(value)) return value() as T;
  return value as T;
}

function isServiceInputReader(value: unknown): value is ServiceInputReader {
  return typeof value === 'function' && SERVICE_INPUT_SOURCE in value;
}

function resolveServiceInputSource(value: unknown): unknown {
  if (isYieldableReactiveValue(value)) {
    return rawReactiveValue(value)();
  }
  if (isSignal(value)) {
    return value();
  }
  if (typeof value === 'function') {
    return value();
  }
  return value;
}

export function createInputProxy(
  bindings: Record<string, unknown>,
  providedConfig?: unknown,
  allowMissing = false,
  serviceName = 'craftService',
): Record<string, unknown> {
  const resolvedBindings =
    providedConfig === undefined
      ? bindings
      : {
          ...bindings,
          [SERVICE_PROVIDED_INPUT_KEY]: providedConfig,
        };

  return new Proxy<Record<string, unknown>>({} as Record<string, unknown>, {
    get(_target, property) {
      if (typeof property !== 'string') {
        return undefined;
      }

      if (!Object.prototype.hasOwnProperty.call(resolvedBindings, property)) {
        if (allowMissing || property === SERVICE_PROVIDED_INPUT_KEY) {
          return undefined;
        }
        throw new Error(`Inputs Error, ${property} is not provided`);
      }

      const value = resolvedBindings[property];

      if (value === PROVIDED_ELSEWHERE) {
        throw new Error(`Inputs Error, ${property} is not provided`);
      }

      // `$provided` is service configuration, not a reactive service input.
      // In particular, host components are callable values and must reach
      // their provider factory unchanged.
      if (property === SERVICE_PROVIDED_INPUT_KEY) {
        return value;
      }

      return isReactiveServiceInput(value)
        ? createServiceInputReader(value, serviceName, property)
        : value;
    },
  });
}

const CONTENT_DECLARATION_CONTEXT = Symbol.for(
  'craft-content-declaration-context',
);

/** Projected content is a renderer, never a value to read: leave it alone. */
function isProjectedContent(value: unknown): boolean {
  return (
    (typeof value === 'function' || typeof value === 'object') &&
    value !== null &&
    CONTENT_DECLARATION_CONTEXT in (value as object)
  );
}

function isReactiveServiceInput(value: unknown): boolean {
  if (isProjectedContent(value)) {
    return false;
  }

  return (
    isSignal(value) ||
    isYieldableReactiveValue(value) ||
    typeof value === 'function'
  );
}

function createServiceInputReader(
  source: unknown,
  serviceName: string,
  property: string,
): ServiceInputReader {
  const reactiveSource =
    isSignal(source) && !isYieldableReactiveValue(source)
      ? createYieldableReactiveValue(source, `${serviceName}.${property}`, {
          primitive: 'craftService',
          path: `service:${serviceName}.input.${property}`,
        })
      : source;

  const reader = markYieldableMethod((...args: unknown[]) => {
    const value =
      typeof reactiveSource === 'function'
        ? (reactiveSource as (...args: unknown[]) => unknown)(...args)
        : reactiveSource;

    return isGenerator(value)
      ? value
      : yieldableInvocation<unknown, unknown>(value);
  }) as unknown as ServiceInputReader;

  Object.defineProperty(reader, SERVICE_INPUT_SOURCE, {
    value: reactiveSource,
    enumerable: false,
    configurable: false,
  });

  return reader;
}
