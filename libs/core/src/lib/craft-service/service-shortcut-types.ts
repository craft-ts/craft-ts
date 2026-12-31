import type { CraftGenExceptionMarker } from '../craft-gen';
/**
 * Types of the property shortcuts of a service accessor: `inject` and `yield`
 * shortcuts, single, nested and deep, with and without inputs.
 */

import type { Signal } from '../host/craft-compat';
import type { ResolveGeneratorResult } from '../craft-generator-runtime';
import type {
  CRAFT_FIELD_VALIDATION_CASES,
  CRAFT_FIELD_VALIDATORS,
} from '../form/field-exception';
import type {
  CraftSettledBrand,
  CraftSettledExceptionsOf,
  CraftSettledSourcesOf,
  CraftSettledReloadSourcesOf,
  CraftSettledIdleSourcesOf,
  CraftSettledDataSourcesOf,
  CraftSettledReplacedSourcesOf,
  WithSettledOrigins,
  SettledOriginsOf,
  CraftReadMarkersOf,
} from '../craft-settled';
import type {
  DeepYieldableMarker,
  REACTIVE_VALUE_TYPE,
  YIELDABLE_VALUE,
  YieldableValueName,
} from '../reactive-read';
import type { ConcreteServiceScope } from '../craft-service.shared';
import type {
  HasShortcutSignature,
  ShortcutMemberCarrier,
  SignedShortcutCall,
} from '../craft-primitive-gen';
import type { CRAFT_METHOD } from '../yieldable';
import type {
  DerivedPropertiesTracking,
  WithTrackedDependencies,
  ServiceCallInputs,
  ServiceProvidedInput,
  ProvideArguments,
  WithServiceRuntimeMeta,
  MaybeErrorOutput,
  PublicInputBindings,
  StrictBindings,
  ServiceTrackingMetadata,
  AnyServiceTrackingMetadata,
  ServiceYieldRequest,
} from './service-types';
import type { ServiceRuntimeMetaDefinition } from './service-tracking-types';
import type {
  SelectableOutput,
  ExposedOutput,
  OutputDependencyKeys,
  MaterializeExposureResult,
  ExposureYield,
  ValidateRootExposure,
  ExposureSelector,
} from './service-exposure-types';

export type InjectHelper<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
  AppStart extends boolean = false,
  ProvidedInput = ServiceProvidedInput<Inputs>,
  ProvideArgs extends unknown[] = ProvideArguments<ProvidedInput>,
> = {
  [Key in `inject${Capitalize<Name>}`]: WithTrackedDependencies<
    WithServiceRuntimeMeta<
      {
        (): MaybeErrorOutput<
          ServiceCallInputs<Scope, Inputs>,
          undefined,
          Output
        >;
        <Config extends Partial<PublicInputBindings<Inputs, Scope>>>(
          bindings: StrictBindings<
            Partial<PublicInputBindings<Inputs, Scope>>,
            Config
          >,
        ): MaybeErrorOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>;
        <
          Exposed extends object,
          Yielded extends ExposureYield<
            SelectableOutput<
              ServiceCallInputs<Scope, Inputs>,
              undefined,
              Output
            >
          > = never,
        >(
          bindings: undefined,
          expose: ExposureSelector<
            SelectableOutput<
              ServiceCallInputs<Scope, Inputs>,
              undefined,
              Output
            >,
            Exposed,
            Yielded
          >,
        ): ExposedOutput<
          SelectableOutput<ServiceCallInputs<Scope, Inputs>, undefined, Output>,
          MaterializeExposureResult<ValidateRootExposure<Exposed>>
        >;
        <
          Config extends Partial<PublicInputBindings<Inputs, Scope>>,
          Exposed extends object,
          Yielded extends ExposureYield<
            SelectableOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>
          > = never,
        >(
          bindings: StrictBindings<
            Partial<PublicInputBindings<Inputs, Scope>>,
            Config
          >,
          expose: ExposureSelector<
            SelectableOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>,
            Exposed,
            Yielded
          >,
        ): ExposedOutput<
          SelectableOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>,
          MaterializeExposureResult<ValidateRootExposure<Exposed>>
        >;
      } & InjectPropertyShortcuts<Scope, Inputs, Output, Metadata> &
        (keyof ServiceCallInputs<Scope, Inputs> extends never
          ? {}
          : {
              OmitInputs: OmitInputsInjectShortcuts<
                Scope,
                Inputs,
                Output,
                Metadata
              >;
            }),
      ServiceRuntimeMetaDefinition<
        Name,
        Scope,
        Inputs,
        Output,
        Metadata,
        AppStart,
        ProvidedInput,
        ProvideArgs
      >
    >,
    Metadata
  >;
};

