/**
 * The narrow seam between Craft's runtime and a debug-session recorder.
 *
 * Primitives, the renderer and the replay transports report what happened
 * through `ɵinjectDebugSessionRecorder()`. The recorder itself (sessions,
 * clips, exports, the AI overlay) ships in `@craft-ts/ai`, which installs its
 * lookup when an application provides a session. Without it, every lookup
 * returns `null` and nothing is recorded.
 */

/** @internal Phase of a recorded runtime event. */
export type ɵDebugSessionEventPhase =
  | 'started'
  | 'emitted'
  | 'succeeded'
  | 'failed';

/** @internal DOM element described by a recorded event. */
export type ɵDebugSessionEventTarget = Readonly<{
  tagName: string;
  textContent?: string;
  outerHTML?: string;
  selector?: string;
}>;

/** @internal Details the runtime attaches to a recorded event. */
export type ɵDebugSessionEventDetails = Readonly<{
  elapsedMs?: number;
  name?: string;
  operationId?: string;
  correlationId?: string;
  payload?: unknown;
  response?: unknown;
  state?: unknown;
  targets?: readonly ɵDebugSessionEventTarget[];
  source?: string;
  replayAddress?: string;
}>;

/** @internal What the runtime needs from an active debug-session recorder. */
export interface ɵDebugSessionRecorder {
  readonly activeClip: object | undefined;
  /** Milliseconds on the recorder's monotonic clock. */
  elapsedTime(): number;
  capture(
    kind: string,
    phase: ɵDebugSessionEventPhase,
    details?: ɵDebugSessionEventDetails,
  ): Readonly<{ id: string }> | undefined;
  /**
   * Calls `listener` each time a recording starts. What was recorded before may
   * be gone by then: a producer records its current value again. Returns the
   * unsubscribe; the recorder drops every listener when it is destroyed.
   */
  ɵonRecordingStart?(listener: () => void): () => void;
}

let recorderLookup: (() => ɵDebugSessionRecorder | null) | undefined;

/**
 * @internal Installs how the runtime finds the recorder of the current
 * injection context. `@craft-ts/ai` calls it when a session is provided.
 */
export function ɵsetDebugSessionRecorderLookup(
  lookup: () => ɵDebugSessionRecorder | null,
): void {
  recorderLookup = lookup;
}

/** @internal The recorder of the current injection context, if any. */
export function ɵinjectDebugSessionRecorder(): ɵDebugSessionRecorder | null {
  return recorderLookup?.() ?? null;
}
