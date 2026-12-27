import type { Provider } from './host/craft-compat';
import type { CraftInjector } from './host/craft-injector';
import type { Subscribable } from './stream-kernel/subscribable';
import type { ConcreteServiceScope } from './craft-service.shared';
import { untracked } from './host/craft-signal';
import { ɵnoticeRawPhaseRead } from './craft-settled';
import {
  injectFnWrapper,
  ɵIDENTITY_FN_ADAPTER,
  type FnFactoryAdapter,
} from './fn-wrapper';
import {
  isTemporalAwaitRequest,
  type RuntimeTemporalAwaitRequest,
} from './temporal-runtime';
import {
  isReactiveReadRequest,
  ɵinjectReactiveReadObservers,
  ɵwithActiveReactiveReader,
  type ReactiveReadIdentity,
} from './reactive-read';

export {
  SERVICE_YIELD_REQUEST_MARKER,
  SERVICE_DEPENDENCY_ACCESS_MARKER,
  SERVICE_APP_START_REQUEST_MARKER,
  SERVICE_TRACKED_DEPS_REQUEST_MARKER,
  CRAFT_EXPOSE_MARKER,
  GUARD_AWAIT_REQUEST_MARKER,
} from './craft-generator-markers';
import {
  SERVICE_YIELD_REQUEST_MARKER,
  SERVICE_DEPENDENCY_ACCESS_MARKER,
  SERVICE_APP_START_REQUEST_MARKER,
  SERVICE_TRACKED_DEPS_REQUEST_MARKER,
  CRAFT_EXPOSE_MARKER,
  GUARD_AWAIT_REQUEST_MARKER,
} from './craft-generator-markers';

/** Marker for an asynchronous promise yielded by a Craft resource loader. */
export const CRAFT_PROMISE_AWAIT_REQUEST_MARKER = Symbol(
  'craft-promise-await-request-marker',
);

export type RuntimePromiseAwaitRequest = Readonly<{
  [CRAFT_PROMISE_AWAIT_REQUEST_MARKER]: true;
  value: PromiseLike<unknown>;
  /**
   * Releases whatever produces `value`. Called when the awaiting program is
   * aborted or its injector destroyed — a generator is never `return()`ed, so
   * without this hook a promise backed by a subscription would leak it.
   */
  cancel?: () => void;
  /**
   * Starts the producer with the signal of the program that awaits it, which a
   * `query` loader has and a `mutation` or `asyncProcess` loader does not. Only
   * the async program driver calls it; any other driver reads `value`.
   */
  start?: (abortSignal: AbortSignal | undefined) => PromiseLike<unknown>;
}>;

export function isPromiseAwaitRequest(
  value: unknown,
): value is RuntimePromiseAwaitRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    CRAFT_PROMISE_AWAIT_REQUEST_MARKER in value
  );
}

/**
 * Carried by a resolved yield, a `CraftHttpClient` request, to tie it to the
 * load which yields it: that load aborts it if it only reads. Only the async program driver calls it, as with
 * {@link RuntimePromiseAwaitRequest.start}.
 */
export const ɵBIND_LOAD_SIGNAL = Symbol('craft-bind-load-signal');

export type ɵLoadBoundValue = Readonly<{
  [ɵBIND_LOAD_SIGNAL]: (loadSignal: AbortSignal) => unknown;
}>;

// ---------------------------------------------------------------------------
// Foreign SYNCHRONOUS yields.
//
// The counterpart of the async foreign bridge in `craft-program-runtime`, and
// deliberately a separate hook: that one always answers with a promise, which
// is precisely what a synchronous host (`craftComputed`, `craftMethod`, a
// resource's `params`) cannot wait for.
//
// A bridge registered here claims a yield and answers IN PLACE, so the value
// travels back into the generator on the same tick. Core keeps no dependency on
// `effect` for it and only knows that *something* may claim a yield it does
// not understand.
// ---------------------------------------------------------------------------

/** The context a synchronous bridge needs to resolve a foreign yield. */
export type ForeignSyncYieldContext = {
  /** The injector of the host that yielded — a bridge resolves its runtime from it. */
  readonly injector: CraftInjector;
};

/**
 * Returns `{ handled: true, value }` for yields it recognises and resolved,
 * `undefined` for everything else (which then falls through to the usual
 * invalid-yield error). A bridge that recognises a yield but cannot honour it
 * synchronously must throw, not return: there is no suspension available here.
 */
