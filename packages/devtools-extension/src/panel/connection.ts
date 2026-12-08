import type { PanelInbound, PanelMessage } from '../shared/protocol';
import { backoff, type PortLike } from '../shared/port';

export type PanelConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export type PanelConnectionOptions = Readonly<{
  tabId: number;
  connect: () => PortLike;
  onMessage: (message: PanelInbound) => void;
  onStatus: (status: PanelConnectionStatus) => void;
}>;

/**
 * The panel's port to the service worker. A Manifest V3 worker stops when
 * idle and drops the port; the panel reopens it with a growing delay and
 * announces its tab again, which makes the page agent resend a full snapshot.
 */
export function connectPanel(options: PanelConnectionOptions): {
  send(message: PanelMessage): void;
  close(): void;
} {
  let port: PortLike | undefined;
  let attempt = 0;
  let closed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const open = () => {
    retry = undefined;
    if (closed) return;
    try {
      port = options.connect();
    } catch {
      schedule();
      return;
    }
    const current = port;
    current.onMessage.addListener((message) => {
      attempt = 0;
      options.onMessage(message as PanelInbound);
    });
    current.onDisconnect.addListener(() => {
      if (port !== current) return;
      port = undefined;
      schedule();
    });
    current.postMessage({
      type: 'panel/init',
      tabId: options.tabId,
    } satisfies PanelMessage);
    options.onStatus('connected');
  };

  const schedule = () => {
    if (closed || retry !== undefined) return;
    options.onStatus('reconnecting');
    retry = setTimeout(open, backoff(attempt++));
  };

  options.onStatus('connecting');
  open();

  return {
    send(message) {
      try {
        port?.postMessage(message);
      } catch {
        port = undefined;
        schedule();
      }
    },
    close() {
      closed = true;
      if (retry !== undefined) clearTimeout(retry);
      port?.disconnect();
      port = undefined;
    },
  };
}
