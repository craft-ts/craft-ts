/**
 * The base type vocabulary of a service: metadata, providers, inputs and
 * their bindings, factories and their scope validation, app-start, and the
 * yield requests a factory emits.
 */

import type {
  CraftInjector,
  CraftProviders,
  Provider,
  Signal,
} from '../host/craft-compat';
import type { Subscribable } from '../stream-kernel/subscribable';
import {
  type SERVICE_APP_START_REQUEST_MARKER,
  SERVICE_DEPENDENCY_ACCESS_MARKER,
  SERVICE_YIELD_REQUEST_MARKER,
} from '../craft-generator-runtime';
import type { YieldableReactiveValue } from '../reactive-read';
import type {
  CRAFT_SERVICE_PROVIDER_BRAND,
  CRAFT_SERVICE_PROVIDER_TYPE_BRAND,
  ConcreteServiceScope,
  MergeObjectUnion,
  ProvidedInputKey,
  RealCapableScope,
  RequirementScope,
  Simplify,
} from '../craft-service.shared';
import type {
  ExposedFromYielded,
  ServiceTrackedDepsRequest,
} from '../craft-primitive-gen';
import type { Yieldable, BrandServiceReactiveProperties } from '../yieldable';
import {
  type SERVICE_HELPER_DEPENDENCIES,
  SERVICE_YIELD_METADATA,
  type SERVICE_META_DATA_TYPE,
  type SERVICE_APP_START_CALLBACK_YIELDED,
  SERVICE_RUNTIME_META,
  type ABSTRACT_SERVICE_MARKER,
  type SERVICE_REQUIREMENT_MARKER,
  type SERVICE_REQUIREMENT_TOKEN,
  type PROVIDED_ELSEWHERE,
} from './service-symbols';

export type DerivedPropertiesTracking<
  Used extends object = {},
  Exposed extends object = {},
> = {
  derivedPropertiesUsed: Simplify<Used>;
  derivedPropertiesExposed: Simplify<Exposed>;
};

export type ServiceDependencies<
  Scope = unknown,
  Dependencies = {},
  Derived = undefined,
> = Simplify<
  {
    providedIn: Scope;
    dependencies: Simplify<Dependencies>;
  } & (Derived extends undefined ? {} : Derived)
>;

/**
 * The phantom property carrying the dependencies of a primitive or a service
 * helper. Named so the declaration file of a library built on Craft references
 * it instead of spelling out its `unique symbol` key.
 */
export type ServiceHelperDependencies<Dependencies> = {
  readonly [SERVICE_HELPER_DEPENDENCIES]?: Dependencies;
};

export type WithTrackedDependencies<Helper, Metadata> = Helper &
  ServiceHelperDependencies<Metadata>;

export type ExtractTrackedMetadata<Helper> = Helper extends {
  readonly [SERVICE_HELPER_DEPENDENCIES]?: infer Metadata;
}
  ? Metadata
  : never;

type ConstantCase<
  Value extends string,
  IsStart extends boolean = true,
> = Value extends `${infer First}${infer Rest}`
  ? First extends Lowercase<First>
    ? `${Uppercase<First>}${ConstantCase<Rest, false>}`
    : First extends `${number}`
      ? `${First}${ConstantCase<Rest, false>}`
      : `${IsStart extends true ? '' : '_'}${First}${ConstantCase<Rest, false>}`
  : '';

export type ServiceMetaDataKey<Name extends string> =
  `${ConstantCase<Name>}_META_DATA`;

type MetaDataTypeInfo<MetaData> = MetaData extends {
  readonly [SERVICE_META_DATA_TYPE]?: infer Info;
}
  ? Info
  : never;

export type GetServiceMetaDataInputs<MetaData> =
  MetaDataTypeInfo<MetaData> extends {
    inputs: infer Inputs extends object;
  }
    ? Inputs
    : {};

