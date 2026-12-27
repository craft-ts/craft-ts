import type { RuntimePromiseAwaitRequest } from './craft-generator-runtime';
import type { RuntimeTemporalAwaitRequest } from './temporal-runtime';
import {
  assertInCraftContext,
  inject,
  CraftInjector,
  Provider,
  runInCraftContext,
} from './host/craft-compat';
import type {
  BrandedServiceProvider,
  ServiceHelperDependencies,
  ServiceDependencyMapFromYielded,
} from './craft-service';
import { ɵcreateHostTaggedInjector } from './craft-service';
import { isGenerator, runCraftGenerator } from './craft-generator-runtime';
import { injectFnWrapper } from './fn-wrapper';
import { ɵregisterCraftReplayMethod } from './craft-method-replay-registry';
import { ɵinsertionMethodRuntimeContextToken } from './insertion-runtime';
import {
  CRAFT_METHOD,
  markCraftMethod,
  markYieldableMethod,
  markYieldableValue,
  YIELDABLE_METHOD,
} from './yieldable';
import { YIELDABLE_VALUE } from './reactive-read';
import {
  createLazyNamedPrimitiveGen,
  type PipeableNamedCraftPrimitiveGen,
} from './craft-primitive-gen';

type CraftMethodNameOf<Config> = Config extends string
  ? Config
  : Config extends { readonly name: infer Name extends string }
    ? Name
    : string;

type CraftMethodGenerator<This, Args extends unknown[], Yielded, Result> = (
  this: This,
  ...args: Args
) => Generator<Yielded, Result, unknown>;

export type CraftMethodWithReceiver<This, Args extends unknown[], Result> = (
  this: This,
  ...args: Args
) => Result;

export type CraftMethodWithoutReceiver<Args extends unknown[], Result> = (
  ...args: Args
) => Result;

/**
 * A `craftMethod` body runs to its end at once: a wait in it (`craftAwait`,
 * `craftSleep`, or a helper that waits) would only fail when called.
 */
type RefuseWait<Yielded> = 0 extends 1 & Yielded
  ? // Untyped yields prove nothing either way.
    unknown
  : [
        Extract<
          Yielded,
          RuntimePromiseAwaitRequest | RuntimeTemporalAwaitRequest
        >,
      ] extends [never]
    ? unknown
    : 'ERROR: a craftMethod is synchronous — move craftAwait / craftSleep into a craftGen';

type CraftMethodNameConfig<Name extends string> = Name;

type CraftMethodConfigName<Config> = Config extends string
  ? Config
  : Config extends { name: infer Name extends string }
    ? Name
    : string;

type CraftMethodConfigProviderNames<Config> = Config extends {
  providers: readonly (infer P)[];
}
  ? P extends BrandedServiceProvider<infer N, any, any>
    ? N
    : never
  : never;

type SatisfyDependencies<Deps, SatisfiedNames extends string> = {
  [K in keyof Deps as K extends SatisfiedNames ? never : K]: Deps[K];
};

export type TrackedCraftMethod<
  Callable,
  Yielded,
  Config = never,
  Name extends string = CraftMethodNameOf<Config>,
> = Callable &
  CraftMethodBrand<
    Name,
    Yielded,
    [CraftMethodConfigProviderNames<Config>] extends [never]
      ? ServiceDependencyMapFromYielded<Yielded>
      : SatisfyDependencies<
          ServiceDependencyMapFromYielded<Yielded>,
          CraftMethodConfigProviderNames<Config>
        >
  >;

/**
 * What `craftMethod` adds to the callable. An interface, so the declaration
 * file of a library built on Craft names it instead of spelling out its
 * `unique symbol` keys.
 */
export interface CraftMethodBrand<Name extends string, Yielded, Dependencies>
  extends ServiceHelperDependencies<Dependencies> {
  // The name travels with the method: a template binding is how a reader finds
  // out which member of a service it is looking at.
  readonly [YIELDABLE_VALUE]: Name;
  // Named like a reader, but a shortcut call runs it.
  readonly [CRAFT_METHOD]: true;
  readonly [YIELDABLE_METHOD]: YieldableMethodYields<Yielded>;
}

/** The yields a craft method carries, at the type level only. */
export interface YieldableMethodYields<Yielded> {
  readonly yielded?: Yielded;
}

export function craftMethod<
  Name extends string,
  This,
  Args extends unknown[],
  Yielded,
  Result,
  Config extends CraftMethodNameConfig<Name> = Name,
>(
  name: Config,
  factory: CraftMethodGenerator<This, Args, Yielded, Result> &
    RefuseWait<Yielded>,
): PipeableNamedCraftPrimitiveGen<
  CraftMethodConfigName<Config>,
  TrackedCraftMethod<
    CraftMethodWithReceiver<This, Args, Result>,
    Yielded,
    Config
  >
>;
export function craftMethod<
  Name extends string,
  This,
  Args extends unknown[],
  Yielded,
  Result,
  Config extends CraftMethodNameConfig<Name> = Name,
>(
  name: Config,
  self: This,
  factory: CraftMethodGenerator<This, Args, Yielded, Result> &
    RefuseWait<Yielded>,
): PipeableNamedCraftPrimitiveGen<
  CraftMethodConfigName<Config>,
  TrackedCraftMethod<CraftMethodWithoutReceiver<Args, Result>, Yielded, Config>
