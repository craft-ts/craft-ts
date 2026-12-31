/**
 * The service runtime: builds the API of a definition, its inject / yield
 * helpers and shortcuts, its providers, and resolves and instantiates a
 * concrete service in an injector, host-name and host-tag injectors included.
 */

import { recordInputReader } from './input-readers';
import { ɵassertServiceHasContext } from '../host/craft-injector';
import {
  assertInCraftContext,
  DestroyRef,
  ɵcreatePreparedChildInjector,
  ɵendsWithDestroyRefOf,
  ɵextendChildInjectorProviders,
  ɵinjectorInstance,
  ɵprepareChildInjectorProviders,
  CraftInjector,
  inject,
  CraftToken,
  type Provider,
  runInCraftContext,
} from '../host/craft-compat';
import {
  isGenerator,
  NOT_EXPOSED,
  runCraftGenerator,
  SERVICE_YIELD_REQUEST_MARKER,
} from '../craft-generator-runtime';
import { YIELDABLE_VALUE } from '../reactive-read';
import {
  CRAFT_SERVICE_PROVIDER_BRAND,
  type ConcreteServiceScope,
  type RequirementScope,
} from '../craft-service.shared';
import {
  ɵinjectComponentRegister,
  ɵfallbackComponentRegister,
} from '../component-register';
import { injectFnWrapper } from '../fn-wrapper';
import { SHORTCUT_MEMBER } from '../craft-primitive-gen';
import { markNamedReactiveProperties } from '../yieldable';
import { ɵrunOutsideScheduledContext } from '../temporal-runtime';
import { PROVIDERS_CALLBACK, type ProvidersOperator } from '../with-providers';
import {
  SERVICE_RUNTIME_DEFINITION,
  SERVICE_REQUIREMENT_TOKEN,
  OMIT_INPUTS_BINDINGS,
  ɵSERVICE_NOT_FOUND,
} from './service-symbols';
// In scope for the declaration file only: the inferred types of the HostName
// exports below are keyed by these symbols, which the .d.ts has to name.
import type {
  SERVICE_META_DATA_TYPE,
  SERVICE_RUNTIME_META,
} from './service-symbols';
import {
  REGISTERED_SERVICES,
  REGISTERED_APP_START_SERVICES,
  appServiceState,
  rememberInitialBindings,
  initialBindingsOf,
  runAppStartCallback,
} from './service-app-state';
import type {
  ServiceScope,
  AnyFactory,
  CraftServiceProvider,
  NamedBrandedServiceProvider,
  FactoryInputs,
  ValueFactoryOutput,
  ValidateFactoryScope,
  ValidateCraftServiceInputScope,
  AnyServiceTrackingMetadata,
  ServiceYieldRequest,
  AbstractMarker,
  ServiceRequirement,
} from './service-types';
import type { ServiceHelperMetadata } from './service-tracking-types';
import type {
  InternalServiceMetaData,
  ConcreteServiceApi,
  ConcreteRuntimeDefinition,
  ServiceExposure,
  ConcreteServiceBindings,
  ServiceReference,
} from './service-api-types';
import {
  wrapOmitInputsHelper,
  readShortcutMember,
  isShortcutMethod,
  isReservedShortcutProperty,
  isAccessorOwnProperty,
  isReservedGeneratorProperty,
  createServiceRequirement,
  createServiceMetaData,
  attachServiceRuntimeMeta,
  getServiceMetaData,
  normalizeProvidedConfig,
  uncapitalizeFirst,
  PENDING_SERVICE_BINDINGS,
  withPendingServiceBindings,
  trackResolvedService,
  getServiceRuntimeOverride,
  assertAbstractMarker,
  assertDependencyScope,
  factoryUsesProvidedInput,
  capitalize,
  toMetaDataPropertyName,
} from './service-metadata';
import { createInputProxy } from './service-inputs';
import {
  resolveExposedService,
  exposeServiceValue,
  type RuntimeExposureSelector,
} from './service-exposure';
import { ɵHOST_TAG_LIST, NO_HOST_TAGS, ɵmergeHostTags } from './host-tags';

export type CraftServiceRuntimeOptions = {
  name: string;
  providedIn: ServiceScope;
  requirement?: ServiceRequirement<unknown>;
  browserBoundary?: boolean;
  appStart?: boolean;
  collection?: boolean;
};

/**
 * @internal A craft service whose factory's RESULT is the service — a DI slot
 * (`(inputs: { $provided: X }) => inputs.$provided ?? fallback`), a collection
 * contribution, an adapted external value. Same scopes, providers and tracking
 * as {@link craftService}; only the public `craftService` requires a generator
 * whose named primitives are exposed.
 */
export function ɵcraftValueService<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Factory extends AnyFactory,
  BrowserBoundary extends boolean = false,
>(
  options: {
    name: Name;
    providedIn: Scope;
    browserBoundary?: BrowserBoundary;
    collection?: boolean;
  },
  factory: Factory &
    ValidateCraftServiceInputScope<Scope, FactoryInputs<Factory>> &
    ValidateFactoryScope<Scope, Factory>,
): ConcreteServiceApi<
  Name,
  Scope,
  FactoryInputs<Factory>,
  ValueFactoryOutput<Factory>,
  ServiceHelperMetadata<
    Name,
    Scope,
    Factory,
    BrowserBoundary,
    false,
    ValueFactoryOutput<Factory>
  >,
  false
