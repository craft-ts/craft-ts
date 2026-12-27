/**
 * Types of the service API a definition returns: accessors, provide /
 * requirement / metadata helpers, service references and their bindings,
 * outputs and runtime overrides.
 */

import type { Provider } from '../host/craft-compat';
import type {
  ProvidedServiceNames,
  ProviderMetadata,
} from '../provided-service-names';
import type { ProvidersOperator } from '../with-providers';
import type {
  ConcreteServiceScope,
  RealCapableScope,
} from '../craft-service.shared';
import type {
  SERVICE_RUNTIME_META,
  SERVICE_RUNTIME_DEFINITION,
  OMIT_INPUTS_BINDINGS,
} from './service-symbols';
import type {
  ServiceHelperDependencies,
  ExtractTrackedMetadata,
  ServiceMetaDataKey,
  GetServiceMetaDataInputs,
  GetServiceMetaDataOutput,
  GetServiceMetaDataTracking,
  GetServiceMetaDataProvidedInput,
  AnyFactory,
  ServiceCallInputs,
  ServiceProvidedInput,
  ExtractHelperValue,
  ProvideArguments,
  NamedBrandedServiceProvider,
  ServiceMetaData,
  AnyServiceMetaData,
  ServiceRuntimeMetaCarrier,
  ExtractServiceRuntimeMeta,
  FactoryYields,
  MaybeErrorOutput,
  InputBindings,
  PublicInputBindings,
  StrictBindings,
  ServiceTrackingMetadata,
  AnyServiceTrackingMetadata,
  TrackingBrowserBoundary,
  ServiceYieldRequest,
  ServiceRequirement,
} from './service-types';
import type {
  ResolveServiceTrackingMetadata,
  FlattenTrackedDependencyNodeMapFromTracking,
  WithDerivedProperties,
  ServiceRuntimeMetaDefinition,
} from './service-tracking-types';
import type {
  SelectableOutput,
  ExposedOutput,
  MaterializeExposureResult,
  ExposureYield,
  ValidateRootExposure,
  ExposureSelector,
} from './service-exposure-types';
import type {
  InjectHelper,
  YieldPropertyShortcuts,
  OmitInputsYieldShortcuts,
} from './service-shortcut-types';

export type InternalServiceMetaData = AnyServiceMetaData & {
  readonly [SERVICE_RUNTIME_DEFINITION]: ConcreteRuntimeDefinition;
};

type YieldHelper<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
  AppStart extends boolean = false,
  ProvidedInput = ServiceProvidedInput<Inputs>,
  ProvideArgs extends unknown[] = ProvideArguments<ProvidedInput>,
> = {
  [Key in Capitalize<Name>]: ServiceAccessor<
    Name,
    Scope,
    Inputs,
    Output,
    Metadata,
    AppStart,
    ProvidedInput,
    ProvideArgs
  >;
};

/**
 * What `craftService` returns under the service's capitalized name: the
 * accessor a generator yields (`yield* Counter()`), with its property
 * shortcuts, its runtime metadata and its dependencies.
 *
 * Named, like each of its parts, so the declaration file of a library built on
 * Craft refers to it instead of spelling it out: the expansion carries
 * `unique symbol` keys a `.d.ts` outside core cannot name (TS4023), and grows
 * past what TypeScript serializes (TS7056).
 */
export type ServiceAccessor<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
  AppStart extends boolean = false,
  ProvidedInput = ServiceProvidedInput<Inputs>,
  ProvideArgs extends unknown[] = ProvideArguments<ProvidedInput>,
> = ServiceAccessorCalls<Scope, Inputs, Output, Metadata, Uncapitalize<Name>> &
  YieldPropertyShortcuts<Scope, Inputs, Output, Metadata> &
  ServiceAccessorOmitInputs<Scope, Inputs, Output, Metadata> &
  ServiceRuntimeMetaCarrier<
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
  > &
  ServiceHelperDependencies<Metadata>;

