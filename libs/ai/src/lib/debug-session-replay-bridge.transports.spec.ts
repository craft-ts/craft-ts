// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  captureCraftReplayTransportEvent,
  craftReplayAdapter,
  createComponentRegister,
  createCraftInjector,
  provideComponentRegister,
  provideCraftReplayTransports,
  provideCraftRouterRuntimeValue,
  provideCraftRuntimeMode,
  runInCraftContext,
  type CraftInjector,
} from '@craft-ts/core';
import { ɵinjectSendContextSession } from './send-context-session';
import {
  ɵCRAFT_APP_START,
  ɵcreateCraftChildInjector,
  ɵgetCraftRootDefaultProviders,
  ɵinjectCraftRouteActivationTracker,
  ɵinjectCraftTemporalRuntime,
  ɵsetCraftReplayMode,
} from '@craft-ts/core/internal';
import { provideCraftDebugSessionCapture } from './send-context-to-ai';
import { provideCraftDebugReplayBridge } from './debug-session-replay-bridge';
import { CRAFT_DEBUG_REPLAY_CHANNEL } from './debug-session-replay-signals';

const DASHBOARD_ORIGIN = 'http://dashboard.test';

/** The application injector `bootstrapCraft` builds, without mounting a view. */
function createApplicationInjector(
  providers: readonly unknown[],
): CraftInjector {
  return ɵcreateCraftChildInjector(
    [
      ...ɵgetCraftRootDefaultProviders(),
      provideCraftRuntimeMode('production'),
      provideComponentRegister(createComponentRegister()),
      ...providers,
    ],
    createCraftInjector([]),
    'CraftApp',
  );
}

function runAppInitializers(injector: CraftInjector): readonly unknown[] {
  return injector
    .get(ɵCRAFT_APP_START, [])
    .map((initializer) =>
      runInCraftContext(injector, initializer as () => unknown),
    );
}

type PostedMessage = Readonly<Record<string, unknown>> & { type: string };

