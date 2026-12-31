import {
  assertInCraftContext,
  DestroyRef,
  inject,
  CraftInjector,
  isSignal,
  isWritableSignal,
  runInCraftContext,
  type Provider,
  Signal,
  WritableSignal,
  untracked,
} from './host/craft-compat';

import {
  craftComputed,
  craftLinkedSignal,
  craftSignal,
  isCraftSignal,
  type CraftSignal,
  type CraftWritableSignal,
} from './host/craft-signal';
import {
  InsertionsStateFactory,
  InsertionStateFactoryContext,
} from './query.core';
import {
  createNamedPrimitiveGen,
  createLazyNamedPrimitiveGen,
  createPrimitiveGen,
  type CraftPrimitiveGen,
  type PipeableNamedCraftPrimitiveGen,
  type RefuseReservedMembers,
  type ShortcutReservedMemberName,
} from './craft-primitive-gen';
import { isGenerator, runCraftGenerator } from './craft-generator-runtime';
import { injectFnWrapper } from './fn-wrapper';
import { ɵcreateHostTaggedInjector, ɵHOST_TAG_LIST } from './craft-service';
import type {
  BrandedServiceProvider,
  CompleteServiceDependencyMapFromYielded,
  MergeServiceDependencyMaps,
  ServiceHelperDependencies,
  ServiceDependencyMapFromValues,
} from './craft-service';
import {
  InsertionSnapshotRegistry,
  provideInsertionSnapshotRegistry,
  ɵinjectAppSnapshotRegistry,
  ɵinjectAppSnapshotRegistryIn,
  triggerAndCollectInsertions,
} from './take-app-snapshot';
import { Source$ as SourceDollarType } from './source$';
import { MergeObject } from './util/types/util.type';
import { FilterSource, IsEmptyObject } from './util/util.type';
import { isHiddenSourceExposure } from './util/util';
import { ɵprovideStateMethodRuntimeContext } from './state-method-runtime-context';
import { ɵregisterCraftPrimitive } from './craft-primitive-registry';
import { ɵregisterCraftReplayMethod } from './craft-method-replay-registry';
import type { InsertionOutputs } from './craft-primitive-gen';
import {
  ɵcreateInsertionInjector,
  ɵexecuteInsertion,
} from './insertion-runtime';
import {
  createYieldableInsertionMethod,
  isCraftMethod,
  isNonYieldableInsertionMethod,
  markYieldableValue,
  yieldableInvocation,
  type BrandReactiveProperties,
  type YieldableInsertionMethods,
} from './yieldable';
import type {
  StandardSchemaV1InferInput,
  StandardSchemaV1InferOutput,
} from './standard-schema';
import {
  decideSchemaValidation,
  type CraftSchema,
  type SchemaValidationOperation,
  type SchemaValidationPolicy,
  type SchemaValidationStage,
  parseSchema,
  useSchemaValidationPolicy,
} from './schema-validation';
import type { AnyCraftException } from './craft-exception';
import {
  createYieldableReactiveFacade,
  createYieldableReactiveValue,
  createDeepYieldableReactiveValue,
  deepYieldable,
  getDeepYieldablePropertyInsertions,
  hasDeepYieldableRootInsertion,
  DEEP_YIELDABLE_INSERTION,
  DEEP_YIELDABLE_PROPERTY_INSERTION,
  isYieldableReactiveValue,
  rawReactiveValue,
  nameInsertedReactiveValue,
  RAW_REACTIVE_VALUE,
  type DeepYieldableReactiveValue,
  type DeepYieldableReaderOf,
  type YieldableReactiveValue,
} from './reactive-read';
import { assignMembers } from './util/assign-members';

type ResolveGeneratorResult<Result> =
  Result extends Generator<any, infer Output, unknown> ? Output : Result;

type Source$Method<SourceType> = [SourceType] extends [void]
  ? () => Generator<never, void, unknown>
  : (value: SourceType) => Generator<never, void, unknown>;

type AnyGeneratorFunction = (
  ...args: never[]
) => Generator<unknown, unknown, unknown>;

const createLinkedSignalWithOptions = craftLinkedSignal as unknown as <
  T,
>(options: {
  source: () => unknown;
  computation: () => T;
  equal?: (a: T, b: T) => boolean;
}) => CraftWritableSignal<T>;

/** A `source$` an insertion exposes: emitted through a yieldable method. */
type ExposedSource$<SourceType> = {
  emit: (value: SourceType) => unknown;
  subscribe: (callback: (value: SourceType) => void) => unknown;
};

