import type { Subscribable } from '@craft-ts/core';
import type {
  SendContextEvent,
  SendContextSessionSnapshot,
} from './send-context-session';

/**
 * The recorder's own measures (`browser.longtask`, `browser.slow-event`,
 * `browser.heartbeat`) are events of the session like any other, and the
 * overlay is a page of the app they measure: a timeline that showed them would
 * redraw on every one, which stalls the page, which makes the next one.
 */
export function isPerformanceEvent(event: SendContextEvent): boolean {
  return event.kind === 'performance';
}

/** What a snapshot shows of itself, as a person reading the overlay sees it. */
type ShownSnapshot = Readonly<{
  /** The session appends in place: the array changes only when it is cleared. */
  events: readonly SendContextEvent[];
  last: SendContextEvent | undefined;
  count: number;
  activeClipId: string | undefined;
  /** A clip grows with every event; its identity and its bounds do not. */
  clips: string;
}>;

function shownOf(snapshot: SendContextSessionSnapshot): ShownSnapshot {
  let last: SendContextEvent | undefined;
  let count = 0;
  for (const event of snapshot.events) {
    if (isPerformanceEvent(event)) continue;
    last = event;
    count += 1;
  }
  return {
    events: snapshot.events,
    last,
    count,
    activeClipId: snapshot.activeClipId,
    clips: snapshot.clips
      .map((clip) =>
        [
          clip.id,
          clip.participantId,
          clip.label,
          clip.startedAt,
          clip.stoppedAt,
          clip.truncated,
        ].join('|'),
      )
      .join('\n'),
  };
}

const sameShown = (a: ShownSnapshot, b: ShownSnapshot): boolean =>
  a.events === b.events &&
  a.last === b.last &&
  a.count === b.count &&
  a.activeClipId === b.activeClipId &&
  a.clips === b.clips;

/**
 * Hands `publish` the snapshots that change what the overlay shows: one that
 * only appended performance events, or grew a clip, is not one.
 */
export function relayShownSnapshots(
  snapshots: Subscribable<SendContextSessionSnapshot>,
  publish: (snapshot: SendContextSessionSnapshot) => void,
): { unsubscribe(): void } {
  let shown: ShownSnapshot | undefined;
  return snapshots.subscribe({
    next: (snapshot) => {
      const next = shownOf(snapshot);
      if (shown && sameShown(shown, next)) return;
      shown = next;
      publish(snapshot);
    },
  });
}
