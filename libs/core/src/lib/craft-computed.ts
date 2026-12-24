import {
  assertInCraftContext,
  DestroyRef,
  inject,
  CraftInjector,
  runInCraftContext,
  type CreateComputedOptions,
  type Signal,
} from './host/craft-compat';
import { craftComputed as createCraftComputed } from './host/craft-signal';
import type {
  ServiceHelperDependencies,
  ServiceDependencyMapFromYielded,
} from './craft-service';
import { ɵcreateHostTaggedInjector, ɵHOST_TAG_LIST } from './craft-service';
import {
  isGeneratorFunction,
  runCraftGenerator,
} from './craft-generator-runtime';
import type { ExtractCraftGenExceptions } from './craft-gen';
import { ɵtrackSettledReads } from './craft-settled';
import type {
  CraftSettledBrand,
  CraftSettledReadMarkers,
  SettledOriginsOf,
  WithSettledOrigins,
  ExtractCraftPendingSources,
  ExtractCraftReloadSources,
  ExtractCraftIdleSources,
  ExtractCraftDataSources,
} from './craft-settled';
import { ɵinjectAppSnapshotRegistry } from './take-app-snapshot';
import {
  createNamedPrimitiveGen,
  type NamedCraftPrimitiveGen,
} from './craft-primitive-gen';
import {
  createYieldableReactiveValue,
  REACTIVE_DEPENDENCIES,
  type ReactiveDependencyMapFromYielded,
  ɵactiveReactiveReader,
  type YieldableReactiveValue,
} from './reactive-read';

const createComputedWithOptions = createCraftComputed as unknown as <T>(
  computation: () => T,
  options?: CreateComputedOptions<T>,
) => Signal<T>;

type CraftComputedGenerator<This, Yielded, T> = (
  this: This,
) => Generator<Yielded, T, unknown>;

/**
 * A computation that read a `settledValue` through `yield* settled(...)` inherits
 * its source's two obligations: the async source must be answered by an
 * `asyncStateNode`, and its exceptions by a `catchNode`. Both travel as the
 * {@link CraftSettledBrand} of the resulting signal, so a template rendering it
 * is checked exactly as if it rendered the `settledValue` itself.
 *
 * Computations with no async dependency keep their previous exact type.
 */
type SettledBrandFromYielded<Yielded> = [
  ExtractCraftPendingSources<Yielded>,
] extends [never]
  ? {}
  : CraftSettledBrand<
      ExtractCraftPendingSources<Yielded>,
      ExtractCraftGenExceptions<Yielded>,
      ExtractCraftReloadSources<Yielded>,
      ExtractCraftIdleSources<Yielded>,
      never,
      ExtractCraftDataSources<Yielded>
    > &
      WithSettledOrigins<SettledOriginsOf<Yielded>>;

export type TrackedCraftComputed<
  Name extends string,
  T,
  Yielded,
> = YieldableReactiveValue<
  T,
  Name,
  [ExtractCraftPendingSources<Yielded>] extends [never]
    ? never
    : CraftSettledReadMarkers<
        ExtractCraftPendingSources<Yielded>,
        ExtractCraftGenExceptions<Yielded>,
        ExtractCraftReloadSources<Yielded>,
        ExtractCraftIdleSources<Yielded>,
        SettledOriginsOf<Yielded>,
        ExtractCraftDataSources<Yielded>
      >
> &
  ServiceHelperDependencies<ServiceDependencyMapFromYielded<Yielded>> &
  ([ReactiveDependencyMapFromYielded<Yielded>] extends [never]
    ? {}
    : {
        readonly [REACTIVE_DEPENDENCIES]?: ReactiveDependencyMapFromYielded<Yielded>;
      }) &
  SettledBrandFromYielded<Yielded>;

/**
 * A named computed signal, created eagerly and consumed like every craft
 * primitive — `yield*` inside a generator host, `craftUse(...)` in a class
 * field. Inside a `craftService` it is exposed under its name (unless wrapped
 * in `craftPrivate`).
 *
 * ```ts
 * const fullName = yield* craftComputed('fullName', function* () {
 *   return `${yield* firstName} ${yield* lastName}`;
 * });
 * ```
 */
