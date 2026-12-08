/**
 * The public definition functions: `craftService`, `abstract` and
 * `onAppStart`.
 */

import type { Provider } from '../host/craft-compat';
import type {
  ConcreteServiceScope,
  RealCapableScope,
} from '../craft-service.shared';
import { ABSTRACT_SERVICE_MARKER } from './service-symbols';
import type {
  AnyFactory,
  FactoryInputs,
  ServiceGeneratorFactory,
  FactoryOutput,
  ValidateFactoryScope,
  ValidateRequirementFactory,
  ValidateCraftServiceInputScope,
  AppStartResult,
  AppStartCapableScope,
  ValidateAppStartInputs,
  AllowedAppStartYield,
  ServiceAppStartRequest,
  AbstractMarker,
  ServiceRequirement,
} from './service-types';
import type { ServiceHelperMetadata } from './service-tracking-types';
import type {
  ConcreteServiceApi,
  AbstractServiceApi,
} from './service-api-types';
import { createAppStartRequest } from './service-metadata';
import {
  type CraftServiceRuntimeOptions,
  createCraftServiceApi,
} from './service-runtime';

export function onAppStart(
  run: () => AppStartResult,
): Generator<ServiceAppStartRequest<never>, void, unknown>;
export function onAppStart<Yielded extends AllowedAppStartYield>(
  run: () => Generator<Yielded, AppStartResult, unknown>,
): Generator<ServiceAppStartRequest<Yielded>, void, unknown>;
export function onAppStart(
  run: () => Generator<unknown, AppStartResult, unknown>,
): Generator<ServiceAppStartRequest<unknown>, void, unknown>;
export function* onAppStart<Yielded>(
  run: () => AppStartResult | Generator<Yielded, AppStartResult, unknown>,
): Generator<ServiceAppStartRequest<Yielded>, void, unknown> {
  yield createAppStartRequest(run);
}

export function abstract<Contract>(): AbstractMarker<Contract> {
  return {
    [ABSTRACT_SERVICE_MARKER]: () => undefined as Contract,
  } as AbstractMarker<Contract>;
}

/**
 * Creates a named Craft service boundary with generated service,
 * provider, and metadata helpers.
 *
 * `craftService` is designed for composing reactive features through explicit
 * dependencies instead of hidden `inject(...)` calls inside arbitrary code. Each
 * crafted service receives a stable name and scope, which are then reflected in
 * helpers such as:
 *
 * - `Counter(...)`
 * - `provideCounter()` for provider-capable scopes
 * - `provideCounter()` for `manuallyProvidedAtRoot`
 * - `COUNTER_META_DATA`
 *
 * When a service yields other crafted services, its dependency tree becomes
 * available to the type system and to `setupCraftServiceTest(...)`.
 *
 * Partial exposure works through opaque dependency tokens. Returned tokens become
 * public API, while values used internally but not exposed must be declared with
 * `yield* token()`. Callable services can opt back into exposing their root
 * callable through the reserved `$self` token.
 *
 * The supported scopes are:
 *
 * - `global`: root singleton, created when first resolved unless appStart is
 *   enabled
 * - `toProvide`: one instance per injector that registers `provideX()`, created
 *   when first resolved
 * - `manuallyProvidedAtRoot`: explicit provider helper mounted at the root
 * - `function`: new service context on each helper call
 * - `abstract`: typed contract only, with no concrete implementation
 *
 * Practical recommendations for choosing a providedIn:
 *
 * - Use `toProvide` for mutable state or context owned by a component, feature,
 *   or route, even when only one component currently consumes it. Configure
 *   component-owned services with `withComponentProviders` when their values
 *   come from component inputs; consumers then resolve `X()` without repeating
 *   those values. The service is created when its provider token is first
 *   resolved, not when `provideX()` is called.
 * - Use `function` for reusable per-call logic composed by other services. Each
 *   helper call creates a fresh service context and accepts its own call-site
 *   inputs only. It is not a cached store for state owned by one component.
 * - Use `global` when the instance is intentionally shared application-wide.
 * - For startup-only logic that should run when the app boots but is not
 *   injected elsewhere, a `function` service can run together with
 *   `provideAppStart(...)`. If the same instance also needs to be
 *   injected by other services, use `global` instead.
 *
 * Factory inputs follow the scope: `global` accepts none; `toProvide` and
 * `manuallyProvidedAtRoot` accept only `$provided`; `function` accepts only
 * call-site inputs; `abstract` has no factory inputs.
 *
 * @example
 * Create a global callable counter service
 * ```ts
 * import { craftMethod, craftService, state } from '@craft-ts/core';
 *
 * const { Counter } = craftService(
 *   { name: 'Counter', providedIn: 'global' },
 *   function* () {
 *     yield* state('counter', 0, function* ({ update }) {
 *       yield* craftMethod('increment', () => update((value) => value + 1));
 *     });
 *   },
 * );
 * ```
 *
 * @example
 * Compose another service through `yield*`
 * ```ts
 * const { Counter } = craftService(
 *   { name: 'Counter', providedIn: 'global' },
 *   function* () {
 *     yield* state('counter', 0, function* ({ update }) {
 *       yield* craftMethod('increment', () => update((value) => value + 1));
 *     });
 *   },
 * );
 *
 * const { CounterFacade } = craftService(
 *   { name: 'CounterFacade', providedIn: 'global' },
 *   function* () {
 *     const { counter } = yield* Counter();
 *
 *     yield* craftComputed('read', function* () {
 *       return yield* counter();
 *     });
 *     yield* craftExpose('increment', counter.increment);
 *   },
 * );
 * ```
 *
 * @example
 * Expose only part of a dependency through opaque tokens
 * ```ts
 * const { Counter } = craftService(
 *   { name: 'Counter', providedIn: 'toProvide' },
 *   function* () {
 *     yield* state('counter', 0, function* ({ update }) {
 *       yield* craftMethod('increment', () => update((value) => value + 1));
 *       yield* craftMethod('decrement', () => update((value) => value - 1));
 *     });
 *   },
 * );
 *
 * const { CounterExtended } = craftService(
 *   { name: 'CounterExtended', providedIn: 'toProvide' },
 *   function* () {
 *     return yield* Counter(undefined, ({ $self, increment }) => ({
 *       $self,
 *       incrementCounter: increment,
 *     }));
 *   },
 * );
 * ```
 *
 * @example
 * Build a global utility around a browser boundary dependency
 * ```ts
 * import { LocalStorageService, craftService } from '@craft-ts/core';
 *
 * const { GlobalPersisterHandlerService } = craftService(
 *   { name: 'GlobalPersisterHandlerService', providedIn: 'global' },
 *   function* () {
 *     const storage = yield* LocalStorageService(
 *       undefined,
 *       ({ key, length, removeItem }) => ({
 *         key,
 *         length,
 *         removeItem,
 *       }),
 *     );
 *
 *     return {
 *       clearAllCache: () => {
 *         const keysToRemove: string[] = [];
 *
 *         for (let index = 0; index < storage.length(); index++) {
 *           const keyName = storage.key(index);
 *           if (keyName?.startsWith('craft-ts-')) {
 *             keysToRemove.push(keyName);
 *           }
 *         }
 *
 *         keysToRemove.forEach((keyName) => storage.removeItem(keyName));
 *       },
 *     };
 *   },
 * );
 * ```
 */
