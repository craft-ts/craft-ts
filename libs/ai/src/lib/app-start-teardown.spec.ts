// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createComponentRegister,
  createCraftInjector,
  isCraftReplaying,
  provideAppStart,
  provideComponentRegister,
  provideCraftRuntimeMode,
  runInCraftContext,
  type CraftInjector,
} from '@craft-ts/core';
import {
  ɵCRAFT_APP_START,
  ɵcraftMcpBridgeMethod,
  ɵcreateCraftChildInjector,
  ɵgetCraftRootDefaultProviders,
  ɵsetCraftReplayMode,
} from '@craft-ts/core/internal';
import { provideCraftDebugSessionCapture } from './send-context-to-ai';
import { ɵinjectSendContextSession } from './send-context-session';
import { provideCraftDebugReplayBridge } from './debug-session-replay-bridge';
import { provideCraftGuidedResume } from './guided-resume';
import { provideCraftGuidedResumeChat } from './guided-resume-chat';
import {
  CRAFT_DEBUG_REPLAY_CHANNEL,
  CRAFT_DEBUG_REPLAY_PERSISTENCE_EVENT,
  CRAFT_DEBUG_SNAPSHOT_QUERY_PARAM,
} from './debug-session-replay-signals';
import {
  hasReplayStorageRestoreMarker,
  markReplayStorageRestored,
} from './debug-session-browser-storage';

const ORIGIN = 'http://dashboard.test';
type Posted = Readonly<Record<string, unknown>> & { type: string };

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  ɵsetCraftReplayMode(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
  Object.defineProperty(window, 'opener', { value: null, configurable: true });
});

/** Starts an application as `bootstrapCraft` does, without mounting a view. */
function startApp(providers: readonly unknown[]): {
  injector: CraftInjector;
  started: readonly unknown[];
} {
  const injector = ɵcreateCraftChildInjector(
    [
      ...ɵgetCraftRootDefaultProviders(),
      provideCraftRuntimeMode('production'),
      provideComponentRegister(createComponentRegister()),
      ...providers,
    ],
    createCraftInjector([]),
    'CraftApp',
  );
  cleanups.push(() => injector.destroy());
  const started = injector
    .get(ɵCRAFT_APP_START, [])
    .map((start) => runInCraftContext(injector, start as () => unknown));
  return { injector, started };
}

/** The window the page is framed by, or opened from. */
function dashboard() {
  const posted: Posted[] = [];
  const target = {
    postMessage: (message: Posted) => posted.push(message),
  } as unknown as Window & typeof globalThis;
  const send = (data: Readonly<Record<string, unknown>>) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { channel: CRAFT_DEBUG_REPLAY_CHANNEL, ...data },
        origin: ORIGIN,
        source: target as unknown as MessageEventSource,
      }),
    );
  return { target, posted, send };
}

const bridge = () => [
  ...provideCraftDebugSessionCapture(),
  ...provideCraftDebugReplayBridge({ parentOrigins: [ORIGIN] }),
];

