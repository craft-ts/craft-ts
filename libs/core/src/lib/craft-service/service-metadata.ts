/**
 * Runtime helpers around service metadata: creation and lookup of metadata
 * and injection tokens, runtime overrides, pending bindings, shortcut member
 * reads and the small assertions and name helpers of the runtime.
 */

import { type CraftInjector, CraftToken } from '../host/craft-compat';
import {
  isGenerator,
  SERVICE_APP_START_REQUEST_MARKER,
} from '../craft-generator-runtime';
import { registerResolvedService } from '../craft-register-for-runtime';
import { isCraftSignal } from '../host/craft-signal';
import {
  SERVICE_PROVIDED_INPUT_KEY,
  type ConcreteServiceScope,
} from '../craft-service.shared';
import { isCraftMethod, isYieldableValue } from '../yieldable';
import {
  SERVICE_RUNTIME_META,
  SERVICE_RUNTIME_META_GLOBAL,
  SERVICE_RUNTIME_DEFINITION,
  ABSTRACT_SERVICE_MARKER,
  SERVICE_REQUIREMENT_MARKER,
  SERVICE_REQUIREMENT_TOKEN,
  OMIT_INPUTS_BINDINGS,
} from './service-symbols';
import type {
  AnyFactory,
  CraftServiceProvider,
  AnyServiceMetaData,
  AppStartResult,
  ServiceAppStartRequest,
  AbstractMarker,
  ServiceRequirement,
} from './service-types';
import type {
  InternalServiceMetaData,
  ConcreteRuntimeDefinition,
  ServiceRuntimeOverride,
} from './service-api-types';
import { ɵHOST_TAG_LIST } from './host-tags';

export function wrapOmitInputsHelper(value: unknown): unknown {
  if (typeof value !== 'function') return value;

  return new Proxy(value as (...args: unknown[]) => unknown, {
    get(target, property, receiver) {
      const nested = Reflect.get(target, property, receiver);
      return typeof nested === 'function'
        ? wrapOmitInputsHelper(nested)
        : nested;
    },
    apply(target, thisArg, args) {
      return Reflect.apply(target, thisArg, [OMIT_INPUTS_BINDINGS, ...args]);
    },
  });
}

export const SERVICE_RUNTIME_OVERRIDES = new CraftToken<
  ReadonlyMap<string, ServiceRuntimeOverride>
>('service-runtime-overrides', {
  factory: () => new Map(),
});

/**
 * What a yield shortcut hands back for the member it designates: a reactive
 * reader is read, so `yield* View.todos.status()` is the status itself, and a
 * binding gets a plain value. Any other member (object, method) is returned:
 * a `craftMethod` is named like a reader, but reading it would run it, which
 * only a call of the shortcut may do.
 */
export function* readShortcutMember(
  member: unknown,
): Generator<unknown, unknown, unknown> {
  if (
    !isYieldableValue(member) ||
    isCraftMethod(member) ||
    typeof (member as { type?: unknown }).type === 'string'
  ) {
    return member;
  }
  // Some readers (those of a selected item) answer a plain call with the value
  // itself rather than a generator to drive.
  const read = (member as unknown as () => unknown)();
  return isGenerator(read) ? yield* read : read;
}

/**
 * Whether a member is something to call: a `craftMethod`, or a function that is
 * neither a reactive reader nor a raw signal, both of which a shortcut hands
 * back to be read. A shortcut call runs it, wherever it is yielded: exposing a
 * method is `craftExpose('save', View.save)`, without the call.
 */
export function isShortcutMethod(member: unknown): boolean {
  if (typeof member !== 'function') return false;
  if (isCraftMethod(member)) return true;
  if (isYieldableValue(member)) return false;
  const isSignal =
    isCraftSignal(member) ||
    'set' in member ||
    'update' in member ||
    Object.getOwnPropertySymbols(member).some(
      (symbol) => symbol.description === 'SIGNAL',
    );
  return !isSignal;
}

