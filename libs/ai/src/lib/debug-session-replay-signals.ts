import { hasReplayStorageRestoreMarker } from './debug-session-browser-storage';

/** Query marker used for URL-mode replay launches. */
export const CRAFT_DEBUG_REPLAY_QUERY_PARAM = 'craft-debug-replay';

/**
 * Civil time of the recording's start (epoch milliseconds), beside the marker:
 * a page can read the date while it mounts, before the session reaches it.
 */
export const CRAFT_DEBUG_REPLAY_DATE_QUERY_PARAM = 'craft-debug-replay-date';

/** Message channel shared by the dashboard and the bridge of the target app. */
export const CRAFT_DEBUG_REPLAY_CHANNEL = 'craft-debug-replay';

/**
 * Query marker of a live debug launch: the app was opened by the dashboard
 * from an app snapshot and waits for it before bootstrapping. Its value is the
 * id of the launch.
 */
export const CRAFT_DEBUG_SNAPSHOT_QUERY_PARAM = 'craft-debug-snapshot';

/** Same-document signal to keep active replay events out of the local archive. */
export const CRAFT_DEBUG_REPLAY_PERSISTENCE_EVENT =
  'craft-debug-replay-persistence';

export function isCraftDebugReplayLaunch(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    new URLSearchParams(window.location.search).get(
      CRAFT_DEBUG_REPLAY_QUERY_PARAM,
    ) === '1' || hasReplayStorageRestoreMarker()
  );
}

/** The date a replay launch opens the page at, when its address says it. */
export function craftDebugReplayLaunchDate(): number | undefined {
  if (typeof window === 'undefined') return undefined;
  const value = new URLSearchParams(window.location.search).get(
    CRAFT_DEBUG_REPLAY_DATE_QUERY_PARAM,
  );
  const date = value ? Number(value) : Number.NaN;
  return Number.isFinite(date) ? date : undefined;
}

export function setCraftDebugReplayPersistencePaused(paused: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(CRAFT_DEBUG_REPLAY_PERSISTENCE_EVENT, {
      detail: { paused },
    }),
  );
}