export type GetServiceMetaDataOutput<MetaData> =
  MetaDataTypeInfo<MetaData> extends {
    output: infer Output;
  }
    ? Output
    : never;

type GetServiceMetaDataDependencies<MetaData> =
  MetaDataTypeInfo<MetaData> extends {
    dependencies: infer Dependencies;
  }
    ? Dependencies
    : never;

export type GetServiceMetaDataTracking<MetaData> =
  MetaDataTypeInfo<MetaData> extends {
    tracking: infer Tracking;
  }
    ? Tracking
    : never;

export type GetServiceMetaDataProvidedInput<MetaData> =
  MetaDataTypeInfo<MetaData> extends {
    providedInput: infer ProvidedInput;
  }
    ? ProvidedInput
    : never;

export type ServiceScope = ConcreteServiceScope | 'abstract';

export type AnyFactory = (...args: any[]) => any;

type PublicServiceInputs<Inputs extends object> = Simplify<
  Omit<Inputs, ProvidedInputKey>
>;

/** Inputs bound when invoking a service helper. Only function services expose
 * call-site inputs; provider-scoped services keep `$provided` on their generated
 * provider helper instead. */
export type ServiceCallInputs<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
> = Scope extends 'function' ? PublicServiceInputs<Inputs> : {};

type HasProvidedInput<Inputs extends object> = unknown extends Inputs
  ? false
  : ProvidedInputKey extends keyof Inputs
    ? true
    : false;

export type ServiceProvidedInput<Inputs extends object> =
  HasProvidedInput<Inputs> extends true
    ? Inputs[ProvidedInputKey & keyof Inputs]
    : never;

export type ExtractHelperValue<HelperObject> = HelperObject[keyof HelperObject];

type NormalizeProvidedInput<Args extends unknown[]> = Args extends []
  ? never
  : Args extends [infer Only]
    ? Only
    : Args;

export type ProvideArguments<ProvidedInput> = [ProvidedInput] extends [never]
  ? []
  : [PublicInputValue<ProvidedInput>];

export type CraftServiceProvider =
  | Provider
  | CraftProviders
  | CraftServiceProvider[];

export type BrandedServiceProvider<
  Name extends string = string,
  Scope extends RequirementScope = RequirementScope,
  Output = unknown,
  Yielded = unknown,
> = Provider & {
  readonly [CRAFT_SERVICE_PROVIDER_BRAND]?: {
    name: Name;
    providedIn: Scope;
    output: Output;
    yielded: Yielded;
    /** The provider implements an abstract service's contract. */
    implementsRequirement?: boolean;
  };
};

/**
 * The names of the Craft services a list of providers is proven to provide.
 *
 * Only a provider whose brand carries a literal name counts. A provider with
 * no brand names nothing, and neither does one whose name widened to `string`
 * (`const provider: BrandedServiceProvider = provideX()`): read as a name,
 * `string` would stand for every service at once, and whoever subtracts these
 * names from a list of requirements would be left with none.
 *
 * `Provider` has an `any[]` member, so the brand is looked for before the
 * array, one union member at a time, and an `any` entry names nothing.
 *
 * The entries are read with `[number]`: `infer Entry` would merge a named
 * provider into a plain one listed beside it.
 */
export type ProvidedServiceNames<Providers> =
  Providers extends readonly unknown[]
    ? ProvidedServiceNameOfEntry<Providers[number]>
    : never;

type ProvidedServiceNameOfEntry<Entry> = 0 extends 1 & Entry
  ? never
  : Entry extends unknown
    ? typeof CRAFT_SERVICE_PROVIDER_BRAND extends keyof Entry
      ? Entry extends BrandedServiceProvider<infer Name, any, any, any>
        ? string extends Name
          ? never
          : Name
        : never
      : Entry extends readonly unknown[]
        ? // `CraftServiceProvider` contains `CraftServiceProvider[]`: such a list
          // names nothing, and unfolding it would never end.
          CraftServiceProvider extends Entry[number]
          ? never
          : ProvidedServiceNames<Entry>
        : never
    : never;

