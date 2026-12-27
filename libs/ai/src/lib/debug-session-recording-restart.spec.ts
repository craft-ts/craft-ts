// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureCraftReplayTransportEvent,
  craftReplayAdapter,
  createComponentRegister,
  createCraftInjector,
  provideComponentRegister,
  provideCraftRuntimeMode,
  runInCraftContext,
} from '@craft-ts/core';
import {
  ɵCRAFT_APP_START,
  ɵcreateCraftChildInjector,
  ɵgetCraftRootDefaultProviders,
  ɵinjectDebugSessionRecorder,
} from '@craft-ts/core/internal';
import { provideCraftDebugSessionCapture } from './send-context-to-ai';
import { ɵinjectSendContextSession } from './send-context-session';

type Message = Record<string, unknown>;

const HALF_HOUR = 30 * 60_000;

/** A socket the test accepts by hand. */
class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 0;
  readonly sent: Message[] = [];

  constructor(readonly url: string) {
    super();
    FakeSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Message);
  }

  close(): void {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }

  accept(): void {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event('open'));
    const id = this.sent.find(
      (message) => message['type'] === 'session:sync',
    )?.['id'];
    this.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({ type: 'session:ready', id }),
      }),
    );
  }
}

const adapter = craftReplayAdapter({
  id: 'test:theme',
  match: () => false,
  record: ({ data }) => data,
  replay: ({ data }) => data,
});

const cleanups: Array<() => void> = [];

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.instances = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 204 })),
  );
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

function startApp() {
  const injector = ɵcreateCraftChildInjector(
    [
      ...ɵgetCraftRootDefaultProviders(),
      provideCraftRuntimeMode('production'),
      provideComponentRegister(createComponentRegister()),
      ...provideCraftDebugSessionCapture({
        webSocketUrl: 'ws://localhost:4999/sessions/ws',
      }),
    ],
    createCraftInjector([]),
    'CraftApp',
  );
  cleanups.push(() => injector.destroy());
  for (const start of injector.get(ɵCRAFT_APP_START, []))
    runInCraftContext(injector, start as () => unknown);
  return runInCraftContext(injector, () => ({
    injector,
    recorder: ɵinjectDebugSessionRecorder()!,
    session: ɵinjectSendContextSession()!,
  }));
}

/** A value only a transport event carries, as a browser source holds one. */
function themeProducer(recorder: ReturnType<typeof startApp>['recorder']) {
  let theme = 'light';
  const record = vi.fn(() =>
    captureCraftReplayTransportEvent(recorder, adapter, {
      id: 'theme',
      url: 'test://theme',
      direction: 'incoming',
      messageType: 'value',
      data: theme,
    }),
  );
  record();
  const stop = recorder.ɵonRecordingStart!(record);
  return {
    record,
    stop,
    change(next: string) {
      theme = next;
      record();
    },
  };
}

const themesIn = (events: readonly Message[]) =>
  events
    .filter((event) => event['kind'] === 'transport')
    .map((event) => event['payload'] as Message)
    .filter((payload) => payload['transportId'] === adapter.id)
    .map((payload) => (payload['data'] as Message)['value']);

const exported = (session: { exportSessionJson(): string }) =>
  (JSON.parse(session.exportSessionJson()) as { events: Message[] }).events;

/** Half an hour without input, then the person is back. */
function pauseAndComeBack(): void {
  const before = FakeSocket.instances.length;
  vi.advanceTimersByTime(HALF_HOUR);
  expect(FakeSocket.instances.at(-1)!.readyState).toBe(3);
  window.dispatchEvent(new Event('pointerdown'));
  expect(FakeSocket.instances).toHaveLength(before + 1);
}

describe('a recording that starts again', () => {
  it('holds the current value of a producer after an idle pause', () => {
    const { recorder, session } = startApp();
    FakeSocket.instances.at(-1)!.accept();
    const producer = themeProducer(recorder);
    producer.change('dark');
    expect(themesIn(exported(session))).toEqual(['light', 'dark']);

    pauseAndComeBack();

    expect(themesIn(exported(session))).toEqual(['dark']);
    const next = FakeSocket.instances.at(-1)!;
    next.accept();
    const archived = next.sent.flatMap((message) =>
      message['type'] === 'session:events'
        ? (message['events'] as Message[])
        : [],
    );
    expect(themesIn(archived)).toEqual(['dark']);
  });

  it('stops calling a producer that unsubscribed', () => {
    const { recorder, session } = startApp();
    FakeSocket.instances.at(-1)!.accept();
    const producer = themeProducer(recorder);
    producer.stop();

    pauseAndComeBack();

    expect(producer.record).toHaveBeenCalledTimes(1);
    expect(themesIn(exported(session))).toEqual([]);
  });

  it('drops the listeners with the session', () => {
    const { injector, recorder, session } = startApp();
    const producer = themeProducer(recorder);

    injector.destroy();
    session.startRecord();
    const late = vi.fn();
    recorder.ɵonRecordingStart!(late);
    session.startRecord();

    expect(producer.record).toHaveBeenCalledTimes(1);
    expect(late).not.toHaveBeenCalled();
    session.stopRecord();
  });

  it('keeps recording when a producer fails', () => {
    const { recorder, session } = startApp();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    cleanups.push(() => warn.mockRestore());
    recorder.ɵonRecordingStart!(() => {
      throw new Error('broken producer');
    });
    const producer = themeProducer(recorder);

    session.startRecord();

    expect(session.activeClip).toBeDefined();
    expect(producer.record).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalled();
    session.stopRecord();
  });
});