>;
export function ɵcraftValueService(
  options: CraftServiceRuntimeOptions,
  factory: AnyFactory,
): unknown {
  return createCraftServiceApi(options, factory, 'value');
}

export function createCraftServiceApi(
  options: CraftServiceRuntimeOptions,
  factoryOrMarker: AnyFactory | AbstractMarker<unknown>,
  exposure: ServiceExposure,
): unknown {
  const capitalizedName = capitalize(options.name);
  const provideName = `provide${capitalizedName}`;
  const serviceName = capitalizedName;
  const requirementName = `${capitalizedName}Requirement`;
  const metaDataName = toMetaDataPropertyName(options.name);

  if (options.providedIn === 'abstract') {
    assertAbstractMarker(factoryOrMarker);
    const token = new CraftToken<unknown>(
      `${capitalizedName}AbstractServiceToken`,
    );
    const requirement = createServiceRequirement(options.name, token);

    // A minimal definition so `X()` resolves the requirement token (the
    // concrete implementation bound through `provideX`) via the injector. The
    // factory is never invoked: scope is not `function`, so resolution goes
    // straight to `injector.get(token)` (or a registered test override by name).
    const abstractYieldDefinition: ConcreteRuntimeDefinition = {
      factory: () => undefined,
      name: options.name,
      providedIn: 'toProvide',
      browserBoundary: false,
      appStart: false,
      collection: false,
      token,
      requirement,
      hasPublicInput: false,
      hasProvidedInput: false,
      exposure: 'value',
    };

    // The helper closes over metadata that is initialized immediately below.
    // oxlint-disable-next-line prefer-const
    let abstractMetaData: InternalServiceMetaData;

    const abstractInjectHelper = () => {
      assertInCraftContext(abstractInject);
      return inject(token);
    };
    const abstractHelper = createHelper(
      abstractYieldDefinition,
      () => abstractMetaData,
    );

    const abstractApi: Record<string, unknown> = {
      [serviceName]: abstractHelper,
      [requirementName]: requirement,
      [provideName]: (factory: AnyFactory) => {
        const abstractRuntimeDefinition: ConcreteRuntimeDefinition = {
          factory,
          name: options.name,
          providedIn: 'toProvide',
          browserBoundary: false,
          appStart: false,
          collection: false,
          token,
          requirement,
          hasPublicInput: false,
          hasProvidedInput: factoryUsesProvidedInput(factory),
          exposure: 'value',
        };
        return createProviders(abstractRuntimeDefinition);
      },
    };

    abstractMetaData = createServiceMetaData({
      name: options.name,
      providedIn: 'toProvide',
      inject: abstractInjectHelper,
      runtimeDefinition: abstractYieldDefinition,
    });
    abstractApi[metaDataName] = abstractMetaData;

    attachServiceRuntimeMeta(abstractHelper, abstractMetaData);
    attachServiceRuntimeMeta(abstractInjectHelper, abstractMetaData);

    REGISTERED_SERVICES.set(
      options.name,
      abstractInjectHelper as unknown as ServiceReference,
    );

    return abstractApi;
  }

  const concreteFactory = factoryOrMarker as AnyFactory;
  const runtimeDefinition: ConcreteRuntimeDefinition = {
    factory: concreteFactory,
    name: options.name,
    providedIn: options.providedIn,
    browserBoundary: options.browserBoundary ?? false,
    appStart: options.appStart ?? false,
    collection: options.collection ?? false,
    providers: [],
    requirement: options.requirement,
    // Only function-scoped services accept call-site inputs. A provider's
    // factory parameter is its private $provided configuration, so shortcut
    // arguments belong to the member even when that factory has arity one.
    hasPublicInput:
      options.providedIn === 'function' && concreteFactory.length > 0,
    hasProvidedInput: factoryUsesProvidedInput(concreteFactory),
    exposure,
  };

  const token =
    options.providedIn === 'global'
      ? new CraftToken(`${capitalizedName}ServiceToken`, {
          providedIn: 'root',
          factory: () => {
            const injector = inject(CraftInjector);
            ɵassertServiceHasContext(runtimeDefinition.name, injector);
            return createConcreteServiceInstance(runtimeDefinition, injector);
          },
        })
      : options.providedIn === 'function'
        ? undefined
        : new CraftToken(`${capitalizedName}ServiceToken`);
  runtimeDefinition.token = token;

  // The helper closes over metadata that is initialized immediately below.
  // oxlint-disable-next-line prefer-const
  let serviceMetaData: InternalServiceMetaData;

  const api: Record<string, unknown> = {
    [serviceName]: createHelper(runtimeDefinition, () => serviceMetaData),
  };

  const injectHelper = createInjectHelper(
    runtimeDefinition,
    () => serviceMetaData,
    concreteInject,
  );

  if (
    options.providedIn === 'toProvide' ||
    options.providedIn === 'manuallyProvidedAtRoot'
  ) {
    api[provideName] = (...provided: unknown[]) =>
      createProviders(runtimeDefinition, provided);
  }

  serviceMetaData = createServiceMetaData({
    name: options.name,
    providedIn: options.providedIn,
    inject: injectHelper,
    provide:
      options.providedIn === 'toProvide' ||
      options.providedIn === 'manuallyProvidedAtRoot'
        ? (api[provideName] as
            | ((...args: any[]) => CraftServiceProvider)
            | undefined)
        : undefined,
    runtimeDefinition,
  });
  api[metaDataName] = serviceMetaData;

  // `.pipe(withProviders(() => [...]))` gives the service its own providers.
  // The API is registered under the service's name, so the pipe extends this
  // definition in place and hands the same API back; only its type changes.
  Object.defineProperty(api, 'pipe', {
    value: (operator: ProvidersOperator<undefined>) => {
      const readProviders = operator?.[PROVIDERS_CALLBACK];
      if (typeof readProviders !== 'function') {
        throw new Error(
          `craftService("${options.name}") can only be piped through withProviders(...).`,
        );
      }
      runtimeDefinition.providers = [
        ...(runtimeDefinition.providers ?? []),
        ...readProviders(undefined),
      ];
      return api;
    },
    enumerable: false,
  });

  attachServiceRuntimeMeta(injectHelper, serviceMetaData);
  attachServiceRuntimeMeta(api[serviceName], serviceMetaData);

  REGISTERED_SERVICES.set(
    runtimeDefinition.name,
    injectHelper as ServiceReference,
  );

  if (runtimeDefinition.appStart) {
    REGISTERED_APP_START_SERVICES.set(
      runtimeDefinition.name,
      injectHelper as ServiceReference,
    );
  }

  return api;

  function abstractInject() {
    return;
  }
  function concreteInject() {
    return;
  }
}