export type SinglePropertyDerivedProperties<
  Output extends object,
  Key extends OutputDependencyKeys<Output>,
> = DerivedPropertiesTracking<
  {
    [Property in Key]: Output[Property];
  },
  {
    [Property in Key]: Output[Property];
  }
>;

type WithSinglePropertyDerivedProperties<
  Metadata extends AnyServiceTrackingMetadata,
  Output extends object,
  Key extends OutputDependencyKeys<Output>,
> =
  Metadata extends ServiceTrackingMetadata<
    infer Name extends string,
    infer Scope extends ConcreteServiceScope,
    infer ServiceOutput,
    infer ChildYielded,
    any,
    infer ProvidedInput,
    infer BrowserBoundary extends boolean,
    infer AppStart extends boolean
  >
    ? ServiceTrackingMetadata<
        Name,
        Scope,
        ServiceOutput,
        ChildYielded,
        SinglePropertyDerivedProperties<Output, Key>,
        ProvidedInput,
        BrowserBoundary,
        AppStart
      >
    : never;

type NestedPropertyValue<V, NestedKey> = V extends object
  ? NestedKey extends keyof V
    ? V[NestedKey]
    : never
  : never;

export type NestedPropertyDerivedProperties<
  Output extends object,
  Key extends OutputDependencyKeys<Output>,
  NestedKey extends keyof (Output[Key] extends object ? Output[Key] : never),
> = DerivedPropertiesTracking<
  {
    [K in Key]: Output[K] extends infer V
      ? V extends object
        ? { [NK in NestedKey & keyof V]: V[NK] }
        : never
      : never;
  },
  {
    [K in Key]: Output[K] extends infer V
      ? V extends object
        ? { [NK in NestedKey & keyof V]: V[NK] }
        : never
      : never;
  }
>;

type WithNestedPropertyDerivedProperties<
  Metadata extends AnyServiceTrackingMetadata,
  Output extends object,
  Key extends OutputDependencyKeys<Output>,
  NestedKey extends keyof (Output[Key] extends object ? Output[Key] : never),
> =
  Metadata extends ServiceTrackingMetadata<
    infer Name extends string,
    infer Scope extends ConcreteServiceScope,
    infer ServiceOutput,
    infer ChildYielded,
    any,
    infer ProvidedInput,
    infer BrowserBoundary extends boolean,
    infer AppStart extends boolean
  >
    ? ServiceTrackingMetadata<
        Name,
        Scope,
        ServiceOutput,
        ChildYielded,
        NestedPropertyDerivedProperties<Output, Key, NestedKey>,
        ProvidedInput,
        BrowserBoundary,
        AppStart
      >
    : never;

type SinglePropertyShortcutResult<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Config,
  Output extends object,
  Key extends OutputDependencyKeys<Output>,
> =
  MaybeErrorOutput<
    ServiceCallInputs<Scope, Inputs>,
    Config,
    Output
  > extends infer Result
    ? Result extends object
      ? Key extends keyof Result
        ? Result[Key]
        : never
      : Result
    : never;

/**
 * What driving a yield shortcut returns for a member: a reactive reader is
 * read, so `yield* View.todos.status()` is the status itself; any other member
 * (object, method, or a resource such as a by-identifier mutation, which is a
 * reader but is consumed as the resource) is returned as is.
 */
type ShortcutRead<Member> = [Member] extends [{ readonly type: string }]
  ? Member
  : [Member] extends [
        {
          readonly [YIELDABLE_VALUE]: string;
          readonly [REACTIVE_VALUE_TYPE]: infer Value;
        },
      ]
    ? Value
    : Member;

/**
 * What `yield* View.total()` owes its consumer, beside the value: the same
 * markers as a local `yield* total()`. Without them a computation or a
 * generator binding reading a member through its service would render an async
 * source that nothing is asked to handle.
 */
