import { craftUse } from './craft-use';
import {
  abstract,
  craftService,
  SERVICE_RUNTIME_OVERRIDES,
  type ServiceRuntimeOverride,
} from './craft-service';
import type { ConsoleServiceApi } from './browser-boundaries';
import { ɵprovidePageBehaviorMutant } from './behavior-mutant';
import { ɵanswerCraftBridgeRequest } from './dev-tools-bridge-methods';
import {
  ɵcreateCraftFunctionRegistry,
  type CraftFunctionRegistry,
} from './dev-tools-function-registry';
import { collectCraftPageControls } from './dev-tools-page-actor';
import { provideCraftDevToolsHook } from './dev-tools-hook';
import { ɵprovideCraftFunctionRegistry } from './dev-tools-registry';
import { ɵcraftNavigationWithin } from './craft-navigation-within';
import { ɵinjectCraftRouterRuntime } from './craft-router-tokens';
import { ɵcraftRandomUUID } from './craft-random-runtime';
import { ɵmarkCraftDevToolingSocket } from './craft-dev-tooling-sockets';
import {
  DestroyRef,
  inject,
  CraftInjector,
  provideAppStart,
  runInCraftContext,
  type Provider,
} from './host/craft-compat';

const DEFAULT_LOG_SERVER_URL = 'http://127.0.0.1:4319/logs';
const DEFAULT_MCP_BRIDGE_URL = 'ws://127.0.0.1:3333';
const LOG_LEVELS = ['debug', 'info', 'log', 'warn', 'error'] as const;
const CLIENT_ID_KEY = 'craft-ts.dev-tools.client-id';

type LogLevel = (typeof LOG_LEVELS)[number];
type ConsoleMetadata = Readonly<{
  from: readonly string[];
  tags: readonly unknown[];
  trace: string;
  correlationId: unknown;
  timestamp: string;
  route: string;
  browser?: unknown;
}>;

export type CraftDevToolsOptions = Readonly<{
  readonly logServerUrl?: string;
  readonly mcpBridgeUrl?: string;
}>;

const { CraftLogServerUrl, provideCraftLogServerUrl } = craftService(
  { name: 'CraftLogServerUrl', providedIn: 'abstract' },
  abstract<string>(),
);

/**
 * Install the standard development logs, the browser MCP surface (the `page`
 * actor and the function registry `registry/*`: list, call, read and write
 * primitive values, override methods) and the page hook the CraftTS browser
 * DevTools extension reads.
 */
export function provideCraftDevTools(
  options: CraftDevToolsOptions = {},
): readonly Provider[] {
  const registry = ɵcreateCraftFunctionRegistry();
  return [
    provideCraftLogServerUrl(
      () => options.logServerUrl ?? DEFAULT_LOG_SERVER_URL,
    ),
    provideCraftLogForwarding(),
    provideCraftMcpPageBridge(
      options.mcpBridgeUrl ?? DEFAULT_MCP_BRIDGE_URL,
      registry,
    ),
    ...ɵprovideCraftFunctionRegistry(
      registry,
      () => isBrowser() && !isReplayLaunch(),
    ),
    // What the CraftTS browser DevTools extension reads; inert without it.
    provideCraftDevToolsHook(),
    // Inert unless an end-to-end mutant run asked this page for one.
    ...ɵprovidePageBehaviorMutant(),
  ];
}

