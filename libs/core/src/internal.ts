/**
 * `@craft-ts/core/internal` — the runtime hooks the other `@craft-ts/*`
 * packages build on (renderer, streams, effect bridge, AI debug sessions). Every
 * name is `ɵ`-prefixed: no stability guarantee, not for application code.
 */
export {
  runCraftCleanups as ɵrunCraftCleanups,
  destroyCraftOwner as ɵdestroyCraftOwner,
  createCraftCleanup as ɵcreateCraftCleanup,
} from './lib/lifecycle';
export { ɵCRAFT_HEAD_STORE } from './lib/craft-route-head-host';
export { ɵinjectCraftPublicOrigin } from './lib/craft-route-head';
export type { CraftHeadTag as ɵCraftHeadTag } from './lib/craft-route-head-host';
export {
  STREAM_RUN as ɵSTREAM_RUN,
  Teardown as ɵTeardown,
  isCraftStream as ɵisCraftStream,
  pipeCraftStream as ɵpipeCraftStream,
} from './lib/stream-kernel/craft-stream-carrier';
export type {
  AnyCraftStream as ɵAnyCraftStream,
  CraftStream as ɵCraftStream,
  StreamContext as ɵStreamContext,
  StreamOperator as ɵStreamOperator,
  StreamRun as ɵStreamRun,
  StreamSink as ɵStreamSink,
  StreamTraceEvent as ɵStreamTraceEvent,
} from './lib/stream-kernel/craft-stream-carrier';
export type { CraftStreamPipe as ɵCraftStreamPipe } from './lib/stream-kernel/craft-stream-pipe.generated';
export { ɵinjectCraftSecurityPolicy } from './lib/craft-security';
export { inputReadersOf as ɵinputReadersOf } from './lib/craft-service/input-readers';
export { ɵisCraftCommonHttpHeader } from './lib/craft-http-headers';
export { matchesResourceOriginPattern as ɵmatchesResourceOriginPattern } from './lib/craft-resource-origin';
export {
  isSensitiveName as ɵisSensitiveName,
  isSensitiveFieldName as ɵisSensitiveFieldName,
} from './lib/craft-sensitive-name';
export { isSensitiveControl as ɵisSensitiveControl } from './lib/dev-tools-page-actor';
export { ɵcraftNavigationWithin } from './lib/craft-navigation-within';
export { ɵcreateCraftProgram } from './lib/craft-gen';
export { ɵretrySchedule } from './lib/craft-program-operators';
export {
  ɵonCraftTemporalRuntimeOverride,
  ɵinjectCraftTemporalRuntime,
  ɵCraftReplayTemporalRuntime,
} from './lib/temporal-runtime';
export {
  ɵcraftRandomUUID,
  ɵinjectCraftRandomRuntime,
} from './lib/craft-random-runtime';
export { ɵinjectPersistedStorageSnapshotRegistry } from './lib/persisted-storage-snapshot';
export { ɵinjectCraftMethodReplayRegistry } from './lib/craft-method-replay-registry';
export {
  ɵclearCraftPrimitiveReplaySnapshots,
  ɵinjectCraftPrimitiveRegistry,
  ɵisCraftExceptionMarker,
} from './lib/craft-primitive-registry';
export { ɵrequireMachineScope } from './lib/craft-state-machine-runtime';
export { ɵinjectCraftPlatform } from './lib/craft-platform';
export { ɵinjectCraftRuntimeMode } from './lib/craft-runtime-mode';
export { ɵloopGuardOf } from './lib/loop-guard';
export {
  ɵsetCraftReplayMode,
  ɵonCraftReplayModeChange,
  ɵisCraftReplaySession,
} from './lib/craft-replay';
export { ɵinjectCraftHydrationRuntime } from './lib/craft-hydration';
export {
  ɵcraftEffectRef,
  ɵeffectOwnerTags,
  ɵeffectRegistry,
  ɵCraftRenderEffect,
} from './lib/craft-effect';
export {
  ɵcraftValueService,
  ɵresolveOptionalService,
  ɵcreateHostTaggedInjector,
  ɵSERVICE_NOT_FOUND,
  ɵHOST_TAG_LIST,
} from './lib/craft-service';
export {
  ɵcraftMcpBridgeMethod,
  ɵregisterCraftMcpBridgeMethod,
} from './lib/dev-tools-bridge-methods';
export {
  ɵanswerCraftRegistryRequest,
  ɵisCraftRegistryBridgeMethod,
} from './lib/dev-tools-function-registry';
export { ɵmarkCraftDevToolingSocket } from './lib/craft-dev-tooling-sockets';
export { ɵsetCraftTestMounter } from './lib/host/craft-test-bed';
export {
  CRAFT_APP_START as ɵCRAFT_APP_START,
  appStartCompletion as ɵappStartCompletion,
  getCraftRootDefaultProviders as ɵgetCraftRootDefaultProviders,
  inject as ɵinject,
  createCraftChildInjector as ɵcreateCraftChildInjector,
  ɵcreatePreparedChildInjector,
  ɵprepareChildInjectorProviders,
  ɵinjectorInstance,
  HostElementRef as ɵHostElementRef,
  CraftErrorHandler as ɵCraftErrorHandler,
  computed as ɵcomputed,
  ɵEffectScheduler,
  ɵCRAFT_INJECTOR_SCOPE,
} from './lib/host/craft-compat';
export {
  ɵcraftAppState,
  ɵcraftAppSequence,
  ɵinjectCraftAppState,
  ɵcurrentCraftAppState,
} from './lib/host/craft-app-state';
export type {
  ɵCraftAppState,
  ɵCraftAppSequence,
} from './lib/host/craft-app-state';
export {
  craftBatch as ɵcraftBatch,
  craftWatch as ɵcraftWatch,
  ɵcurrentReserve,
  ɵcreateReserve,
  ɵrunInReserve,
  ɵrunAsReserveHost,
  ɵholdReserve,
  ɵwakeReserves,
  ɵisReserveHeld,
  ɵonReserveChange,
  ɵwhenAwake,
  ɵcraftPrivateCell,
  ɵcraftRunWasReached,
  ɵcraftRunAgainIfReached,
  ɵcraftWatchValue,
} from './lib/host/craft-signal';
export type { ɵCraftPrivateCell, ɵReserve } from './lib/host/craft-signal';
export { ɵinjectCraftHost, ɵwriteCssStyle } from './lib/host/craft-dom';
export {
  ɵinjectCraftMatch,
  ɵinjectCraftChildMatch,
  ɵinjectCraftCompiledRoutes,
  ɵinjectCraftRouterRuntime,
} from './lib/craft-router-tokens';
export { ɵsettledReader, ɵsettledValueReader } from './lib/yieldable';
export { RAW_REACTIVE_VALUE as ɵRAW_REACTIVE_VALUE } from './lib/reactive-read';
export {
  ɵcorrelationIdForDomEvent,
  ɵcurrentCorrelationId,
  ɵinjectCorrelationIdService,
  ɵinjectCorrelationIdServiceIn,
} from './lib/correlation-id';
export { ɵinjectCraftDomEventHooks } from './lib/dom-event-hook';
export {
  ɵinstallCraftHttpResumeBarrier,
  ɵisCraftHttpTransportActive,
  ɵinstallCraftHttpReplay,
  ɵadvanceCraftHttpReplay,
  ɵinvokeCraftHttpTransport,
  ɵdescribeCraftHttpResponse,
} from './lib/craft-http-trace';
export {
  ɵchildCraftRenderIdentity,
  ɵprovideCraftRenderIdentityReading,
} from './lib/craft-render-identity';
export type {
  ɵCraftReplayTargetRecord,
  ɵCraftReplayTargetTree,
} from './lib/craft-replay-target';
export {
  ɵcaptureCraftReplayTarget,
  ɵcreateCraftReplayTargetTree,
  ɵlinkCraftReplayTarget,
  ɵregisterCraftReplayTarget,
  ɵresolveCraftReplayTarget,
  ɵunlinkCraftReplayTarget,
} from './lib/craft-replay-target';
export {
  ɵregisterCraftDeferReplayTarget,
  ɵresolveCraftDeferReplayTarget,
} from './lib/craft-defer-replay';
export { ɵinjectCraftSsrPolicy } from './lib/craft-ssr';
export {
  ɵinjectAppSnapshotRegistry,
  ɵinjectTakeAppSnapshot,
  ɵinjectTakeAppSnapshotIn,
} from './lib/take-app-snapshot';
export {
  ɵinjectComponentRegister,
  ɵfallbackComponentRegister,
} from './lib/component-register';
export { ɵregisterCraftTarget } from './lib/craft-register-for-runtime';
export { ɵcraftTargetWrappers } from './lib/craft-target-runtime';
export {
  ɵinjectCraftNodeEffectFactoryIn,
  type ɵCRAFT_NODE_DIRECTIVE_READS,
  type ɵCraftNodeDirectiveReadsCarrier,
  type ɵCraftWaitRequest,
} from './lib/craft-node-directive';
export { runCraftReplayTrigger as ɵrunCraftReplayTrigger } from './lib/craft-replay-trigger';
export {
  ɵisOutsideBehaviorProof,
  ɵbehaviorTarget,
} from './lib/behavior-proof-recorder';
export { ɵonQueryMethodInvocation } from './lib/query-method-invocation';
export { ɵcraftTestProviders } from './lib/craft-test-providers';
export { ɵexecuteFactoryIn } from './lib/craft-generator-runtime';
export { ɵunwrapFieldExceptionSource } from './lib/form/field-exception';
export { ɵinjectAsyncTimings } from './lib/async-timings';
export { ɵinjectCraftLoadingText } from './lib/craft-pending';
export { ɵinjectCraftRouteActivationTracker } from './lib/craft-route-activation';
export {
  ɵholdSettledRead,
  ɵwithSettledReadObserver,
  ɵsettledNoticeOf,
  ɵsettledNoticesOf,
} from './lib/craft-settled';
export {
  ɵwasReplayDomEventCaptured,
  ɵmarkReplayDomEventCaptured,
  ɵreplayScrollAncestors,
  ɵstableReplaySelector,
} from './lib/replay-dom-selector';
export type {
  ɵDebugSessionEventDetails,
  ɵDebugSessionEventPhase,
  ɵDebugSessionEventTarget,
  ɵDebugSessionRecorder,
} from './lib/debug-session-recorder';
export {
  ɵinjectDebugSessionRecorder,
  ɵsetDebugSessionRecorderLookup,
} from './lib/debug-session-recorder';

