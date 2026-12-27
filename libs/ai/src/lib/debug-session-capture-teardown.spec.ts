// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createComponentRegister,
  createCraftInjector,
  provideComponentRegister,
  provideCraftRuntimeMode,
  RealCraftRandomRuntime,
  runInCraftContext,
  type CraftInjector,
} from '@craft-ts/core';
import {
  ɵCRAFT_APP_START,
  ɵcreateCraftChildInjector,
  ɵgetCraftRootDefaultProviders,
  ɵinjectCraftRandomRuntime,
  ɵsetCraftReplayMode,
} from '@craft-ts/core/internal';
import { provideCraftDebugSessionCapture } from './send-context-to-ai';
import {
  provideSendContextSession,
  ɵinjectSendContextSession,
} from './send-context-session';
import { startDebugSessionDialogReplay } from './debug-session-dialogs';
import { provideCraftDebugReplayBridge } from './debug-session-replay-bridge';
import { CRAFT_DEBUG_REPLAY_CHANNEL } from './debug-session-replay-signals';

const ORIGIN = 'http://dashboard.test';
const SOCKET_URL = 'ws://localhost:4999/sessions/ws';

const cleanups: Array<() => void> = [];
const sent: string[] = [];
const network = vi.fn(async () => new Response('ok'));

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  readonly readyState = 1;
  send(message: string): void {
    sent.push(message);
  }
  close(): void {
    this.dispatchEvent(new Event('close'));
  }
}

