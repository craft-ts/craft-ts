/**
 * `@craft-ts/ai` — record what a running Craft application does, hand that
 * context to an AI agent, and replay or resume a recorded debug session.
 *
 * Every name here is used by an application or a package of the workspace;
 * the rest of the recorder and overlay stays private to this package.
 */
export {
  DEBUG_SESSION_EXPORT_VERSION,
  DEBUG_SESSION_REPLAY_VERSION,
  provideSendContextEventEnricher,
  type SendContextEnvironmentProfile,
  type SendContextEvent,
  type SendContextReplayExport,
  type SendContextReplaySnapshot,
  type SendContextSessionParticipant,
} from './lib/send-context-session';
export {
  provideCraftDebugSessionCapture,
  provideSendContextToAi,
} from './lib/send-context-to-ai';
export { provideSendContextLauncherComponent } from './lib/send-context-ui.tokens';
export { AiSendContextLauncher } from './lib/ai-send-context-launcher';
export {
  captureDebugSessionEnvironment,
  environmentDifferences,
} from './lib/debug-session-environment';
export {
  supportsDebugSessionExportVersion,
  supportsDebugSessionReplayVersion,
} from './lib/debug-session-format';
export {
  cutUnfinishedTail,
  getReplaySteps,
  splitPageReloads,
  validateDebugSessionExport,
  type ReplayTailCut,
} from './lib/debug-session-replay';
export {
  compileReplayPlan,
  type ReplayCommand,
} from './lib/debug-session-orchestrator';
export {
  buildDebugAppSnapshot,
  type DebugAppSnapshot,
} from './lib/debug-session-app-snapshot';
export {
  planThumbnailCapturePoints,
  type ThumbnailCapturePoint,
} from './lib/debug-session-thumbnail-plan';
export {
  CRAFT_DEBUG_SNAPSHOT_QUERY_PARAM,
  isCraftDebugReplayLaunch,
} from './lib/debug-session-replay-signals';
export { provideCraftDebugReplayBridge } from './lib/debug-session-replay-bridge';
export {
  CRAFT_GUIDED_RESUME_REQUEST_QUERY_PARAM,
  provideCraftGuidedResume,
} from './lib/guided-resume';
export { provideCraftGuidedResumeChat } from './lib/guided-resume-chat';
