import { provideCraftDebugSessionCapture } from '@craft-ts/ai';

function isLoopbackUrl(value: string): boolean {
  try {
    const hostname = new URL(value).hostname.replace(/^\[|\]$/g, '');
    return (
      hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
    );
  } catch {
    return false;
  }
}

/**
 * Records the session for the local log server. Values are captured only when
 * that server runs on this machine.
 *
 * In its own module so the visual capture can leave it out: see
 * `e2e/design-system.mocks.ts`.
 */
export const provideDemoDebugSessionCapture = (logServerUrl: string) => {
  const local = isLoopbackUrl(logServerUrl);
  return provideCraftDebugSessionCapture({
    webSocketUrl: `${logServerUrl.replace(/^http/, 'ws')}/sessions/ws`,
    captureInputValues: local,
    captureSensitiveInputValues: local,
    captureBrowserStorage: local,
    captureReplayArguments: local,
  });
};