function provideCraftLogForwarding(): Provider {
  return {
    provide: SERVICE_RUNTIME_OVERRIDES,
    useFactory: (): ReadonlyMap<string, ServiceRuntimeOverride> => {
      if (!isBrowser()) return new Map();
      // Resolving a Craft service reads SERVICE_RUNTIME_OVERRIDES, the very
      // provider being built here: the log server URL is resolved at the
      // first flush, once the overrides exist (issue #41).
      const injector = inject(CraftInjector);
      let resolvedEndpoint: string | undefined;
      const resolveEndpoint = (): string =>
        (resolvedEndpoint ??= runInCraftContext(injector, () =>
          craftUse(CraftLogServerUrl()),
        ));
      const destroyRef = inject(DestroyRef);
      const clientId = getClientId();
      const pending: Record<string, unknown>[] = [];
      const flush = (beacon = false): void => {
        if (pending.length === 0) return;
        const entries = pending.splice(0, pending.length);
        const body = JSON.stringify({ clientId, entries });
        try {
          const endpoint = resolveEndpoint();
          if (
            beacon &&
            typeof globalThis.navigator?.sendBeacon === 'function'
          ) {
            globalThis.navigator.sendBeacon(
              endpoint,
              new Blob([body], { type: 'application/json' }),
            );
          } else {
            void globalThis
              .fetch(endpoint, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body,
                keepalive: true,
              })
              .catch(() => undefined);
          }
        } catch {
          // Observability is best effort and must never break the application.
        }
      };
      const forward = (level: LogLevel, args: readonly unknown[]): void => {
        const metadata = isConsoleMetadata(args.at(-1))
          ? args.at(-1)
          : undefined;
        const values = metadata === undefined ? args : args.slice(0, -1);
        pending.push({
          level,
          message: values.map(formatValue).join(' '),
          args: values.map(toJsonSafe),
          ...(metadata ?? {}),
        });
        while (pending.length > 1000) pending.shift();
        if (pending.length >= 50) flush();
      };
      const timer = globalThis.setInterval(() => flush(), 1000);
      const target = globalThis.console;
      const forwardingConsole = { ...target } as unknown as ConsoleServiceApi;
      for (const level of LOG_LEVELS) {
        forwardingConsole[level] = (...args: unknown[]) => {
          forward(level, args);
          target[level](...args);
        };
      }
      const onPageHide = () => flush(true);
      globalThis.addEventListener('pagehide', onPageHide);
      const stop = () => {
        globalThis.clearInterval(timer);
        globalThis.removeEventListener('pagehide', onPageHide);
        flush();
      };
      destroyRef.onDestroy(stop);
      return new Map([
        ['ConsoleService', { kind: 'useValue', value: forwardingConsole }],
      ]);
    },
  };
}

/**
 * The query marker of a page the replay dashboard opened to replay a recording
 * (`CRAFT_DEBUG_REPLAY_QUERY_PARAM` of `@craft-ts/ai`, which this
 * package cannot import).
 */
const REPLAY_LAUNCH_QUERY_PARAM = 'craft-debug-replay';

function isReplayLaunch(): boolean {
  return (
    new URLSearchParams(globalThis.location.search).get(
      REPLAY_LAUNCH_QUERY_PARAM,
    ) === '1'
  );
}

function provideCraftMcpPageBridge(
  url: string,
  registry: CraftFunctionRegistry,
): Provider {
  return provideAppStart(() => {
    if (!isBrowser() || typeof globalThis.WebSocket === 'undefined') return;
    // A replayed page is not a page an agent drives, and its socket would be
    // traffic the recording does not hold: the replay blocks it as a gap.
    if (isReplayLaunch()) return;
    const destroyRef = inject(DestroyRef);
    const router = ɵinjectCraftRouterRuntime();
    const navigate = async (path: string): Promise<void> => {
      // A page can wait for ever: the bridge answers with what it shows.
      if (router)
        await ɵcraftNavigationWithin(
          router.navigateByUrl(path),
          NAVIGATION_ANSWER_LIMIT_MS,
        );
      else globalThis.location.assign(path);
    };
    destroyRef.onDestroy(
      startMcpPageBridge(url, getClientId(), navigate, registry),
    );
  });
}

const NAVIGATION_ANSWER_LIMIT_MS = 5_000;

/** How long registry changes are batched before one snapshot is sent. */
const SNAPSHOT_DELAY_MS = 250;