/** `Accessor.OmitInputs`, present when the service has inputs. */
export type ServiceAccessorOmitInputs<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
> = keyof ServiceCallInputs<Scope, Inputs> extends never
  ? {}
  : {
      OmitInputs: OmitInputsYieldShortcuts<Scope, Inputs, Output, Metadata>;
    };

/**
 * The call signatures of a {@link ServiceAccessor}: without arguments, with
 * input bindings, with an exposure selector, or both.
 */
export interface ServiceAccessorCalls<
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
  ExposureName extends string,
> {
  (): Generator<
    ServiceYieldRequest<
      Scope,
      MaybeErrorOutput<ServiceCallInputs<Scope, Inputs>, undefined, Output>,
      Metadata,
      ExposureName,
      MaybeErrorOutput<ServiceCallInputs<Scope, Inputs>, undefined, Output>
    >,
    MaybeErrorOutput<ServiceCallInputs<Scope, Inputs>, undefined, Output>,
    unknown
  >;
  <Config extends Partial<PublicInputBindings<Inputs, Scope>>>(
    bindings: StrictBindings<
      Partial<PublicInputBindings<Inputs, Scope>>,
      Config
    >,
  ): Generator<
    ServiceYieldRequest<
      Scope,
      MaybeErrorOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>,
      Metadata,
      ExposureName,
      MaybeErrorOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>
    >,
    MaybeErrorOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>,
    unknown
  >;
  <
    Exposed extends object,
    Yielded extends ExposureYield<
      SelectableOutput<ServiceCallInputs<Scope, Inputs>, undefined, Output>
    > = never,
  >(
    bindings: undefined,
    expose: ExposureSelector<
      SelectableOutput<ServiceCallInputs<Scope, Inputs>, undefined, Output>,
      Exposed,
      Yielded
    >,
  ): Generator<
    | ServiceYieldRequest<
        Scope,
        SelectableOutput<ServiceCallInputs<Scope, Inputs>, undefined, Output>,
        WithDerivedProperties<Metadata, Exposed, Yielded>
      >
    | ExposureYield<
        SelectableOutput<ServiceCallInputs<Scope, Inputs>, undefined, Output>
      >,
    ExposedOutput<
      SelectableOutput<ServiceCallInputs<Scope, Inputs>, undefined, Output>,
      MaterializeExposureResult<ValidateRootExposure<Exposed>>
    >,
    unknown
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
  ): Generator<
    | ServiceYieldRequest<
        Scope,
        SelectableOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>,
        WithDerivedProperties<Metadata, Exposed, Yielded>
      >
    | ExposureYield<
        SelectableOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>
      >,
    ExposedOutput<
      SelectableOutput<ServiceCallInputs<Scope, Inputs>, Config, Output>,
      MaterializeExposureResult<ValidateRootExposure<Exposed>>
    >,
    unknown
  >;
}

type ExtractServiceTrackingYielded<Metadata> =
  Metadata extends ServiceTrackingMetadata<
    any,
    any,
    any,
    infer Yielded,
    any,
    any,
    any,
    any
  >
    ? Yielded
    : never;

type ProvideHelper<
  Name extends string,
  Scope extends RealCapableScope,
  Output,
  ProvideArgs extends unknown[],
  Yielded = never,
> = {
  [Key in `provide${Capitalize<Name>}`]: (
    ...args: ProvideArgs
  ) => NamedBrandedServiceProvider<Name, Scope, Output, Yielded>;
};

type RequirementHelper<Name extends string, Contract> = {
  [Key in `${Capitalize<Name>}Requirement`]: ServiceRequirement<Contract, Name>;
};

type ServiceMetaDataHelper<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
  AppStart extends boolean = false,
  ProvidedInput = ServiceProvidedInput<Inputs>,
  ProvideArgs extends unknown[] = ProvideArguments<ProvidedInput>,