function createInjectHelper(
  definition: ConcreteRuntimeDefinition,
  getMetaData: () => InternalServiceMetaData | undefined,
  injectMarker: () => void,
) {
  const propertyHelpers = new Map<string, unknown>();
  let omitInputsProxy: object | null = null;

  const injectHelper = (
    bindings?: Record<string, unknown>,
    expose?: RuntimeExposureSelector,
  ) => {
    assertInCraftContext(injectMarker);
    const injector = inject(CraftInjector);
    const serviceValue = resolveConcreteService(definition, injector, bindings);
    return expose
      ? resolveExposedService(
          serviceValue,
          expose,
          injector,
          definition.providedIn,
        )
      : serviceValue;
  };

  const outerProxy = new Proxy(injectHelper, {
    get(target, property, receiver) {
      if (typeof property !== 'string') {
        return Reflect.get(target, property, receiver);
      }

      // `inject` is synchronous: its `call` stays the one of a function, whose
      // first argument is a `thisArg` and not the inputs.
      if (property === 'call' || isAccessorOwnProperty(target, property)) {
        return Reflect.get(target, property, receiver);
      }

      if (property === 'OmitInputs') {
        if (!omitInputsProxy) {
          omitInputsProxy = new Proxy({} as object, {
            get(_, subProp, subReceiver) {
              return wrapOmitInputsHelper(
                Reflect.get(outerProxy, subProp, subReceiver),
              );
            },
          });
        }
        return omitInputsProxy;
      }

      if (!propertyHelpers.has(property)) {
        const nestedPropertyHelpers = new Map<string, unknown>();

        const propertyHelperFn = (...args: unknown[]) => {
          assertInCraftContext(injectMarker);
          const omitInputs = args[0] === OMIT_INPUTS_BINDINGS;
          const callArgs = omitInputs ? args.slice(1) : args;
          const isDirectCall =
            callArgs.length > 0 && !definition.hasPublicInput;
          const injector = inject(CraftInjector);
          const serviceValue = resolveConcreteService(
            definition,
            injector,
            omitInputs
              ? OMIT_INPUTS_BINDINGS
              : isDirectCall
                ? undefined
                : (callArgs[0] as Record<string, unknown>),
          );
          const propertyValue = Reflect.get(Object(serviceValue), property);

          if (!isDirectCall) {
            return propertyValue;
          }

          return Reflect.apply(
            propertyValue as (...args: unknown[]) => unknown,
            Object(serviceValue),
            callArgs,
          );
        };

        const propertyHelper = new Proxy(propertyHelperFn, {
          get(fnTarget, nestedProperty, fnReceiver) {
            if (typeof nestedProperty !== 'string') {
              return Reflect.get(fnTarget, nestedProperty, fnReceiver);
            }
            if (isReservedShortcutProperty(nestedProperty)) {
              return Reflect.get(fnTarget, nestedProperty, fnReceiver);
            }
            if (!nestedPropertyHelpers.has(nestedProperty)) {
              nestedPropertyHelpers.set(
                nestedProperty,
                createInjectPathShortcut(
                  definition,
                  property,
                  [nestedProperty],
                  injectMarker,
                ),
              );
            }
            return nestedPropertyHelpers.get(nestedProperty);
          },
        });

        const metaData = getMetaData();

        if (metaData) {
          attachServiceRuntimeMeta(propertyHelper, metaData);
        }

        propertyHelpers.set(property, propertyHelper);
      }

      return propertyHelpers.get(property);
    },
  });

  return outerProxy;
}

/** One step of a shortcut chain: a member name, or a call of what precedes. */
type ShortcutStep = string | { readonly args: readonly unknown[] };

/**
 * Resolves the service and walks `steps` from its `key` member.
 *
 * A call step runs the member it follows, with its arguments, when there are
 * any or when the member is a method and `callMethods` allows it; otherwise
 * the member is read. What the call returns is where the next steps continue,
 * which is what lets `store.users.selectOrCreate(id).isLoading()` be one chain.
 */
