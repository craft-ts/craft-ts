/**
 * `craftService`: the definition of Craft services, their providers,
 * accessors and app-start hooks.
 *
 * This file is the entry point the rest of the library imports. The
 * implementation lives in `./craft-service/`: the symbols and type vocabulary
 * of a service (metadata, tracking, exposure, shortcuts, accessors), the
 * runtime that resolves and instantiates services, their inputs, exposure
 * and host tags, and the public `craftService` / `abstract` / `onAppStart`
 * definitions.
 */

export {
  SERVICE_EXPOSURE_TOKEN_MARKER,
  SERVICE_RUNTIME_META,
  ɵSERVICE_NOT_FOUND,
} from './craft-service/service-symbols';
export type {
  SERVICE_HELPER_DEPENDENCIES,
  SERVICE_YIELD_METADATA,
  SERVICE_META_DATA_TYPE,
} from './craft-service/service-symbols';
export {
  runServiceAppStart,
  getRegisteredAppStartServices,
  getRegisteredServices,
} from './craft-service/service-app-state';
export type {
  ServiceDependencies,
  ServiceHelperDependencies,
  CraftServiceProvider,
  BrandedServiceProvider,
  NamedBrandedServiceProvider,
  ProvidedServiceNames,
  ServiceMetaData,
  ServiceRuntimeMetaCarrier,
  FactoryYields,
  StrictBindings,
  ServiceDependencyAccessRequest,
  ServiceTrackingMetadata,
  ServiceYieldRequest,
  ServiceYieldExposureRequest,
  ServiceRequirement,
} from './craft-service/service-types';
export type {
  GetServiceDependencies,
  GetServiceOutput,
  GetServiceYields,
  ExtractServiceHelperDependencies,
  ExtractServiceHelperDependencyMap,
  ServiceHelperDependencyMapOf,
  ServiceDependencyMapFromYielded,
  ServiceDependencyMapFromValues,
  MergeServiceDependencyMaps,
  ServiceDependencyMapFromYieldedAndValues,
  CompleteServiceDependencyMapFromYielded,
  ServiceHelperMetadata,
} from './craft-service/service-tracking-types';
export type {
  ServiceAccessor,
  ServiceAccessorOmitInputs,
  ServiceAccessorCalls,
  CraftServiceApi,
  AbstractProvideFactory,
  AbstractServiceApi,
  ServiceReference,
  GetServiceReferenceMeta,
  GetServiceInputs,
  GetServiceReferenceOutput,
  GetServiceProvidedInput,
  GetServiceTrackingMetadata,
  GetMergedServiceDependencyNodeMap,
  ServiceBindings,
  ResolvedServiceOutput,
  ServiceRuntimeOverride,
} from './craft-service/service-api-types';
export type {
  SinglePropertyDerivedProperties,
  NestedPropertyDerivedProperties,
  SinglePropertyShortcutGenerator,
  YieldPropertyShortcut,
  ShortcutMember,
  NestedYieldPropertyShortcut,
  DeepYieldPropertyShortcut,
  NestedYieldPropertyShortcuts,
  NestedYieldPropertyShortcutsOf,
  YieldPropertyShortcuts,
  OmitInputsYieldPropertyShortcut,
  OmitInputsYieldShortcuts,
} from './craft-service/service-shortcut-types';
export {
  SERVICE_RUNTIME_OVERRIDES,
  ɵgetServiceInjectionToken,
  getServiceMetaData,
} from './craft-service/service-metadata';
export { toValue } from './craft-service/service-inputs';
export type {
  CraftServiceInput,
  MaybeSignal,
} from './craft-service/service-inputs';
export {
  onAppStart,
  abstract,
  craftService,
} from './craft-service/craft-service-definition';
export {
  ɵcraftValueService,
  ɵprovideServiceReading,
  ɵresolveOptionalService,
  ɵinjectHostName,
  ɵHostName,
  ɵHOST_NAME_META_DATA,
  ɵprovideHostName,
  ɵcreateHostTaggedInjector,
  ɵwithoutReactiveMembers,
} from './craft-service/service-runtime';
export { createExposedServiceValue } from './craft-service/service-exposure';
export {
  ɵHOST_TAG_LIST,
  ɵTRACK_TAGS_LIST,
  ɵprovideTrackTags,
  ɵinjectTrackTags,
  ɵHostTag,
  ɵTrackTags,
  ɵmergeHostTags,
  ɵhostOwnerTags,
} from './craft-service/host-tags';
export type {
  CraftTrackTags,
  TrackTag,
  ɵHostTagYield,
  ɵTrackTagsYield,
} from './craft-service/host-tags';

export {
  SERVICE_APP_START_REQUEST_MARKER,
  SERVICE_DEPENDENCY_ACCESS_MARKER,
  SERVICE_YIELD_REQUEST_MARKER,
} from './craft-generator-runtime';