export type SinglePropertyShortcutGenerator<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Config,
  Key extends OutputDependencyKeys<Output>,
> = Generator<
  | ServiceYieldRequest<
      Scope,
      MaybeErrorOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>,
      WithSinglePropertyDerivedProperties<Metadata, Output, Key>,
      Key & string,
      SinglePropertyShortcutResult<Scope, Inputs, Config, Output, Key>
    >
  | CraftReadMarkersOf<Output[Key]>,
  ShortcutRead<
    SinglePropertyShortcutResult<Scope, Inputs, Config, Output, Key>
  >,
  unknown
>;

type InjectPropertyShortcut<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
> = WithTrackedDependencies<
  (keyof ServiceCallInputs<Scope, Inputs> extends never
    ? {
        (): SinglePropertyShortcutResult<Scope, Inputs, undefined, Output, Key>;
      }
    : {}) & {
    <Config extends Partial<PublicInputBindings<Inputs, Scope>>>(
      bindings: StrictBindings<
        Partial<PublicInputBindings<Inputs, Scope>>,
        Config
      >,
    ): SinglePropertyShortcutResult<Scope, Inputs, Config, Output, Key>;
  } & (keyof ServiceCallInputs<Scope, Inputs> extends never
      ? Output[Key] extends (...args: infer Args) => infer Result
        ? Args extends []
          ? {}
          : (...args: Args) => ResolveGeneratorResult<Result>
        : {}
      : {}) &
    NestedInjectPropertyShortcuts<Scope, Inputs, Output, Metadata, Key>,
  WithSinglePropertyDerivedProperties<Metadata, Output, Key>
>;

type NestedInjectPropertyShortcut<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
  NestedKey extends keyof (Output[Key] extends object ? Output[Key] : never),
> = WithTrackedDependencies<
  {
    (): WithTrackedDependencies<
      NestedPropertyValue<Output[Key], NestedKey>,
      WithNestedPropertyDerivedProperties<Metadata, Output, Key, NestedKey>
    >;
    <Config extends Partial<PublicInputBindings<Inputs, Scope>>>(
      bindings: StrictBindings<
        Partial<PublicInputBindings<Inputs, Scope>>,
        Config
      >,
    ): WithTrackedDependencies<
      NestedPropertyValue<Output[Key], NestedKey>,
      WithNestedPropertyDerivedProperties<Metadata, Output, Key, NestedKey>
    >;
  } & DeepInjectPropertyShortcuts<
    Scope,
    Inputs,
    Output,
    Metadata,
    Key,
    NestedKey,
    NestedPropertyValue<Output[Key], NestedKey>,
    ShortcutDepthBudget
  >,
  WithNestedPropertyDerivedProperties<Metadata, Output, Key, NestedKey>
>;

/** Inject-context counterpart of {@link DeepYieldPropertyShortcuts}. */
type DeepInjectPropertyShortcuts<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
  NestedKey extends keyof (Output[Key] extends object ? Output[Key] : never),
  Value,
  Budget extends readonly unknown[],
> = Budget extends readonly []
  ? {}
  : Value extends readonly unknown[]
    ? {}
    : Value extends object
      ? {
          [Member in Exclude<
            Extract<keyof Value, string>,
            Exclude<keyof Function, 'call'> | 'then' | '__craftSettledOrigins__'
          >]: WithTrackedDependencies<
            {
              (): Value[Member];
              <Config extends Partial<PublicInputBindings<Inputs, Scope>>>(
                bindings: StrictBindings<
                  Partial<PublicInputBindings<Inputs, Scope>>,
                  Config
                >,
              ): Value[Member];
            } & (keyof ServiceCallInputs<Scope, Inputs> extends never
              ? Value[Member] extends (...args: infer Args) => infer Result
                ? Args extends []
                  ? {}
                  : (...args: Args) => ResolveGeneratorResult<Result>
                : {}
              : {}) &
              DeepInjectPropertyShortcuts<
                Scope,
                Inputs,
                Output,
                Metadata,
                Key,
                NestedKey,
                Value[Member],
                Budget extends readonly [unknown, ...infer Rest]
                  ? Rest
                  : readonly []
              >,
            WithNestedPropertyDerivedProperties<
              Metadata,
              Output,
              Key,
              NestedKey
            >
          >;
        }
      : {};

