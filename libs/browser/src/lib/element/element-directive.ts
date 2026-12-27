import type { ɵinjectCraftPlatform } from '@craft-ts/core/internal';
import {
  ɵisCraftReplaySession,
  ɵonCraftReplayModeChange,
} from '@craft-ts/core/internal';

/** @internal */
export function ɵisServer(
  platform: ReturnType<typeof ɵinjectCraftPlatform>,
): boolean {
  return (
    platform?.kind === 'server' || (!platform && typeof window === 'undefined')
  );
}

/**
 * @internal Runs `attach` while the application is live. A replay session
 * detaches it: nothing observes the browser while a recording plays.
 */
export function ɵattachWhenLive(attach: () => () => void): () => void {
  let detach: (() => void) | undefined;
  const sync = (replaying: boolean) => {
    detach?.();
    detach = replaying ? undefined : attach();
  };
  const stop = ɵonCraftReplayModeChange(sync);
  sync(ɵisCraftReplaySession());
  return () => {
    stop();
    detach?.();
    detach = undefined;
  };
}