> = {
  [Key in ServiceMetaDataKey<Name>]: ServiceMetaData<
    Name,
    Scope,
    ServiceCallInputs<Scope, Inputs>,
    Output,
    ResolveServiceTrackingMetadata<Metadata>,
    ExtractHelperValue<
      InjectHelper<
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
    Metadata,
    ProvidedInput,
    ProvideArgs,
    TrackingBrowserBoundary<Metadata>,
    AppStart
  >;
};

export type ConcreteServiceApi<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
  AppStart extends boolean = false,
> = YieldHelper<Name, Scope, Inputs, Output, Metadata, AppStart> &
  ServiceMetaDataHelper<Name, Scope, Inputs, Output, Metadata, AppStart> &
  (Scope extends 'toProvide' | 'manuallyProvidedAtRoot'
    ? ProvideHelper<
        Name,
        Extract<Scope, RealCapableScope>,
        Output,
        ProvideArguments<ServiceProvidedInput<Inputs>>,
        ExtractServiceTrackingYielded<Metadata>
      >
    : {}) &
  ServicePipe<Name, Scope, Inputs, Output, Metadata, AppStart> & {};

/**
 * `.pipe(withProviders(() => [...]))` on the API a definition returns: gives
 * the service its own providers, scoped to it rather than to whoever mounts
 * it. The services those providers satisfy leave the dependencies of the
 * service, which gains the dependencies of the providers in their place.
 */
export interface ServicePipe<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata,
  AppStart extends boolean = false,
> {
  pipe<const Providers extends readonly Provider[]>(
    operator: ProvidersOperator<undefined, Providers>,
  ): ConcreteServiceApi<
    Name,
    Scope,
    Inputs,
    Output,
    WithServiceProviders<Metadata, Providers>,
    AppStart
  >;
}

/** The yield requests of a service minus the services a provider list proves. */
type SatisfiedYielded<Yielded, Satisfied extends string> = [Satisfied] extends [
  never,
]
  ? Yielded
  : Yielded extends ServiceYieldRequest<any, any, infer Requested, any, any>
    ? Requested extends ServiceTrackingMetadata<
        infer RequestedName extends string,
        any,
        any,
        any,
        any,
        any,
        any,
        any
      >
      ? string extends RequestedName
        ? Yielded
        : RequestedName extends Satisfied
          ? never
          : Yielded
      : Yielded
    : Yielded;

/** What a provider list yields from the parent scope. */
type ProviderYielded<Providers> =
  ProviderMetadata<Providers> extends infer Meta
    ? Meta extends { yielded: infer Yielded }
      ? Yielded
      : never
    : never;

/**
 * The tracking metadata of a service once its own providers are declared:
 * the services they provide are no longer requested of the parent scope, and
 * what they request themselves is.
 */
export type WithServiceProviders<Metadata, Providers> =
  Metadata extends ServiceTrackingMetadata<
    infer Name extends string,
    infer Scope extends ConcreteServiceScope,
    infer Output,
    infer Yielded,
    infer Derived,
    infer ProvidedInput,
    infer BrowserBoundary extends boolean,
    infer AppStart extends boolean
  >
    ? ServiceTrackingMetadata<
        Name,
        Scope,
        Output,
        | SatisfiedYielded<Yielded, ProvidedServiceNames<Providers>>
        | ProviderYielded<Providers>,
        Derived,
        ProvidedInput,
        BrowserBoundary,
        AppStart
      >
    : Metadata;

export type CraftServiceApi<
  Name extends string,
  Scope extends ConcreteServiceScope,
  Inputs extends object,
  Output,
  Metadata extends AnyServiceTrackingMetadata = ServiceTrackingMetadata<
    Name,
    Scope,
    Output,
    never
  >,
  AppStart extends boolean = false,
> = ConcreteServiceApi<Name, Scope, Inputs, Output, Metadata, AppStart>;

export type AbstractProvideFactory<Contract> =
  | (() => Contract)
  | (() => Generator<any, Contract, any>);