function* driveShortcut(
  definition: ConcreteRuntimeDefinition,
  key: string,
  steps: readonly ShortcutStep[],
  bindings: Record<string, unknown> | typeof OMIT_INPUTS_BINDINGS | undefined,
  callMethods: boolean,
  sharedRequest?: RuntimeYieldRequest,
): Generator<unknown, unknown, unknown> {
  const serviceValue = (yield sharedRequest ??
    createShortcutRequest(definition, key, steps, bindings)) as unknown;

  let owner: unknown = serviceValue;
  let value: unknown = Reflect.get(Object(serviceValue), key);
  for (const step of steps) {
    if (typeof step === 'string') {
      owner = value;
      value = Reflect.get(Object(value), step);
      continue;
    }
    if (step.args.length > 0 || (callMethods && isShortcutMethod(value))) {
      const result = Reflect.apply(
        value as (...callArgs: unknown[]) => unknown,
        Object(owner),
        [...step.args],
      );
      value = isGenerator(result) ? yield* result : result;
      owner = value;
    } else {
      value = yield* readShortcutMember(value);
    }
  }
  return value;
}

/** The request a shortcut chain yields to reach its service. */
function createShortcutRequest(
  definition: ConcreteRuntimeDefinition,
  key: string,
  steps: readonly ShortcutStep[],
  bindings?: ConcreteServiceBindings,
): RuntimeYieldRequest {
  const last = steps[steps.length - 1];
  // Only a plain `a.b.c()` read exposes its member, under its own name.
  const isPlainRead =
    last !== undefined &&
    typeof last !== 'string' &&
    last.args.length === 0 &&
    steps.slice(0, -1).every((step) => typeof step === 'string');
  return createYieldRequest(
    definition,
    bindings,
    isPlainRead ? key : undefined,
    isPlainRead ? (steps.slice(0, -1) as string[]) : [],
  );
}

/**
 * The result of calling a shortcut: a generator that, driven, runs the chain,
 * and that also answers member reads with the shortcut one step further.
 */
function createShortcutCall(
  definition: ConcreteRuntimeDefinition,
  key: string,
  steps: readonly ShortcutStep[],
  sharedRequest?: RuntimeYieldRequest,
): unknown {
  const children = new Map<string, unknown>();
  const generator = driveShortcut(
    definition,
    key,
    steps,
    undefined,
    true,
    sharedRequest,
  );

  return new Proxy(generator, {
    get(target, property) {
      if (
        typeof property !== 'string' ||
        isReservedGeneratorProperty(property)
      ) {
        const member = Reflect.get(target, property, target) as unknown;
        return typeof member === 'function' ? member.bind(target) : member;
      }
      if (!children.has(property)) {
        children.set(
          property,
          createYieldPathShortcut(definition, key, [...steps, property]),
        );
      }
      return children.get(property);
    },
  });
}

/**
 * A shortcut below `service.<key>`: a generator function that resolves the
 * service, walks `steps` from the `key` member and returns what it finds (or
 * calls it, when given arguments). Each further property read yields the
 * shortcut one level deeper, and so does each call, so the chain is as long as
 * the output and the calls on it.
 */
function createYieldPathShortcut(
  definition: ConcreteRuntimeDefinition,
  key: string,
  steps: readonly ShortcutStep[],
): unknown {
  const children = new Map<string, unknown>();
  // Built on the first call without argument, then yielded by every other one.
  let readRequest: RuntimeYieldRequest | undefined;

  // A service with public inputs takes its bindings as the first argument: no
  // call arguments to chain there.
  const withBindings = function* (...args: unknown[]) {
    return yield* driveShortcut(
      definition,
      key,
      steps,
      args[0] as
        | Record<string, unknown>
        | typeof OMIT_INPUTS_BINDINGS
        | undefined,
      false,
    );
  };

  return new Proxy(withBindings, {
    apply(target, thisArg, args) {
      if (definition.hasPublicInput || args[0] === OMIT_INPUTS_BINDINGS) {
        return Reflect.apply(target, thisArg, args);
      }
      const called = [...steps, { args }];
      return createShortcutCall(
        definition,
        key,
        called,
        args.length === 0
          ? (readRequest ??= createShortcutRequest(definition, key, called))
          : undefined,
      );
    },
    get(target, property, receiver) {
      if (property === YIELDABLE_VALUE) {
        const named = [...steps]
          .reverse()
          .find((step) => typeof step === 'string');
        return named ?? key;
      }
      if (property === SHORTCUT_MEMBER) {
        return () => driveShortcut(definition, key, steps, undefined, true);
      }
      if (
        typeof property !== 'string' ||
        isReservedShortcutProperty(property) ||
        property === 'constructor'
      ) {
        return Reflect.get(target, property, receiver);
      }
      if (!children.has(property)) {
        children.set(
          property,
          createYieldPathShortcut(definition, key, [...steps, property]),
        );
      }
      return children.get(property);
    },
  });
}