/**
 * The value whose members a called shortcut exposes. A call that may find
 * nothing (`selectRow(id)` returns the row or `undefined`) designates the row's
 * members, as the optional chain `selectRow(id)?.title` does; a call that only
 * ever returns nothing keeps what it returns.
 */
type ShortcutDefinedMembers<Value> = [
  Exclude<Value, null | undefined>,
] extends [never]
  ? Value
  : Exclude<Value, null | undefined>;

/**
 * The members of a member a shortcut reaches: all of them, bar the brand of a
 * settled read.
 *
 * The shortcut carries that brand itself (see `ShortcutSettledBrand`). Mapped
 * here as well, the same key held a shortcut onto the brand
 * (`View.total[brand].exceptions._tag`) intersected with the brand, and the
 * exception codes a `catchNode` reads off `View.total` stopped being the codes.
 * `__craftSettledOrigins__` follows the same rule at every depth: the deeper
 * levels (`View.query.total`) list string keys only and exclude it by name.
 *
 * The validation metadata of a form field (`CRAFT_FIELD_VALIDATION_CASES`,
 * `CRAFT_FIELD_VALIDATORS`) is carried by the same brand and is left out too:
 * mapped as a member, its key held a shortcut intersected with the metadata
 * itself, and a field exposed by `craftExpose` reduced to `never`.
 *
 * The other symbol keys stay: a shortcut is recognised as a reactive read by
 * the brands of the member it reaches, by the lint rules among others.
 */
type ShortcutNestedKeys<Value> = Exclude<
  keyof Value,
  | keyof CraftSettledBrand
  | '__craftSettledOrigins__'
  | typeof YIELDABLE_VALUE
  | typeof CRAFT_FIELD_VALIDATION_CASES
  | typeof CRAFT_FIELD_VALIDATORS
>;

type NestedInjectPropertyShortcuts<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
> = Output[Key] extends object
  ? {
      [NestedKey in Exclude<
        ShortcutNestedKeys<Output[Key]>,
        Exclude<keyof Function, 'call'> | 'then'
      >]: NestedInjectPropertyShortcut<
        Scope,
        Inputs,
        Output,
        Metadata,
        Key,
        NestedKey
      >;
    }
  : {};

// A caller must be able to handle any short circuit advertised by the exposed program.
type ShortcutExceptions<Result> =
  Result extends Generator<infer Yielded, any, any>
    ? Extract<Yielded, CraftGenExceptionMarker<unknown>>
    : never;

/**
 * Whether a shortcut has the overload that takes the service's input bindings.
 * Beside a stated call of a service without inputs it could bind nothing, and a
 * missing argument would be reported against it rather than against the member.
 */
type TakesShortcutBindings<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Member,
> =
  HasShortcutSignature<Member> extends true
    ? keyof ServiceCallInputs<Scope, Inputs> extends never
      ? false
      : true
    : true;