export type ExposedStateInsertions<Insertions> = YieldableInsertionMethods<
  MergeObject<
    IsEmptyObject<Insertions> extends true ? {} : FilterSource<Insertions>,
    {
      [K in keyof FilterSource<Insertions> as FilterSource<Insertions>[K] extends ExposedSource$<any>
        ? K
        : never]: FilterSource<Insertions>[K] extends ExposedSource$<
        infer SourceType
      >
        ? Source$Method<SourceType>
        : never;
    }
  >
>;

type StateReader<
  StateType,
  Insertions,
  Deep extends boolean = false,
  Name extends string = string,
> = Deep extends true
  ? DeepYieldableReaderOf<YieldableReactiveValue<StateType, Name>>
  : Insertions extends {
        readonly [DEEP_YIELDABLE_PROPERTY_INSERTION]: string;
      }
    ? YieldableReactiveValue<StateType, Name>
    : Insertions extends {
          readonly [DEEP_YIELDABLE_INSERTION]: true;
        }
      ? DeepYieldableReaderOf<YieldableReactiveValue<StateType, Name>>
      : YieldableReactiveValue<StateType, Name>;

type StateDeepYieldablePropertyOutput<StateType, Insertions> =
  DeepYieldablePropertyOf<Insertions> extends infer Property extends string
    ? [StateType] extends [Record<Property, infer Value>]
      ? {
          readonly [Name in `deepYieldable${Capitalize<Property>}`]: DeepYieldableReactiveValue<
            Value,
            Name
          >;
        }
      : {}
    : {};

type DeepYieldablePropertyOf<Insertions> = Insertions extends {
  readonly [DEEP_YIELDABLE_PROPERTY_INSERTION]: infer Property extends string;
}
  ? Property
  : Insertions extends (...args: any[]) => infer Result
    ? Result extends {
        readonly [DEEP_YIELDABLE_PROPERTY_INSERTION]: infer Property extends
          string;
      }
      ? Property
      : never
    : never;

export type StateOutput<
  StateType,
  Insertions,
  Dependencies = {},
  HasSchema extends boolean = false,
  Deep extends boolean = false,
  Name extends string = string,
> = HasSchema extends true
  ? MergeObject<
      StateReader<StateType, Insertions, Deep, Name>,
      MergeObject<
        BrandReactiveProperties<ExposedStateInsertions<Insertions>>,
        MergeObject<
          StateDeepYieldablePropertyOutput<StateType, Insertions>,
          {
            readonly hasSchema: YieldableReactiveValue<true, 'hasSchema'>;
            readonly hasException: YieldableReactiveValue<
              boolean,
              'hasException'
            >;
            readonly exceptions: YieldableReactiveValue<
              {
                list: AnyCraftException[];
                parse: { state?: AnyCraftException };
              },
              'exceptions'
            >;
          } & ServiceHelperDependencies<Dependencies>
        >
      >
    >
  : MergeObject<
      StateReader<StateType, Insertions, Deep, Name>,
      MergeObject<
        BrandReactiveProperties<ExposedStateInsertions<Insertions>>,
        MergeObject<
          StateDeepYieldablePropertyOutput<StateType, Insertions>,
          ServiceHelperDependencies<Dependencies>
        >
      >
    >;

export type StateSchemaConfig<Schema extends CraftSchema> = {
  readonly $self:
    | StandardSchemaV1InferInput<Schema>
    | Signal<StandardSchemaV1InferInput<Schema>>;
  readonly schema: Schema;
  readonly schemaValidationPolicy?: SchemaValidationPolicy;
};

type StateConfig<State> = State | Signal<State> | CraftSignal<State>;
type StateGeneratorFactory<State, Yielded = never> = () => Generator<
  Yielded,
  StateConfig<State>,
  unknown
>;
type ResolvedStateType<StateInput> = StateInput extends {
  readonly $self: infer V;
}
  ? ResolvedStateType<V>
  : StateInput extends Signal<infer State>
    ? State
    : StateInput extends CraftSignal<infer State>
      ? State
      : StateInput extends (
            ...args: any[]
          ) => Generator<any, infer Output, unknown>
        ? ResolvedStateType<Output>
        : StateInput;
type StateConfigYielded<StateInput> = StateInput extends {
  readonly $self: infer V;
}
  ? StateConfigYielded<V>
  : StateInput extends (
        ...args: any[]
      ) => Generator<infer Yielded, any, unknown>
    ? Yielded
    : never;
type StateTrackedDependencies<
  StateInput = never,
  InsertionsYielded = never,
  Insertions = never,