/** Inject-context counterpart of {@link createYieldPathShortcut}. */
function createInjectPathShortcut(
  definition: ConcreteRuntimeDefinition,
  key: string,
  path: readonly string[],
  injectMarker: () => void,
): unknown {
  const children = new Map<string, unknown>();

  const shortcut = (...args: unknown[]) => {
    assertInCraftContext(injectMarker);
    const isDirectCall = args.length > 0 && !definition.hasPublicInput;
    const serviceValue = resolveConcreteService(
      definition,
      inject(CraftInjector),
      args[0] === OMIT_INPUTS_BINDINGS
        ? OMIT_INPUTS_BINDINGS
        : isDirectCall
          ? undefined
          : (args[0] as Record<string, unknown>),
    );

    let owner: unknown = serviceValue;
    let value: unknown = Reflect.get(Object(serviceValue), key);
    for (const segment of path) {
      owner = value;
      value = Reflect.get(Object(value), segment);
    }
    if (!isDirectCall) return value;

    return Reflect.apply(
      value as (...callArgs: unknown[]) => unknown,
      Object(owner),
      args,
    );
  };

  return new Proxy(shortcut, {
    get(target, property, receiver) {
      if (
        typeof property !== 'string' ||
        isReservedShortcutProperty(property)
      ) {
        return Reflect.get(target, property, receiver);
      }
      if (!children.has(property)) {
        children.set(
          property,
          createInjectPathShortcut(
            definition,
            key,
            [...path, property],
            injectMarker,
          ),
        );
      }
      return children.get(property);
    },
  });
}

function createHelper(
  definition: ConcreteRuntimeDefinition,
  getMetaData: () => InternalServiceMetaData | undefined,
) {
  const propertyHelpers = new Map<string, unknown>();
  let omitInputsProxy: object | null = null;

  const toYieldHelper = function* (
    bindings?: Record<string, unknown>,
    expose?: RuntimeExposureSelector,
  ) {
    const serviceValue = (yield createYieldRequest(
      definition,
      bindings,
      uncapitalizeFirst(definition.name),
    )) as unknown;

    if (!expose) {
      return serviceValue;
    }

    return (yield* exposeServiceValue(serviceValue, expose)) as unknown;
  };

  const outerProxy = new Proxy(toYieldHelper, {
    get(target, property, receiver) {
      if (typeof property !== 'string') {
        return Reflect.get(target, property, receiver);
      }

      if (isAccessorOwnProperty(target, property)) {
        return Reflect.get(target, property, receiver);
      }

      if (property === 'OmitInputs') {
        if (!omitInputsProxy) {
          omitInputsProxy = new Proxy({} as object, {
            get(_, subProp, subReceiver) {
              return wrapOmitInputsHelper(
                Reflect.get(outerProxy, subProp, subReceiver),
              );
            },
          });
        }
        return omitInputsProxy;
      }

      if (!propertyHelpers.has(property)) {
        const nestedPropertyHelpers = new Map<string, unknown>();
        // Every read of this member without bindings yields this same request.
        const memberRequest = createYieldRequest(
          definition,
          undefined,
          property,
          [],
        );

        const propertyHelperFn = function* (...args: unknown[]) {
          const omitInputs = args[0] === OMIT_INPUTS_BINDINGS;
          const callArgs = omitInputs ? args.slice(1) : args;
          const isDirectCall =
            callArgs.length > 0 && !definition.hasPublicInput;
          const bindings = omitInputs
            ? OMIT_INPUTS_BINDINGS
            : isDirectCall
              ? undefined
              : (callArgs[0] as Record<string, unknown>);
          const serviceValue = (yield bindings === undefined
            ? memberRequest
            : createYieldRequest(
                definition,
                bindings,
                property,
                [],
              )) as unknown;
          const propertyValue = Reflect.get(Object(serviceValue), property);

          // A method is called even without arguments (the bindings, when
          // given, only pick the instance); any other member is read.
          if (!isDirectCall && !isShortcutMethod(propertyValue)) {
            return yield* readShortcutMember(propertyValue);
          }

          const result = Reflect.apply(
            propertyValue as (...args: unknown[]) => unknown,
            Object(serviceValue),
            isDirectCall ? callArgs : [],
          );
          return isGenerator(result) ? yield* result : result;
        };

        const propertyHelper = new Proxy(propertyHelperFn, {
          get(fnTarget, nestedProperty, fnReceiver) {
            // The shortcut is named after its member, which is what lets
            // `ifNode(View.isOpen, …)` take it as a named condition.
            if (nestedProperty === YIELDABLE_VALUE) return property;
            if (nestedProperty === SHORTCUT_MEMBER) {
              return () =>
                driveShortcut(definition, property, [], undefined, true);
            }
            if (typeof nestedProperty !== 'string') {
              return Reflect.get(fnTarget, nestedProperty, fnReceiver);
            }
            if (isReservedShortcutProperty(nestedProperty)) {
              return Reflect.get(fnTarget, nestedProperty, fnReceiver);
            }
            if (!nestedPropertyHelpers.has(nestedProperty)) {
              nestedPropertyHelpers.set(
                nestedProperty,
                createYieldPathShortcut(definition, property, [nestedProperty]),
              );
            }
            return nestedPropertyHelpers.get(nestedProperty);
          },
        });

        const metaData = getMetaData();

        if (metaData) {
          attachServiceRuntimeMeta(propertyHelper, metaData);
        }

        propertyHelpers.set(property, propertyHelper);
      }

      return propertyHelpers.get(property);
    },
  });

  return outerProxy;
}

/**
 * @internal The provider `provide<Name>(value)` builds, for a value that
 * differs from one injector to the next: `read` answers it from the injector
 * that resolves the service, so the same provider serves every one of them.
 */