export type YieldPropertyShortcut<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
> = WithTrackedDependencies<
  (keyof ServiceCallInputs<Scope, Inputs> extends never
    ? IsMethodShortcutMember<Output[Key]> extends true
      ? {}
      : {
          (): SinglePropertyShortcutGenerator<
            Scope,
            Inputs,
            Output,
            Metadata,
            undefined,
            Key
          >;
        }
    : {}) &
    (TakesShortcutBindings<Scope, Inputs, Output[Key]> extends true
      ? {
          <Config extends Partial<PublicInputBindings<Inputs, Scope>>>(
            bindings: StrictBindings<
              Partial<PublicInputBindings<Inputs, Scope>>,
              Config
            >,
          ): IsMethodShortcutMember<Output[Key]> extends true
            ? // The bindings pick the instance; its method is called, not exposed.
              Generator<
                | ServiceYieldRequest<
                    Scope,
                    MaybeErrorOutput<
                      ServiceCallInputs<Scope, Inputs>,
                      Config,
                      Output
                    >,
                    WithSinglePropertyDerivedProperties<Metadata, Output, Key>
                  >
                | ShortcutExceptions<
                    ReturnType<
                      Extract<Output[Key], (...args: any[]) => unknown>
                    >
                  >,
                Output[Key] extends (...args: any[]) => infer Result
                  ? ResolveGeneratorResult<Result>
                  : never,
                unknown
              >
            : SinglePropertyShortcutGenerator<
                Scope,
                Inputs,
                Output,
                Metadata,
                Config,
                Key
              >;
        }
      : {}) &
    (keyof ServiceCallInputs<Scope, Inputs> extends never
      ? HasShortcutSignature<Output[Key]> extends true
        ? SignedShortcutCall<
            Output[Key],
            ServiceYieldRequest<
              Scope,
              MaybeErrorOutput<
                ServiceCallInputs<Scope, Inputs>,
                undefined,
                Output
              >,
              WithSinglePropertyDerivedProperties<Metadata, Output, Key>
            >
          >
        : Output[Key] extends (...args: infer Args) => infer Result
          ? Args extends []
            ? IsMethodShortcutMember<Output[Key]> extends true
              ? // A method is called, even without arguments, and not exposed.
                () => Generator<
                  | ServiceYieldRequest<
                      Scope,
                      MaybeErrorOutput<
                        ServiceCallInputs<Scope, Inputs>,
                        undefined,
                        Output
                      >,
                      WithSinglePropertyDerivedProperties<Metadata, Output, Key>
                    >
                  | ShortcutExceptions<Result>,
                  ResolveGeneratorResult<Result>,
                  unknown
                >
              : {}
            : (
                ...args: Args
              ) => Generator<
                | ServiceYieldRequest<
                    Scope,
                    MaybeErrorOutput<
                      ServiceCallInputs<Scope, Inputs>,
                      undefined,
                      Output
                    >,
                    WithSinglePropertyDerivedProperties<Metadata, Output, Key>,
                    IsMethodShortcutMember<Output[Key]> extends true
                      ? never
                      : Key & string,
                    ResolveGeneratorResult<Result>
                  >
                | ShortcutExceptions<Result>,
                ResolveGeneratorResult<Result>,
                unknown
              >
          : {}
      : {}) &
    ShortcutName<Output[Key], Key & string> &
    ShortcutSettledBrand<Output[Key]> &
    ShortcutMember<
      Scope,
      Inputs,
      Output,
      WithSinglePropertyDerivedProperties<Metadata, Output, Key>,
      Output[Key]
    > &
    NestedYieldPropertyShortcuts<Scope, Inputs, Output, Metadata, Key>,
  WithSinglePropertyDerivedProperties<Metadata, Output, Key>
>;

/**
 * The member a shortcut designates, neither read nor called: what
 * `craftExpose('save', View.save)` exposes.
 */
export type ShortcutMember<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Member,
> = ShortcutMemberCarrier<
  ServiceYieldRequest<
    Scope,
    MaybeErrorOutput<ServiceCallInputs<Scope, Inputs>, undefined, Output>,
    Metadata
  >,
  Member
>;

export type NestedYieldPropertyShortcut<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
  NestedKey extends keyof (Output[Key] extends object ? Output[Key] : never),
