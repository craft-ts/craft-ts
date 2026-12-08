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
export { ɵcreateCraftProgram } from './lib/craft-gen';
export { ɵretrySchedule } from './lib/craft-program-operators';
export {
  ɵonCraftTemporalRuntimeOverride,
  ɵinjectCraftTemporalRuntime,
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
} from './lib/craft-primitive-registry';
export { ɵinjectCraftRuntimeMode } from './lib/craft-runtime-mode';
export { ɵloopGuardOf } from './lib/loop-guard';
export { ɵsetCraftReplayMode } from './lib/craft-replay';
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
export { ɵregisterCraftMcpBridgeMethod } from './lib/dev-tools-bridge-methods';
export { ɵsetCraftTestMounter } from './lib/host/craft-test-bed';
export {
  CRAFT_APP_START as ɵCRAFT_APP_START,
  getCraftRootDefaultProviders as ɵgetCraftRootDefaultProviders,
  inject as ɵinject,
  createCraftChildInjector as ɵcreateCraftChildInjector,
  ɵcreatePreparedChildInjector,
  ɵprepareChildInjectorProviders,
  ɵinjectorInstance,
  HostElementRef as ɵHostElementRef,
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
  ɵcraftPrivateCell,
} from './lib/host/craft-signal';
export type { ɵCraftPrivateCell } from './lib/host/craft-signal';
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
export { ɵinjectCraftNodeEffectFactoryIn } from './lib/craft-node-directive';
export {
  ɵisOutsideBehaviorProof,
  ɵbehaviorTarget,
} from './lib/behavior-proof-recorder';
export { ɵcraftTestProviders } from './lib/craft-test-providers';
export { ɵexecuteFactoryIn } from './lib/craft-generator-runtime';
export { ɵunwrapFieldExceptionSource } from './lib/form/field-exception';
export {
  ɵregisterDefaultCraftPendingComponent,
  ɵinjectCraftLoadingText,
} from './lib/craft-pending';
export { ɵinjectCraftRouteActivationTracker } from './lib/craft-route-activation';
export { ɵwithSettledReadObserver } from './lib/craft-settled';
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