beforeEach(() => {
  sent.length = 0;
  network.mockClear();
  vi.stubGlobal('fetch', network);
  vi.stubGlobal('WebSocket', FakeSocket);
  for (const name of ['Worker', 'EventSource', 'WebTransport'])
    vi.stubGlobal(name, class extends EventTarget {});
  Object.defineProperty(navigator, 'sendBeacon', {
    configurable: true,
    writable: true,
    value: () => true,
  });
  vi.stubGlobal('alert', vi.fn());
  vi.stubGlobal('confirm', () => true);
  vi.stubGlobal('prompt', () => null);
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  ɵsetCraftReplayMode(false);
  Reflect.deleteProperty(navigator, 'sendBeacon');
  Reflect.deleteProperty(globalThis, '__CRAFT_E2E_SESSION__');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

/** Every page global the capture and the replay bridge replace. */
function pageGlobals(): Record<string, unknown> {
  const page = globalThis as unknown as Record<string, unknown>;
  const xhr = XMLHttpRequest.prototype;
  return {
    fetch: page['fetch'],
    xhrOpen: xhr.open,
    xhrSend: xhr.send,
    xhrSetRequestHeader: xhr.setRequestHeader,
    sendBeacon: navigator.sendBeacon,
    WebSocket: page['WebSocket'],
    Worker: page['Worker'],
    EventSource: page['EventSource'],
    WebTransport: page['WebTransport'],
    alert: page['alert'],
    confirm: page['confirm'],
    prompt: page['prompt'],
    Date: page['Date'],
    fetchCaptureMarker: page['__craftDebugSessionFetchCaptureInstalled'],
    e2eApi: page['__craftDebugSession'],
    seededRandom: !(
      ɵinjectCraftRandomRuntime() instanceof RealCraftRandomRuntime
    ),
  };
}

const capture = () =>
  provideCraftDebugSessionCapture({
    webSocketUrl: SOCKET_URL,
    captureReplayArguments: true,
  });

const bridge = () => provideCraftDebugReplayBridge({ parentOrigins: [ORIGIN] });

/** Starts an application as `bootstrapCraft` does, without mounting a view. */
function startApp(providers: readonly unknown[]) {
  const injector: CraftInjector = ɵcreateCraftChildInjector(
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
  for (const start of injector.get(ɵCRAFT_APP_START, []))
    runInCraftContext(injector, start as () => unknown);
  const session = runInCraftContext(injector, () =>
    ɵinjectSendContextSession(),
  );
  if (!session) throw new Error('The debug session capture is not enabled.');
  return { injector, session };
}

type Session = ReturnType<typeof startApp>['session'];

const httpStarts = (session: Session) =>
  session.events.filter(
    (event) => event.kind === 'http' && event.phase === 'started',
  );

describe('debug session capture after app.destroy()', () => {
  it('gives every page global back', () => {
    Object.assign(globalThis, {
      __CRAFT_E2E_SESSION__: {
        id: '11111111-1111-4111-8111-111111111111',
        test: {},
      },
    });
    const before = pageGlobals();

    const { injector } = startApp([...capture()]);
    const during = pageGlobals();
    for (const name of Object.keys(before))
      if (name !== 'Date') expect(during[name], name).not.toBe(before[name]);
    injector.destroy();

    expect(pageGlobals()).toEqual(before);
  });

  it('does not stack on the next application, which still records', async () => {
    const before = pageGlobals();
    startApp([...capture()]).injector.destroy();
    const second = startApp([...capture()]);

    await fetch('http://app.test/items');

    expect(network).toHaveBeenCalledOnce();
    expect(httpStarts(second.session)).toHaveLength(1);
    second.injector.destroy();
    expect(pageGlobals()).toEqual(before);
  });

  it('keeps the recording exportable, unchanged by the teardown', async () => {
    const { injector, session } = startApp([...capture()]);
    await fetch('http://app.test/items');
    const recording = () => {
      const { exportedAt: _, ...rest } = JSON.parse(
        session.exportSessionJson(),
      ) as Record<string, unknown>;
      return rest;
    };
    const exported = recording();

    injector.destroy();

    const after = recording() as { events: unknown[] };
    const { events } = exported as { events: unknown[] };
    expect(after.events.slice(0, events.length)).toEqual(events);
    // Ending the archive reports its own beacon as uncovered, as on `pagehide`.
    expect(after.events.slice(events.length)).toEqual([
      expect.objectContaining({ name: 'network-coverage:sendBeacon' }),
    ]);
  });

  it.each(['capture first', 'bridge first'])(
    'gives every global back during a replay (%s)',
    async (order) => {
      const posted: Array<Readonly<Record<string, unknown>>> = [];
      const parent = {
        postMessage: (message: Record<string, unknown>) => posted.push(message),
      } as unknown as Window & typeof globalThis;
      vi.spyOn(window, 'parent', 'get').mockReturnValue(parent);
      const before = pageGlobals();
      const { injector, session } = startApp(
        order === 'capture first'
          ? [...capture(), ...bridge()]
          : [...bridge(), ...capture()],
      );
      session.capture('hover', 'emitted', {
        name: 'hover:enter',
        elapsedMs: 5,
        payload: { action: 'enter', selector: 'body', clientX: 1, clientY: 1 },
      });
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            channel: CRAFT_DEBUG_REPLAY_CHANNEL,
            type: 'start',
            session: session.exportSessionJson(),
          },
          origin: ORIGIN,
          source: parent as unknown as MessageEventSource,
        }),
      );
      await vi.waitFor(() =>
        expect(posted).toContainEqual(
          expect.objectContaining({ type: 'status', status: 'ready' }),
        ),
      );

      injector.destroy();

      expect(pageGlobals()).toEqual(before);
    },
  );

  it('leaves a later third-party wrapper in place, over an inert one', async () => {
    const { injector, session } = startApp([...capture()]);
    const captured = fetch;
    const thirdParty = vi.fn<typeof fetch>((input, init) =>
      captured(input, init),
    );
    globalThis.fetch = thirdParty;
    const capturedAlert = window.alert;
    const thirdPartyAlert = (message?: string) => capturedAlert(message);
    window.alert = thirdPartyAlert;

    injector.destroy();
    const recorded = session.events.length;
    await fetch('http://app.test/items');
    window.alert('still shown');

    expect(fetch).toBe(thirdParty);
    expect(window.alert).toBe(thirdPartyAlert);
    expect(network).toHaveBeenCalledOnce();
    expect(session.events).toHaveLength(recorded);
    expect(session.activeClip).toBeUndefined();
  });

  it('records nothing once destroyed, with the session installed alone', () => {
    const { injector, session } = startApp([...provideSendContextSession()]);
    session.startRecord();

    injector.destroy();

    expect(session.capture('custom', 'emitted')).toBeUndefined();
  });

  describe('two applications on one page', () => {
    it('restores everything when the last started is destroyed first', () => {
      const before = pageGlobals();
      const first = startApp([...capture()]);
      const second = startApp([...capture()]);

      second.injector.destroy();
      first.injector.destroy();

      expect(pageGlobals()).toEqual(before);
    });

    it('keeps the dialogs of the second replayable', () => {
      const first = startApp([...capture()]);
      startApp([...capture()]);

      first.injector.destroy();
      const stop = startDebugSessionDialogReplay([], () => undefined);

      // The page's own `confirm` says yes: a replay answers in its place.
      expect(window.confirm('sure?')).toBe(false);
      stop();
    });

    it('keeps the second recording when the first is destroyed first', async () => {
      const before = pageGlobals();
      const first = startApp([...capture()]);
      const second = startApp([...capture()]);

      first.injector.destroy();
      const recorded = first.session.events.length;
      await fetch('http://app.test/items');

      expect(network).toHaveBeenCalledOnce();
      expect(httpStarts(second.session)).toHaveLength(1);
      expect(first.session.events).toHaveLength(recorded);
      // Its recorder is still marked, so the request is not reported uncovered.
      expect(
        second.session.events.filter(
          (event) => event.name === 'network-coverage:fetch',
        ),
      ).toEqual([]);

      second.injector.destroy();
      await fetch('http://app.test/items');

      expect(network).toHaveBeenCalledTimes(2);
      expect(httpStarts(second.session)).toHaveLength(1);
      // The retained limit: inert wrappers of the first application stay where
      // the second one had wrapped them. Everything else is back.
      const after = pageGlobals();
      for (const name of ['fetchCaptureMarker', 'seededRandom', 'e2eApi'])
        expect(after[name], name).toBe(before[name]);
    });
  });
});
