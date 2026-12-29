import { getReplaySteps } from '@craft-ts/ai';
import { craftExpose, craftService, craftUse } from '@craft-ts/core';
import {
  after,
  cancelAfter,
  cancelEvery,
  every,
  hasFrame,
  hideDialogOverlay,
  layoutFrames,
  loadFrame,
  monotonicMs,
  observeStage,
  paintTiles,
  postToFrame,
  replayTileAlone,
  setFrameAddress,
  setFramePlaceholder,
  setTileHidden,
  showDialogOverlay,
} from '../util/replay-browser';
import {
  describeReplayDialog,
  parseLocalTarget,
  REPLAY_CHANNEL,
  REPLAY_DATE_QUERY_PARAM,
  REPLAY_QUERY_MARKER,
  replaySessionStartAtMs,
  terminalStateOf,
  visibilityTimeline,
  type ReplayFrameConnection,
} from '../util/replay-model';
import {
  continuations,
  recordingClock,
  replayParticipantIds,
  ReplayState,
  sessionForParticipant,
  sessionsForReplay,
} from './replay-state';

export const { ReplayPlayback } = craftService(
  { name: 'replayPlayback', providedIn: 'global' },
  function* () {
    const {
      activeReplayParticipantId,
      completedReplayEventIds,
      dialogTimers,
      frameConnections,
      hasDifference,
      participantStates,
      registers,
      replayableEvents,
      replayIndex,
      replayScales,
      replaySkeletonVisible,
      replayState,
      replayViewports,
      selectedParticipantId,
      session,
      sessionParticipants,
      setStates,
    } = (yield* ReplayState()).imperative;

    /**
     * The replay while it runs: the loading veil, the countdown to the next
     * action, the clock that tells which tab was in front, and the progress the
     * tabs report. Everything here reads and writes the state; the browser is
     * reached through `replay-browser`.
     */

    /* ── the loading veil ───────────────────────────────────────────────────── */

    function beginReplayLoadingIndicator(): void {
      if (
        craftUse(replaySkeletonVisible()) ||
        registers.skeletonTimer !== undefined
      )
        return;
      setStates({ replaySkeletonVisible: false });
      registers.skeletonTimer = after(300, () => {
        setStates({ replaySkeletonVisible: true });
        registers.skeletonTimer = undefined;
      });
    }

    function endReplayLoadingIndicator(): void {
      if (registers.skeletonTimer !== undefined) {
        cancelAfter(registers.skeletonTimer);
        registers.skeletonTimer = undefined;
      }
      setStates({ replaySkeletonVisible: false });
    }

    /* ── the countdown to the next action ───────────────────────────────────── */

    function setNextActionCountdown(delayMs: number | undefined): void {
      if (registers.countdownTimer !== undefined) {
        cancelEvery(registers.countdownTimer);
        registers.countdownTimer = undefined;
      }
      if (delayMs === undefined || !Number.isFinite(delayMs)) {
        setStates({ nextActionDelayMs: undefined });
        return;
      }

      const duration = Math.max(0, delayMs);
      const startedAt = monotonicMs();
      setStates({ nextActionDelayMs: duration });
      if (duration === 0) return;
      registers.countdownTimer = every(100, () => {
        const remaining = Math.max(0, duration - (monotonicMs() - startedAt));
        setStates({ nextActionDelayMs: remaining });
        if (remaining === 0 && registers.countdownTimer !== undefined) {
          cancelEvery(registers.countdownTimer);
          registers.countdownTimer = undefined;
        }
      });
    }

    /* ── the stage ──────────────────────────────────────────────────────────── */

    function updateReplayViewport(): void {
      const scaled = layoutFrames(
        replayParticipantIds().map((participantId) => ({
          participantId,
          viewport: () =>
            replayViewports.get(participantId) ??
            sessionForParticipant(participantId)?.viewport ??
            craftUse(session())?.viewport,
        })),
      );
      if (!scaled) return;
      let primaryScale = 1;
      for (const { participantId, scale } of scaled) {
        replayScales.set(participantId, scale);
        if (
          participantId === craftUse(selectedParticipantId()) ||
          primaryScale === 1
        )
          primaryScale = scale;
      }
      // A tab shown alone is the one the scale speaks of.
      const alone = replayTileAlone();
      if (alone !== undefined)
        primaryScale =
          scaled.find((item) => item.participantId === alone)?.scale ??
          primaryScale;
      setStates({ replayViewportScale: primaryScale });
    }

    function observeReplayStage(): void {
      observeStage(updateReplayViewport);
    }

    /* ── what a replayed page shows ─────────────────────────────────────────── */

    function hideReplayDialog(participantId: string): void {
      const timer = dialogTimers.get(participantId);
      if (timer !== undefined) cancelAfter(timer);
      dialogTimers.delete(participantId);
      hideDialogOverlay(participantId);
    }

    function showReplayDialog(participantId: string, value: unknown): void {
      const dialog = describeReplayDialog(value);
      if (!dialog) return;
      hideReplayDialog(participantId);
      if (!showDialogOverlay(participantId, dialog)) return;
      if (dialog.durationMs > 0)
        dialogTimers.set(
          participantId,
          after(dialog.durationMs + 250, () => hideReplayDialog(participantId)),
        );
    }

    function updateReplayFrameUrl(
      participantId: string,
      value: unknown,
      expectedOrigin: string,
    ): void {
      if (typeof value !== 'string') return;
      try {
        const url = new URL(value);
        if (url.origin !== expectedOrigin) return;
        // The replay markers are added by the dashboard and are not part of the
        // page's meaningful location.
        url.searchParams.delete(REPLAY_QUERY_MARKER);
        url.searchParams.delete(REPLAY_DATE_QUERY_PARAM);
        setFrameAddress(participantId, url.href);
      } catch {
        // Ignore malformed URLs from the embedded application.
      }
    }

    /* ── which tab is in front ──────────────────────────────────────────────── */

    function updateReplayTileIndicators(): void {
      paintTiles(
        registers.visibilityParticipantIds.map((id) => {
          const recordedActive = registers.recordedActiveParticipantId === id;
          const actionTarget = registers.actionParticipantId === id;
          const state = participantStates.get(id)?.state;
          const message =
            state === 'closed'
              ? 'Onglet fermé'
              : state === 'interrupted'
                ? 'Connexion interrompue'
                : craftUse(replayState()) === 'paused'
                  ? 'En pause'
                  : state === 'hidden'
                    ? 'Non visible'
                    : undefined;
          return {
            participantId: id,
            focus: recordedActive,
            action: actionTarget,
            badge:
              recordedActive && actionTarget
                ? 'ACTIF · ACTION'
                : recordedActive
                  ? 'ACTIF'
                  : actionTarget
                    ? 'ACTION'
                    : '',
            veil:
              message === undefined
                ? undefined
                : {
                    message,
                    dim:
                      state === 'hidden' &&
                      craftUse(replayState()) !== 'paused',
                    collapsible: state === 'hidden',
                  },
          };
        }),
      );
    }

    function setReplayActionTarget(participantId: string): void {
      registers.actionParticipantId = participantId;
      setStates({ activeReplayParticipantId: participantId });
      updateReplayTileIndicators();
    }

    function updateActiveReplayFrame(
      elapsedMs = registers.clockElapsedMs,
    ): void {
      const participantIds = registers.visibilityParticipantIds;
      if (participantIds.length === 0) return;
      const at = registers.visibilityOriginMs + elapsedMs;
      let changed = false;
      for (
        let change = registers.visibilityTimeline[registers.visibilityCursor];
        change !== undefined && change.time <= at;
        change = registers.visibilityTimeline[registers.visibilityCursor]
      ) {
        registers.visibilityCursor += 1;
        participantStates.set(change.participantId, {
          state: change.state,
          time: change.time,
        });
        changed = true;
      }
      if (!changed) {
        updateReplayTileIndicators();
        return;
      }
      const states = [...participantStates.entries()];
      const focused = states
        .filter(([, value]) => value.state === 'visible')
        .sort((left, right) => right[1].time - left[1].time)[0];
      const fallback = states
        .filter(
          ([, value]) =>
            value.state !== 'hidden' &&
            value.state !== 'closed' &&
            value.state !== 'interrupted',
        )
        .sort((left, right) => right[1].time - left[1].time)[0];
      const participantId = (focused ?? fallback)?.[0] ?? participantIds[0];
      registers.recordedActiveParticipantId = focused?.[0];
      if (!participantId) return;
      if (participantId !== craftUse(activeReplayParticipantId()))
        setStates({ activeReplayParticipantId: participantId });
      updateReplayTileIndicators();
      for (const id of participantIds) {
        const scheduled = frameConnections.get(id)?.status === 'scheduled';
        setTileHidden(
          id,
          scheduled
            ? false
            : craftUse(selectedParticipantId()) === 'all'
              ? false
              : id !== participantId,
        );
      }
    }

    /** A tab that ended in the recording shows how, once the replay is over. */
    function applyReplayTerminalParticipantStates(): void {
      let changed = false;
      for (const participant of craftUse(sessionParticipants())) {
        if (!registers.visibilityParticipantIds.includes(participant.id))
          continue;
        const state = terminalStateOf(participant);
        if (!state) continue;
        participantStates.set(participant.id, {
          state,
          time: Number.POSITIVE_INFINITY,
        });
        changed = true;
      }
      if (changed) updateReplayTileIndicators();
    }

    function prepareReplayVisibilityTimeline(): void {
      registers.visibilityParticipantIds = replayParticipantIds();
      registers.recordedActiveParticipantId = undefined;
      const slices = sessionsForReplay();
      const clock = recordingClock();
      // The playback clock starts at its first replayable action, not when the
      // archive was first opened. Seed visibility from that same point so state
      // changes during a long idle period are applied before the first action.
      const firstAction = replayableEvents()[0];
      registers.visibilityOriginMs =
        firstAction?.globalElapsedMs ??
        firstAction?.elapsedMs ??
        replaySessionStartAtMs(slices, clock);
      registers.visibilityTimeline = visibilityTimeline(
        slices,
        clock,
        registers.visibilityParticipantIds,
        continuations(),
      );
      registers.visibilityCursor = 0;
      participantStates.clear();
      updateActiveReplayFrame(0);
      if (replayableEvents().length === 0)
        applyReplayTerminalParticipantStates();
    }

    /* ── the tabs' progress ─────────────────────────────────────────────────── */

    function updateGlobalProgress(
      participantId: string,
      localIndex: number,
    ): void {
      const participantSession = sessionForParticipant(participantId);
      if (!participantSession) return;
      const localActions = getReplaySteps(participantSession.events);
      for (const event of localActions.slice(0, Math.max(0, localIndex)))
        completedReplayEventIds.add(event.id);
      const ordered = replayableEvents();
      let completedPrefix = 0;
      for (
        let next = ordered[completedPrefix];
        next !== undefined && completedReplayEventIds.has(next.id);
        next = ordered[completedPrefix]
      )
        completedPrefix += 1;
      setStates({ replayIndex: completedPrefix });
    }

    function updateGlobalReplayState(): void {
      const activeIds = replayParticipantIds();
      const active = activeIds.map((id) => frameConnections.get(id));
      const framesConnected =
        active.length > 0 &&
        active.every(
          (connection) =>
            connection !== undefined &&
            ((connection.connected && connection.started) ||
              connection.status === 'scheduled' ||
              (connection.status === 'preparing' &&
                (registers.playbackRequested || connection.startOffsetMs > 0))),
        );
      const states = active.flatMap((connection) =>
        connection ? [connection.status] : [],
      );
      let nextReplayState:
        | 'error'
        | 'completed'
        | 'playing'
        | 'paused'
        | 'ready'
        | 'preparing' = 'preparing';
      if (states.includes('error')) nextReplayState = 'error';
      // The global cursor advances only after an interaction has settled and its
      // participant has reported progress. Hidden iframe timers can delay the
      // final "completed" status message even after every recorded action ran.
      else if (
        replayableEvents().length > 0 &&
        craftUse(replayIndex()) >= replayableEvents().length &&
        !hasDifference()
      )
        nextReplayState = 'completed';
      else if (
        states.includes('playing') ||
        (registers.playbackRequested &&
          states.some((state) => state !== 'completed' && state !== 'error'))
      )
        nextReplayState = 'playing';
      else if (
        states.length > 0 &&
        states.every((state) => state === 'completed')
      )
        nextReplayState = 'completed';
      else if (states.includes('paused')) nextReplayState = 'paused';
      else if (framesConnected) nextReplayState = 'ready';
      setStates({ connected: framesConnected, replayState: nextReplayState });
      const hasStartedParticipant = active.some(
        (connection) => connection?.connected && connection.started,
      );
      if (hasStartedParticipant || states.includes('error'))
        endReplayLoadingIndicator();
      if (nextReplayState === 'completed')
        applyReplayTerminalParticipantStates();
      if (
        nextReplayState !== 'playing' &&
        registers.clockStartedAt !== undefined
      ) {
        freezeReplayVisibilityClock();
      }
      updateReplayTileIndicators();
    }

    /* ── talking to the tabs ────────────────────────────────────────────────── */

    /** Sends a command to every connected tab, or to one. */
    function send(
      type: string,
      payload: Readonly<Record<string, unknown>> = {},
      participantId?: string,
    ): void {
      const connections = participantId
        ? [frameConnections.get(participantId)]
        : [...frameConnections.values()];
      for (const connection of connections) {
        if (!connection?.connected) continue;
        const target = parseLocalTarget(connection.href);
        if (!target.ok) continue;
        postToFrame(
          connection.participantId,
          {
            channel: REPLAY_CHANNEL,
            type,
            replayRunId: connection.replayRunId,
            ...payload,
          },
          target.url.origin,
        );
      }
    }

    /* ── opening the tabs, the clock ────────────────────────────────────────── */

    function launchReplayParticipant(connection: ReplayFrameConnection): void {
      if (connection.status !== 'scheduled') return;
      if (!hasFrame(connection.participantId)) return;
      connection.status = 'preparing';
      setFramePlaceholder(
        connection.participantId,
        'Ouverture au moment enregistré…',
      );
      loadFrame(connection.participantId, connection.href);
      updateGlobalReplayState();
    }

    function launchDueReplayParticipants(elapsedMs: number): void {
      for (const connection of frameConnections.values()) {
        if (
          connection.status === 'scheduled' &&
          connection.startOffsetMs <= elapsedMs
        )
          launchReplayParticipant(connection);
      }
    }

    function stopReplayVisibilityClock(): void {
      if (registers.clockTimer !== undefined) cancelEvery(registers.clockTimer);
      registers.clockTimer = undefined;
      registers.clockStartedAt = undefined;
    }

    function freezeReplayVisibilityClock(): void {
      if (registers.clockStartedAt !== undefined)
        registers.clockElapsedMs += monotonicMs() - registers.clockStartedAt;
      stopReplayVisibilityClock();
      updateActiveReplayFrame(registers.clockElapsedMs);
    }

    function playReplay(): void {
      registers.playbackRequested = true;
      // A page still mounting would play ahead of its own delays: it gets the
      // command when it says it is ready (`onFrameReady`).
      for (const connection of frameConnections.values())
        if (connection.frameReady) send('play', {}, connection.participantId);
      stopReplayVisibilityClock();
      const baseElapsedMs = registers.clockElapsedMs;
      registers.clockStartedAt = monotonicMs();
      registers.clockTimer = every(40, () => {
        if (registers.clockStartedAt === undefined) return;
        registers.clockElapsedMs =
          baseElapsedMs + monotonicMs() - registers.clockStartedAt;
        launchDueReplayParticipants(registers.clockElapsedMs);
        updateActiveReplayFrame(registers.clockElapsedMs);
        if (
          craftUse(replayState()) === 'completed' ||
          craftUse(replayState()) === 'error'
        )
          stopReplayVisibilityClock();
      });
      updateActiveReplayFrame(registers.clockElapsedMs);
    }

    function pauseReplay(): void {
      registers.playbackRequested = false;
      freezeReplayVisibilityClock();
      send('pause');
    }

    yield* craftExpose(
      'beginReplayLoadingIndicator',
      beginReplayLoadingIndicator,
    );
    yield* craftExpose('endReplayLoadingIndicator', endReplayLoadingIndicator);
    yield* craftExpose('setNextActionCountdown', setNextActionCountdown);
    yield* craftExpose('updateReplayViewport', updateReplayViewport);
    yield* craftExpose('observeReplayStage', observeReplayStage);
    yield* craftExpose('hideReplayDialog', hideReplayDialog);
    yield* craftExpose('showReplayDialog', showReplayDialog);
    yield* craftExpose('updateReplayFrameUrl', updateReplayFrameUrl);
    yield* craftExpose(
      'updateReplayTileIndicators',
      updateReplayTileIndicators,
    );
    yield* craftExpose('setReplayActionTarget', setReplayActionTarget);
    yield* craftExpose('updateActiveReplayFrame', updateActiveReplayFrame);
    yield* craftExpose(
      'applyReplayTerminalParticipantStates',
      applyReplayTerminalParticipantStates,
    );
    yield* craftExpose(
      'prepareReplayVisibilityTimeline',
      prepareReplayVisibilityTimeline,
    );
    yield* craftExpose('updateGlobalProgress', updateGlobalProgress);
    yield* craftExpose('updateGlobalReplayState', updateGlobalReplayState);
    yield* craftExpose('send', send);
    yield* craftExpose('launchReplayParticipant', launchReplayParticipant);
    yield* craftExpose(
      'launchDueReplayParticipants',
      launchDueReplayParticipants,
    );
    yield* craftExpose('stopReplayVisibilityClock', stopReplayVisibilityClock);
    yield* craftExpose(
      'freezeReplayVisibilityClock',
      freezeReplayVisibilityClock,
    );
    yield* craftExpose('playReplay', playReplay);
    yield* craftExpose('pauseReplay', pauseReplay);
  },
);