> = MergeServiceDependencyMaps<
  CompleteServiceDependencyMapFromYielded<
    StateConfigYielded<StateInput> | InsertionsYielded
  >,
  ServiceDependencyMapFromValues<Insertions>
>;

/** A state sets the last three itself, over a member of the same name. */
type ReservedStateMemberName =
  | ShortcutReservedMemberName
  | 'exceptions'
  | 'hasException'
  | 'hasSchema';

/** `never` for `any`, so that an overload taking `T & NotAny<T>` refuses it. */
type NotAny<T> = 0 extends 1 & T ? never : unknown;

const STATE_INVALID_YIELD_ERROR_MESSAGE =
  'state generators can only yield craftService dependencies or exposed dependency helpers.';
const STATE_APP_START_ERROR_MESSAGE =
  'state generators do not support onAppStart(...).';

function isSource$(value: unknown): value is SourceDollarType<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'emit' in value &&
    typeof (value as SourceDollarType<unknown>).emit === 'function' &&
    'subscribe' in value &&
    typeof (value as SourceDollarType<unknown>).subscribe === 'function'
  );
}

function isGeneratorFunction(value: unknown): value is AnyGeneratorFunction {
  return (
    typeof value === 'function' &&
    (value.constructor?.name === 'GeneratorFunction' ||
      Object.prototype.toString.call(value) === '[object GeneratorFunction]')
  );
}

function executeStateFactory<This, Args extends unknown[], Result>(
  factory: (this: This, ...args: Args) => Result,
  thisArg: This,
  getInjector: () => CraftInjector,
  ...args: Args
): ResolveGeneratorResult<Result> {
  const injector = getInjector();
  const wrappedFactory = runInCraftContext(injector, () =>
    injectFnWrapper()(factory),
  );
  const result = wrappedFactory.apply(thisArg, args);

  if (!isGenerator(result)) {
    return result as ResolveGeneratorResult<Result>;
  }

  return runInCraftContext(injector, () => {
    return runCraftGenerator({
      iterator: result,
      injector,
      hostScope: 'function',
      invalidYieldErrorMessage: STATE_INVALID_YIELD_ERROR_MESSAGE,
      multipleAppStartErrorMessage: STATE_APP_START_ERROR_MESSAGE,
      onAppStartNotSupportedErrorMessage: STATE_APP_START_ERROR_MESSAGE,
    }).value as ResolveGeneratorResult<Result>;
  });
}

/**
 * Creates a signal state with an optional insertion for adding methods and computed properties.
 *
 * The `state` function allows you to create a Signal-based state that can be extended with custom
 * methods and properties through an insertion. The insertion is a generator function receiving a
 * context object with `state`, `set` and `update` methods; its API is the named primitives it
 * yields (`craftMethod`, `craftComputed`, `source$`, `craftExpose`, …), like a craftService.
 * Compose several insertions with `insertStatePipe(insertion1, insertion2)`.
 *
 * @remarks
 * Pass a Craft signal value (e.g. `craftSignal` or `craftLinkedSignal`) when
 * deriving state from another reactive value.
 *
 * @param name - The state name. Used for host tagging and reactive branding
 * (`const counter = yield* state('counter', 0)`) and as the injector host
 * tag (`state:counter`), so the state is precisely locatable in snapshots and logs.
 * @param stateConfig - The initial state value or a Signal (e.g., linkedSignal)
 * @param insertion1 - Optional single insertion factory to extend the state with methods and properties
 * @returns A single-use primitive generator resolving to the state Signal
 * merged with all insertion properties
 * and methods. Consume it with `yield*`
 * inside a generator host (craftService factory, craftGen, …) or with
 * `craftUse(...)` elsewhere (typically a component field).
 *
 * @example
 * // Simple state with a primitive value (component field)
 * const counter = craftUse(state('counter', 0));
 * console.log(counter()); // 0
 *
 * @example
 * // Inside a craftService generator factory
 * const { Counter } = craftService(
 *   { name: 'Counter', providedIn: 'global' },
 *   function* () {
 *     yield* state('counter', 0);
 *   },
 * );
 *
 * @example
 * // State with a computed
 * const origin = signal(5);
 * const doubled = craftUse(state('doubled', computed(() => origin() * 2)));
 * console.log(doubled()); // 10
 *
 * @example
 * // State with insertions to add methods (Method-based)
 * const origin = signal(5);
 * const counter = craftUse(state(
 *   'counter',
 *   computed(() => origin() * 2),
 *   function* ({ update, set }) {
 *     yield* craftMethod('increment', () => update((current) => current + 1));
 *     yield* craftMethod('reset', () => set(0));
 *   },
 * ));
 * console.log(counter()); // 10
 * craftUse(counter.increment());
 * console.log(counter()); // 11
 * craftUse(counter.reset());
 * console.log(counter()); // 0
 *
 * @example
 * // State with multiple insertions, composed with insertStatePipe
 * const origin = signal(5);
 * const counterDouble = craftUse(state(
 *   'counterDouble',
 *   computed(() => origin() * 2),
 *   insertStatePipe(
 *     function* ({ update, set }) {
 *       yield* craftMethod('increment', () => update((current) => current + 1));
 *       yield* craftMethod('reset', () => set(0));
 *     },
 *     function* ({ state }) {
 *       yield* craftComputed('isOdd', function* () {
 *         return (yield* state()) % 2 === 1;
 *       });
 *     },
 *   ),
 * ));
 * console.log(counterDouble()); // 10
 * console.log(craftUse(counterDouble.isOdd())); // false
 * craftUse(counterDouble.increment());
 * console.log(counterDouble()); // 11
 * console.log(craftUse(counterDouble.isOdd())); // true
 *
 * @example
 * // State with source binding (Event-based)
 * const increment = source$('increment');
 * const reset = source$('reset');
 * const myState = craftUse(state('myState', 0, function* ({ update, set }) {
 *   yield* on$(increment, () => update((value) => value + 1));
 *   yield* on$(reset, () => set(0));
 * }));
 * console.log(myState()); // 0
 * // Note: on$ listeners are never exposed on myState, only used internally
 * increment.emit();
 * console.log(myState()); // 1
 * reset.emit();
 * console.log(myState()); // 0
 */