export function ɵprovideServiceReading(
  metaData: unknown,
  read: (injector: CraftInjector) => unknown,
): CraftServiceProvider {
  return createProviders(
    (metaData as { [SERVICE_RUNTIME_DEFINITION]: ConcreteRuntimeDefinition })[
      SERVICE_RUNTIME_DEFINITION
    ],
    [],
    read,
  ) as CraftServiceProvider;
}

function createProviders(
  definition: ConcreteRuntimeDefinition,
  providedArgs: unknown[] = [],
  readProvided?: (injector: CraftInjector) => unknown,
): NamedBrandedServiceProvider<string, RequirementScope, unknown> {
  const concreteToken = definition.token;

  if (!concreteToken) {
    throw new Error(
      `craftService("${definition.name}") cannot create providers for scope "${definition.providedIn}".`,
    );
  }

  const providers: CraftServiceProvider[] = [];
  const staticConfig = normalizeProvidedConfig(providedArgs);
  recordInputReader(staticConfig, definition.factory);

  const concreteProviders: Provider[] = [
    {
      provide: concreteToken,
      ɵcraftCollection: definition.collection,
      useFactory: () => {
        const injector = inject(CraftInjector);
        const providedConfig = readProvided
          ? readProvided(injector)
          : staticConfig;
        const override = getServiceRuntimeOverride(injector, definition.name);
        if (override?.kind === 'notReached') {
          throw new Error(
            `Craft service "${definition.name}" was registered as notReached but was resolved.`,
          );
        }
        if (override?.kind === 'useValue') return override.value;
        if (override?.kind === 'instantiate') {
          if (override.instance === undefined) {
            override.instance = createConcreteServiceInstance(
              definition,
              injector,
              undefined,
              providedConfig,
            );
          }
          return override.instance;
        }
        return createConcreteServiceInstance(
          definition,
          injector,
          undefined,
          providedConfig,
        );
      },
    },
  ];

  if (
    definition.requirement &&
    definition.requirement[SERVICE_REQUIREMENT_TOKEN] !== concreteToken
  ) {
    concreteProviders.push({
      provide: definition.requirement[SERVICE_REQUIREMENT_TOKEN],
      useExisting: concreteToken,
    });
  }

  providers.push(concreteProviders);

  const brandedProviders = providers as NamedBrandedServiceProvider<
    string,
    RequirementScope,
    unknown
  >;

  Object.defineProperty(brandedProviders, CRAFT_SERVICE_PROVIDER_BRAND, {
    value: {
      name: definition.name,
      providedIn: definition.providedIn,
      output: undefined,
      yielded: undefined,
      ...(definition.requirement ? { implementsRequirement: true } : {}),
    },
    enumerable: false,
    configurable: false,
  });

  return brandedProviders;
}

type RuntimeYieldRequest = ServiceYieldRequest<
  ConcreteServiceScope,
  unknown,
  AnyServiceTrackingMetadata,
  any,
  any
>;

function createYieldRequest(
  definition: ConcreteRuntimeDefinition,
  bindings?: ConcreteServiceBindings,
  exposedAs?: string,
  /** Members below `exposedAs`. Left out, the service itself is exposed. */
  path?: readonly string[],
): RuntimeYieldRequest {
  return {
    [SERVICE_YIELD_REQUEST_MARKER]: true,
    name: definition.name,
    ...(exposedAs
      ? {
          exposure: {
            // A deep shortcut exposes the member it designates, under that
            // member's own name.
            name: path?.at(-1) ?? exposedAs,
            ...(path === undefined ? { internal: true } : {}),
            resolve: (service: unknown) => {
              if (path === undefined) return service;
              const member = [exposedAs, ...path].reduce<unknown>(
                (owner, segment) => Reflect.get(Object(owner), segment),
                service,
              );
              // A method reached through a shortcut is called, not exposed.
              return isShortcutMethod(member) ? NOT_EXPOSED : member;
            },
          },
        }
      : {}),
    providedIn: definition.providedIn,
    resolve: (injector, hostScope) => {
      assertDependencyScope(hostScope, definition.providedIn, definition.name);
      return resolveConcreteService(definition, injector, bindings);
    },
  };
}

/** Resolve an internal DI slot without throwing when only that slot is absent. */
export function ɵresolveOptionalService(
  reference: unknown,
  injector: CraftInjector = inject(CraftInjector),
): unknown {
  const metadata = getServiceMetaData(reference) as InternalServiceMetaData;
  return resolveConcreteService(
    metadata[SERVICE_RUNTIME_DEFINITION],
    injector,
    undefined,
    ɵSERVICE_NOT_FOUND,
  );
}