export type ForeignSyncYieldBridge = (
  yielded: unknown,
  context: ForeignSyncYieldContext,
) => { handled: true; value: unknown } | undefined;

let foreignSyncYieldBridge: ForeignSyncYieldBridge | undefined;

/** Registers the synchronous bridge; returns a disposer restoring the previous one. */
export function setForeignSyncYieldBridge(
  bridge: ForeignSyncYieldBridge,
): () => void {
  const previous = foreignSyncYieldBridge;
  foreignSyncYieldBridge = bridge;
  return () => {
    foreignSyncYieldBridge = previous;
  };
}

function resolveForeignSyncYield(
  yielded: unknown,
  injector: CraftInjector,
): { handled: true; value: unknown } | undefined {
  return foreignSyncYieldBridge?.(yielded, { injector });
}

export type ServiceYieldContext = Readonly<{
  name: string;
  providedIn: ConcreteServiceScope;
  hostScope: ConcreteServiceScope;
  injector: CraftInjector;
  resolve(): unknown;
}>;

export type ServiceYieldWrapper = (
  context: ServiceYieldContext,
  next: () => Generator<unknown, unknown, unknown>,
) => Generator<unknown, unknown, unknown>;

// This optional multi-provider is read by the generator runtime while core is
// bootstrapping, so it cannot be declared through craftService itself.
export const SERVICE_YIELD_WRAPPER = Object.freeze({});

/** Registers a wrapper around every Craft service yield below the provider. */
export function provideServiceYieldWrapper(
  _warning: string,
  wrapper: ServiceYieldWrapper,
): Provider {
  return { provide: SERVICE_YIELD_WRAPPER, useValue: wrapper, multi: true };
}

type AppStartResult = Subscribable<unknown> | Promise<unknown> | void;

type AnyGeneratorFunction = (
  ...args: never[]
) => Generator<unknown, unknown, unknown>;

export type ResolveGeneratorResult<Result> =
  Result extends Generator<any, infer Output, unknown> ? Output : Result;

export type ExtractFactoryYielded<Factory> = Factory extends (
  ...args: any[]
) => Generator<infer Yielded, any, unknown>
  ? Yielded
  : never;

export type GeneratorCompatibleFactory<
  Factory,
  Yielded = never,
> = Factory extends (...args: infer Args) => infer Result
  ? (
      ...args: Args
    ) => Result | Generator<Yielded, Result | Awaited<Result>, unknown>
  : never;

/**
 * A factory whose asynchronous work must be expressed as a Craft generator.
 *
 * Unlike `GeneratorCompatibleFactory`, this type deliberately does not keep a
 * plain or Promise-returning branch. Resource loaders use it so every remote
 * dependency can be yielded and tracked by the Craft runtime.
 */
export type GeneratorOnlyFactory<Factory, Yielded = never> = Factory extends (
  ...args: infer Args
) => infer Result
  ? (...args: Args) => Generator<Yielded, Result, unknown>
  : never;

/** What an exposure resolves to when the member must not be exposed. */
export const NOT_EXPOSED = Symbol('craft-not-exposed');

type RuntimeServiceYieldRequest<Result = unknown> = Readonly<{
  [SERVICE_YIELD_REQUEST_MARKER]: true;
  name: string;
  readonly exposure?: {
    readonly name: string;
    readonly internal?: boolean;
    readonly resolve: (service: Result) => unknown;
  };
  providedIn: ConcreteServiceScope;
  resolve: (injector: CraftInjector, hostScope: ConcreteServiceScope) => Result;
}>;

type RuntimeServiceDependencyAccessRequest = Readonly<{
  [SERVICE_DEPENDENCY_ACCESS_MARKER]: true;
  key: string;
  resolve: () => unknown;
}>;

type RuntimeServiceAppStartRequest = Readonly<{
  [SERVICE_APP_START_REQUEST_MARKER]: true;
  run: () => AppStartResult;
}>;

type RuntimeServiceTrackedDepsRequest = Readonly<{
  [SERVICE_TRACKED_DEPS_REQUEST_MARKER]: true;
}>;

/**
 * Minimal runtime view of a craft resource the guard driver needs to decide
 * whether it has *settled* (`status` is `'resolved'` or `'error'`) and to read
 * the outcome. Mirrors the public resource signals as plain getters so the
 * driver does not depend on the full query/mutation types.
 */
export type GuardAwaitResourceLike = {
  status: () => string;
  value: () => unknown;
  error: () => unknown;
  hasException: () => boolean;
  exceptions: () => { list: readonly unknown[] };
};