export function craftService<Name extends string, Contract>(
  options: { name: Name; providedIn: 'abstract' },
  marker: AbstractMarker<Contract>,
): AbstractServiceApi<Name, Contract>;
export function craftService<
  Name extends string,
  Scope extends AppStartCapableScope,
  Requirement extends ServiceRequirement<any, any>,
  Factory extends ServiceGeneratorFactory,
  BrowserBoundary extends boolean = false,
>(
  options: {
    name: Name;
    providedIn: Scope;
    requirement: Requirement;
    browserBoundary?: BrowserBoundary;
    appStart: true;
    providers?: readonly Provider[];
    collection?: boolean;
  },
  factory: Factory &
    ValidateCraftServiceInputScope<Scope, FactoryInputs<Factory>> &
    ValidateFactoryScope<Scope, Factory> &
    ValidateRequirementFactory<Factory, Requirement> &
    ValidateAppStartInputs<FactoryInputs<Factory>, true>,
): ConcreteServiceApi<
  Name,
  Scope,
  FactoryInputs<Factory>,
  FactoryOutput<Factory>,
  ServiceHelperMetadata<Name, Scope, Factory, BrowserBoundary, true>,
  true
>;
export function craftService<
  Name extends string,
  Scope extends RealCapableScope,
  Requirement extends ServiceRequirement<any, any>,
  Factory extends ServiceGeneratorFactory,
  BrowserBoundary extends boolean = false,
>(
  options: {
    name: Name;
    providedIn: Scope;
    requirement: Requirement;
    browserBoundary?: BrowserBoundary;
    appStart?: false;
    providers?: readonly Provider[];
    collection?: boolean;
  },
  factory: Factory &
    ValidateCraftServiceInputScope<Scope, FactoryInputs<Factory>> &
    ValidateFactoryScope<Scope, Factory> &
    ValidateRequirementFactory<Factory, Requirement>,
): ConcreteServiceApi<
  Name,
  Scope,
  FactoryInputs<Factory>,
  FactoryOutput<Factory>,
  ServiceHelperMetadata<Name, Scope, Factory, BrowserBoundary>,
  false
>;
export function craftService<
  Name extends string,
  Scope extends AppStartCapableScope,
  Factory extends ServiceGeneratorFactory,
  BrowserBoundary extends boolean = false,
>(
  options: {
    name: Name;
    providedIn: Scope;
    browserBoundary?: BrowserBoundary;
    appStart: true;
    providers?: readonly Provider[];
    collection?: boolean;
  },
  factory: Factory &
    ValidateCraftServiceInputScope<Scope, FactoryInputs<Factory>> &
    ValidateFactoryScope<Scope, Factory> &
    ValidateAppStartInputs<FactoryInputs<Factory>, true>,
): ConcreteServiceApi<
  Name,
  Scope,
  FactoryInputs<Factory>,
  FactoryOutput<Factory>,
  ServiceHelperMetadata<Name, Scope, Factory, BrowserBoundary, true>,
  true
>;
export function craftService<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Factory extends ServiceGeneratorFactory,
  BrowserBoundary extends boolean = false,
>(
  options: {
    name: Name;
    providedIn: Scope;
    browserBoundary?: BrowserBoundary;
    appStart?: false;
    providers?: readonly Provider[];
    collection?: boolean;
  },
  factory: Factory &
    ValidateCraftServiceInputScope<Scope, FactoryInputs<Factory>> &
    ValidateFactoryScope<Scope, Factory>,
): ConcreteServiceApi<
  Name,
  Scope,
  FactoryInputs<Factory>,
  FactoryOutput<Factory>,
  ServiceHelperMetadata<Name, Scope, Factory, BrowserBoundary>,
  false
>;
export function craftService(
  options: CraftServiceRuntimeOptions,
  factoryOrMarker: AnyFactory | AbstractMarker<unknown>,
): unknown {
  return createCraftServiceApi(options, factoryOrMarker, 'auto');
}