/** Provider type returned by Craft service factories. */
export type NamedBrandedServiceProvider<
  Name extends string = string,
  Scope extends RequirementScope = RequirementScope,
  Output = unknown,
  Yielded = unknown,
> = BrandedServiceProvider<Name, Scope, Output, Yielded> & {
  readonly [CRAFT_SERVICE_PROVIDER_TYPE_BRAND]: { name: Name };
};

export type ServiceMetaData<
  Name extends string = string,
  Scope extends ConcreteServiceScope = ConcreteServiceScope,
  Inputs extends object = {},
  Output = unknown,
  Dependencies = ServiceDependencies,
  InjectHelper = (...args: any[]) => unknown,
  Tracking = unknown,
  ProvidedInput = never,
  ProvideArgs extends unknown[] = ProvideArguments<ProvidedInput>,
  BrowserBoundary extends boolean = false,
  AppStart extends boolean = false,
> = Simplify<
  {
    readonly kind: 'service-meta-data';
    readonly name: Name;
    readonly providedIn: Scope;
    readonly browserBoundary: BrowserBoundary;
    readonly appStart: AppStart;
    readonly inject: InjectHelper;
    readonly [SERVICE_META_DATA_TYPE]?: {
      inputs: Inputs;
      output: Output;
      dependencies: Dependencies;
      tracking: Tracking;
      providedInput: ProvidedInput;
    };
    readonly [SERVICE_RUNTIME_META]?: ServiceMetaData<
      Name,
      Scope,
      Inputs,
      Output,
      Dependencies,
      InjectHelper,
      Tracking,
      ProvidedInput,
      ProvideArgs,
      BrowserBoundary,
      AppStart
    >;
  } & (Scope extends 'toProvide' | 'manuallyProvidedAtRoot'
    ? { readonly provide: (...args: ProvideArgs) => CraftServiceProvider }
    : {}) & {}
>;

export type AnyServiceMetaData = {
  readonly kind: 'service-meta-data';
  readonly name: string;
  readonly providedIn: ConcreteServiceScope;
  readonly browserBoundary: boolean;
  readonly appStart: boolean;
  readonly inject: (...args: any[]) => unknown;
  readonly provide?: (...args: any[]) => CraftServiceProvider;
  readonly [SERVICE_META_DATA_TYPE]?: {
    inputs: any;
    output: any;
    dependencies: any;
    tracking: any;
    providedInput: any;
  };
  readonly [SERVICE_RUNTIME_META]?: AnyServiceMetaData;
};

export type WithServiceRuntimeMeta<
  Helper,
  MetaData extends AnyServiceMetaData,
> = Helper & ServiceRuntimeMetaCarrier<MetaData>;

/** The phantom property carrying a service's {@link ServiceMetaData}. */
export interface ServiceRuntimeMetaCarrier<
  MetaData extends AnyServiceMetaData,
> {
  readonly [SERVICE_RUNTIME_META]?: MetaData;
}

export type ExtractServiceRuntimeMeta<ServiceReference> =
  ServiceReference extends {
    readonly [SERVICE_RUNTIME_META]?: infer MetaData extends AnyServiceMetaData;
  }
    ? MetaData
    : never;

type AnyServiceRuntimeReference = {
  readonly [SERVICE_RUNTIME_META]?: AnyServiceMetaData;
};

export type FactoryInputs<Factory> = Factory extends (
  ...args: infer Args
) => any
  ? Args extends []
    ? {}
    : Args[0] extends object
      ? Args[0]
      : {}
  : never;

type FactoryReturn<Factory> = Factory extends (...args: any[]) => infer Result
  ? Result
  : never;

/**
 * A concrete `craftService` factory: a generator whose API is what it yields,
 * never what it returns (see {@link ExposedFromYielded}).
 */