describe('debug replay bridge after app.destroy()', () => {
  it('stops answering, so the next application answers alone', () => {
    const parent = dashboard();
    vi.spyOn(window, 'parent', 'get').mockReturnValue(parent.target);

    startApp(bridge()).injector.destroy();
    parent.send({ type: 'hello', nonce: 'a' });
    expect(parent.posted).toEqual([]);

    startApp(bridge());
    parent.send({ type: 'hello', nonce: 'b' });
    expect(parent.posted.map(({ type }) => type)).toEqual(['ready']);
  });

  it.each(['ready', 'stopped', 'failed'])(
    'leaves no replay behind once destroyed while %s',
    async (state) => {
      const parent = dashboard();
      vi.spyOn(window, 'parent', 'get').mockReturnValue(parent.target);
      const liveFetch = globalThis.fetch;
      const paused: unknown[] = [];
      const listen = (event: Event) =>
        paused.push((event as CustomEvent<{ paused: boolean }>).detail.paused);
      window.addEventListener(CRAFT_DEBUG_REPLAY_PERSISTENCE_EVENT, listen);
      cleanups.push(() => {
        window.removeEventListener(
          CRAFT_DEBUG_REPLAY_PERSISTENCE_EVENT,
          listen,
        );
        globalThis.fetch = liveFetch;
      });
      // The capture session is never destroyed, so its own `fetch` wrapper
      // stays: what the bridge must give back is what it found when it started.
      let found: typeof fetch | undefined;
      const [captureProviders, bridgeProviders] = [
        provideCraftDebugSessionCapture(),
        provideCraftDebugReplayBridge({ parentOrigins: [ORIGIN] }),
      ];
      // The second load of a replay that restored the recorded origin storage.
      markReplayStorageRestored('run-1');
      const { injector } = startApp([
        ...captureProviders,
        provideAppStart(() => {
          found = globalThis.fetch;
        }),
        ...bridgeProviders,
      ]);
      const session = runInCraftContext(injector, () =>
        ɵinjectSendContextSession(),
      );
      if (!session)
        throw new Error('The debug session capture is not enabled.');
      session.capture('hover', 'emitted', {
        name: 'hover:enter',
        elapsedMs: 5,
        payload: {
          action: 'enter',
          selector: 'body',
          clientX: 1,
          clientY: 1,
        },
      });
      parent.send({
        type: 'start',
        replayRunId: 'run-1',
        session: session.exportSessionJson(),
      });
      await vi.waitFor(() =>
        expect(parent.posted).toContainEqual(
          expect.objectContaining({ type: 'status', status: 'ready' }),
        ),
      );
      expect(globalThis.fetch).not.toBe(found);
      if (state === 'stopped') parent.send({ type: 'stop' });
      if (state === 'failed') {
        // A request the recording has no answer for fails the replay.
        await globalThis.fetch(`${ORIGIN}/unrecorded`).catch(() => undefined);
        await vi.waitFor(() =>
          expect(parent.posted).toContainEqual(
            expect.objectContaining({ type: 'error' }),
          ),
        );
      }

      injector.destroy();

      expect(globalThis.fetch).toBe(found);
      expect(isCraftReplaying()).toBe(false);
      expect(paused.at(-1)).toBe(false);
      expect(hasReplayStorageRestoreMarker()).toBe(false);
    },
  );

  function openFromDashboard() {
    const opener = dashboard();
    Object.defineProperty(window, 'opener', {
      value: opener.target,
      configurable: true,
    });
    history.replaceState(
      null,
      '',
      `/?${CRAFT_DEBUG_SNAPSHOT_QUERY_PARAM}=run-1`,
    );
    return opener;
  }

  it('gives up a snapshot launch still waiting for the dashboard', async () => {
    vi.useFakeTimers();
    const opener = openFromDashboard();
    const { injector, started } = startApp(bridge());

    injector.destroy();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(opener.posted.map(({ type }) => type)).toEqual(['snapshot-request']);
    await expect(Promise.all(started)).resolves.toBeDefined();
    // The next application still has its launch id to claim.
    expect(location.search).toContain(CRAFT_DEBUG_SNAPSHOT_QUERY_PARAM);
  });

  it('drops the listeners of a restored snapshot', async () => {
    const opener = openFromDashboard();
    const removed = vi.spyOn(window, 'removeEventListener');
    const { injector } = startApp(bridge());
    opener.send({
      type: 'restore-app-snapshot',
      launchId: 'run-1',
      snapshot: {
        format: 'craft-debug-app-snapshot',
        version: 1,
        route: '/',
        primitives: {},
        storage: [],
        warnings: [],
      },
    });
    await vi.waitFor(() =>
      expect(opener.posted).toContainEqual(
        expect.objectContaining({ type: 'snapshot-restored' }),
      ),
    );

    injector.destroy();

    expect(removed.mock.calls.map(([type]) => type)).toEqual(
      expect.arrayContaining(['pointerdown', 'keydown']),
    );
  });
});

describe('guided resume after app.destroy()', () => {
  it('unregisters the methods it gave the bridge', () => {
    const { injector } = startApp(provideCraftGuidedResume());
    expect(ɵcraftMcpBridgeMethod('app/state')).toBeDefined();

    injector.destroy();

    expect(ɵcraftMcpBridgeMethod('app/state')).toBeUndefined();
    expect(ɵcraftMcpBridgeMethod('app/checkpoint/restore')).toBeUndefined();
  });

  it('removes the chat panel and stops polling', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response('{"messages":[]}'));
    history.replaceState(null, '', '/?craft-resume-request=request-1');
    const { injector } = startApp(provideCraftGuidedResumeChat());
    await vi.advanceTimersByTimeAsync(0);
    const panel = () =>
      document.querySelector('[data-craft-guided-resume-chat]');
    expect(panel()).not.toBeNull();

    injector.destroy();
    fetch.mockClear();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(panel()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
