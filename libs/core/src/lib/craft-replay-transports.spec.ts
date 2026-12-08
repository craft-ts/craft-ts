import { afterEach, describe, expect, it, vi } from 'vitest';
import { CraftInjector, type Provider } from './host/craft-compat';
import {
  craftWebSocketReplay,
  craftWorkerReplay,
  craftReplayAdapter,
  craftFetchReplay,
  craftXhrReplay,
  craftEventSourceReplay,
  craftSendBeaconReplay,
  injectCraftReplayTransports,
  installCraftReplayTransports,
  isCraftReplayTransportEvent,
  provideCraftReplayTransports,
} from './craft-replay-transports';

const originalWebSocket = globalThis.WebSocket;
const originalWorker = globalThis.Worker;
const originalFetch = globalThis.fetch;
const originalXhr = globalThis.XMLHttpRequest;

afterEach(() => {
  globalThis.WebSocket = originalWebSocket;
  globalThis.Worker = originalWorker;
  globalThis.fetch = originalFetch;
  globalThis.XMLHttpRequest = originalXhr;
});

describe('injectCraftReplayTransports', () => {
  const adapter = craftReplayAdapter({
    id: 'probe57',
    match: () => false,
    record: ({ data }) => data,
    replay: () => undefined,
  });

  it('returns no adapter only when none is provided', () => {
    const injector = CraftInjector.create({ providers: [] });
    expect(injectCraftReplayTransports(injector)).toEqual([]);
    expect(injector.run(() => injectCraftReplayTransports())).toEqual([]);
    injector.destroy();
  });

  it('returns the provided adapters', () => {
    const injector = CraftInjector.create({
      providers: provideCraftReplayTransports(adapter),
    });
    expect(injectCraftReplayTransports(injector)).toEqual([adapter]);
    expect(injector.run(() => injectCraftReplayTransports())).toEqual([
      adapter,
    ]);
    injector.destroy();
  });

  it('lets a failing adapter provider surface instead of reporting no adapter', () => {
    const failure = new Error('replay transport provider failed');
    // The real adapter provider, whose factory fails while it is resolved.
    const throwing = (provideCraftReplayTransports(adapter) as unknown[])
      .flat(Number.POSITIVE_INFINITY)
      .map((provider) => ({
        ...(provider as object),
        useFactory: () => {
          throw failure;
        },
      })) as unknown as Provider[];
    const parent = CraftInjector.create({ providers: throwing });
    const child = parent.createChild([]);
    expect(() => injectCraftReplayTransports(child)).toThrow(failure);
    expect(() => child.run(() => injectCraftReplayTransports())).toThrow(
      failure,
    );
    parent.destroy();
  });

  it('does not answer with an empty list outside an injection context', () => {
    expect(() => injectCraftReplayTransports()).toThrow();
  });
});

describe('network replay guards', () => {
  it('blocks unmatched fetch during replay without calling the native fetch', async () => {
    const native = vi.fn(async () => new Response('live'));
    globalThis.fetch = native as typeof fetch;
    const differences: unknown[] = [];
    const replay = installCraftReplayTransports([], [], (difference) =>
      differences.push(difference),
    );
    await expect(fetch('https://example.test/secret')).rejects.toThrow(
      'no live network request was sent',
    );
    expect(native).not.toHaveBeenCalled();
    expect(differences).toHaveLength(1);
    replay.restore();
  });

  it('blocks every supported unmatched API and still advances replay time', async () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const original = new Map(
      [
        'fetch',
        'XMLHttpRequest',
        'WebSocket',
        'Worker',
        'EventSource',
        'WebTransport',
      ].map((key) => [key, g[key]]),
    );
    const navigatorObject = globalThis.navigator as Navigator &
      Record<string, unknown>;
    const oldBeacon = Object.getOwnPropertyDescriptor(
      navigatorObject,
      'sendBeacon',
    );
    const nativeCalls: string[] = [];
    class FakeXhr {
      send(): void {
        nativeCalls.push('xhr');
      }
    }
    class FakeSocket extends EventTarget {
      constructor() {
        super();
        nativeCalls.push('websocket');
      }
    }
    class FakeWorker extends EventTarget {
      constructor() {
        super();
        nativeCalls.push('worker');
      }
    }
    class FakeEventSource {
      constructor() {
        nativeCalls.push('eventsource');
      }
    }
    class FakeWebTransport {
      constructor() {
        nativeCalls.push('webtransport');
      }
    }
    globalThis.fetch = vi.fn(async () => {
      nativeCalls.push('fetch');
      return new Response();
    }) as typeof fetch;
    g['XMLHttpRequest'] = FakeXhr;
    g['WebSocket'] = FakeSocket;
    g['Worker'] = FakeWorker;
    g['EventSource'] = FakeEventSource;
    g['WebTransport'] = FakeWebTransport;
    Object.defineProperty(navigatorObject, 'sendBeacon', {
      configurable: true,
      value: () => {
        nativeCalls.push('sendBeacon');
        return true;
      },
    });
    const differences: unknown[] = [];
    const replay = installCraftReplayTransports([], [], (difference) =>
      differences.push(difference),
    );
    try {
      await expect(fetch('https://example.test')).rejects.toThrow();
      expect(() => new XMLHttpRequest().send()).toThrow();
      new WebSocket('ws://example.test');
      new Worker('https://example.test');
      expect(() => new EventSource('https://example.test')).toThrow();
      expect(navigator.sendBeacon('https://example.test')).toBe(false);
      expect(
        () =>
          new (g['WebTransport'] as new (url: string) => object)(
            'https://example.test',
          ),
      ).toThrow();
      replay.advanceTo(100);
      expect(differences.length).toBeGreaterThanOrEqual(7);
      expect(nativeCalls).toEqual([]);
    } finally {
      replay.restore();
      for (const [key, value] of original) g[key] = value;
      if (oldBeacon)
        Object.defineProperty(navigatorObject, 'sendBeacon', oldBeacon);
      else Reflect.deleteProperty(navigatorObject, 'sendBeacon');
    }
  });
});

describe('replay transport definitions', () => {
  it('rejects invalid and duplicate adapter ids', () => {
    expect(() =>
      craftWebSocketReplay({ id: 'bad id', match: () => true }),
    ).toThrow();
    const definition = craftWebSocketReplay({
      id: 'socket',
      match: () => true,
    });
    expect(() => provideCraftReplayTransports(definition, definition)).toThrow(
      'Duplicate replay transport id: socket',
    );
  });

  it('validates transport identity, sequence, direction and codec shape', () => {
    const event = {
      transportId: 'notifications',
      transport: 'websocket',
      instanceId: 'socket-1',
      direction: 'incoming',
      messageType: 'message',
      sequence: 1,
      elapsedMs: 2,
      data: { codec: 'text', value: 'hello' },
      replayable: true,
    };
    expect(isCraftReplayTransportEvent(event)).toBe(true);
    expect(isCraftReplayTransportEvent({ ...event, sequence: -1 })).toBe(false);
    expect(
      isCraftReplayTransportEvent({ ...event, direction: 'sideways' }),
    ).toBe(false);
    expect(
      isCraftReplayTransportEvent({
        ...event,
        data: { codec: 'base64', value: 3 },
      }),
    ).toBe(false);
  });
});