/**
 * Names a shortcut node keeps for itself. Every other name below a shortcut is
 * a member of the service output, however deep, so `name`, `length` or
 * `prototype` of the underlying function must not shadow a member. `call` is
 * not reserved either: it is how a method-based query is triggered
 * (`View.userQuery.call(params)`).
 */
export function isReservedShortcutProperty(property: string): boolean {
  return (
    property === 'then' ||
    property === 'apply' ||
    property === 'bind' ||
    property === 'toString'
  );
}

/**
 * Names every function answers to through `call` or `Object.prototype`, that the
 * service shortcut types announce as members of the output. `constructor` is
 * left out: it is how a generator function is told apart.
 */
const ACCESSOR_MEMBER_NAMES: ReadonlySet<string> = new Set([
  'call',
  'valueOf',
  'toLocaleString',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

/**
 * Whether a property read on a service accessor is answered by the accessor
 * function itself rather than by the member of the service so named.
 */
export function isAccessorOwnProperty(
  accessor: object,
  property: string,
): boolean {
  return (
    property === 'then' ||
    (property in accessor && !ACCESSOR_MEMBER_NAMES.has(property))
  );
}

/** Members a generator keeps for itself; every other name continues the chain. */
export function isReservedGeneratorProperty(property: string): boolean {
  return (
    property === 'next' ||
    property === 'return' ||
    property === 'throw' ||
    property === 'then' ||
    property === 'constructor'
  );
}

export function createServiceRequirement<Contract, Name extends string>(
  name: Name,
  token: object,
): ServiceRequirement<Contract, Name> {
  return {
    [SERVICE_REQUIREMENT_MARKER]: true,
    name,
    [SERVICE_REQUIREMENT_TOKEN]: token,
  };
}

export function createServiceMetaData(config: {
  name: string;
  providedIn: ConcreteServiceScope;
  inject: (...args: any[]) => unknown;
  provide?: (...args: any[]) => CraftServiceProvider;
  runtimeDefinition: ConcreteRuntimeDefinition;
}): InternalServiceMetaData {
  const metaData: Record<string, unknown> = {
    kind: 'service-meta-data',
    name: config.name,
    providedIn: config.providedIn,
    browserBoundary: config.runtimeDefinition.browserBoundary,
    appStart: config.runtimeDefinition.appStart,
    inject: config.inject,
    usesProvidedInput: config.runtimeDefinition.hasProvidedInput,
  };

  if (config.provide) {
    metaData['provide'] = config.provide;
  }

  Object.defineProperty(metaData, SERVICE_RUNTIME_DEFINITION, {
    value: config.runtimeDefinition,
    enumerable: false,
    configurable: false,
  });

  Object.defineProperty(metaData, SERVICE_RUNTIME_META, {
    value: metaData,
    enumerable: false,
    configurable: false,
  });

  Object.defineProperty(metaData, SERVICE_RUNTIME_META_GLOBAL, {
    value: metaData,
    enumerable: false,
    configurable: false,
  });

  return metaData as InternalServiceMetaData;
}

export function attachServiceRuntimeMeta(
  helper: unknown,
  metaData: InternalServiceMetaData,
) {
  if (typeof helper !== 'function') {
    return;
  }

  Object.defineProperty(helper, SERVICE_RUNTIME_META, {
    value: metaData,
    enumerable: false,
    configurable: false,
  });

  Object.defineProperty(helper, SERVICE_RUNTIME_META_GLOBAL, {
    value: metaData,
    enumerable: false,
    configurable: false,
  });
}

/**
 * The injection token a concrete service is stored under, when it has one.
 *
 * Scopes that never reach the injector (a `function` service, a global one)
 * answer `undefined`: there is nothing to re-provide for them.
 */
export function ɵgetServiceInjectionToken(
  target: unknown,
): CraftToken<unknown> | undefined {
  const metaData = getServiceMetaData(target) as InternalServiceMetaData;
  return metaData[SERVICE_RUNTIME_DEFINITION]?.token as
    | CraftToken<unknown>
    | undefined;
}

export function getServiceMetaData(target: unknown): AnyServiceMetaData {
  if (isServiceMetaData(target)) {
    return target;
  }

  if (typeof target === 'object' || typeof target === 'function') {
    const runtimeMeta = (Reflect.get(target as object, SERVICE_RUNTIME_META) ??
      Reflect.get(target as object, SERVICE_RUNTIME_META_GLOBAL)) as
      | InternalServiceMetaData
      | undefined;

    if (runtimeMeta) {
      return runtimeMeta;
    }
  }

  throw new Error(
    'Expected a craftService helper or a service metadata object.',
  );
}

function isServiceMetaData(value: unknown): value is InternalServiceMetaData {
  return (
    typeof value === 'object' &&
    value !== null &&
    Reflect.get(value, 'kind') === 'service-meta-data' &&
    SERVICE_RUNTIME_DEFINITION in value
  );
}

export function normalizeProvidedConfig(providedArgs: unknown[]): unknown {
  if (providedArgs.length === 0) {
    return undefined;
  }

  return providedArgs.length === 1 ? providedArgs[0] : providedArgs;
}

export function uncapitalizeFirst(value: string): string {
  return value.length === 0 ? value : value[0].toLowerCase() + value.slice(1);
}

export const PENDING_SERVICE_BINDINGS = new Map<
  string,
  Record<string, unknown>
>();

export function withPendingServiceBindings<Result>(
  name: string,
  bindings: Record<string, unknown> | undefined,
  resolve: () => Result,
): Result {
  if (bindings === undefined) {
    return resolve();
  }

  const previous = PENDING_SERVICE_BINDINGS.get(name);
  PENDING_SERVICE_BINDINGS.set(name, bindings);
  try {
    return resolve();
  } finally {
    if (previous === undefined) {
      PENDING_SERVICE_BINDINGS.delete(name);
    } else {
      PENDING_SERVICE_BINDINGS.set(name, previous);
    }
  }
}

export function trackResolvedService(
  definition: ConcreteRuntimeDefinition,
  injector: CraftInjector,
  value: unknown,
): unknown {
  const hostTags = injector.get(ɵHOST_TAG_LIST, []);
  registerResolvedService(
    injector,
    definition.name,
    value,
    hostTags[hostTags.length - 1] ?? `service:${definition.name}`,
    definition.providedIn,
  );
  return value;
}

export function getServiceRuntimeOverride(
  injector: CraftInjector,
  serviceName: string,
): ServiceRuntimeOverride | undefined {
  return injector.get(SERVICE_RUNTIME_OVERRIDES).get(serviceName);
}

export function createAppStartRequest<Yielded>(
  run: () => AppStartResult | Generator<Yielded, AppStartResult, unknown>,
): ServiceAppStartRequest<Yielded> {
  return {
    [SERVICE_APP_START_REQUEST_MARKER]: true,
    run,
  };
}

export function assertAbstractMarker(
  value: unknown,
): asserts value is AbstractMarker<unknown> {
  if (
    typeof value !== 'object' ||
    value === null ||
    !(ABSTRACT_SERVICE_MARKER in value)
  ) {
    throw new Error('craftService scope "abstract" expects abstract<T>().');
  }
}

export function assertDependencyScope(
  hostScope: ConcreteServiceScope,
  dependencyScope: ConcreteServiceScope,
  dependencyName: string,
) {
  if (hostScope === 'global' && dependencyScope === 'toProvide') {
    throw new Error(
      `Global craftService cannot depend on toProvide craftService "${dependencyName}".`,
    );
  }
}

export function factoryUsesProvidedInput(factory: AnyFactory): boolean {
  return factory.toString().includes(SERVICE_PROVIDED_INPUT_KEY);
}

function provideFactoryUsesProvidedInput(
  provideFactory: (...args: any[]) => CraftServiceProvider,
): boolean {
  return provideFactory.length > 0;
}

export function capitalize(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

export function toMetaDataPropertyName(value: string): string {
  return `${value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toUpperCase()}_META_DATA`;
}
