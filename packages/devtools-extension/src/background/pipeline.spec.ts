import { afterEach, describe, expect, it, vi } from 'vitest';
import { startRelay } from '../content/relay';
import { startPageAgent } from '../page/page-agent';
import { connectPanel, type PanelConnectionStatus } from '../panel/connection';
import {
  CONTENT_PORT,
  PAGE_SOURCE,
  PANEL_PORT,
  type PanelInbound,
} from '../shared/protocol';
import { backoff } from '../shared/port';
import { cartPrimitives, createFakeHook } from '../testing/fake-hook';
import {
  createFakeWindow,
  createPortPair,
  settle,
  type FakePort,
} from '../testing/fakes';
import { createRouter } from './router';

const TAB = 7;

/**
 * Page agent → content relay → service worker → panel, all in memory: the
 * window clones like a browser, the ports copy like `chrome.runtime`.
 */
function harness({ craft = true } = {}) {
  const own = createFakeWindow();
  const fake = createFakeHook(cartPrimitives(1));
  if (craft) fake.installOn(own);
  // `tabs.sendMessage` reaches the content script asynchronously; `relay`
  // is only read once a panel opens, after it is built below.
  const newRouter = () =>
    createRouter({
      wake: (tabId) => {
        if (tabId === TAB)
          setTimeout(() => relay.receive({ type: 'connect' }), 0);
      },
    });
  let router = newRouter();
  let contentConnections = 0;
  const workerEnds: FakePort[] = [];
  const toWorker = (name: string, sender?: FakePort['sender']) => {
    if (name === CONTENT_PORT) contentConnections += 1;
    const [near, far] = createPortPair(name, sender);
    workerEnds.push(far);
    router.onConnect(far);
    return near;
  };
  const received: PanelInbound[] = [];
  const statuses: PanelConnectionStatus[] = [];
  const relay = startRelay(own, () =>
    toWorker(CONTENT_PORT, { tab: { id: TAB }, frameId: 0 }),
  );
  const stops = [
    startPageAgent(own, { pollMs: 60_000, debounceMs: 1 }),
    relay.stop,
  ];
  const openPanel = () => {
    const panel = connectPanel({
      tabId: TAB,
      connect: () => toWorker(PANEL_PORT),
      onMessage: (message) => received.push(message),
      onStatus: (status) => statuses.push(status),
    });
    stops.push(() => panel.close());
    return panel;
  };
  return {
    own,
    fake,
    received,
    statuses,
    openPanel,
    router: () => router,
    contentConnections: () => contentConnections,
    /** What MV3 does to an idle worker: every port to it closes. */
    restartWorker() {
      router = newRouter();
      for (const end of workerEnds.splice(0)) end.disconnect();
    },
    stop: () => stops.forEach((stop) => stop()),
  };
}

const snapshots = (received: readonly PanelInbound[]) =>
  received.filter((message) => message.type === 'snapshot');

describe('page ↔ panel relay', () => {
  let current: ReturnType<typeof harness> | undefined;
  afterEach(() => {
    current?.stop();
    current = undefined;
    vi.useRealTimers();
  });

  it('shows the page to a panel opened after it, then live changes', async () => {
    current = harness();
    await settle();
    current.openPanel();
    await settle(10);

    expect(current.received[0]).toMatchObject({
      type: 'hello',
      detected: true,
    });
    expect(snapshots(current.received).at(-1)).toMatchObject({
      primitives: expect.arrayContaining([
        expect.objectContaining({ name: 'count', value: 1 }),
      ]),
    });

    current.fake.set(cartPrimitives(2));
    await settle(10);
    expect(snapshots(current.received).at(-1)).toMatchObject({
      primitives: expect.arrayContaining([
        expect.objectContaining({ name: 'count', value: 2 }),
      ]),
    });
    expect(current.received).toContainEqual(
      expect.objectContaining({
        type: 'events',
        events: expect.arrayContaining([
          expect.objectContaining({ name: 'count', type: 'changed' }),
        ]),
      }),
    );
  });

  it('forwards nothing an iframe or another script posts, even with the page tag', async () => {
    current = harness();
    current.openPanel();
    await settle(10);
    const before = current.received.length;
    const iframe = createFakeWindow('http://evil.test/');
    current.own.receiveFrom(iframe, {
      source: PAGE_SOURCE,
      type: 'snapshot',
      at: 1,
      primitives: [],
    });
    current.own.receiveFrom(current.own, {
      source: PAGE_SOURCE,
      type: 'snapshot',
      at: 1,
    });
    await settle(10);
    expect(current.received.slice(before)).toEqual([]);
  });

  it('stops the page reading when the panel closes', async () => {
    current = harness();
    const panel = current.openPanel();
    await settle(10);
    expect(current.fake.listeners.size).toBe(1);
    panel.close();
    await settle(10);
    expect(current.fake.listeners.size).toBe(0);
    expect(current.router().tabCount()).toBe(1);
  });

  it('reconnects both sides after the service worker restarted', async () => {
    current = harness();
    current.openPanel();
    await settle(10);

    current.restartWorker();
    expect(current.statuses.at(-1)).toBe('reconnecting');
    const before = current.received.length;
    // The relay and the panel retry after the first backoff step.
    await new Promise((resolve) => setTimeout(resolve, backoff(0) + 50));
    await settle(10);

    expect(current.statuses.at(-1)).toBe('connected');
    const after = current.received.slice(before);
    expect(after).toContainEqual(
      expect.objectContaining({ type: 'hello', detected: true }),
    );
    expect(snapshots(after).at(-1)).toMatchObject({
      primitives: expect.arrayContaining([
        expect.objectContaining({ name: 'count' }),
      ]),
    });

    current.fake.set(cartPrimitives(9));
    await settle(10);
    expect(snapshots(current.received).at(-1)).toMatchObject({
      primitives: expect.arrayContaining([
        expect.objectContaining({ name: 'count', value: 9 }),
      ]),
    });
  });

  it('never wakes the worker for a page without CraftTS', async () => {
    current = harness({ craft: false });
    await settle(10);
    expect(current.contentConnections()).toBe(0);
  });

  it('lets an idle worker stop, and wakes the page when a panel opens', async () => {
    current = harness();
    await settle(10);
    // A CraftTS page announces itself once.
    expect(current.contentConnections()).toBe(1);

    current.restartWorker();
    await new Promise((resolve) => setTimeout(resolve, backoff(0) + 50));
    // No panel listens: the relay does not keep the worker awake.
    expect(current.contentConnections()).toBe(1);

    current.openPanel();
    await settle(10);
    expect(current.contentConnections()).toBe(2);
    expect(snapshots(current.received).at(-1)).toMatchObject({
      primitives: expect.arrayContaining([
        expect.objectContaining({ name: 'count', value: 1 }),
      ]),
    });
  });

  it('refuses a content port from a subframe or outside a tab', () => {
    const router = createRouter();
    const [, fromFrame] = createPortPair(CONTENT_PORT, {
      tab: { id: 1 },
      frameId: 3,
    });
    const [, noTab] = createPortPair(CONTENT_PORT, {});
    router.onConnect(fromFrame);
    router.onConnect(noTab);
    expect(fromFrame.connected).toBe(false);
    expect(noTab.connected).toBe(false);
    expect(router.tabCount()).toBe(0);
  });

  it('backs off up to five seconds', () => {
    expect([0, 1, 2, 3, 10].map(backoff)).toEqual([100, 200, 400, 800, 5000]);
  });
});