function resolveConcreteService(
  definition: ConcreteRuntimeDefinition,
  injector: CraftInjector,
  bindings?: ConcreteServiceBindings,
  notFoundValue?: typeof ɵSERVICE_NOT_FOUND,
): unknown {
  const serviceOverride = getServiceRuntimeOverride(injector, definition.name);

  if (serviceOverride) {
    if (serviceOverride.kind === 'notReached') {
      throw new Error(
        `Craft service "${definition.name}" was registered as notReached but was resolved.`,
      );
    }
    if (serviceOverride.kind === 'useValue') {
      return trackResolvedService(
        definition,
        injector,
        nameServiceMembers(serviceOverride.value),
      );
    }

    rememberInitialBindings(definition, injector, bindings);

    if (serviceOverride.instance === undefined) {
      serviceOverride.instance = createConcreteServiceInstance(
        definition,
        injector,
        bindings,
        undefined,
      );
    }

    return trackResolvedService(
      definition,
      injector,
      nameServiceMembers(serviceOverride.instance),
    );
  }

  if (definition.providedIn === 'function') {
    return trackResolvedService(
      definition,
      injector,
      nameServiceMembers(
        createConcreteServiceInstance(definition, injector, bindings),
      ),
    );
  }

  rememberInitialBindings(definition, injector, bindings);

  // Hand this call's inputs to the provider for the duration of resolution.
  // Supplying a fallback avoids constructing an error for an absent token;
  // provider and dependency failures still propagate through injector.get.
  const value = withPendingServiceBindings(
    definition.name,
    bindings === OMIT_INPUTS_BINDINGS
      ? undefined
      : (bindings as Record<string, unknown> | undefined),
    () =>
      notFoundValue === undefined
        ? injector.get(definition.token as object)
        : injector.get(definition.token as object, notFoundValue),
  );
  if (value === ɵSERVICE_NOT_FOUND) return value;
  return trackResolvedService(definition, injector, nameServiceMembers(value));
}

/**
 * Instances whose exposed record the engine built: its members are all there
 * once it is constructed. Any other value may gain or change members later.
 */
const ENGINE_BUILT_SERVICES = new WeakSet<object>();
/** The engine-built instances already named. */
const NAMED_SERVICES = new WeakSet<object>();

/**
 * Craft's own registries hold no reactive member, now or later: there is
 * nothing to name, and they are resolved for each primitive created.
 */
export function ɵwithoutReactiveMembers<Service extends object>(
  service: Service,
): Service {
  NAMED_SERVICES.add(service);
  return service;
}

/** Names the reactive members of a resolved service, once when engine-built. */
function nameServiceMembers(value: unknown): unknown {
  // Inline on purpose: as a type predicate function, this check raises the type
  // budget of an app with many providers.
  const isObject =
    (typeof value === 'object' && value !== null) ||
    typeof value === 'function';
  if (isObject && NAMED_SERVICES.has(value)) return value;
  markNamedReactiveProperties(value);
  if (isObject && ENGINE_BUILT_SERVICES.has(value)) NAMED_SERVICES.add(value);
  return value;
}

/**
 * Builds a service. A global one is built outside every flow: it lives as
 * long as the app, so what it starts (a countdown, a polling) is not the
 * work of the click or the navigation that happened to need it first.
 */
function createConcreteServiceInstance(
  definition: ConcreteRuntimeDefinition,
  injector: CraftInjector,
  bindingsOverride?: ConcreteServiceBindings,
  providedConfig?: unknown,
): unknown {
  return definition.providedIn === 'global'
    ? ɵrunOutsideScheduledContext(() =>
        buildConcreteServiceInstance(
          definition,
          injector,
          bindingsOverride,
          providedConfig,
        ),
      )
    : buildConcreteServiceInstance(
        definition,
        injector,
        bindingsOverride,
        providedConfig,
      );
}

function buildConcreteServiceInstance(
  definition: ConcreteRuntimeDefinition,
  injector: CraftInjector,
  bindingsOverride?: ConcreteServiceBindings,
  providedConfig?: unknown,
): unknown {
  const scopedInjector = ɵcreateHostTaggedInjector(
    injector,
    `service:${definition.name}`,
    definition.providers ?? [],
    {
      instanced:
        definition.providedIn === 'function' ||
        definition.providedIn === 'toProvide',
    },
  );

  return runInCraftContext(scopedInjector, () =>
    scopedInjector.run(() => {
      const omitInputs = bindingsOverride === OMIT_INPUTS_BINDINGS;
      const bindings = omitInputs
        ? {}
        : (bindingsOverride ??
          PENDING_SERVICE_BINDINGS.get(definition.name) ??
          initialBindingsOf(definition, injector) ??
          {});
      recordInputReader(bindings, definition.factory);
      const inputs = createInputProxy(
        bindings,
        providedConfig,
        omitInputs,
        definition.name,
      );
      // A wrapper wraps what an app declares, not Craft's own value services:
      // a wrapper reading the method runtime context would otherwise wrap the
      // construction of that very context, and resolve it again inside it.
      const wrappedFactory =
        definition.exposure === 'value'
          ? definition.factory
          : injectFnWrapper()(definition.factory);
      const result =
        definition.factory.length > 0
          ? wrappedFactory(inputs)
          : wrappedFactory();

      const autoExpose = definition.exposure === 'auto';

      if (!isGenerator(result)) {
        if (autoExpose) {
          throw new Error(
            `craftService("${definition.name}") needs a generator factory (function* () { ... }): its API is the named primitives it yields. See the craft-ts/no-craft-service-return rule.`,
          );
        }
        return result;
      }

      const exposed: Record<string, unknown> = {};
      const resolved = runCraftGenerator({
        iterator: result,
        injector: scopedInjector,
        hostScope: definition.providedIn,
        collectExposed: autoExpose
          ? { record: exposed, owner: `craftService("${definition.name}")` }
          : undefined,
        invalidYieldErrorMessage:
          'craftService generators can only yield craftService dependencies, exposed dependency helpers, or onAppStart(...).',
        multipleAppStartErrorMessage:
          'craftService generators can only declare onAppStart(...) once.',
        createAppStartHook: (run) => () =>
          runAppStartCallback(run, scopedInjector, definition.providedIn),
        reactiveReader: {
          name: definition.name,
          primitive: 'craftService',
          path: `service:${definition.name}`,
        },
      });

      if (autoExpose && resolved.value !== undefined) {
        throw new Error(
          `craftService("${definition.name}") returned a value, but a craftService cannot return: its API is the named primitives it yields. Remove the return (wrap what must stay internal in craftPrivate(...)); see the craft-ts/no-craft-service-return rule.`,
        );
      }

      const instance = autoExpose ? exposed : resolved.value;
      // Only noted here: naming waits for the first resolution, as some paths
      // reach the instance without resolving it (an abstract service's inject).
      if (autoExpose) ENGINE_BUILT_SERVICES.add(exposed);

      if (resolved.appStartHook) {
        if (!definition.appStart) {
          throw new Error(
            `craftService("${definition.name}") used onAppStart(...) without enabling appStart: true.`,
          );
        }

        appServiceState(definition, injector).appStartHooks.set(
          instance,
          resolved.appStartHook,
        );
      }

      return instance;
    }),
  );
}

