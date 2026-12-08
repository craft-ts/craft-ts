/**
 * What one application knows about service definitions: the inputs their
 * first call passed, their app-start hooks, and the registry of defined
 * services and app-start services.
 */

import { CraftInjector, inject } from '../host/craft-compat';
import { ɵcraftAppState, ɵinjectCraftAppState } from '../host/craft-app-state';
import { isGenerator, runCraftGenerator } from '../craft-generator-runtime';
import type { ConcreteServiceScope } from '../craft-service.shared';
import {
  SERVICE_RUNTIME_DEFINITION,
  OMIT_INPUTS_BINDINGS,
} from './service-symbols';
import type { AppStartResult } from './service-types';
import type {
  InternalServiceMetaData,
  ConcreteRuntimeDefinition,
  ConcreteServiceBindings,
  ServiceReference,
} from './service-api-types';
import { getServiceMetaData } from './service-metadata';

export const REGISTERED_SERVICES = new Map<string, ServiceReference>();
export const REGISTERED_APP_START_SERVICES = new Map<
  string,
  ServiceReference
>();

/**
 * What one application learned about a service definition. A definition is
 * shared by every application of the process (every SSR request): the inputs
 * its first call passed and its started appStart hooks belong to the app.
 */
type AppServiceState = {
  initialBindings?: Record<string, unknown>;
  readonly appStartHooks: Map<unknown, () => AppStartResult>;
  readonly startedAppStartServices: Set<unknown>;
};

const APP_SERVICE_STATES = ɵcraftAppState(
  'CraftAppServiceStates',
  () => new WeakMap<ConcreteRuntimeDefinition, AppServiceState>(),
);

/**
 * Definitions some application passed inputs to. A process-wide hint only:
 * a service no app ever called with inputs skips the per-app lookup.
 */
const definitionsWithInitialBindings = new WeakSet<ConcreteRuntimeDefinition>();

export function appServiceState(
  definition: ConcreteRuntimeDefinition,
  injector: CraftInjector,
): AppServiceState {
  const states = ɵinjectCraftAppState(APP_SERVICE_STATES, injector);
  let state = states.get(definition);
  if (!state) {
    state = { appStartHooks: new Map(), startedAppStartServices: new Set() };
    states.set(definition, state);
  }
  return state;
}

/** Keeps the first inputs an application passed to a service. */
export function rememberInitialBindings(
  definition: ConcreteRuntimeDefinition,
  injector: CraftInjector,
  bindings: ConcreteServiceBindings | undefined,
): void {
  if (bindings === undefined || bindings === OMIT_INPUTS_BINDINGS) return;
  const state = appServiceState(definition, injector);
  state.initialBindings ??= bindings;
  definitionsWithInitialBindings.add(definition);
}

export function initialBindingsOf(
  definition: ConcreteRuntimeDefinition,
  injector: CraftInjector,
): Record<string, unknown> | undefined {
  return definitionsWithInitialBindings.has(definition)
    ? appServiceState(definition, injector).initialBindings
    : undefined;
}

export function runAppStartCallback(
  run: () => AppStartResult | Generator<unknown, AppStartResult, unknown>,
  injector: CraftInjector,
  hostScope: ConcreteServiceScope,
): AppStartResult {
  const result = run();

  if (!isGenerator(result)) {
    return result;
  }

  return runCraftGenerator({
    iterator: result,
    injector,
    hostScope,
    invalidYieldErrorMessage:
      'craftService generators can only yield craftService dependencies, exposed dependency helpers, or onAppStart(...).',
    multipleAppStartErrorMessage:
      'craftService generators can only declare onAppStart(...) once.',
    onAppStartNotSupportedErrorMessage:
      'onAppStart(...) generator callbacks cannot declare onAppStart(...) recursively.',
    reactiveReader: {
      name: `${hostScope}:appStart`,
      primitive: 'craftService',
      path: `appStart:${hostScope}`,
    },
  }).value as AppStartResult;
}

export function runServiceAppStart(
  reference: ServiceReference,
  serviceValue: unknown,
): AppStartResult {
  const metaData = getServiceMetaData(reference) as InternalServiceMetaData;
  const definition = metaData[SERVICE_RUNTIME_DEFINITION];

  if (!definition.appStart) {
    throw new Error(
      `craftService("${definition.name}") is not configured with appStart: true.`,
    );
  }

  const state = appServiceState(definition, inject(CraftInjector));
  if (state.startedAppStartServices.has(serviceValue)) {
    return;
  }

  const hook = state.appStartHooks.get(serviceValue);

  if (!hook) {
    throw new Error(
      `craftService("${definition.name}") is configured with appStart: true but did not declare onAppStart(...).`,
    );
  }

  state.startedAppStartServices.add(serviceValue);

  return hook();
}

export function getRegisteredAppStartServices(): readonly ServiceReference[] {
  return Array.from(REGISTERED_APP_START_SERVICES.values());
}

export function getRegisteredServices(): readonly ServiceReference[] {
  return Array.from(REGISTERED_SERVICES.values());
}