/**
 * The request a guard generator yields (via `craftUntilSettled` / `craftUntilDefined`) to
 * suspend until an async craft operation completes. It is **never** handled by
 * the synchronous {@link runCraftGenerator}; only the two-phase route chain
 * driver (`runCraftRouteChainAsync`) understands it. Discriminated by `kind`:
 *
 * - `'settle'` — wait for a craft resource signal to reach a settled status.
 * - `'promise'` — wait for a thenable (e.g. a `CraftHttpClient` request
 *   descriptor) to resolve, then resume with its value.
 */
export type RuntimeGuardAwaitRequest =
  | Readonly<{
      [GUARD_AWAIT_REQUEST_MARKER]: true;
      kind: 'settle';
      resource: GuardAwaitResourceLike;
      /**
       * The same from one run of the program to the next as long as the awaited
       * resource is: what a live guard may go on past.
       */
      key: object;
      /** Name of the awaited query, which a server render starts on demand. */
      source?: string;
    }>
  | Readonly<{
      [GUARD_AWAIT_REQUEST_MARKER]: true;
      kind: 'promise';
      value: PromiseLike<unknown>;
      /** See {@link RuntimePromiseAwaitRequest.cancel}. */
      cancel?: () => void;
    }>;

export type RuntimeAwaitRequest =
  | RuntimeGuardAwaitRequest
  | RuntimePromiseAwaitRequest
  | RuntimeTemporalAwaitRequest;

export function isGuardAwaitRequest(
  value: unknown,
): value is RuntimeGuardAwaitRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    GUARD_AWAIT_REQUEST_MARKER in value
  );
}

type RunCraftGeneratorOptions = {
  iterator: Generator<unknown, unknown, unknown>;
  injector: CraftInjector;
  hostScope: ConcreteServiceScope;
  invalidYieldErrorMessage: string;
  multipleAppStartErrorMessage: string;
  createAppStartHook?: (
    run: RuntimeServiceAppStartRequest['run'],
  ) => () => AppStartResult;
  onAppStartNotSupportedErrorMessage?: string;
  guardAwaitNotSupportedErrorMessage?: string;
  /** Identity of the computation currently consuming reactive values. */
  reactiveReader?: ReactiveReadIdentity;
  /**
   * When given, every named primitive yielded (outside `craftPrivate`) is
   * recorded here under its name. Only the `craftService` driver passes it.
   */
  collectExposed?: {
    record: Record<string, unknown>;
    /** Owner named in the duplicate-name error, e.g. `craftService("Todo")`. */
    owner: string;
    /** A host with an explicit result may ignore collisions in fallback exposures. */
    onDuplicate?: (name: string) => void;
  };
  /** Sees every service instance this run resolved, in resolution order. */
  onServiceResolved?: (instance: unknown) => void;
  /** The result of a first `next()` the caller already made. */
  first?: IteratorResult<unknown, unknown>;
};