type AbstractProvideHelper<Name extends string, Contract> = {
  [Key in `provide${Capitalize<Name>}`]: <
    Factory extends AbstractProvideFactory<Contract>,
  >(
    factory: Factory,
  ) => NamedBrandedServiceProvider<
    Name,
    'toProvide',
    Contract,
    FactoryYields<Factory>
  >;
};

type AbstractHelper<Name extends string, Contract> = {
  [Key in Capitalize<Name>]: () => Generator<
    ServiceYieldRequest<
      'toProvide',
      Contract,
      ServiceTrackingMetadata<
        Name,
        'toProvide',
        Contract,
        never,
        undefined,
        AbstractProvideFactory<Contract>
      >
    >,
    Contract,
    unknown
  >;
};

export type AbstractServiceApi<
  Name extends string,
  Contract,
> = RequirementHelper<Name, Contract> &
  AbstractProvideHelper<Name, Contract> &
  AbstractHelper<Name, Contract>;

export type ConcreteRuntimeDefinition = {
  factory: AnyFactory;
  name: string;
  providedIn: ConcreteServiceScope;
  browserBoundary: boolean;
  appStart: boolean;
  providers?: readonly Provider[];
  collection: boolean;
  token?: object;
  requirement?: ServiceRequirement<unknown>;
  hasPublicInput: boolean;
  hasProvidedInput: boolean;
  /** `'auto'` exposes yielded primitives; `'value'` exposes the factory result. */
  exposure: ServiceExposure;
};

export type ServiceExposure = 'auto' | 'value';
export type ConcreteServiceBindings =
  | Record<string, unknown>
  | typeof OMIT_INPUTS_BINDINGS;

export type ServiceReference<
  Name extends string = string,
  Scope extends ConcreteServiceScope = ConcreteServiceScope,
  Inputs extends object = any,
  Output = unknown,
  Dependencies = any,
> =
  | ServiceMetaData<
      Name,
      Scope,
      Inputs,
      Output,
      Dependencies,
      any,
      any,
      any,
      any,
      boolean,
      boolean
    >
  | {
      readonly [SERVICE_RUNTIME_META]?: AnyServiceMetaData;
    };

type AnyServiceReference = ServiceReference<
  string,
  ConcreteServiceScope,
  any,
  any,
  any
>;

export type GetServiceReferenceMeta<Reference extends ServiceReference> =
  Reference extends AnyServiceMetaData
    ? Reference
    : ExtractServiceRuntimeMeta<Reference>;

export type GetServiceInputs<Reference extends ServiceReference> =
  GetServiceMetaDataInputs<GetServiceReferenceMeta<Reference>>;

export type GetServiceReferenceOutput<Reference extends ServiceReference> =
  GetServiceMetaDataOutput<GetServiceReferenceMeta<Reference>>;

export type GetServiceProvidedInput<Reference extends ServiceReference> =
  GetServiceMetaDataProvidedInput<GetServiceReferenceMeta<Reference>>;

export type GetServiceTrackingMetadata<Reference extends ServiceReference> =
  Reference extends AnyServiceMetaData
    ? GetServiceMetaDataTracking<Reference>
    : ExtractTrackedMetadata<Reference>;

export type GetMergedServiceDependencyNodeMap<
  Reference extends ServiceReference,
> = FlattenTrackedDependencyNodeMapFromTracking<
  GetServiceTrackingMetadata<Reference>
>;

export type ServiceBindings<Reference extends ServiceReference> = Partial<
  InputBindings<
    GetServiceInputs<Reference>,
    Extract<
      GetServiceReferenceMeta<Reference>['providedIn'],
      ConcreteServiceScope
    >
  >
>;

export type ResolvedServiceOutput<
  Reference extends ServiceReference,
  Bindings,
> = MaybeErrorOutput<
  GetServiceInputs<Reference>,
  Bindings,
  GetServiceReferenceOutput<Reference>
>;

export type ServiceRuntimeOverride =
  | { readonly kind: 'notReached' }
  | {
      readonly kind: 'useValue';
      readonly value: unknown;
    }
  | {
      readonly kind: 'instantiate';
      instance?: unknown;
    };
