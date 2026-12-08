import type { EventLike, PortLike } from '../shared/port';

/**
 * A window as the page agent and the content script see it. `postMessage`
 * clones the data like a browser does — a value that cannot be cloned throws
 * here too — and delivers it later with `source` set to this window.
 */
export type FakeWindow = Window & {
  /** Posts a message as if another frame had sent it. */
  receiveFrom(source: unknown, data: unknown): void;
  /** Every message posted so far, cloned. */
  readonly posted: unknown[];
};

export function createFakeWindow(
  url = 'http://localhost:4200/cart',
): FakeWindow {
  const target = new EventTarget();
  const posted: unknown[] = [];
  const deliver = (source: unknown, data: unknown) => {
    const event = Object.assign(new Event('message'), { data, source });
    target.dispatchEvent(event);
  };
  const fake = {
    location: { href: url, origin: new URL(url).origin },
    posted,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    postMessage(data: unknown, targetOrigin: string) {
      if (targetOrigin !== '*' && targetOrigin !== fake.location.origin) return;
      const copy = structuredClone(data);
      posted.push(copy);
      setTimeout(() => deliver(fake, copy), 0);
    },
    receiveFrom(source: unknown, data: unknown) {
      deliver(source, structuredClone(data));
    },
  };
  return fake as unknown as FakeWindow;
}

class FakeEvent<Listener extends (...args: never[]) => void>
  implements EventLike<Listener>
{
  readonly listeners = new Set<Listener>();
  addListener(listener: Listener) {
    this.listeners.add(listener);
  }
  removeListener(listener: Listener) {
    this.listeners.delete(listener);
  }
  emit(...args: Parameters<Listener>) {
    for (const listener of [...this.listeners]) listener(...args);
  }
}

export type FakePort = PortLike & {
  readonly onMessage: FakeEvent<(message: unknown) => void>;
  readonly onDisconnect: FakeEvent<() => void>;
  readonly sent: unknown[];
  connected: boolean;
};

/**
 * Both ends of a runtime port. Like Chrome, a message arrives asynchronously
 * as a JSON copy, and `disconnect()` fires `onDisconnect` on the other end
 * only. The second end carries `sender`, as the port a listener receives.
 */
export function createPortPair(
  name: string,
  sender?: PortLike['sender'],
): [FakePort, FakePort] {
  const ends: FakePort[] = [];
  const otherOf = (index: number): FakePort => {
    const other = ends[1 - index];
    if (!other) throw new Error('The port pair is not built yet.');
    return other;
  };
  const make = (index: number, withSender?: PortLike['sender']): FakePort => {
    const self: FakePort = {
      name,
      ...(withSender ? { sender: withSender } : {}),
      sent: [],
      connected: true,
      onMessage: new FakeEvent(),
      onDisconnect: new FakeEvent(),
      postMessage(message: unknown) {
        if (!self.connected) {
          throw new Error('Attempting to use a disconnected port object');
        }
        self.sent.push(message);
        const copy = JSON.parse(JSON.stringify(message)) as unknown;
        const other = otherOf(index);
        setTimeout(() => {
          if (other.connected) other.onMessage.emit(copy);
        }, 0);
      },
      disconnect() {
        if (!self.connected) return;
        const other = otherOf(index);
        self.connected = false;
        other.connected = false;
        other.onDisconnect.emit();
      },
    };
    return self;
  };
  const near = make(0);
  const far = make(1, sender);
  ends.push(near, far);
  return [near, far];
}

/** Lets every pending timer and microtask run (real timers). */
export const settle = async (rounds = 5) => {
  for (let index = 0; index < rounds; index += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
};
