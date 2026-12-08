import type { CraftDevToolsHook } from '@craft-ts/core/devtools';
import {
  HOOK_KEY,
  isFromOwnWindow,
  postFromPage,
  readExtensionCommand,
  type SerializedPrimitive,
  type TimelineEvent,
} from '../shared/protocol';
import { previewValue, serializeValue } from '../shared/serialize';

export type PageAgentOptions = Readonly<{
  /** How often the agent rereads the page while a panel listens, in ms. */
  pollMs?: number;
  /** How long a burst of change notifications is gathered, in ms. */
  debounceMs?: number;
  now?: () => number;
}>;

type Fingerprint = Readonly<{
  kind: TimelineEvent['kind'];
  name: string;
  value: string;
  status?: string;
}>;

/**
 * Runs in the page's own world, where `__CRAFT_DEVTOOLS__` lives. Inert until
 * the content script sends `connect`: it then posts a full snapshot whenever
 * a primitive settles (and on a slow poll, which sees registrations, releases
 * and loading statuses the hook does not notify), plus the timeline events
 * that turn two snapshots into history.
 */
export function startPageAgent(
  own: Window,
  options: PageAgentOptions = {},
): () => void {
  const pollMs = options.pollMs ?? 1000;
  const debounceMs = options.debounceMs ?? 30;
  const now = options.now ?? (() => Date.now());
  const hook = (): CraftDevToolsHook | undefined => {
    const candidate = (own as unknown as Record<string, unknown>)[HOOK_KEY];
    return typeof candidate === 'object' &&
      candidate !== null &&
      typeof (candidate as CraftDevToolsHook).inspect === 'function' &&
      typeof (candidate as CraftDevToolsHook).subscribe === 'function'
      ? (candidate as CraftDevToolsHook)
      : undefined;
  };

  let connected = false;
  let detected = false;
  let seq = 0;
  let previous: Map<string, Fingerprint> | undefined;
  let unsubscribe: (() => void) | undefined;
  let subscribedTo: CraftDevToolsHook | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;

  const hello = () =>
    postFromPage(own, { type: 'hello', detected, url: own.location.href });

  const subscribe = (current: CraftDevToolsHook | undefined) => {
    if (current === subscribedTo) return;
    unsubscribe?.();
    unsubscribe = undefined;
    subscribedTo = current;
    if (current && connected) unsubscribe = current.subscribe(schedule);
  };

  const schedule = () => {
    if (flushTimer !== undefined) return;
    flushTimer = setTimeout(() => {
      flushTimer = undefined;
      publish();
    }, debounceMs);
  };

  const publish = () => {
    const current = hook();
    if (Boolean(current) !== detected) {
      detected = Boolean(current);
      hello();
    }
    subscribe(current);
    if (!connected || !current) return;
    let primitives: SerializedPrimitive[];
    try {
      primitives = current.inspect().primitives.map((primitive) => ({
        id: primitive.id,
        kind: primitive.kind,
        name: primitive.name,
        hostTags: [...primitive.hostTags],
        ...('value' in primitive
          ? { value: serializeValue(primitive.value) }
          : {}),
        ...(primitive.status === undefined
          ? {}
          : { status: String(primitive.status) }),
        ...(primitive.error === undefined || primitive.error === null
          ? {}
          : { error: serializeValue(primitive.error) }),
        ...(primitive.readError ? { readError: primitive.readError } : {}),
      }));
    } catch {
      // The application is mid-update; the next notification reads again.
      return;
    }
    const at = now();
    const events = diff(primitives, at);
    postFromPage(own, { type: 'snapshot', at, primitives });
    if (events.length > 0) postFromPage(own, { type: 'events', events });
  };

  const diff = (primitives: readonly SerializedPrimitive[], at: number) => {
    const next = new Map<string, Fingerprint>();
    const events: TimelineEvent[] = [];
    const event = (
      type: TimelineEvent['type'],
      primitive: SerializedPrimitive,
      extra: Partial<TimelineEvent> = {},
    ) =>
      events.push({
        seq: ++seq,
        at,
        type,
        id: primitive.id,
        kind: primitive.kind,
        name: primitive.name,
        ...(primitive.status === undefined ? {} : { status: primitive.status }),
        ...(primitive.value === undefined
          ? {}
          : { preview: previewValue(primitive.value) }),
        ...extra,
      });
    for (const primitive of primitives) {
      const fingerprint: Fingerprint = {
        kind: primitive.kind,
        name: primitive.name,
        value:
          JSON.stringify(primitive.value ?? null) +
          JSON.stringify(primitive.error ?? null),
        ...(primitive.status === undefined ? {} : { status: primitive.status }),
      };
      next.set(primitive.id, fingerprint);
      // The first snapshot is the starting point, not a burst of events.
      if (!previous) continue;
      const before = previous.get(primitive.id);
      if (!before) event('registered', primitive);
      else if (before.status !== fingerprint.status) {
        event('status', primitive, {
          ...(before.status === undefined
            ? {}
            : { previousStatus: before.status }),
        });
      } else if (before.value !== fingerprint.value)
        event('changed', primitive);
    }
    if (previous) {
      const live = new Set(primitives.map((primitive) => primitive.id));
      for (const [id, { kind, name }] of previous) {
        if (live.has(id)) continue;
        events.push({ seq: ++seq, at, type: 'released', id, kind, name });
      }
    }
    previous = next;
    return events;
  };

  const connect = () => {
    // A reconnecting panel starts over: one subscription, a fresh baseline.
    unsubscribe?.();
    unsubscribe = undefined;
    subscribedTo = undefined;
    connected = true;
    previous = undefined;
    publish();
    pollTimer ??= setInterval(publish, pollMs);
  };

  const disconnect = () => {
    connected = false;
    unsubscribe?.();
    unsubscribe = undefined;
    subscribedTo = undefined;
    if (pollTimer !== undefined) clearInterval(pollTimer);
    pollTimer = undefined;
  };

  const onMessage = (event: MessageEvent) => {
    if (!isFromOwnWindow(event, own)) return;
    const command = readExtensionCommand(event.data);
    if (!command) return;
    if (command.type === 'ping') {
      detected = Boolean(hook());
      hello();
    } else if (command.type === 'connect') connect();
    else disconnect();
  };

  own.addEventListener('message', onMessage);
  // An application installs the hook when it starts, after this script ran:
  // look for it until it shows up, cheaply, without any panel open.
  detected = Boolean(hook());
  hello();
  let attempts = 0;
  const detectTimer = setInterval(() => {
    attempts += 1;
    if (hook() && !detected) {
      // A listening panel gets the page at once, not at the next poll.
      if (connected) publish();
      else {
        detected = true;
        hello();
      }
    }
    if (detected || attempts > 60) clearInterval(detectTimer);
  }, 500);

  return () => {
    disconnect();
    clearInterval(detectTimer);
    if (flushTimer !== undefined) clearTimeout(flushTimer);
    own.removeEventListener('message', onMessage);
  };
}