export function runCraftGenerator({
  iterator,
  injector: injectorInput,
  hostScope,
  invalidYieldErrorMessage,
  multipleAppStartErrorMessage,
  createAppStartHook,
  onAppStartNotSupportedErrorMessage,
  guardAwaitNotSupportedErrorMessage,
  reactiveReader,
  collectExposed,
  onServiceResolved,
  first,
}: RunCraftGeneratorOptions): {
  value: unknown;
  appStartHook?: () => AppStartResult;
} {
  const injector = injectorInput;
  let appStartHook: (() => AppStartResult) | undefined;
  let current = first ?? iterator.next();

  while (!current.done) {
    const yielded = current.value;

    if (isReactiveReadRequest(yielded)) {
      for (const observer of ɵinjectReactiveReadObservers()) {
        observer({ reader: reactiveReader, dependency: yielded.identity });
      }
      ɵnoticeRawPhaseRead(yielded.read);
      current = iterator.next(
        ɵwithActiveReactiveReader(yielded.identity, yielded.read),
      );
      continue;
    }

    if (isServiceYieldRequest(yielded)) {
      const instance = resolveServiceYield(yielded, injector, hostScope);
      const exposure = yielded.exposure;
      if (collectExposed && exposure) {
        const exposed = exposure.resolve(instance);
        if (exposed !== NOT_EXPOSED) {
          const existing = Object.getOwnPropertyDescriptor(
            collectExposed.record,
            exposure.name,
          );
          if (existing?.enumerable && !exposure.internal) {
            throw new Error(
              `${collectExposed.owner} exposes "${exposure.name}" twice. Rename one exposure or keep it internal with craftPrivate(...).`,
            );
          }
          if (!existing?.enumerable || !exposure.internal) {
            Object.defineProperty(collectExposed.record, exposure.name, {
              configurable: true,
              enumerable: !exposure.internal,
              value: exposed,
              writable: true,
            });
          }
        }
      }
      onServiceResolved?.(instance);
      current = iterator.next(instance);
      continue;
    }

    if (isServiceDependencyAccessRequest(yielded)) {
      current = iterator.next(yielded.resolve());
      continue;
    }

    if (isServiceTrackedDepsRequest(yielded)) {
      // Type-level only: the tracked primitive resolves its own dependencies
      // lazily through the injector. Nothing to do at runtime — except
      // recording the exposure a named primitive carries on the same request.
      if (collectExposed && isExposeRequest(yielded)) {
        const existing = Object.getOwnPropertyDescriptor(
          collectExposed.record,
          yielded.name,
        );
        if (existing?.enumerable) {
          if (collectExposed.onDuplicate)
            collectExposed.onDuplicate(yielded.name);
          else
            throw new Error(
              `${collectExposed.owner} exposes "${yielded.name}" twice. Each named primitive yielded by a craftService is exposed under its name, so names must be unique; rename one, or wrap it in craftPrivate(...) to keep it internal.`,
            );
        }
        Object.defineProperty(collectExposed.record, yielded.name, {
          configurable: true,
          enumerable: true,
          value: yielded.ref,
          writable: true,
        });
      }
      current = iterator.next(undefined);
      continue;
    }

    if (isServiceAppStartRequest(yielded)) {
      if (onAppStartNotSupportedErrorMessage) {
        throw new Error(onAppStartNotSupportedErrorMessage);
      }

      if (appStartHook) {
        throw new Error(multipleAppStartErrorMessage);
      }

      appStartHook = createAppStartHook
        ? createAppStartHook(yielded.run)
        : yielded.run;
      current = iterator.next(undefined);
      continue;
    }

    if (isTemporalAwaitRequest(yielded)) {
      throw new Error(
        'This Craft generator requires the async driver because it yields craftSleep(...).',
      );
    }

    if (isPromiseAwaitRequest(yielded)) {
      throw new Error(
        'This Craft generator requires the async driver because it yields an asynchronous promise.',
      );
    }

    if (guardAwaitNotSupportedErrorMessage && isGuardAwaitRequest(yielded)) {
      throw new Error(guardAwaitNotSupportedErrorMessage);
    }

    // Last chance before the invalid-yield error: a foreign yield a bridge can
    // resolve without suspending (see `setForeignSyncYieldBridge`).
    const bridged = resolveForeignSyncYield(yielded, injector);
    if (bridged) {
      current = iterator.next(bridged.value);
      continue;
    }

    throw new Error(invalidYieldErrorMessage);
  }

  return {
    value: current.value,
    appStartHook,
  };
}

export function isGenerator(
  value: unknown,
): value is Generator<unknown, unknown, unknown> {
  if (
    (typeof value !== 'object' && typeof value !== 'function') ||
    value === null
  )
    return false;
  if (
    typeof value === 'function' &&
    typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] !==
      'function'
  ) {
    return false;
  }
  // The object a generator function of this realm returns: recognized by the
  // prototype every generator shares, without a property lookup that has seen
  // every shape of node, props and row.
  const prototype: unknown = Object.getPrototypeOf(value);
  if (
    prototype !== null &&
    Object.getPrototypeOf(prototype) === GENERATOR_PROTOTYPE
  ) {
    return true;
  }
  return typeof (value as { next?: unknown }).next === 'function';
}

const GENERATOR_PROTOTYPE: unknown = Object.getPrototypeOf(
  Object.getPrototypeOf(
    (function* () {
      return undefined;
    })(),
  ),
);

const GENERATOR_FUNCTION_PROTOTYPE: unknown = Object.getPrototypeOf(
  function* () {
    return undefined;
  },
);

export function isGeneratorFunction(
  value: unknown,
): value is AnyGeneratorFunction {
  if (typeof value !== 'function') return false;
  // The two answers the renderer asks for at every binding: a generator
  // function of this realm, and a plain function, which is not one.
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype === GENERATOR_FUNCTION_PROTOTYPE) return true;
  if (prototype === Function.prototype) {
    // A plain function is one only if it says so itself: by the tag the
    // check below reads, or by a constructor of its own.
    return (
      (value as unknown as Record<symbol, unknown>)[Symbol.toStringTag] ===
        'GeneratorFunction' || value.constructor?.name === 'GeneratorFunction'
    );
  }
  return (
    value.constructor?.name === 'GeneratorFunction' ||
    Object.prototype.toString.call(value) === '[object GeneratorFunction]'
  );
}