export type ServiceGeneratorFactory = (
  ...args: any[]
) => Generator<any, void, any>;

/** The service API: the named primitives its generator factory yields. */
export type FactoryOutput<Factory> =
  FactoryReturn<Factory> extends Generator<infer Yielded, any, any>
    ? Simplify<
        ExposedFromYielded<Yielded> &
          MergeObjectUnion<ServiceYieldExposure<Yielded>>
      >
    : never;

/**
 * The API of a value service (internal DI slots, see `ɵcraftValueService`): the
 * factory's result, resolved when it is a generator.
 */
export type ValueFactoryOutput<Factory> =
  FactoryReturn<Factory> extends Generator<any, infer Result, any>
    ? Result
    : FactoryReturn<Factory>;

export type FactoryYields<Factory> =
  FactoryReturn<Factory> extends Generator<infer Yielded, any, any>
    ? Yielded
    : never;

type YieldedServiceScope<Yielded> =
  Yielded extends ServiceYieldRequest<infer Scope, any, any, any, any>
    ? Scope
    : never;

export type ValidateFactoryScope<
  Scope extends ConcreteServiceScope,
  Factory extends AnyFactory,
> = ValidateYieldedScope<Scope, FactoryYields<Factory>, unknown>;

export type ValidateRequirementFactory<
  Factory extends AnyFactory,
  Requirement extends ServiceRequirement<any, any>,
> =
  FactoryOutput<Factory> extends RequirementContract<Requirement>
    ? unknown
    : never;

type ValidateProvidedInputScope<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
> =
  HasProvidedInput<Inputs> extends true
    ? Scope extends RealCapableScope
      ? unknown
      : never
    : unknown;

/**
 * Factory inputs describe how one service instance is created. A singleton or
 * provider-scoped service gets its configuration from its provider (`$provided`)
 * instead of whichever consumer happens to resolve it first. Function-scoped
 * services have no provider and receive all values as call-site inputs.
 */
export type ValidateCraftServiceInputScope<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
> = ValidateProvidedInputScope<Scope, Inputs> &
  (Scope extends 'function'
    ? unknown
    : keyof PublicServiceInputs<Inputs> extends never
      ? unknown
      : never);

/** The names of the navigations a service asks for, itself or in its methods. */
type NavigationsAskedBy<Yielded> =
  Yielded extends ServiceTrackedDepsRequest<infer Needs>
    ? NavigationNamesOf<keyof Needs>
    : Yielded extends ServiceAppStartRequest<infer AppStartYielded>
      ? NavigationsAskedBy<AppStartYielded>
      : Yielded extends {
            readonly [SERVICE_YIELD_METADATA]?: { name: infer Name };
          }
        ? NavigationNamesOf<Name>
        : never;

/**
 * An `any` names no navigation: it is what an expression TypeScript already
 * reports (a missing member) reaches the service as.
 */
type KnownNames<Names> = [0] extends [1 & Names] ? never : Names;

type NavigationNamesOf<Key> = Key extends `navigation:${infer Name}`
  ? Name
  : never;

type ValidateYieldedScope<
  Scope extends ConcreteServiceScope,
  Yielded,
  Value,
> = [
  Scope extends 'global' | 'manuallyProvidedAtRoot'
    ? KnownNames<NavigationsAskedBy<Yielded>>
    : never,
] extends [never]
  ? ValidateDependencyScope<Scope, Yielded, Value>
  : {
      readonly ERROR_navigate_in_a_service_above_the_routes: `"${NavigationsAskedBy<Yielded>}" is answered by a route, and this service lives above them. Declare it providedIn: 'toProvide' and provide it on the route, or call navigate() from the component`;
    };

type ValidateDependencyScope<
  Scope extends ConcreteServiceScope,
  Yielded,
  Value,