> = WithTrackedDependencies<
  (IsMethodShortcutMember<
    NestedPropertyValue<Output[Key], NestedKey>
  > extends true
    ? {}
    : {
        (): Generator<
          | ServiceYieldRequest<
              Scope,
              NestedPropertyValue<Output[Key], NestedKey>,
              WithNestedPropertyDerivedProperties<
                Metadata,
                Output,
                Key,
                NestedKey
              >,
              NestedKey & string,
              NestedPropertyValue<Output[Key], NestedKey>
            >
          | CraftReadMarkersOf<NestedPropertyValue<Output[Key], NestedKey>>,
          ShortcutRead<NestedPropertyValue<Output[Key], NestedKey>>,
          unknown
        >;
      }) &
    (TakesShortcutBindings<
      Scope,
      Inputs,
      NestedPropertyValue<Output[Key], NestedKey>
    > extends true
      ? {
          <Config extends Partial<PublicInputBindings<Inputs, Scope>>>(
            bindings: StrictBindings<
              Partial<PublicInputBindings<Inputs, Scope>>,
              Config
            >,
          ): Generator<
            | ServiceYieldRequest<
                Scope,
                NestedPropertyValue<Output[Key], NestedKey>,
                WithNestedPropertyDerivedProperties<
                  Metadata,
                  Output,
                  Key,
                  NestedKey
                >,
                IsMethodShortcutMember<
                  NestedPropertyValue<Output[Key], NestedKey>
                > extends true
                  ? never
                  : NestedKey & string,
                NestedPropertyValue<Output[Key], NestedKey>
              >
            | CraftReadMarkersOf<NestedPropertyValue<Output[Key], NestedKey>>,
            ShortcutRead<NestedPropertyValue<Output[Key], NestedKey>>,
            unknown
          >;
        }
      : {}) &
    (keyof ServiceCallInputs<Scope, Inputs> extends never
      ? HasShortcutSignature<
          NestedPropertyValue<Output[Key], NestedKey>
        > extends true
        ? SignedShortcutCall<
            NestedPropertyValue<Output[Key], NestedKey>,
            ServiceYieldRequest<
              Scope,
              MaybeErrorOutput<
                ServiceCallInputs<Scope, Inputs>,
                undefined,
                Output
              >,
              WithNestedPropertyDerivedProperties<
                Metadata,
                Output,
                Key,
                NestedKey
              >
            >
          >
        : NestedPropertyValue<Output[Key], NestedKey> extends (
              ...args: infer Args
            ) => infer Result
          ? (
              ...args: Args
            ) => Generator<
              ServiceYieldRequest<
                Scope,
                MaybeErrorOutput<
                  ServiceCallInputs<Scope, Inputs>,
                  undefined,
                  Output
                >,
                WithNestedPropertyDerivedProperties<
                  Metadata,
                  Output,
                  Key,
                  NestedKey
                >,
                never,
                ResolveGeneratorResult<Result>
              >,
              ResolveGeneratorResult<Result>,
              unknown
            > &
              ShortcutSettledBrand<ResolveGeneratorResult<Result>> &
              DeepYieldPropertyShortcuts<
                Scope,
                Inputs,
                Output,
                Metadata,
                Key,
                NestedKey,
                ShortcutDefinedMembers<ResolveGeneratorResult<Result>>,
                ShortcutDepthBudget
              >
          : {}
      : {}) &
    ShortcutName<
      NestedPropertyValue<Output[Key], NestedKey>,
      NestedKey & string
    > &
    ShortcutSettledBrand<NestedPropertyValue<Output[Key], NestedKey>> &
    ShortcutMember<
      Scope,
      Inputs,
      Output,
      WithNestedPropertyDerivedProperties<Metadata, Output, Key, NestedKey>,
      NestedPropertyValue<Output[Key], NestedKey>
    > &
    DeepYieldPropertyShortcuts<
      Scope,
      Inputs,
      Output,
      Metadata,
      Key,
      NestedKey,
      NestedPropertyValue<Output[Key], NestedKey>,
      ShortcutDepthBudget
    >,
  WithNestedPropertyDerivedProperties<Metadata, Output, Key, NestedKey>
>;

/**
 * A member a yield shortcut calls instead of returning: a `craftMethod`, or a
 * function that is not a reactive reader. `View.form.submit()` runs `submit`.
 */
type IsMethodShortcutMember<Value> = 0 extends 1 & Value
  ? // `any` stays a readable member, as it was before methods were told apart.
    false
  : [Value] extends [{ readonly [CRAFT_METHOD]: true }]
    ? true
    : [Value] extends [{ readonly [YIELDABLE_VALUE]: string }]
      ? false
      : [Value] extends [Signal<any>]
        ? false
        : [Value] extends [(...args: any[]) => any]
          ? true
          : false;

/**
 * A shortcut onto a reactive reader is named after its member, so that it can
 * stand wherever a named reactive value is required (`ifNode(View.isOpen, …)`).
 */
/**
 * What a settled read advertises (the async source it waits on, the exceptions
 * it may raise): kept on the shortcut so `asyncStateNode` / `catchNode` still see
 * it when a template binds the member through its shortcut.
 */
