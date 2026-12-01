import type { CraftInjector } from './host/craft-injector';
import {
  InjectionToken,
  toCraftProviders,
  type Provider,
} from './host/craft-compat';
import {
  CRAFT_EXPOSE_MARKER,
  isGenerator,
  runCraftGenerator,
  SERVICE_TRACKED_DEPS_REQUEST_MARKER,
} from './craft-generator-runtime';
import { injectFnWrapper, type FnFactoryAdapter } from './fn-wrapper';

/**
 * An insertion is a generator function of the primitive's context. Its API is
 * what it yields, exactly like a `craftService` factory:
 *
 * ```ts
 * const counter = yield* state('counter', 0, function* ({ update, state }) {
 *   yield* craftMethod('increment', () => update((value) => value + 1));
 *   yield* craftComputed('isOdd', function* () {
 *     return (yield* state()) % 2 === 1;
 *   });
 *   yield* on$(reset$, () => set(0)); // a listener: never exposed
 * });
 * ```
 *
 * Every named primitive it yields (`craftMethod`, `craftComputed`, `state`,
 * `source$`, `craftExpose`, …) is exposed under its name, unless wrapped in
 * `craftPrivate(...)`. It never returns a value.
 */
export type InsertionGenerator<Yielded> = Generator<Yielded, void, unknown>;

type InsertionMessages = Readonly<{
  /** Names the insertion owner in errors, e.g. `state("counter")`. */
  owner: string;
  invalidYieldErrorMessage: string;
  multipleAppStartErrorMessage: string;
  onAppStartNotSupportedErrorMessage?: string;
}>;

export function ɵinsertionNotGeneratorError(owner: string): Error {
  return new Error(
    `${owner}: an insertion must be a generator function — function* (context) { yield* craftMethod('name', …); yield* craftComputed('name', …); }. Its API is the named primitives it yields, like a craftService. See the craft-ts/no-insertion-return rule.`,
  );
}

export function ɵinsertionReturnedValueError(owner: string): Error {
  return new Error(
    `${owner}: an insertion returned a value, but an insertion cannot return: its API is the named primitives it yields (craftMethod, craftComputed, craftExpose, …). Remove the return; see the craft-ts/no-insertion-return rule.`,
  );
}

/**
 * Sees every value an insertion yields — its own, and those of what it
 * delegates to (`yield* other(ctx)`, `craftPipe`, typed pipes), which relay
 * them — before the runtime handles it. A primitive uses it to receive a
 * request only it understands, e.g. the per-identifier factories of a query
 * insertion (see `ɵidentifierQueryInsertionRequest`).
 */
export type InsertionYieldObserver = (yielded: unknown) => void;

function observeYields(
  generator: Generator<unknown, unknown, unknown>,
  onYield: InsertionYieldObserver,
): Generator<unknown, unknown, unknown> {
  return (function* () {
    let current = generator.next();
    while (!current.done) {
      onYield(current.value);
      current = generator.next(yield current.value);
    }
    return current.value;
  })();
}

/**
 * Drives an insertion generator and returns what it exposes, keyed by name.
 * The generator runs in `injector`, so the primitives it creates
 * (`craftMethod`, `craftComputed`, …) are tagged under it.
 */
export function ɵcollectInsertionExposures(
  result: unknown,
  injector: CraftInjector,
  messages: InsertionMessages,
  onYield?: InsertionYieldObserver,
): Record<string, unknown> {
  if (!isGenerator(result)) {
    throw ɵinsertionNotGeneratorError(messages.owner);
  }
  const exposed: Record<string, unknown> = {};
  const resolved = injector.run(() =>
    runCraftGenerator({
      iterator: onYield
        ? observeYields(result as Generator<unknown, unknown, unknown>, onYield)
        : result,
      injector,
      hostScope: 'function',
      invalidYieldErrorMessage: messages.invalidYieldErrorMessage,
      multipleAppStartErrorMessage: messages.multipleAppStartErrorMessage,
      onAppStartNotSupportedErrorMessage:
        messages.onAppStartNotSupportedErrorMessage ??
        messages.multipleAppStartErrorMessage,
      collectExposed: { record: exposed, owner: messages.owner },
    }),
  );
  if (resolved.value !== undefined) {
    throw ɵinsertionReturnedValueError(messages.owner);
  }
  return exposed;
}