> = Scope extends 'global'
  ? Extract<YieldedServiceScope<Yielded>, 'toProvide'> extends never
    ? Value
    : // Written inline: an alias would hide the advice behind its name.
      {
        readonly ERROR_global_service_depends_on_a_toProvide_service: 'read it inside a craftMethod or a query loader, or declare this service manuallyProvidedAtRoot (CraftRouter is toProvide)';
      }
  : Value;

type OptionalKeys<ObjectType extends object> = {
  [Key in keyof ObjectType]-?: {} extends Pick<ObjectType, Key> ? Key : never;
}[keyof ObjectType];

type RequiredKeys<ObjectType extends object> = Exclude<
  keyof ObjectType,
  OptionalKeys<ObjectType>
>;

export type AppStartResult = Subscribable<unknown> | Promise<unknown> | void;

export type AppStartCapableScope = 'global' | RealCapableScope;

type HasRequiredPublicInputs<Inputs extends object> = [
  RequiredKeys<PublicServiceInputs<Inputs>>,
] extends [never]
  ? false
  : true;

type ValidateAppStartScope<
  Scope extends ConcreteServiceScope,
  IsEnabled extends boolean,
> = IsEnabled extends true
  ? Scope extends AppStartCapableScope
    ? unknown
    : never
  : unknown;

export type ValidateAppStartInputs<
  Inputs extends object,
  IsEnabled extends boolean,
> = IsEnabled extends true
  ? HasProvidedInput<Inputs> extends true
    ? never
    : HasRequiredPublicInputs<Inputs> extends true
      ? never
      : unknown
  : unknown;

type ValidateAppStartFactory<
  Factory extends AnyFactory,
  IsEnabled extends boolean,
> = IsEnabled extends true
  ? FactoryReturn<Factory> extends Generator<infer Yielded, any, any>
    ? Extract<Yielded, ServiceAppStartRequest<any>> extends never
      ? never
      : unknown
    : never
  : FactoryReturn<Factory> extends Generator<infer Yielded, any, any>
    ? Extract<Yielded, ServiceAppStartRequest<any>> extends never
      ? unknown
      : never
    : unknown;

type MissingInputKeys<Inputs extends object, Config> = Exclude<
  RequiredKeys<Inputs>,
  keyof NonNullable<Config>
>;

type MissingInputsMessage<Inputs extends object, Config> = [
  MissingInputKeys<Inputs, Config>,
] extends [never]
  ? never
  : `Inputs Error, ${MissingInputKeys<Inputs, Config> & string} is not provided`;

type BrandServiceProperties<Output> =
  Output extends Signal<any> ? Output : BrandServiceReactiveProperties<Output>;

export type MaybeErrorOutput<Inputs extends object, Config, Output> =
  MissingInputsMessage<Inputs, Config> extends never
    ? BrandServiceProperties<Output>
    : MissingInputsMessage<Inputs, Config>;

export type InputBindings<
  Inputs extends object,
  Scope extends ConcreteServiceScope,
> = keyof Inputs extends never
  ? {}
  : {
      [Key in keyof Inputs]:
        | PublicInputValue<Inputs[Key]>
        | AllowedProvidedElsewhere<Scope>;
    };

// Any reader of the right value binds an input, whatever it yields: the
// service reads it through its own `CraftServiceInput`.
type PublicInputValue<Value> =
  Value extends Yieldable<[], infer Resolved, any>
    ?
        | Resolved
        | Signal<Resolved>
        | YieldableReactiveValue<Resolved>
        | Yieldable<[], Resolved, unknown>
    : Value;

export type PublicInputBindings<
  Inputs extends object,
  Scope extends ConcreteServiceScope,
> = InputBindings<ServiceCallInputs<Scope, Inputs>, Scope>;

export type StrictBindings<Shape extends object, Candidate extends object> =
  Exclude<keyof Candidate, keyof Shape> extends never ? Candidate : never;

