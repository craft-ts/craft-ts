/** The part of `chrome.runtime.Port` the extension uses, so tests can fake it. */
export interface PortLike {
  readonly name: string;
  readonly sender?: Readonly<{
    tab?: Readonly<{ id?: number }>;
    frameId?: number;
  }>;
  postMessage(message: unknown): void;
  disconnect(): void;
  readonly onMessage: EventLike<(message: unknown) => void>;
  readonly onDisconnect: EventLike<() => void>;
}

export interface EventLike<Listener> {
  addListener(listener: Listener): void;
  removeListener(listener: Listener): void;
}

/** Waits 100 ms, then twice as long after each failure, up to 5 s. */
export function backoff(attempt: number): number {
  return Math.min(5000, 100 * 2 ** attempt);
}