function startMcpPageBridge(
  url: string,
  initialClientId: string,
  navigate: (path: string) => Promise<void>,
  registry: CraftFunctionRegistry,
): () => void {
  let socket: WebSocket | undefined;
  let clientId = initialClientId;
  let stopped = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let snapshotTimer: ReturnType<typeof setTimeout> | undefined;
  const pageInfo = () => ({
    pageUrl: globalThis.location.href,
    pageTitle: globalThis.document.title,
  });
  const controls = () => collectCraftPageControls(globalThis.document);
  const publish = () => {
    if (socket?.readyState !== WebSocket.OPEN) return;
    const info = pageInfo();
    socket.send(
      JSON.stringify({
        type: 'page/surface',
        clientId,
        url: info.pageUrl,
        title: info.pageTitle,
        controls: controls(),
      }),
    );
  };
  const snapshot = () => {
    if (socket?.readyState !== WebSocket.OPEN) return;
    const info = pageInfo();
    socket.send(
      JSON.stringify({
        type: 'registry/snapshot',
        clientId,
        pageUrl: info.pageUrl,
        pageTitle: info.pageTitle,
        entries: registry.entries(),
        logs: registry.logs(),
      }),
    );
  };
  // Every call logs: the broker only shows counts, so changes are batched.
  const scheduleSnapshot = () => {
    if (snapshotTimer !== undefined) return;
    snapshotTimer = globalThis.setTimeout(() => {
      snapshotTimer = undefined;
      snapshot();
    }, SNAPSHOT_DELAY_MS);
  };
  const stopSnapshots = registry.subscribe(scheduleSnapshot);
  // Whatever its URL, this socket is the tooling's, not the app's network.
  const unmarkSocket = ɵmarkCraftDevToolingSocket(url);
  const onMessage = (event: MessageEvent): void => {
    let message: unknown;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (typeof message !== 'object' || message === null) return;
    const record = message as Record<string, unknown>;
    if (
      record['type'] === 'hello/ok' &&
      typeof record['clientId'] === 'string'
    ) {
      clientId = record['clientId'];
      globalThis.sessionStorage.setItem(CLIENT_ID_KEY, clientId);
      snapshot();
      publish();
      return;
    }
    if (record['type'] !== 'request' || typeof record['callId'] !== 'string')
      return;
    const callId = record['callId'];
    const method = String(record['method']);
    const params = isPlainRecord(record['params']) ? record['params'] : {};
    void answer(method, params).then(
      (result) => respond(callId, { result: result ?? null }),
      (error: unknown) =>
        respond(callId, {
          error: {
            message: error instanceof Error ? error.message : String(error),
          },
        }),
    );
  };
  const respond = (callId: string, body: Record<string, unknown>): void => {
    if (socket?.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(JSON.stringify({ type: 'response', callId, ...body }));
    } catch (error) {
      socket.send(
        JSON.stringify({
          type: 'response',
          callId,
          error: {
            message: `The answer is not serialisable: ${String(error)}`,
          },
        }),
      );
    }
  };
  const answer = async (
    method: string,
    params: Readonly<Record<string, unknown>>,
  ): Promise<unknown> => {
    const result = await ɵanswerCraftBridgeRequest(method, params, navigate);
    if (method === 'page') publish();
    return result;
  };
  const connect = () => {
    if (stopped) return;
    try {
      socket = new WebSocket(url);
    } catch {
      reconnectTimer = globalThis.setTimeout(connect, 1000);
      return;
    }
    socket.onopen = () => {
      socket?.send(
        JSON.stringify({
          type: 'hello',
          role: 'registry-app',
          clientId,
          ...pageInfo(),
        }),
      );
      snapshot();
      publish();
    };
    socket.onmessage = onMessage;
    socket.onclose = () => {
      if (!stopped) reconnectTimer = globalThis.setTimeout(connect, 1000);
    };
  };
  const observer = new MutationObserver(publish);
  observer.observe(globalThis.document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
  });
  globalThis.document.addEventListener('input', publish, true);
  globalThis.document.addEventListener('change', publish, true);
  connect();
  return () => {
    stopped = true;
    if (reconnectTimer !== undefined) globalThis.clearTimeout(reconnectTimer);
    if (snapshotTimer !== undefined) globalThis.clearTimeout(snapshotTimer);
    stopSnapshots();
    observer.disconnect();
    globalThis.document.removeEventListener('input', publish, true);
    globalThis.document.removeEventListener('change', publish, true);
    socket?.close();
    unmarkSocket();
  };
}

function getClientId(): string {
  const existing = globalThis.sessionStorage.getItem(CLIENT_ID_KEY);
  if (existing) return existing;
  const id = ɵcraftRandomUUID();
  globalThis.sessionStorage.setItem(CLIENT_ID_KEY, id);
  return id;
}

function isPlainRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBrowser(): boolean {
  return typeof globalThis.document !== 'undefined';
}

function isConsoleMetadata(value: unknown): value is ConsoleMetadata {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    Array.isArray(candidate['from']) &&
    Array.isArray(candidate['tags']) &&
    typeof candidate['trace'] === 'string' &&
    typeof candidate['timestamp'] === 'string' &&
    typeof candidate['route'] === 'string'
  );
}

function toJsonSafe(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[Depth limit]';
  if (value instanceof Error)
    return { name: value.name, message: value.message, stack: value.stack };
  if (typeof value === 'function')
    return `[Function ${value.name || 'anonymous'}]`;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value))
    return value.map((item) => toJsonSafe(item, depth + 1));
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    try {
      result[key] = toJsonSafe(item, depth + 1);
    } catch {
      result[key] = '[Circular]';
    }
  }
  return result;
}

function formatValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(toJsonSafe(value));
  } catch {
    return String(value);
  }
}