type ShortcutSettledBrand<Value> = ([CraftSettledSourcesOf<Value>] extends [
  never,
]
  ? {}
  : CraftSettledBrand<
      CraftSettledSourcesOf<Value>,
      CraftSettledExceptionsOf<Value>,
      CraftSettledReloadSourcesOf<Value>,
      CraftSettledIdleSourcesOf<Value>,
      [CraftSettledReplacedSourcesOf<Value>] extends [never]
        ? string
        : CraftSettledReplacedSourcesOf<Value>,
      CraftSettledDataSourcesOf<Value>
    > &
      WithSettledOrigins<SettledOriginsOf<Value>>) &
  // A form field reached through a shortcut keeps the validation metadata its
  // insertions gave it, which `fieldErrorNode` checks its cases against. The
  // carriers are optional, hence the key guard: without it every value matches.
  (typeof CRAFT_FIELD_VALIDATION_CASES extends keyof Value
    ? Pick<Value, typeof CRAFT_FIELD_VALIDATION_CASES>
    : {}) &
  (typeof CRAFT_FIELD_VALIDATORS extends keyof Value
    ? Pick<Value, typeof CRAFT_FIELD_VALIDATORS>
    : {});

// What templates read off a member before driving it, carried by its shortcut:
// its name, and whether the items of its list are deep.
type ShortcutName<Value, Name extends string> = ([Value] extends [
  { readonly [YIELDABLE_VALUE]: string },
]
  ? YieldableValueName<Name>
  : {}) &
  ([Value] extends [DeepYieldableMarker] ? DeepYieldableMarker : {});

/** How many levels below `service.key.nested` a shortcut chain keeps typing. */
type ShortcutDepthBudget = readonly [
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
];

/**
 * The members of a value reached through a shortcut. Data leaves (arrays,
 * primitives) have none; a function keeps the members attached to it, which is
 * how a reactive reader carries its own methods.
 */
type DeepYieldPropertyShortcuts<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
  NestedKey extends keyof (Output[Key] extends object ? Output[Key] : never),
  Value,
  Budget extends readonly unknown[],
> = Budget extends readonly []
  ? {}
  : Value extends readonly unknown[]
    ? {}
    : Value extends object
      ? {
          [Member in Exclude<
            Extract<keyof Value, string>,
            Exclude<keyof Function, 'call'> | 'then' | '__craftSettledOrigins__'
          >]: DeepYieldPropertyShortcut<
            Scope,
            Inputs,
            Output,
            Metadata,
            Key,
            NestedKey,
            Value[Member],
            Member,
            Budget extends readonly [unknown, ...infer Rest]
              ? Rest
              : readonly []
          >;
        }
      : {};

/**
 * One node of a shortcut chain below `service.key.nested`: reads the member it
 * designates, calls it when it is a method, and exposes its own members.
 */
export type DeepYieldPropertyShortcut<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
  NestedKey extends keyof (Output[Key] extends object ? Output[Key] : never),
  Value,
  Name extends string,
  Budget extends readonly unknown[],
> = WithTrackedDependencies<
  (IsMethodShortcutMember<Value> extends true
    ? {}
    : {
        (): Generator<
          | ServiceYieldRequest<
              Scope,
              Value,
              WithNestedPropertyDerivedProperties<
                Metadata,
                Output,
                Key,
                NestedKey
              >,
              Name,
              Value
            >
          | CraftReadMarkersOf<Value>,
          ShortcutRead<Value>,
          unknown
        >;
      }) &
    (TakesShortcutBindings<Scope, Inputs, Value> extends true
      ? {
          <Config extends Partial<PublicInputBindings<Inputs, Scope>>>(
            bindings: StrictBindings<
              Partial<PublicInputBindings<Inputs, Scope>>,
              Config
            >,
          ): Generator<
            | ServiceYieldRequest<
                Scope,
                Value,
                WithNestedPropertyDerivedProperties<
                  Metadata,
                  Output,
                  Key,
                  NestedKey
                >,
                IsMethodShortcutMember<Value> extends true ? never : Name,
                Value
              >
            | CraftReadMarkersOf<Value>,
            ShortcutRead<Value>,
            unknown
          >;
        }
      : {}) &
    (keyof ServiceCallInputs<Scope, Inputs> extends never
      ? HasShortcutSignature<Value> extends true
        ? SignedShortcutCall<
            Value,
            ServiceYieldRequest<
              Scope,
              MaybeErrorOutput<
                ServiceCallInputs<Scope, Inputs>,
                undefined,
                Output
              >,
              WithNestedPropertyDerivedProperties<
                Metadata,
                Output,
                Key,
                NestedKey
              >
            >
          >
        : Value extends (...args: infer Args) => infer Result
          ? (
              ...args: Args
            ) => Generator<
              ServiceYieldRequest<
                Scope,
                MaybeErrorOutput<
                  ServiceCallInputs<Scope, Inputs>,
                  undefined,
                  Output
                >,
                WithNestedPropertyDerivedProperties<
                  Metadata,
                  Output,
                  Key,
                  NestedKey
                >
              >,
              ResolveGeneratorResult<Result>,
              unknown
            > &
              ShortcutSettledBrand<ResolveGeneratorResult<Result>> &
              DeepYieldPropertyShortcuts<
                Scope,
                Inputs,
                Output,
                Metadata,
                Key,
                NestedKey,
                ShortcutDefinedMembers<ResolveGeneratorResult<Result>>,
                Budget
              >
          : {}
      : {}) &
    ShortcutName<Value, Name> &
    ShortcutSettledBrand<Value> &
    ShortcutMember<
      Scope,
      Inputs,
      Output,
      WithNestedPropertyDerivedProperties<Metadata, Output, Key, NestedKey>,
      Value
    > &
    DeepYieldPropertyShortcuts<
      Scope,
      Inputs,
      Output,
      Metadata,
      Key,
      NestedKey,
      Value,
      Budget
    >,
  WithNestedPropertyDerivedProperties<Metadata, Output, Key, NestedKey>
