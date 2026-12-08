import {
  CONTENT_PORT,
  PANEL_PORT,
  type PageMessage,
  type PanelInbound,
} from '../shared/protocol';
import type { PortLike } from '../shared/port';

type TabState = {
  content?: PortLike;
  panel?: PortLike;
  /** Replayed to a panel that opens after the page announced itself. */
  hello?: PageMessage;
  snapshot?: PageMessage;
};

/**
 * The service worker pairs, per inspected tab, the content script's port with
 * the DevTools panel's port. It keeps the last `hello` and `snapshot` of each
 * tab so a panel opened later shows the page at once, and it tells the page
 * agent to start or stop reading as the panel comes and goes. Its state lives
 * in memory only: when the browser stops the worker, both sides reconnect.
 */
export type RouterOptions = Readonly<{
  /**
   * Asks the content script of a tab to open its port: it keeps none while
   * no panel listens, so that pages do not keep the worker awake.
   */
  wake?: (tabId: number) => void;
}>;

export function createRouter(options: RouterOptions = {}) {
  const tabs = new Map<number, TabState>();
  const tab = (id: number): TabState => {
    let state = tabs.get(id);
    if (!state) tabs.set(id, (state = {}));
    return state;
  };
  const send = (port: PortLike | undefined, message: unknown) => {
    try {
      port?.postMessage(message);
    } catch {
      // A port closed in between; its onDisconnect cleans up.
    }
  };
  const forget = (id: number) => {
    const state = tabs.get(id);
    if (state && !state.content && !state.panel) tabs.delete(id);
  };

  const acceptContent = (port: PortLike) => {
    const tabId = port.sender?.tab?.id;
    // Only the top frame of a real tab runs the relay.
    if (tabId === undefined || (port.sender?.frameId ?? 0) !== 0) {
      port.disconnect();
      return;
    }
    const state = tab(tabId);
    state.content = port;
    port.onMessage.addListener((message) => {
      const page = message as PageMessage;
      if (page.type === 'hello') {
        state.hello = page;
        // A navigation or a new hook: the old values are not this page's.
        if (!page.detected) delete state.snapshot;
      } else if (page.type === 'snapshot') state.snapshot = page;
      send(state.panel, page satisfies PanelInbound);
    });
    port.onDisconnect.addListener(() => {
      if (state.content !== port) return;
      delete state.content;
      delete state.hello;
      delete state.snapshot;
      send(state.panel, {
        type: 'content/disconnected',
      } satisfies PanelInbound);
      forget(tabId);
    });
    if (state.panel) send(port, { type: 'connect' });
  };

  const acceptPanel = (port: PortLike) => {
    let tabId: number | undefined;
    port.onMessage.addListener((message) => {
      const command = message as { type?: unknown; tabId?: unknown };
      if (command.type === 'panel/init' && typeof command.tabId === 'number') {
        tabId = command.tabId;
        const state = tab(tabId);
        state.panel = port;
        if (state.hello) send(port, state.hello);
        if (state.snapshot) send(port, state.snapshot);
        if (state.content) send(state.content, { type: 'connect' });
        else options.wake?.(tabId);
        return;
      }
      if (
        tabId !== undefined &&
        (command.type === 'ping' ||
          command.type === 'connect' ||
          command.type === 'disconnect')
      ) {
        send(tabs.get(tabId)?.content, { type: command.type });
      }
    });
    port.onDisconnect.addListener(() => {
      if (tabId === undefined) return;
      const state = tabs.get(tabId);
      if (state?.panel !== port) return;
      delete state.panel;
      send(state.content, { type: 'disconnect' });
      forget(tabId);
    });
  };

  return {
    onConnect(port: PortLike): void {
      if (port.name === CONTENT_PORT) acceptContent(port);
      else if (port.name === PANEL_PORT) acceptPanel(port);
    },
    /** Tabs the worker currently pairs — for tests and diagnostics. */
    tabCount: () => tabs.size,
  };
}