>;
/**
 * A synchronous method — typically one an insertion exposes:
 * `yield* craftMethod('select', (id: string) => …)`. It runs in its own
 * `method:<name>` injector, exactly like the generator form.
 */
export function craftMethod<
  Name extends string,
  Args extends unknown[],
  Result,
  Config extends CraftMethodNameConfig<Name> = Name,
>(
  name: Config,
  method: ((...args: Args) => Result) &
    // A generator that waits is refused above; without this it would be taken
    // here for a plain method returning its generator.
    RefuseWait<
      Result extends Generator<infer Wait, unknown, unknown> ? Wait : never
    >,
): PipeableNamedCraftPrimitiveGen<
  CraftMethodConfigName<Config>,
  TrackedCraftMethod<CraftMethodWithoutReceiver<Args, Result>, never, Config>
>;
export function craftMethod<This, Args extends unknown[], Yielded, Result>(
  nameOrConfig: CraftMethodNameConfig<string>,
  selfOrFactory: This | CraftMethodGenerator<This, Args, Yielded, Result>,
  maybeFactory?: CraftMethodGenerator<This, Args, Yielded, Result>,
): Generator<unknown, unknown, unknown> {
  const resolvedName = nameOrConfig;
  return createLazyNamedPrimitiveGen(
    resolvedName,
    (scopeProviders) =>
      createCraftMethodRef(
        resolvedName,
        scopeProviders,
        selfOrFactory,
        maybeFactory,
      ),
    { markMembers: false },
  );
}

function createCraftMethodRef<This, Args extends unknown[], Yielded, Result>(
  resolvedName: string,
  scopeProviders: readonly Provider[],
  selfOrFactory: This | CraftMethodGenerator<This, Args, Yielded, Result>,
  maybeFactory?: CraftMethodGenerator<This, Args, Yielded, Result>,
): unknown {
  assertInCraftContext(craftMethod);
  const injector = inject(CraftInjector);
  // Created in an insertion: the method carries its primitive's runtime
  // context (`injectStateMethodRuntimeContext()`, …) on its own injector.
  const insertionRuntimeContext = injector.get(
    ɵinsertionMethodRuntimeContextToken(),
    null,
  );
  const extraProviders = [
    ...(insertionRuntimeContext
      ? [
          insertionRuntimeContext(
            (maybeFactory ?? selfOrFactory) as (...args: never[]) => unknown,
          ),
        ]
      : []),
    ...scopeProviders,
  ];
  const methodInjector = ɵcreateHostTaggedInjector(
    injector,
    `method:${resolvedName}`,
    extraProviders,
  );
  // Wrapped INSIDE the method injector: wrap observers resolve the method's
  // providers (its runtime context included) when they see the factory.
  const wrapFn = <Factory extends (...args: never[]) => unknown>(
    factory: Factory,
  ): Factory =>
    runInCraftContext(methodInjector, () => injectFnWrapper()(factory));

  if (maybeFactory) {
    const self = selfOrFactory as This;
    const factory = wrapFn(maybeFactory);
    const callable = (...args: Args) =>
      executeCraftMethod(factory, methodInjector, self, args);
    ɵregisterCraftReplayMethod(methodInjector, (_receiver, args) =>
      callable(...(args as Args)),
    );

    return markYieldableValue(
      markYieldableMethod(
        markCraftMethod(callable) as TrackedCraftMethod<
          CraftMethodWithoutReceiver<Args, Result>,
          Yielded
        >,
      ),
      resolvedName,
    );
  }

  const factory = wrapFn(
    selfOrFactory as CraftMethodGenerator<This, Args, Yielded, Result>,
  );
  const callable = function (this: This, ...args: Args) {
    return executeCraftMethod(factory, methodInjector, this, args);
  };
  ɵregisterCraftReplayMethod(methodInjector, (receiver, args) =>
    callable.apply(receiver as This, args as Args),
  );

  return markYieldableValue(
    markYieldableMethod(
      markCraftMethod(callable) as TrackedCraftMethod<
        CraftMethodWithReceiver<This, Args, Result>,
        Yielded
      >,
    ),
    resolvedName,
  );
}

function executeCraftMethod<This, Args extends unknown[], Yielded, Result>(
  factory: CraftMethodGenerator<This, Args, Yielded, Result>,
  injector: CraftInjector,
  self: This,
  args: Args,
): Result {
  return runInCraftContext(injector, () => {
    const result = factory.apply(self, args);

    if (!isGenerator(result)) {
      return result;
    }

    return runCraftGenerator({
      iterator: result,
      injector,
      hostScope: 'function',
      invalidYieldErrorMessage:
        'craftMethod generators can only yield craftService dependencies or exposed dependency helpers.',
      multipleAppStartErrorMessage:
        'craftMethod generators cannot declare onAppStart(...) more than once.',
      onAppStartNotSupportedErrorMessage:
        'craftMethod(...) does not support onAppStart(...). Use onAppStart(...) only inside craftService({ appStart: true }, ...) generators.',
    }).value as Result;
  });
}