>;

export type NestedYieldPropertyShortcuts<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
> = Output[Key] extends object
  ? NestedYieldPropertyShortcutsOf<Scope, Inputs, Output, Metadata, Key>
  : {};

/** The members of {@link NestedYieldPropertyShortcuts}; its own alias for declaration files. */
export type NestedYieldPropertyShortcutsOf<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
> = {
  [NestedKey in Exclude<
    ShortcutNestedKeys<Output[Key]>,
    Exclude<keyof Function, 'call'> | 'then'
  >]: NestedYieldPropertyShortcut<
    Scope,
    Inputs,
    Output,
    Metadata,
    Key,
    NestedKey
  >;
};

export type YieldPropertyShortcuts<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
> = Output extends object
  ? {
      [Key in Exclude<
        OutputDependencyKeys<Output>,
        Exclude<keyof Function, 'call'> | 'then'
      >]: YieldPropertyShortcut<Scope, Inputs, Output, Metadata, Key>;
    }
  : {};

type InjectPropertyShortcuts<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
> = Output extends object
  ? {
      [Key in Exclude<
        OutputDependencyKeys<Output>,
        Exclude<keyof Function, 'call'> | 'then'
      >]: InjectPropertyShortcut<Scope, Inputs, Output, Metadata, Key>;
    }
  : {};

type OmitInputsInjectPropertyShortcut<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
> = WithTrackedDependencies<
  {
    (): SinglePropertyShortcutResult<Scope, Inputs, undefined, Output, Key>;
  } & NestedInjectPropertyShortcuts<Scope, Inputs, Output, Metadata, Key>,
  WithSinglePropertyDerivedProperties<Metadata, Output, Key>
>;

type OmitInputsInjectShortcuts<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
> = Output extends object
  ? {
      [Key in Exclude<
        OutputDependencyKeys<Output>,
        Exclude<keyof Function, 'call'> | 'then'
      >]: OmitInputsInjectPropertyShortcut<
        Scope,
        Inputs,
        Output,
        Metadata,
        Key
      >;
    }
  : {};

export type OmitInputsYieldPropertyShortcut<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output extends object,
  Metadata extends AnyServiceTrackingMetadata,
  Key extends OutputDependencyKeys<Output>,
> = WithTrackedDependencies<
  {
    (): SinglePropertyShortcutGenerator<
      Scope,
      Inputs,
      Output,
      Metadata,
      undefined,
      Key
    >;
  } & NestedYieldPropertyShortcuts<Scope, Inputs, Output, Metadata, Key>,
  WithSinglePropertyDerivedProperties<Metadata, Output, Key>
>;

export type OmitInputsYieldShortcuts<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
> = Output extends object
  ? {
      [Key in Exclude<
        OutputDependencyKeys<Output>,
        Exclude<keyof Function, 'call'> | 'then'
      >]: OmitInputsYieldPropertyShortcut<Scope, Inputs, Output, Metadata, Key>;
    }
  : {};