// What `executeGeneratorCompatibleFactory` hands to the function below. It is
// read as soon as that function starts, before anything can run in between:
// the injection context opens without a closure per call.
let pendingIterator: Iterator<unknown, unknown, unknown> | undefined;
let pendingInjector: CraftInjector | undefined;
let pendingMessages:
  | {
      invalidYieldErrorMessage: string;
      multipleAppStartErrorMessage: string;
      onAppStartNotSupportedErrorMessage?: string;
      onServiceResolved?: (instance: unknown) => void;
    }
  | undefined;

let pendingOnServiceResolved: ((instance: unknown) => void) | undefined;

function drivePendingGenerator(): unknown {
  const iterator = pendingIterator as Iterator<unknown, unknown, unknown>;
  const injector = pendingInjector as CraftInjector;
  const messages = pendingMessages as NonNullable<typeof pendingMessages>;
  const onServiceResolved = pendingOnServiceResolved;
  pendingIterator = pendingInjector = pendingMessages = undefined;
  pendingOnServiceResolved = undefined;
  // A generator that returns without yielding (an input read, an index read)
  // needs none of the driver.
  const first = iterator.next();
  if (first.done) return first.value;
  return runCraftGenerator({
    iterator: iterator as Generator<unknown, unknown, unknown>,
    injector,
    hostScope: 'function',
    invalidYieldErrorMessage: messages.invalidYieldErrorMessage,
    multipleAppStartErrorMessage: messages.multipleAppStartErrorMessage,
    onAppStartNotSupportedErrorMessage:
      messages.onAppStartNotSupportedErrorMessage,
    onServiceResolved,
    first,
  }).value;
}

export function executeGeneratorCompatibleFactory<
  This,
  Args extends unknown[],
  Result,
>({
  factory,
  thisArg,
  getInjector,
  args,
  invalidYieldErrorMessage,
  multipleAppStartErrorMessage,
  onAppStartNotSupportedErrorMessage,
  onServiceResolved,
  fnAdapter,
}: {
  factory: (this: This, ...args: Args) => Result;
  thisArg: This;
  getInjector: () => CraftInjector;
  args: Args;
  invalidYieldErrorMessage: string;
  multipleAppStartErrorMessage: string;
  onAppStartNotSupportedErrorMessage?: string;
  onServiceResolved?: (instance: unknown) => void;
  /**
   * The adapter `injectFnWrapper()` answers in this injector, when the caller
   * already resolved it.
   */
  fnAdapter?: FnFactoryAdapter;
}): ResolveGeneratorResult<Result> {
  const injector = getInjector();
  // The whole call, plain factories included: `params` is read again from
  // whatever write changed it.
  return injector.run(() =>
    ɵexecuteFactoryIn(
      factory,
      thisArg,
      args,
      injector,
      {
        invalidYieldErrorMessage,
        multipleAppStartErrorMessage,
        onAppStartNotSupportedErrorMessage,
        onServiceResolved,
      },
      fnAdapter,
    ),
  );
}

/**
 * {@link executeGeneratorCompatibleFactory} with positional arguments and one
 * messages object the caller keeps, for hosts that call it at every binding.
 */
export function ɵexecuteFactoryIn<This, Args extends unknown[], Result>(
  factory: (this: This, ...args: Args) => Result,
  thisArg: This,
  args: Args,
  injector: CraftInjector,
  messages: {
    invalidYieldErrorMessage: string;
    multipleAppStartErrorMessage: string;
    onAppStartNotSupportedErrorMessage?: string;
    onServiceResolved?: (instance: unknown) => void;
  },
  fnAdapter?: FnFactoryAdapter,
  /** Replaces `messages.onServiceResolved`, for a callback of this call. */
  onServiceResolved?: (instance: unknown) => void,
): ResolveGeneratorResult<Result> {
  const wrappedFactory =
    fnAdapter === ɵIDENTITY_FN_ADAPTER
      ? factory
      : injector.run(() => (fnAdapter ?? injectFnWrapper())(factory));
  // A reactive facade may project a property named `apply`; invoke its
  // callable target without reading that property from the proxy.
  const result = Reflect.apply(wrappedFactory, thisArg, args);

  if (!isGenerator(result)) {
    return result as ResolveGeneratorResult<Result>;
  }

  pendingIterator = result;
  pendingInjector = injector;
  pendingMessages = messages;
  pendingOnServiceResolved = onServiceResolved ?? messages.onServiceResolved;
  return injector.run(drivePendingGenerator) as ResolveGeneratorResult<Result>;
}