const HOST_TAG_INTERNAL_SERVICE_NAMES = new Set(['service:HostName']);

const hostNameApi = ɵcraftValueService(
  { name: 'HostName', providedIn: 'manuallyProvidedAtRoot' },
  (inputs: { $provided: string }) => inputs.$provided,
);

export const ɵinjectHostName = hostNameApi.HOST_NAME_META_DATA.inject;
export const ɵHostName = hostNameApi.HostName;
export const ɵHOST_NAME_META_DATA = hostNameApi.HOST_NAME_META_DATA;

const ɵprovideHostNameProvider = hostNameApi.provideHostName;

const OPTIONAL_FROM_PARENT = { optional: true, skipSelf: true } as const;

export function ɵprovideHostName(name: string): Provider[] {
  return [
    ɵprovideHostNameProvider(name) as Provider,
    {
      provide: ɵHOST_TAG_LIST,
      useFactory: () => {
        const parentTags =
          inject(ɵHOST_TAG_LIST, OPTIONAL_FROM_PARENT) ?? NO_HOST_TAGS;
        const id = (
          ɵinjectComponentRegister() ?? ɵfallbackComponentRegister
        ).next();

        return [...parentTags, `${name}#${id}`] as readonly string[];
      },
    },
  ];
}

/** What a tagged injector says of the host it stands for. */
type HostTag = Readonly<{ name: string; tags: readonly string[] }>;

const hostTagOf = (injector: CraftInjector): HostTag =>
  ɵinjectorInstance(injector) as HostTag;

let hostTagProviders:
  | ReturnType<typeof ɵprepareChildInjectorProviders>
  | undefined;

/** Prepared once: what differs from a host to the next is its `HostTag`. */
function preparedHostTagProviders() {
  return (hostTagProviders ??= ɵprepareChildInjectorProviders(
    [
      ɵprovideServiceReading(
        ɵHOST_NAME_META_DATA,
        (injector) => hostTagOf(injector).name,
      ),
    ],
    [
      {
        token: ɵHOST_TAG_LIST,
        useFactory: (injector) => hostTagOf(injector).tags,
        ɵtransient: true,
      },
    ],
  ));
}

export function ɵcreateHostTaggedInjector(
  injector: CraftInjector,
  hostName: string,
  extraProviders: readonly Provider[] = [],
  options: { readonly instanced?: boolean } = {},
): CraftInjector {
  if (HOST_TAG_INTERNAL_SERVICE_NAMES.has(hostName)) {
    return injector;
  }

  let parentDestroyRef: DestroyRef | null = null;
  try {
    const ambient = inject(CraftInjector);
    // Destroyed as a child of `injector` already, when that is what the
    // ambient DestroyRef ends too.
    if (!ɵendsWithDestroyRefOf(ambient, injector)) {
      parentDestroyRef = inject(DestroyRef, { optional: true });
    }
  } catch {
    // not in an injection context
  }

  // A host that can exist several times at once carries which one it is, the
  // way a component tag already does. A singleton does not: a number on a host
  // there is exactly one of reads as noise, and would change every log line and
  // snapshot for nothing.
  const mergedTags = ɵmergeHostTags(injector, () =>
    options.instanced
      ? `${hostName}#${(ɵinjectComponentRegister() ?? ɵfallbackComponentRegister).next()}`
      : hostName,
  );

  const prepared = preparedHostTagProviders();
  const envInjector = ɵcreatePreparedChildInjector(
    extraProviders.length > 0
      ? ɵextendChildInjectorProviders(prepared, extraProviders)
      : prepared,
    injector,
    { name: hostName, tags: mergedTags } satisfies HostTag,
  );

  if (parentDestroyRef) {
    const detachFromParent = parentDestroyRef.onDestroy(() => {
      if (!envInjector.destroyed) {
        envInjector.destroy();
      }
    });
    // Short-lived effects/hosts can end before the surrounding component. Do
    // not keep their already destroyed tagged injector in its destroy callbacks.
    envInjector.get(DestroyRef).onDestroy(() => detachFromParent());
  }

  return envInjector;
}