// Host-bound forms — `craftComputed('name', this, function* () { ... })` — bind
// `this` inside the factory (and the computation it returns) to the given host,
// so a class-field initializer can read instance state (mirrors `craftMethod`).
// Without a host, a `function*` factory is called with `this = undefined`.
// The generator overloads must come first: a generator function also matches
// `() => T` (with `T` inferred as the whole `Generator<...>`), so the plain
// overload would otherwise win and type the signal as `Signal<Generator<...>>`.
export function craftComputed<Name extends string, This, Yielded, T>(
  name: Name,
  host: This,
  factory: CraftComputedGenerator<This, Yielded, T>,
  options?: CreateComputedOptions<T>,
): NamedCraftPrimitiveGen<Name, TrackedCraftComputed<Name, T, Yielded>>;
export function craftComputed<Name extends string, Yielded, T>(
  name: Name,
  factory: CraftComputedGenerator<void, Yielded, T>,
  options?: CreateComputedOptions<T>,
): NamedCraftPrimitiveGen<Name, TrackedCraftComputed<Name, T, Yielded>>;
export function craftComputed<Name extends string, This, T>(
  name: Name,
  host: This,
  computation: (this: This) => T,
  options?: CreateComputedOptions<T>,
): NamedCraftPrimitiveGen<Name, TrackedCraftComputed<Name, T, never>>;
export function craftComputed<Name extends string, T>(
  name: Name,
  computation: () => T,
  options?: CreateComputedOptions<T>,
): NamedCraftPrimitiveGen<Name, TrackedCraftComputed<Name, T, never>>;
export function craftComputed<T>(
  name: string,
  hostOrComputation: unknown,
  factoryOrOptions?: unknown,
  maybeOptions?: CreateComputedOptions<T>,
): NamedCraftPrimitiveGen<string, TrackedCraftComputed<string, T, unknown>> {
  // The host form is recognized by its 3rd argument being the factory —
  // `options` is never a function.
  const hasHost = typeof factoryOrOptions === 'function';
  const host = hasHost ? hostOrComputation : undefined;
  const computationOrFactory = (
    hasHost ? factoryOrOptions : hostOrComputation
  ) as ((this: unknown) => T) | CraftComputedGenerator<unknown, unknown, T>;
  const options = (hasHost ? maybeOptions : factoryOrOptions) as
    | CreateComputedOptions<T>
    | undefined;

  assertInCraftContext(craftComputed);
  const injector = inject(CraftInjector);
  const computedInjector = ɵcreateHostTaggedInjector(
    injector,
    `computed:${name}`,
  );

  let evaluate: () => T;
  if (isGeneratorFunction(computationOrFactory)) {
    evaluate = () =>
      runInCraftContext(computedInjector, () => {
        const iterator = (
          computationOrFactory as CraftComputedGenerator<unknown, unknown, T>
        ).call(host);
        return runCraftGenerator({
          iterator,
          injector: computedInjector,
          hostScope: 'function',
          invalidYieldErrorMessage:
            'craftComputed generators can only yield Craft dependencies and reactive read requests; received an unknown yield.',
          multipleAppStartErrorMessage:
            'craftComputed generators cannot declare onAppStart(...) more than once.',
          onAppStartNotSupportedErrorMessage:
            'craftComputed(...) does not support onAppStart(...). Use onAppStart(...) only inside craftService({ appStart: true }, ...) generators.',
          reactiveReader: ɵactiveReactiveReader() ?? {
            name,
            computed: name,
            path: name,
          },
        }).value as T;
      });
  } else {
    const computation = computationOrFactory as (this: unknown) => T;
    // Evaluated lazily, by whoever reads it: like a generator, a plain
    // computation answers from its owner's injector.
    evaluate = () =>
      runInCraftContext(computedInjector, () => computation.call(host));
  }

  // Keep a single reactive computation. Only the settled read notices need
  // replay when a second template binding consumes its cached result.
  const result = ɵtrackSettledReads(evaluate, (compute) =>
    createComputedWithOptions(compute, options),
  );

  const registry = ɵinjectAppSnapshotRegistry();
  if (registry) {
    const sig = result;
    const from = computedInjector.get(ɵHOST_TAG_LIST, null) ?? [];
    const destroyRef = computedInjector.get(DestroyRef, null);
    if (destroyRef) {
      registry.registerSnapshotReader(
        name,
        from,
        () => {
          let stateSnapshot: unknown;
          try {
            stateSnapshot = sig();
          } catch (error) {
            stateSnapshot = {
              error: error instanceof Error ? error.message : String(error),
            };
          }
          return stateSnapshot;
        },
        destroyRef,
      );
    }
  }

  return createNamedPrimitiveGen(
    name,
    createYieldableReactiveValue(result, name, {
      computed: name,
      path: name,
    }) as unknown as TrackedCraftComputed<string, T, unknown>,
    { markMembers: false },
  );
}
