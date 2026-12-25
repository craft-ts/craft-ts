import { createServer, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { RegistryBridgeBroker } from './bridge-broker.js';
import {
  RegistryBridgeRelay,
  connectSharedRegistryBridge,
  type SharedRegistryBridge,
} from './shared-bridge.js';

/** A port the system says is free, so that parallel runs never share a bridge. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

async function isFree(port: number): Promise<boolean> {
  const server = createServer();
  const listening = await new Promise<boolean>((resolve) => {
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => resolve(true));
  });
  if (listening)
    await new Promise<void>((resolve) => server.close(() => resolve()));
  return listening;
}

/** A tab the holder of the bridge has registered and received the surface of. */
async function appTab(holder: SharedRegistryBridge): Promise<WebSocket> {
  const app = new WebSocket(`ws://127.0.0.1:${holder.address().port}`);
  await new Promise<void>((resolve, reject) => {
    app.once('open', resolve);
    app.once('error', reject);
  });
  const welcomed = new Promise<void>((resolve) => {
    app.on('message', (raw) => {
      const message = JSON.parse(raw.toString()) as {
        type: string;
        callId: string;
        method: string;
      };
      if (message.type === 'hello/ok') resolve();
      if (message.type !== 'request') return;
      app.send(
        JSON.stringify({
          type: 'response',
          callId: message.callId,
          result: { answeredBy: 'tab', method: message.method },
        }),
      );
    });
  });
  app.send(
    JSON.stringify({
      type: 'hello',
      role: 'registry-app',
      clientId: 'tab-a',
      pageUrl: 'http://localhost/admin',
    }),
  );
  app.send(
    JSON.stringify({
      type: 'page/surface',
      clientId: 'tab-a',
      url: 'http://localhost/admin',
      controls: [],
    }),
  );
  await welcomed;
  await expect
    .poll(() => holder.request('registry/clients'))
    .toEqual([expect.objectContaining({ clientId: 'tab-a', status: 'ready' })]);
  return app;
}

describe('shared registry bridge', () => {
  const opened: SharedRegistryBridge[] = [];
  let tab: WebSocket | undefined;
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    tab?.close();
    for (const bridge of opened.splice(0)) await bridge.close();
  });

  it('relays a second session to the one holding the port, then takes over when it leaves', async () => {
    const port = await freePort();
    const first = await connectSharedRegistryBridge({ port });
    opened.push(first);
    tab = await appTab(first);
    const second = await connectSharedRegistryBridge({ port });
    opened.push(second);

    expect([first.role(), second.role()]).toEqual(['broker', 'relay']);
    await expect(
      second.request('app/diff', { sessionId: 's' }),
    ).resolves.toEqual({
      answeredBy: 'tab',
      method: 'app/diff',
    });
    await expect(second.request('registry/clients')).resolves.toEqual([
      expect.objectContaining({ clientId: 'tab-a', status: 'ready' }),
    ]);

    await first.close();
    opened.splice(opened.indexOf(first), 1);
    await expect.poll(() => second.role(), { timeout: 5_000 }).toBe('broker');
  });

  async function leave(bridge: SharedRegistryBridge) {
    opened.splice(opened.indexOf(bridge), 1);
    await bridge.close();
  }

  /** A holder and a relay; the relay takes over once the holder is closed. */
  async function holderAndRelay() {
    const port = await freePort();
    const holder = await connectSharedRegistryBridge({ port });
    opened.push(holder);
    const relay = await connectSharedRegistryBridge({ port });
    opened.push(relay);
    return { port, holder, relay };
  }

  it('leaves the port free when closed while taking it over', async () => {
    const { port, holder, relay } = await holderAndRelay();
    const ready = RegistryBridgeBroker.prototype.ready;
    let takingOver: Promise<void> | undefined;
    vi.spyOn(RegistryBridgeBroker.prototype, 'ready').mockImplementationOnce(
      function (this: RegistryBridgeBroker) {
        const listening = ready.call(this);
        takingOver = relay.close().then(() => listening);
        return listening;
      },
    );

    await leave(holder);
    await expect
      .poll(() => takingOver !== undefined, { timeout: 3_000 })
      .toBe(true);
    await takingOver;

    await expect.poll(() => isFree(port)).toBe(true);
    expect(relay.role()).toBe('connecting');
  });

  it('drops the relay it was opening when closed meanwhile', async () => {
    const { port, holder, relay } = await holderAndRelay();
    const connect = RegistryBridgeRelay.connect.bind(RegistryBridgeRelay);
    let connecting: Promise<unknown> | undefined;
    const closeRelay = vi.spyOn(RegistryBridgeRelay.prototype, 'close');
    vi.spyOn(RegistryBridgeRelay, 'connect').mockImplementationOnce((url) => {
      const pending = connect(url);
      connecting = relay.close().then(() => pending);
      return pending;
    });

    await leave(holder);
    // Someone else takes the port before the relay tries to.
    const other = new RegistryBridgeBroker({ port });
    await other.ready();
    try {
      await expect
        .poll(() => connecting !== undefined, { timeout: 3_000 })
        .toBe(true);
      await connecting;

      await expect.poll(() => closeRelay.mock.calls.length).toBe(1);
      expect(relay.role()).toBe('connecting');
    } finally {
      await other.close();
    }
  });

  it('reports a failed takeover on stderr and tries again', async () => {
    const { holder, relay } = await holderAndRelay();
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const stdout = vi.spyOn(process.stdout, 'write');
    const ready = RegistryBridgeBroker.prototype.ready;
    vi.spyOn(RegistryBridgeBroker.prototype, 'ready').mockImplementationOnce(
      async function (this: RegistryBridgeBroker) {
        await ready.call(this);
        throw new Error('boom');
      },
    );

    await leave(holder);

    await expect.poll(() => relay.role(), { timeout: 4_000 }).toBe('broker');
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('boom'));
    expect(stdout).not.toHaveBeenCalled();
  });

  it('does not run a scheduled attempt after close()', async () => {
    const { holder, relay } = await holderAndRelay();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ready = vi.spyOn(RegistryBridgeBroker.prototype, 'ready');
    const setTimer = vi.spyOn(globalThis, 'setTimeout');
    const clearTimer = vi.spyOn(globalThis, 'clearTimeout');

    await leave(holder);
    // The relay notices the holder left and schedules its takeover.
    await expect
      .poll(() => setTimer.mock.calls.some(([, delay]) => delay === 1_000))
      .toBe(true);
    const scheduled = setTimer.mock.calls.findIndex(
      ([, delay]) => delay === 1_000,
    );
    await relay.close();
    expect(clearTimer).toHaveBeenCalledWith(
      setTimer.mock.results[scheduled]?.value,
    );
    await vi.advanceTimersByTimeAsync(2_000);

    expect(ready).not.toHaveBeenCalled();
  });
});