/**
 * Calls `insertion(...args)` and collects what it exposes (see
 * {@link ɵcollectInsertionExposures}). The generator runs in `injector` (the
 * insertion injector, see {@link ɵcreateInsertionInjector}); the CALL is
 * wrapped by `wrapWith` — the fn-wrapper chain of the injector the primitive
 * was created in, or an adapter already resolved there — so wrappers provided
 * on the primitive itself only see its methods, never the insertion.
 * Defaults to the fn-wrapper chain of `injector`.
 */
export function ɵexecuteInsertion<Args extends unknown[]>(
  insertion: (...args: Args) => unknown,
  args: Args,
  injector: CraftInjector,
  messages: InsertionMessages,
  wrapWith?: FnFactoryAdapter | CraftInjector,
  onYield?: InsertionYieldObserver,
): Record<string, unknown> {
  const adapter: FnFactoryAdapter | undefined =
    wrapWith && isInjector(wrapWith)
      ? wrapWith.run(() => injectFnWrapper())
      : (wrapWith as FnFactoryAdapter | undefined);
  const wrapped = injector.run(() =>
    (adapter ?? injectFnWrapper())(insertion),
  );
  const result = injector.run(() => wrapped(...args));
  return ɵcollectInsertionExposures(result, injector, messages, onYield);
}

function isInjector(value: unknown): value is CraftInjector {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as CraftInjector).get === 'function' &&
    typeof (value as CraftInjector).run === 'function'
  );
}

/**
 * Builds the method runtime context provider (`ɵprovideStateMethodRuntimeContext`,
 * `ɵprovidePrimitiveMethodRuntimeContext`, …) of ONE method. Provided by the
 * insertion injector; read by `craftMethod` when it creates its method injector.
 */
export type InsertionMethodRuntimeContext = (
  method: (...args: never[]) => unknown,
) => Provider;

let insertionMethodRuntimeContextToken:
  | InjectionToken<InsertionMethodRuntimeContext>
  | undefined;

/**
 * Token of {@link InsertionMethodRuntimeContext}. Created on first use: this
 * module is imported by `craftMethod`, early in the core module graph.
 */
export function ɵinsertionMethodRuntimeContextToken(): InjectionToken<InsertionMethodRuntimeContext> {
  return (insertionMethodRuntimeContextToken ??=
    new InjectionToken<InsertionMethodRuntimeContext>(
      'craft-insertion-method-runtime-context',
    ));
}

/**
 * The injector an insertion runs in: the primitive's own (tagged) injector,
 * with no host tag of its own. The `craftMethod`s an insertion yields are
 * created under it, so they are tagged `state:counter / method:increment`,
 * exactly like the methods an insertion used to return.
 *
 * `methodRuntimeContext` builds the primitive's method runtime context for a
 * given method: each `craftMethod` created in the insertion provides it on its
 * own method injector (with its own source), so the fn-wrappers of that method
 * resolve it — while the insertion itself never sees it.
 */
export function ɵcreateInsertionInjector<Parent extends CraftInjector>(
  parent: Parent,
  methodRuntimeContext?: InsertionMethodRuntimeContext,
): Parent {
  if (!methodRuntimeContext) return parent;
  return parent.createChild(
    toCraftProviders([
      {
        provide: ɵinsertionMethodRuntimeContextToken(),
        useValue: methodRuntimeContext,
      },
    ]),
  ) as Parent;
}

/** The request a named primitive yields to expose `ref` under `name`. */
export function ɵinsertionExposeRequest(name: string, ref: unknown): unknown {
  return {
    [SERVICE_TRACKED_DEPS_REQUEST_MARKER]: true,
    [CRAFT_EXPOSE_MARKER]: true,
    providedIn: 'global',
    resolve: () => undefined,
    name,
    ref,
  };
}