/*
 * Types the declaration files of a library built on Craft refer to.
 *
 * A `craftService`, a primitive or a component declared outside core has an
 * inferred type made of these. TypeScript writes them in the library's `.d.ts`
 * as `import("@craft-ts/core/internal").ɵName<…>` rather than spelling out
 * their structure, whose `unique symbol` keys no other package can name
 * (TS4023, TS4118) and whose expansion outgrows what it serializes (TS7056).
 * Not for application code: they are named, not stable.
 */
export type {
  ComponentDependencyContract as ɵComponentDependencyContract,
  ComponentProvidedMap as ɵComponentProvidedMap,
  DependencyMapFromSealedEntries as ɵDependencyMapFromSealedEntries,
  SealedDependencyEntry as ɵSealedDependencyEntry,
} from './lib/branded-component/branded-component';
export type { TrackedCraftComputed as ɵTrackedCraftComputed } from './lib/craft-computed';
export type { CraftExceptionBrand as ɵCraftExceptionBrand } from './lib/craft-exception';
export type {
  CraftHttpClientCodeExceptionHelper as ɵCraftHttpClientCodeExceptionHelper,
  CraftHttpClientContentExceptionHelper as ɵCraftHttpClientContentExceptionHelper,
  CraftHttpClientExceptionDependencies as ɵCraftHttpClientExceptionDependencies,
  CraftHttpClientExceptionDependenciesMetadata as ɵCraftHttpClientExceptionDependenciesMetadata,
  CraftHttpClientExceptionDependencyRequest as ɵCraftHttpClientExceptionDependencyRequest,
  CraftHttpClientExceptionTypeDependencies as ɵCraftHttpClientExceptionTypeDependencies,
  CraftHttpClientHeaderExceptionHelper as ɵCraftHttpClientHeaderExceptionHelper,
  CraftHttpClientStatusExceptionHelper as ɵCraftHttpClientStatusExceptionHelper,
  CraftHttpClientSuccessToken as ɵCraftHttpClientSuccessToken,
  CraftHttpRequestFromConfig as ɵCraftHttpRequestFromConfig,
  CraftHttpTrackedRequest as ɵCraftHttpTrackedRequest,
} from './lib/craft-http-client';
export type {
  CraftMethodBrand as ɵCraftMethodBrand,
  CraftMethodWithReceiver as ɵCraftMethodWithReceiver,
  CraftMethodWithoutReceiver as ɵCraftMethodWithoutReceiver,
  YieldableMethodYields as ɵYieldableMethodYields,
} from './lib/craft-method';
export type {
  RenamedReactiveValueMembers as ɵRenamedReactiveValueMembers,
  ShortcutMemberCarrier as ɵShortcutMemberCarrier,
  ShortcutSignature as ɵShortcutSignature,
  ShortcutSignatureCarrier as ɵShortcutSignatureCarrier,
} from './lib/craft-primitive-gen';
export type { RegisterForDirectValue as ɵRegisterForDirectValue } from './lib/craft-register-for';
export type {
  CraftRouteHelper as ɵCraftRouteHelper,
  RouteWithProvidersBuilder as ɵRouteWithProvidersBuilder,
} from './lib/craft-routes';
export type {
  AbstractProvideFactory as ɵAbstractProvideFactory,
  DeepYieldPropertyShortcut as ɵDeepYieldPropertyShortcut,
  FactoryYields as ɵFactoryYields,
  NestedPropertyDerivedProperties as ɵNestedPropertyDerivedProperties,
  NestedYieldPropertyShortcut as ɵNestedYieldPropertyShortcut,
  NestedYieldPropertyShortcuts as ɵNestedYieldPropertyShortcuts,
  NestedYieldPropertyShortcutsOf as ɵNestedYieldPropertyShortcutsOf,
  OmitInputsYieldPropertyShortcut as ɵOmitInputsYieldPropertyShortcut,
  OmitInputsYieldShortcuts as ɵOmitInputsYieldShortcuts,
  ServiceAccessor as ɵServiceAccessor,
  ServiceAccessorCalls as ɵServiceAccessorCalls,
  ServiceAccessorOmitInputs as ɵServiceAccessorOmitInputs,
  ServiceDependencyAccessRequest as ɵServiceDependencyAccessRequest,
  ServiceHelperDependencies as ɵServiceHelperDependencies,
  ServiceHelperMetadata as ɵServiceHelperMetadata,
  ServiceRuntimeMetaCarrier as ɵServiceRuntimeMetaCarrier,
  ServiceYieldExposureRequest as ɵServiceYieldExposureRequest,
  ShortcutMember as ɵShortcutMember,
  SinglePropertyDerivedProperties as ɵSinglePropertyDerivedProperties,
  SinglePropertyShortcutGenerator as ɵSinglePropertyShortcutGenerator,
  StrictBindings as ɵStrictBindings,
  YieldPropertyShortcut as ɵYieldPropertyShortcut,
  YieldPropertyShortcuts as ɵYieldPropertyShortcuts,
} from './lib/craft-service';
export type { MergeObjectUnion as ɵMergeObjectUnion } from './lib/craft-service.shared';
export type { ConcreteServiceApi as ɵConcreteServiceApi } from './lib/craft-service/service-api-types';
export type {
  FormExceptionMap as ɵFormExceptionMap,
  ValidatedFormValueBrand as ɵValidatedFormValueBrand,
} from './lib/form/insert-form-internals';
export type { ValueWithLengthOrSize as ɵValueWithLengthOrSize } from './lib/form/validator';
export type { CraftSignal as ɵCraftSignal } from './lib/host/craft-signal';
// The interface behind the public `CraftInjector` alias: a declaration that
// infers an injector (`renderCraftComponent` in `@craft-ts/component`) needs
// an entry that exports it, or TypeScript names it by a path into core's build.
export type { CraftInjector as ɵCraftInjectorApi } from './lib/host/craft-injector';
export type { ArraySelectedOutput as ɵArraySelectedOutput } from './lib/insert-select';
export type {
  DeepYieldableBrand as ɵDeepYieldableBrand,
  DeepYieldableInsertionMarker as ɵDeepYieldableInsertionMarker,
  DeepYieldableObject as ɵDeepYieldableObject,
  DeepYieldableProperties as ɵDeepYieldableProperties,
  DeepYieldablePropertyInsertionMarker as ɵDeepYieldablePropertyInsertionMarker,
  DeepYieldableReadRequest as ɵDeepYieldableReadRequest,
  MarkerInsertion as ɵMarkerInsertion,
  ReactiveValueCarrier as ɵReactiveValueCarrier,
  SignalExtraMembers as ɵSignalExtraMembers,
  YieldableReactiveObject as ɵYieldableReactiveObject,
  YieldableValueName as ɵYieldableValueName,
} from './lib/reactive-read';
export type { SourceDependencyCarrier as ɵSourceDependencyCarrier } from './lib/source$';
export type { MergeObject as ɵMergeObject } from './lib/util/types/util.type';
export type {
  YieldableInsertionMethodOf as ɵYieldableInsertionMethodOf,
  YieldableInsertionMethodsOf as ɵYieldableInsertionMethodsOf,
} from './lib/yieldable';
export { PROVIDERS_CALLBACK as ɵPROVIDERS_CALLBACK } from './lib/with-providers';
export {
  ɵprovideCraftFormRender,
  ɵCRAFT_FORM_ATTRIBUTE,
  ɵCRAFT_FORM_RESULT_SCRIPT_ID,
  ɵCRAFT_FORM_RESULT_SELECTOR,
  ɵCRAFT_FORM_TOKEN_FIELD,
} from './lib/server-form-client';
export { ɵkeepTemplateFieldState } from './lib/form/field-state-attributes';
// Named by the declarations of a package that exports a `craftAwait` program.
export { ɵCRAFT_PROMISE_AWAIT_REQUEST_MARKER } from './lib/craft-generator-runtime';
// Behind `a('name', …)` and `handleNavigations(children, …)` in `@craft-ts/component`.
export {
  ɵcraftNamedLink,
  ɵCRAFT_NAMED_LINK,
  ɵCraftNavigationNames,
  ɵprovideCraftNavigations,
} from './lib/craft-navigation';
export type {
  CraftAnswerChoice as ɵCraftAnswerChoice,
  CraftAnsweredNavigationKeys as ɵCraftAnsweredNavigationKeys,
  CraftAnswersCheck as ɵCraftAnswersCheck,
  CraftAnswerYields as ɵCraftAnswerYields,
  CraftNavigationsAskedFromAbove as ɵCraftNavigationsAskedFromAbove,
  CraftNavigationsOfDeps as ɵCraftNavigationsOfDeps,
  CraftRefusedTable as ɵCraftRefusedTable,
  CraftTableContext as ɵCraftTableContext,
  CraftTableRefusal as ɵCraftTableRefusal,
} from './lib/craft-navigation';
export { ɵcraftDraw, ɵcraftNextPage } from './lib/craft-drawing';
export { ɵguardCraftErrorHandler } from './lib/util/craft-render-failure';