/**
 * Resolves a single non-await craft generator yield (service request, dependency
 * access, or tracked-deps marker) exactly as {@link runCraftGenerator}'s loop
 * does. Returns `{ handled: false }` for anything it does not recognise (e.g. a
 * guard await-request or an app-start request) so the caller can decide how to
 * proceed. Shared with the guard driver, which must resolve these yields itself
 * while intercepting guard await-requests.
 */
export function resolveCraftGeneratorYield(
  yielded: unknown,
  injector: CraftInjector,
  hostScope: ConcreteServiceScope,
): { handled: true; value: unknown } | { handled: false } {
  if (isReactiveReadRequest(yielded)) {
    for (const observer of ɵinjectReactiveReadObservers()) {
      observer({ dependency: yielded.identity });
    }
    ɵnoticeRawPhaseRead(yielded.read);
    return {
      handled: true,
      value: ɵwithActiveReactiveReader(yielded.identity, yielded.read),
    };
  }

  if (isServiceYieldRequest(yielded)) {
    return {
      handled: true,
      value: resolveServiceYield(yielded, injector, hostScope),
    };
  }

  if (isServiceDependencyAccessRequest(yielded)) {
    return { handled: true, value: yielded.resolve() };
  }

  if (isServiceTrackedDepsRequest(yielded)) {
    return { handled: true, value: undefined };
  }

  const bridged = resolveForeignSyncYield(yielded, injector);
  if (bridged) {
    return bridged;
  }

  return { handled: false };
}

function resolveServiceYield(
  request: RuntimeServiceYieldRequest,
  injector: CraftInjector,
  hostScope: ConcreteServiceScope,
): unknown {
  const wrappers = injector.get(
    SERVICE_YIELD_WRAPPER as never,
    [] as readonly ServiceYieldWrapper[],
  );
  const context: ServiceYieldContext = {
    name: request.name,
    providedIn: request.providedIn,
    hostScope,
    injector,
    // `yield* Service()` hands back an instance, not a value: the consumer
    // reads what it needs from it, in the binding that needs it. Built here
    // for the first consumer, a service would otherwise subscribe that
    // consumer (often a whole template) to whatever its body reads, and every
    // change of the service's state would run it again. Provider factories
    // that must stay reactive (`withProviders`) are resolved apart, in a
    // computed of their own.
    resolve: () => untracked(() => request.resolve(injector, hostScope)),
  };

  if (wrappers.length === 0) {
    return context.resolve();
  }

  let wrapped: () => Generator<unknown, unknown, unknown> = function* () {
    return context.resolve();
  };

  for (let index = wrappers.length - 1; index >= 0; index -= 1) {
    const wrapper = wrappers[index]!;
    const next = wrapped;
    wrapped = () =>
      (function* () {
        return yield* wrapper(context, next);
      })();
  }

  return runCraftGenerator({
    iterator: wrapped(),
    injector,
    hostScope,
    invalidYieldErrorMessage:
      'Service yield wrappers can only yield Craft dependencies.',
    multipleAppStartErrorMessage:
      'Service yield wrappers cannot declare multiple app-start hooks.',
    onAppStartNotSupportedErrorMessage:
      'Service yield wrappers cannot declare app-start hooks.',
  }).value;
}

function isServiceYieldRequest(
  value: unknown,
): value is RuntimeServiceYieldRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    SERVICE_YIELD_REQUEST_MARKER in value
  );
}

function isServiceDependencyAccessRequest(
  value: unknown,
): value is RuntimeServiceDependencyAccessRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    SERVICE_DEPENDENCY_ACCESS_MARKER in value
  );
}

export function isServiceAppStartRequest(
  value: unknown,
): value is RuntimeServiceAppStartRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    SERVICE_APP_START_REQUEST_MARKER in value
  );
}

function isExposeRequest(
  value: object,
): value is { name: string; ref: unknown } {
  return CRAFT_EXPOSE_MARKER in value;
}

function isServiceTrackedDepsRequest(
  value: unknown,
): value is RuntimeServiceTrackedDepsRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    SERVICE_TRACKED_DEPS_REQUEST_MARKER in value
  );
}