describe('debug session replay bridge with a custom transport adapter', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    ɵsetCraftReplayMode(false);
    vi.restoreAllMocks();
  });

  /** Boots the bridge inside an iframe-like page controlled by the dashboard. */
  function bootReplayTarget(
    replay: (data: unknown) => void,
    providers: readonly unknown[] = [],
  ) {
    const posted: PostedMessage[] = [];
    const dashboard = {
      postMessage: (message: PostedMessage) => posted.push(message),
    } as unknown as Window;
    vi.spyOn(window, 'parent', 'get').mockReturnValue(
      dashboard as unknown as Window & typeof globalThis,
    );
    const adapter = craftReplayAdapter({
      id: 'probe57',
      match: () => false,
      record: (context) => context.data,
      replay: (context) => replay(context.data),
    });
    const injector = createApplicationInjector([
      ...provideCraftReplayTransports(adapter),
      ...provideCraftDebugSessionCapture(),
      ...provideCraftDebugReplayBridge({ parentOrigins: [DASHBOARD_ORIGIN] }),
      ...providers,
    ]);
    cleanups.push(() => injector.destroy());
    const startResults = runAppInitializers(injector);
    for (const result of startResults)
      if (typeof result === 'function') cleanups.push(result as () => void);
    const session = runInCraftContext(injector, () =>
      ɵinjectSendContextSession(),
    );
    if (!session) throw new Error('The debug session capture is not enabled.');
    return { adapter, session, posted, dashboard, startResults, injector };
  }

  /** Sends a message as the dashboard does, through the window message path. */
  function sendFromDashboard(
    dashboard: Window,
    data: Readonly<Record<string, unknown>>,
  ): void {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { channel: CRAFT_DEBUG_REPLAY_CHANNEL, ...data },
        origin: DASHBOARD_ORIGIN,
        source: dashboard as unknown as MessageEventSource,
      }),
    );
  }

  it('replays a recorded custom transport event through its registered adapter', async () => {
    const replayed = vi.fn();
    const { adapter, session, posted, dashboard } = bootReplayTarget(replayed);
    captureCraftReplayTransportEvent(session, adapter, {
      id: 'probe57',
      url: 'probe:57',
      direction: 'incoming',
      messageType: 'probe',
      data: { n: 1 },
      elapsedMs: 0,
    });
    // One replay step after the transport message: replaying that step moves
    // the replay timeline past the message, as a recorded interaction does.
    session.capture('hover', 'emitted', {
      name: 'hover:enter',
      elapsedMs: 5,
      payload: { action: 'enter', selector: 'body', clientX: 1, clientY: 1 },
    });

    sendFromDashboard(dashboard, {
      type: 'start',
      session: session.exportSessionJson(),
    });

    // The bridge answers a start with either an error or a ready status.
    await vi.waitFor(() => expect(posted).not.toEqual([]));
    const errors = posted
      .filter((message) => message.type === 'error')
      .map((message) => String(message['message']));
    expect(errors).not.toContain(
      'Replay transport adapter is not registered: probe57.',
    );
    expect(errors).toEqual([]);
    expect(posted).toContainEqual(
      expect.objectContaining({ type: 'status', status: 'ready' }),
    );

    sendFromDashboard(dashboard, { type: 'step' });

    await vi.waitFor(() =>
      expect(posted).toContainEqual(
        expect.objectContaining({ type: 'step', state: 'completed' }),
      ),
    );
    expect(replayed).toHaveBeenCalledOnce();
    expect(replayed).toHaveBeenCalledWith({ n: 1 });
    expect(posted.filter((message) => message.type === 'error')).toEqual([]);
  });

  it('does not hold the first render in a replay launch', () => {
    const originalUrl = location.href;
    // Restored last: the bridge cleanup puts `fetch` back first.
    cleanups.push(() => history.replaceState(null, '', originalUrl));
    history.replaceState(null, '', '/?craft-debug-replay=1');

    const { startResults } = bootReplayTarget(() => undefined);

    expect(
      startResults.filter(
        (result) =>
          typeof (result as PromiseLike<unknown> | undefined)?.then ===
          'function',
      ),
    ).toEqual([]);
  });

  describe('delays armed while the page mounted', () => {
    /** One turn of the task queue, which fake timers leave alone. */
    const turn = () =>
      new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          channel.port1.close();
          resolve();
        };
        channel.port2.postMessage(undefined);
      });
    async function until(reached: () => boolean): Promise<void> {
      for (let turns = 0; !reached() && turns < 200; turns++) await turn();
      expect(reached()).toBe(true);
    }

    function launchReplay(
      replay: (data: unknown) => void = () => undefined,
      providers: readonly unknown[] = [],
      address = '/?craft-debug-replay=1',
    ) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const originalUrl = location.href;
      // Restored last: the bridge cleanup puts `fetch` back first.
      cleanups.push(() => {
        history.replaceState(null, '', originalUrl);
        vi.useRealTimers();
      });
      history.replaceState(null, '', address);
      const target = bootReplayTarget(replay, providers);
      // What a stream or a component resolves while the page mounts.
      const clock = runInCraftContext(target.injector, () =>
        ɵinjectCraftTemporalRuntime(),
      );
      const ready = () =>
        target.posted.some((message) => message['status'] === 'ready');
      /** Arms a delay at mount; reports when, and whether before `ready`. */
      const arm = (delayMs: number, owner?: string) => {
        const expired: { at: number; beforeReady: boolean }[] = [];
        const handle = clock.schedule(
          () => expired.push({ at: clock.now(), beforeReady: !ready() }),
          delayMs,
          owner ? { owner } : {},
        );
        return { expired, handle };
      };
      const hover = (elapsedMs: number) =>
        target.session.capture('hover', 'emitted', {
          name: 'hover:enter',
          elapsedMs,
          payload: {
            action: 'enter',
            selector: 'body',
            clientX: 1,
            clientY: 1,
          },
        });
      const created = (elapsedMs: number) =>
        target.session.capture('component-lifecycle', 'emitted', {
          name: 'create:Page',
          elapsedMs,
          payload: { transition: 'create', componentName: 'Page' },
        });
      const activated = (elapsedMs: number) =>
        target.session.capture('route-activation', 'succeeded', {
          name: '/',
          elapsedMs,
          payload: { url: '/', outcome: 'activated' },
        });
      const start = async (message: Record<string, unknown> = {}) => {
        sendFromDashboard(target.dashboard, {
          type: 'start',
          session: target.session.exportSessionJson(),
          ...message,
        });
        await until(ready);
        expect(target.posted.filter(({ type }) => type === 'error')).toEqual(
          [],
        );
      };
      return { ...target, clock, arm, hover, created, activated, start };
    }

    it('expires a delay due before the first action, counted from the mount', async () => {
      const page = launchReplay();
      const delay = page.arm(700);
      page.created(339);
      page.activated(350);
      page.hover(1200);

      await page.start();

      expect(delay.expired).toEqual([{ at: 1039, beforeReady: true }]);
    });

    it('reads the date of the recording before the session arrives, when the address says it', () => {
      const recordedAt = Date.UTC(2026, 0, 2, 3, 4, 5);

      const page = launchReplay(
        undefined,
        [],
        `/?craft-debug-replay=1&craft-debug-replay-date=${recordedAt}`,
      );

      expect(page.clock.dateNow()).toBe(recordedAt);
    });

    it('opens at the current date when the address does not say one', () => {
      const before = Date.now();

      const page = launchReplay();

      expect(page.clock.dateNow()).toBeGreaterThanOrEqual(before);
      expect(page.clock.dateNow()).toBeLessThanOrEqual(Date.now());
    });

    it('arms the delays of a page the router mounts after the start on the recorded mount', async () => {
      const page = launchReplay(undefined, [
        provideCraftRouterRuntimeValue({} as never),
      ]);
      page.created(339);
      page.activated(350);
      page.hover(1200);
      sendFromDashboard(page.dashboard, {
        type: 'start',
        session: page.session.exportSessionJson(),
      });
      for (let turns = 0; turns < 20; turns++) await turn();

      const delay = page.arm(700);
      runInCraftContext(page.injector, () =>
        ɵinjectCraftRouteActivationTracker(),
      ).publish({ url: '/', routePath: '', outcome: 'activated' });
      for (let waited = 0; waited < 5; waited++) {
        await vi.advanceTimersByTimeAsync(20);
        await turn();
      }
      await until(() =>
        page.posted.some((message) => message['status'] === 'ready'),
      );

      expect(delay.expired).toEqual([{ at: 1039, beforeReady: true }]);
    });

    it('keeps a delay still running at the first recorded action', async () => {
      const page = launchReplay();
      const delay = page.arm(700);
      page.created(339);
      page.activated(350);
      page.hover(1000);

      await page.start();

      expect(delay.expired).toEqual([]);
      expect(page.clock.now()).toBe(1000);
      expect(page.clock.pendingTasks().map((task) => task.dueAt)).toContain(
        1039,
      );
    });

    it('delivers a response recorded before a delay expires, then lets the delay run', async () => {
      let cancel: () => void = () => undefined;
      // The page handles the response one task later, as it parses a body.
      const page = launchReplay(() => void turn().then(() => cancel()));
      const delay = page.arm(700);
      cancel = () => void delay.handle.cancel();
      page.created(0);
      captureCraftReplayTransportEvent(page.session, page.adapter, {
        id: 'probe57',
        url: 'probe:57',
        direction: 'incoming',
        messageType: 'probe',
        data: { n: 1 },
        elapsedMs: 500,
      });
      page.hover(1200);

      await page.start();

      expect(delay.expired).toEqual([]);
      expect(delay.handle.snapshot().status).toBe('cancelled');
    });

    it('counts a startup guard still pending from the recorded route chain', async () => {
      const page = launchReplay();
      const delay = page.arm(1500);
      for (const [kind, elapsedMs] of [
        ['routeChain', 100],
        ['routeStage', 110],
      ] as const)
        page.session.capture('navigation', 'started', {
          ...(kind === 'routeStage' ? { name: 'guard' } : {}),
          elapsedMs,
          payload: {
            kind,
            phase: 'run',
            url: '/',
            ...(kind === 'routeStage' ? { stage: 'guard' } : {}),
          },
        });
      page.activated(1610);
      page.created(1620);
      page.hover(2000);

      await page.start();

      expect(delay.expired).toEqual([{ at: 1600, beforeReady: true }]);
    });

    it('places a resumed page on the previous action, lists completed', async () => {
      const page = launchReplay();
      const delay = page.arm(700);
      const frame = page.arm(16, 'scheduleFor');
      page.created(339);
      page.hover(1000);
      page.hover(3000);

      await page.start({ startIndex: 1 });

      expect(frame.expired).toEqual([{ at: 1016, beforeReady: true }]);
      expect(delay.expired).toEqual([]);
      expect(page.clock.pendingTasks().map((task) => task.dueAt)).toContain(
        1700,
      );
    });

    it('guesses no instant for an archive without the mount, and says so', async () => {
      const page = launchReplay();
      const delay = page.arm(700);
      page.hover(1200);

      await page.start();

      expect(page.posted).toContainEqual(
        expect.objectContaining({
          type: 'warning',
          message: expect.stringContaining('quand la page a été montée'),
        }),
      );
      expect(delay.expired).toEqual([]);
      await vi.advanceTimersByTimeAsync(700);
      expect(delay.expired).toHaveLength(1);
    });

    it.each(['completed', 'stopped', 'refused'])(
      'keeps the page alive once the replay is %s',
      async (end) => {
        const page = launchReplay();
        const delay = page.arm(5_000);
        page.created(339);
        page.hover(1200);

        if (end === 'refused') {
          sendFromDashboard(page.dashboard, { type: 'start', session: '{}' });
          await until(() => page.posted.some(({ type }) => type === 'error'));
        } else {
          await page.start();
          sendFromDashboard(page.dashboard, {
            type: end === 'completed' ? 'step' : 'stop',
          });
          await until(() =>
            page.posted.some(
              (message) =>
                message['state'] === 'completed' ||
                message['status'] === 'stopped',
            ),
          );
        }

        const later = vi.fn();
        page.clock.schedule(later, 50);
        await vi.advanceTimersByTimeAsync(50);
        expect(later).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(5_000);
        expect(delay.expired).toHaveLength(1);
      },
    );
  });
});