type AllowedProvidedElsewhere<Scope extends ConcreteServiceScope> =
  Scope extends 'global' | 'toProvide' | 'manuallyProvidedAtRoot'
    ? typeof PROVIDED_ELSEWHERE
    : never;

export interface ServiceDependencyAccessRequest<Key extends string, Result> {
  readonly [SERVICE_DEPENDENCY_ACCESS_MARKER]: true;
  readonly key: Key;
  readonly resolve: () => Result;
}

export type ServiceTrackingMetadata<
  Name extends string = string,
  Scope extends ConcreteServiceScope = ConcreteServiceScope,
  Output = unknown,
  Yielded = unknown,
  Derived = undefined,
  ProvidedInput = never,
  BrowserBoundary extends boolean = false,
  AppStart extends boolean = false,
> = {
  name: Name;
  providedIn: Scope;
  output: Output;
  yielded: Yielded;
  derived: Derived;
  providedInput: ProvidedInput;
  browserBoundary: BrowserBoundary;
  appStart: AppStart;
};

export type AnyServiceTrackingMetadata = ServiceTrackingMetadata<
  string,
  ConcreteServiceScope,
  unknown,
  unknown,
  any,
  any,
  boolean,
  boolean
>;

export type TrackingBrowserBoundary<Metadata> =
  Metadata extends ServiceTrackingMetadata<
    any,
    any,
    any,
    any,
    any,
    any,
    infer BrowserBoundary extends boolean,
    any
  >
    ? BrowserBoundary
    : false;

export interface ServiceYieldRequest<
  Scope extends ConcreteServiceScope,
  Result,
  Metadata extends AnyServiceTrackingMetadata = AnyServiceTrackingMetadata,
  ExposureName extends string = never,
  Exposure = unknown,
> {
  readonly [SERVICE_YIELD_REQUEST_MARKER]: true;
  readonly name: string;
  readonly exposure?: [ExposureName] extends [never]
    ? never
    : ServiceYieldExposureRequest<ExposureName, Exposure>;
  readonly [SERVICE_YIELD_METADATA]?: Metadata;
  readonly providedIn: Scope;
  readonly resolve: (
    injector: CraftInjector,
    hostScope: ConcreteServiceScope,
  ) => Result;
}

/** The exposure a {@link ServiceYieldRequest} carries, by name. */
export interface ServiceYieldExposureRequest<
  ExposureName extends string,
  Exposure,
> {
  readonly name: ExposureName;
  readonly internal?: boolean;
  readonly value?: Exposure;
  readonly resolve?: any;
}

type ServiceYieldExposure<Yielded> = [Yielded] extends [never]
  ? {}
  : Yielded extends ServiceYieldRequest<
        any,
        any,
        any,
        infer ExposureName,
        infer ExposureValue
      >
    ? [ExposureName] extends [never]
      ? {}
      : string extends ExposureName
        ? {}
        : ExposureName extends string
          ? { [Key in ExposureName]: ExposureValue }
          : {}
    : {};

export type AllowedAppStartYield =
  | ServiceYieldRequest<any, any, any, any, any>
  | ServiceDependencyAccessRequest<string, unknown>;

export type ServiceAppStartRequest<Yielded = never> = Readonly<{
  [SERVICE_APP_START_REQUEST_MARKER]: true;
  readonly [SERVICE_APP_START_CALLBACK_YIELDED]?: Yielded;
  run: () => AppStartResult | Generator<Yielded, AppStartResult, unknown>;
}>;

export type AbstractMarker<Contract> = {
  readonly [ABSTRACT_SERVICE_MARKER]: () => Contract;
};

type RequirementContract<Requirement> =
  Requirement extends ServiceRequirement<infer Contract, any>
    ? Contract
    : never;

export type ServiceRequirement<Contract, Name extends string = string> = {
  readonly [SERVICE_REQUIREMENT_MARKER]: true;
  readonly name: Name;
  readonly [SERVICE_REQUIREMENT_TOKEN]: object;
};
