import {
  isFromOwnWindow,
  postToPage,
  readPageMessage,
  type ExtensionCommand,
  type PageMessage,
} from '../shared/protocol';
import { backoff, type PortLike } from '../shared/port';

export type Relay = Readonly<{
  /** A command the service worker sent with `tabs.sendMessage`. */
  receive(message: unknown): void;
  stop(): void;
}>;

const readCommand = (message: unknown): ExtensionCommand | undefined => {
  const type = (message as { type?: unknown } | null)?.type;
  return type === 'ping' || type === 'connect' || type === 'disconnect'
    ? { type }
    : undefined;
};

/**
 * The content script's relay: page messages go to the service worker over a
 * runtime port, commands from the worker go back to the page.
 *
 * Only a message posted by this very window with the page agent's tag and a
 * valid shape is forwarded.
 *
 * The port is opened lazily — for a page that holds a CraftTS hook, or when
 * the worker asks — so a page without CraftTS never wakes the worker. A
 * Manifest V3 worker stops when idle, which closes the port: while a panel
 * listens, the relay reopens it with a growing delay and announces the page
 * again; otherwise it waits to be asked. When the extension itself is
 * reloaded, `connect` throws and the relay stops.
 */
export function startRelay(own: Window, connect: () => PortLike): Relay {
  let port: PortLike | undefined;
  let attempt = 0;
  let stopped = false;
  /** Whether a panel listens: the last command was `connect`. */
  let listened = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let lastHello: PageMessage | undefined;

  const command = (message: unknown) => {
    const read = readCommand(message);
    if (!read) return;
    if (read.type === 'connect') listened = true;
    if (read.type === 'disconnect') listened = false;
    postToPage(own, read);
  };

  const onPortMessage = (message: unknown) => {
    attempt = 0;
    command(message);
  };

  const onDisconnect = () => {
    port = undefined;
    if (stopped || !listened || retry !== undefined) return;
    retry = setTimeout(open, backoff(attempt++));
  };

  const open = (): PortLike | undefined => {
    retry = undefined;
    if (stopped) return undefined;
    if (port) return port;
    try {
      port = connect();
    } catch {
      // "Extension context invalidated": this content script is an orphan.
      stop();
      return undefined;
    }
    port.onMessage.addListener(onPortMessage);
    port.onDisconnect.addListener(onDisconnect);
    if (lastHello) send(lastHello);
    // The agent may hold a newer state than our last hello.
    postToPage(own, { type: 'ping' });
    return port;
  };

  const send = (message: PageMessage) => {
    try {
      port?.postMessage(message);
    } catch {
      onDisconnect();
    }
  };

  const onWindowMessage = (event: MessageEvent) => {
    if (!isFromOwnWindow(event, own)) return;
    const message = readPageMessage(event.data);
    if (!message) return;
    if (message.type === 'hello') lastHello = message;
    if (port) {
      send(message);
      return;
    }
    const worthWaking =
      listened || (message.type === 'hello' && message.detected);
    // `open` announces the last hello itself.
    if (
      worthWaking &&
      retry === undefined &&
      open() &&
      message.type !== 'hello'
    ) {
      send(message);
    }
  };

  const stop = () => {
    stopped = true;
    if (retry !== undefined) clearTimeout(retry);
    own.removeEventListener('message', onWindowMessage);
    const current = port;
    port = undefined;
    try {
      current?.disconnect();
    } catch {
      // Already gone with the extension context.
    }
  };

  own.addEventListener('message', onWindowMessage);
  return {
    receive(message) {
      if (!readCommand(message)) return;
      open();
      command(message);
    },
    stop,
  };
}