/**
 * `providers` moved to `.pipe(withProviders(...))`: a `$self` config that still
 * carries them is rejected here, instead of silently ignoring them.
 *
 * An `any` config (`import.meta.env['X'] ?? 'default'`) matches every shape:
 * it must reach the regular overloads, not this one.
 */
export function state<
  Name extends string,
  StateInput extends {
    readonly $self: unknown;
    readonly providers: unknown;
  },
>(
  name: Name,
  stateConfig: StateInput & NotAny<StateInput>,
  ...insertions: unknown[]
): 'ERROR: state({ $self, providers }) — pass the providers with .pipe(withProviders(() => [...]))';
export function state<
  StateInput extends {
    readonly $self: unknown;
    readonly providers: unknown;
  },
>(
  stateConfig: StateInput & NotAny<StateInput>,
): 'ERROR: state({ $self, providers }) — pass the providers with .pipe(withProviders(() => [...]))';
export function state<StateInput>(
  stateConfig: StateInput,
): CraftPrimitiveGen<
  StateOutput<
    ResolvedStateType<StateInput>,
    {},
    StateTrackedDependencies<StateInput>
  >
>;
export function state<Name extends string, Schema extends CraftSchema>(
  name: Name,
  stateConfig: StateSchemaConfig<Schema>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  StateOutput<StandardSchemaV1InferOutput<Schema>, {}, {}, true, false, Name>
>;
export function state<Name extends string, StateInput>(
  name: Name,
  stateConfig: StateInput,
): PipeableNamedCraftPrimitiveGen<
  Name,
  StateOutput<
    ResolvedStateType<StateInput>,
    {},
    StateTrackedDependencies<StateInput>,
    false,
    false,
    Name
  >
>;
export function state<
  Name extends string,
  Schema extends CraftSchema,
  Insertion1Yielded = never,
>(
  name: Name,
  stateConfig: StateSchemaConfig<Schema>,
  insertion1: InsertionsStateFactory<
    NoInfer<StandardSchemaV1InferOutput<Schema>>,
    {},
    {},
    Insertion1Yielded
  > &
    RefuseReservedMembers<Insertion1Yielded, ReservedStateMemberName>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  StateOutput<
    StandardSchemaV1InferOutput<Schema>,
    InsertionOutputs<Insertion1Yielded>,
    StateTrackedDependencies<
      never,
      Insertion1Yielded,
      InsertionOutputs<Insertion1Yielded>
    >,
    true,
    false,
    Name
  >
>;
export function state<
  Name extends string,
  StateInput,
  Insertion1Yielded = never,
>(
  name: Name,
  stateConfig: StateInput,
  insertion1: InsertionsStateFactory<
    NoInfer<ResolvedStateType<StateInput>>,
    {},
    {},
    Insertion1Yielded
  > &
    RefuseReservedMembers<Insertion1Yielded, ReservedStateMemberName>,
): PipeableNamedCraftPrimitiveGen<
  Name,
  StateOutput<
    ResolvedStateType<StateInput>,
    InsertionOutputs<Insertion1Yielded>,
    StateTrackedDependencies<
      StateInput,
      Insertion1Yielded,
      InsertionOutputs<Insertion1Yielded>
    >,
    false,
    false,
    Name
  >
>;
/**
 * `state` takes one insertion. This overload only says how to pass several; the
 * factories are typed so that their parameters do not add errors of their own.
 */
export function state<Name extends string, Schema extends CraftSchema>(
  name: Name,
  stateConfig: StateSchemaConfig<Schema>,
  ...insertions: [
    InsertionsStateFactory<
      NoInfer<StandardSchemaV1InferOutput<Schema>>,
      {},
      {},
      unknown
    >,
    InsertionsStateFactory<
      NoInfer<StandardSchemaV1InferOutput<Schema>>,
      {},
      {},
      unknown
    >,
    ...InsertionsStateFactory<
      NoInfer<StandardSchemaV1InferOutput<Schema>>,
      {},
      {},
      unknown
    >[],
  ]
): 'ERROR: state(name, value, a, b) — compose the insertions with insertStatePipe(a, b)';
export function state<Name extends string, StateInput>(
  name: Name,
  stateConfig: StateInput,
  ...insertions: [
    InsertionsStateFactory<
      NoInfer<ResolvedStateType<StateInput>>,
      {},
      {},
      unknown
    >,
    InsertionsStateFactory<
      NoInfer<ResolvedStateType<StateInput>>,
      {},
      {},
      unknown
    >,
    ...InsertionsStateFactory<
      NoInfer<ResolvedStateType<StateInput>>,
      {},
      {},
      unknown
    >[],
  ]
): 'ERROR: state(name, value, a, b) — compose the insertions with insertStatePipe(a, b)';
export function state(
  nameOrStateConfig: string | unknown,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  stateConfig?: any,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  ...insertions: any[]
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const isNamed =
    typeof nameOrStateConfig === 'string' && arguments.length >= 2;
  const name = isNamed ? nameOrStateConfig : 'state';
  const config = isNamed ? stateConfig : nameOrStateConfig;
  return isNamed
    ? createLazyNamedPrimitiveGen(
        name,
        (scopeProviders) => {
          const ref = createStateRef(
            name,
            config,
            scopeProviders,
            ...insertions,
          );
          // The raw signal is no public member, so no facade will name it: it
          // keeps the name that naming the members used to give it.
          markYieldableValue(rawReactiveValue(ref), String(RAW_REACTIVE_VALUE));
          return ref;
        },
        // The facade names each public member when it is read: naming them here
        // would build a facade for every one of them, and read the state.
        { markMembers: false },
      )
    : createPrimitiveGen(
        untracked(() => createStateRef(name, config, [], ...[])),
      );
}

/**
 * A member most states are never asked for: its signal is created when it is
 * first read, then kept like any other member.
 */
function defineOnFirstRead(
  target: object,
  key: string,
  create: () => unknown,
): void {
  let created = false;
  let value: unknown;
  Object.defineProperty(target, key, {
    get: () => {
      if (!created) {
        created = true;
        value = create();
      }
      return value;
    },
    // Still writable, as the data property it stands for.
    set: (next: unknown) => {
      created = true;
      value = next;
    },
    enumerable: true,
    configurable: true,
  });
}

function createStateRef<StateType>(
  name: string,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  stateConfig: any,
  scopeProviders: readonly Provider[],
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  ...insertions: any[]
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const insertionSnapshotRegistry = new InsertionSnapshotRegistry();
  const hasSelfConfig =
    typeof stateConfig === 'object' &&
    stateConfig !== null &&
    '$self' in stateConfig;
  const extraProviders = scopeProviders;
  const rawConfig = hasSelfConfig ? stateConfig.$self : stateConfig;
  const schema: CraftSchema | undefined = hasSelfConfig
    ? stateConfig.schema
    : undefined;
  const localSchemaPolicy: SchemaValidationPolicy | undefined = hasSelfConfig
    ? stateConfig.schemaValidationPolicy
    : undefined;
  let baseInjector: CraftInjector | undefined;
  try {
    baseInjector = inject(CraftInjector);
  } catch {
    // A state can still be constructed outside an injection context when no
    // generator/schema work needs the injector until it is read.
  }
  const getBaseInjector = () =>
    (baseInjector ??= (() => {
      assertInCraftContext(state);
      return inject(CraftInjector);
    })());
  let injector: CraftInjector | undefined;
  const getInjector = () => {
    injector ??= ɵcreateHostTaggedInjector(getBaseInjector(), `state:${name}`, [
      provideInsertionSnapshotRegistry(insertionSnapshotRegistry),
      ...extraProviders,
    ]);
    return injector;
  };
  // A Craft reader is a generator function too, but it is a source to follow,
  // not a factory to run once. Followed read-only: the state never writes into
  // what it was derived from.
  const resolvedStateConfig = isYieldableReactiveValue(rawConfig)
    ? craftComputed(() => rawReactiveValue(rawConfig)())
    : isGeneratorFunction(rawConfig)
      ? executeStateFactory(rawConfig, undefined, getInjector)
      : rawConfig;
  const isSignalState =
    isCraftSignal(resolvedStateConfig) || isSignal(resolvedStateConfig);
  const isCraftWritableState =
    isCraftSignal(resolvedStateConfig) &&
    typeof Reflect.get(resolvedStateConfig, 'set') === 'function';
  const readResolvedState = () => (resolvedStateConfig as () => unknown)();
  let lastValidState: StateType | undefined;
  let latestStateException: AnyCraftException | undefined;
  let skipInitialSourceValidation = isSignalState;
  const applySchema = (
    value: unknown,
    operation: SchemaValidationOperation,
  ): StateType => {
    if (!schema) {
      return value as StateType;
    }
    if (operation === 'source' && skipInitialSourceValidation) {
      skipInitialSourceValidation = false;
      return lastValidState as StateType;
    }

    const parsed = parseSchema<StateType>(schema, value, {
      primitive: 'state',
      name,
      stage: 'state' satisfies SchemaValidationStage,
      operation,
    });
    if (parsed instanceof Promise) {
      // Signals are synchronous. Async Standard Schema implementations are
      // supported by the resource primitives, but cannot safely publish a
      // pending state value.
      return lastValidState as StateType;
    }

    const decision = decideSchemaValidation(
      parsed,
      {
        primitive: 'state',
        name,
        stage: 'state',
        operation,
      },
      useSchemaValidationPolicy(getInjector(), localSchemaPolicy),
    );
    if (!decision.accepted) {
      latestStateException = decision.exception;
      return lastValidState as StateType;
    }

    latestStateException = undefined;
    lastValidState = decision.value as StateType;
    return lastValidState;
  };

  const initialStateValue = applySchema(
    isSignalState ? readResolvedState() : resolvedStateConfig,
    'initial',
  );
  const stateSignal =
    !schema && isSignalState
      ? isWritableSignal(resolvedStateConfig) || isCraftWritableState
        ? (resolvedStateConfig as
            | WritableSignal<StateType>
            | CraftWritableSignal<StateType>)
        : craftLinkedSignal({
            source: readResolvedState,
            computation: () => readResolvedState() as StateType,
          })
      : isSignalState
        ? createLinkedSignalWithOptions({
            source: readResolvedState,
            computation: () => applySchema(readResolvedState(), 'source'),
            equal: () => false,
          })
        : craftSignal(initialStateValue);
  const readonlyStateSignal = isCraftSignal(stateSignal)
    ? craftComputed(() => stateSignal())
    : 'asReadonly' in stateSignal &&
        typeof (stateSignal as { asReadonly?: unknown }).asReadonly ===
          'function'
      ? (stateSignal as CraftWritableSignal<StateType>).asReadonly()
      : (stateSignal as Signal<StateType>);
  const publicStateReader = createYieldableReactiveValue(
    readonlyStateSignal as Signal<StateType>,
    name,
    { primitive: 'state', path: name },
  );
  const originalSet = stateSignal.set.bind(stateSignal);
  const setState = (newState: StateType) => {
    if (!schema) {
      originalSet(newState);
      return newState;
    }
    const next = applySchema(newState, 'set');
    if (!latestStateException) {
      originalSet(next);
    }
    return next;
  };
  const updateState = (updateFn: (currentState: StateType) => StateType) => {
    if (!schema) {
      const next = updateFn(stateSignal());
      originalSet(next);
      return next;
    }
    const next = applySchema(updateFn(stateSignal()), 'update');
    if (!latestStateException) {
      originalSet(next);
    }
    return next;
  };
  if (schema) {
    stateSignal.set = setState;
    stateSignal.update = updateState;
  }
  const insertionsOutput = (
    insertions as InsertionsStateFactory<StateType, {}>[]
  ).reduce(
    (acc, insert) => {
      const insertionContext = {
        state: publicStateReader,
        set: (newState: StateType) => yieldableInvocation(setState(newState)),
        update: (updateFn: (currentState: StateType) => StateType) =>
          yieldableInvocation(updateState(updateFn)),
        patch: (patchFn: (currentState: StateType) => Partial<StateType>) =>
          yieldableInvocation(
            updateState((current) => ({
              ...current,
              ...patchFn(current),
            })),
          ),
        insertions: Object.entries(acc.rawInsertionsOutput).reduce(
          (previous, [key, value]) => {
            if (isSource$(value)) previous[key] = value;
            return previous;
          },
          { ...acc.exposedInsertionsOutput } as Record<string, unknown>,
        ) as {},
      } as InsertionStateFactoryContext<StateType, {}>;
      const insertionInjector = ɵcreateInsertionInjector(
        getInjector(),
        (method) =>
          ɵprovideStateMethodRuntimeContext(insertionContext as never, method),
      );
      const nextRawInsertions = ɵexecuteInsertion(
        insert as (context: unknown) => unknown,
        [insertionContext],
        insertionInjector,
        {
          owner: `state("${name}")`,
          invalidYieldErrorMessage: STATE_INVALID_YIELD_ERROR_MESSAGE,
          multipleAppStartErrorMessage: STATE_APP_START_ERROR_MESSAGE,
          onAppStartNotSupportedErrorMessage: STATE_APP_START_ERROR_MESSAGE,
        },
        // Wrapped like before: by the wrappers of the injector the state is
        // created in, not by those provided on the state itself.
        getBaseInjector(),
      );

      const nextExposedInsertions = Object.entries(nextRawInsertions).reduce(
        (exposedAcc, [key, value]) => {
          if (isSource$(value)) {
            const localSource = value;
            const sourceInjector = ɵcreateHostTaggedInjector(
              getInjector(),
              `source:${key}`,
            );
            const wrappedEmit = runInCraftContext(sourceInjector, () =>
              injectFnWrapper()((payload: unknown) =>
                localSource.emit(payload as never),
              ),
            );
            exposedAcc[key] = createYieldableInsertionMethod(
              (payload: unknown) => wrappedEmit(payload),
              {
                injector: sourceInjector,
                invalidYieldErrorMessage: STATE_INVALID_YIELD_ERROR_MESSAGE,
                multipleAppStartErrorMessage: STATE_APP_START_ERROR_MESSAGE,
                onAppStartNotSupportedErrorMessage:
                  STATE_APP_START_ERROR_MESSAGE,
              },
            );
            return exposedAcc;
          }

          // A listener or a derived source reader is hidden (its type is
          // source-branded too); a readonly source$ or fromEventToSource$
          // is exposed as is, like its type says.
          if (isHiddenSourceExposure(value)) {
            return exposedAcc;
          }

          if (isYieldableReactiveValue(value)) {
            exposedAcc[key] = nameInsertedReactiveValue(
              value,
              key,
              'state',
              `${name}.${key}`,
            );
            return exposedAcc;
          }

          if (isCraftMethod(value)) {
            // A craftMethod yielded by the insertion already owns its
            // `method:<name>` injector and replay registration; only its
            // result becomes a yieldable invocation.
            exposedAcc[key] = createYieldableInsertionMethod(
              value as (...args: unknown[]) => unknown,
              {
                injector: insertionInjector,
                invalidYieldErrorMessage: STATE_INVALID_YIELD_ERROR_MESSAGE,
                multipleAppStartErrorMessage: STATE_APP_START_ERROR_MESSAGE,
                onAppStartNotSupportedErrorMessage:
                  STATE_APP_START_ERROR_MESSAGE,
              },
            );
            return exposedAcc;
          }

          if (
            typeof value === 'function' &&
            !isCraftSignal(value) &&
            !isSignal(value) &&
            !isYieldableReactiveValue(value) &&
            !isNonYieldableInsertionMethod(value)
          ) {
            const methodInjector = ɵcreateHostTaggedInjector(
              getInjector(),
              `method:${key}`,
              [
                ɵprovideStateMethodRuntimeContext(
                  insertionContext as never,
                  value as (...args: never[]) => unknown,
                ),
              ],
            );
            const wrappedFn = runInCraftContext(methodInjector, () =>
              injectFnWrapper()(value as (...args: unknown[]) => unknown),
            );
            const exposedMethod = createYieldableInsertionMethod(wrappedFn, {
              injector: methodInjector,
              invalidYieldErrorMessage: STATE_INVALID_YIELD_ERROR_MESSAGE,
              multipleAppStartErrorMessage: STATE_APP_START_ERROR_MESSAGE,
              onAppStartNotSupportedErrorMessage: STATE_APP_START_ERROR_MESSAGE,
            });
            ɵregisterCraftReplayMethod(methodInjector, (_receiver, args) => {
              const result = runInCraftContext(methodInjector, () =>
                exposedMethod(...args),
              );
              return isGenerator(result)
                ? runCraftGenerator({
                    iterator: result,
                    injector: methodInjector,
                    hostScope: 'function',
                    invalidYieldErrorMessage: STATE_INVALID_YIELD_ERROR_MESSAGE,
                    multipleAppStartErrorMessage: STATE_APP_START_ERROR_MESSAGE,
                    onAppStartNotSupportedErrorMessage:
                      STATE_APP_START_ERROR_MESSAGE,
                  }).value
                : result;
            });
            exposedAcc[key] = exposedMethod;
          } else {
            exposedAcc[key] = value;
          }
          return exposedAcc;
        },
        {} as Record<string, unknown>,
      );

      return {
        rawInsertionsOutput: {
          ...acc.rawInsertionsOutput,
          ...nextRawInsertions,
        },
        exposedInsertionsOutput: {
          ...acc.exposedInsertionsOutput,
          ...nextExposedInsertions,
        },
      };
    },
    {
      rawInsertionsOutput: {} as Record<string, unknown>,
      exposedInsertionsOutput: {} as Record<string, unknown>,
    },
  );

  assignMembers(readonlyStateSignal, insertionsOutput.exposedInsertionsOutput);
  const stateOutput = readonlyStateSignal as unknown as StateOutput<
    StateType,
    {}
  >;
  defineOnFirstRead(stateOutput, 'hasSchema', () =>
    craftSignal(schema !== undefined),
  );
  defineOnFirstRead(stateOutput, 'exceptions', () =>
    craftComputed(() => {
      // Keep the exception signal reactive when a derived source changes.
      stateSignal();
      const parse = latestStateException ? { state: latestStateException } : {};
      return { list: Object.values(parse), parse };
    }),
  );
  defineOnFirstRead(stateOutput, 'hasException', () =>
    craftComputed(() => {
      stateSignal();
      return latestStateException !== undefined;
    }),
  );

  for (const property of getDeepYieldablePropertyInsertions(insertions)) {
    const exposedName = `deepYieldable${property.charAt(0).toUpperCase()}${property.slice(1)}`;
    const propertySignal = (() => {
      const currentState = readonlyStateSignal();
      return currentState == null
        ? undefined
        : Reflect.get(Object(currentState), property);
    }) as Signal<unknown>;
    Object.defineProperty(stateOutput, exposedName, {
      value: createDeepYieldableReactiveValue(propertySignal, exposedName, {
        primitive: 'state',
        insertion: exposedName,
        path: `${name}.${exposedName}`,
      }),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  const snapshotRegistry = injector
    ? ɵinjectAppSnapshotRegistryIn(injector)
    : (() => {
        try {
          return ɵinjectAppSnapshotRegistry();
        } catch {
          return null;
        }
      })();

  const hostTagList: readonly string[] = injector
    ? (injector.get(ɵHOST_TAG_LIST, null) ?? [])
    : (() => {
        try {
          return inject(ɵHOST_TAG_LIST, { optional: true }) ?? [];
        } catch {
          return [];
        }
      })();

  const destroyRef = injector
    ? injector.get(DestroyRef, null)
    : (() => {
        try {
          return inject(DestroyRef, { optional: true });
        } catch {
          return null;
        }
      })();

  // Addressable handle for tooling: read and write this very instance by name.
  const registration = ɵregisterCraftPrimitive({
    kind: 'state',
    name,
    read: () => stateSignal(),
    write: (value) => setState(value as StateType),
    ...(injector ? { injector } : {}),
  });

  if (snapshotRegistry && destroyRef) {
    snapshotRegistry.registerSnapshotReader(
      'state',
      hostTagList,
      () => {
        const insertionSnapshots = triggerAndCollectInsertions(
          insertionSnapshotRegistry,
        );
        let stateSnapshot: unknown;
        try {
          stateSnapshot = {
            value: stateSignal(),
            ...(insertionSnapshots ? { insertions: insertionSnapshots } : {}),
          };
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

  const publicState = createYieldableReactiveFacade(stateOutput, {
    name,
    primitive: 'state',
    path: name,
  });
  // The ref the application holds is what a feature names when it has to
  // capture a primitive declared outside its own host.
  registration.link(publicState);
  return hasDeepYieldableRootInsertion(insertions)
    ? deepYieldable(publicState)
    : publicState;
}
