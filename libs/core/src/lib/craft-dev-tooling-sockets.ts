/** Sockets a dev tool marked as its own, by origin and path. */
const devToolingSockets = new Map<string, number>();
/** The MCP bridge of `provideCraftDevTools`, when no other URL is given. */
const DEFAULT_MCP_BRIDGE_PORT = '3333';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const DEV_SERVER_PROTOCOLS = new Set(['vite-hmr', 'vite-ping']);

function socketKey(url: URL): string {
  return `${url.protocol}//${url.host}${url.pathname}`;
}

/**
 * @internal A dev tool (the MCP bridge on another port, a log server
 * elsewhere) declares the socket it opens, so the capture and the replay leave
 * it out: it is not the application's network. Returns the undo.
 */
export function ɵmarkCraftDevToolingSocket(rawUrl: string): () => void {
  const url = parseSocketUrl(rawUrl);
  if (!url) return () => undefined;
  const key = socketKey(url);
  devToolingSockets.set(key, (devToolingSockets.get(key) ?? 0) + 1);
  return () => {
    const count = devToolingSockets.get(key) ?? 0;
    if (count <= 1) devToolingSockets.delete(key);
    else devToolingSockets.set(key, count - 1);
  };
}

/**
 * Whether a socket belongs to the development tooling rather than to the
 * application: Vite's HMR, the dev tools' MCP bridge, the log server's
 * sessions socket, or a socket a tool marked. Like the fetch capture leaves
 * `/@vite/` requests out, these are never reported as unadapted network.
 * Only the marked ones and Vite's are left out whatever adapter matches them:
 * the default addresses are a guess an application adapter overrides.
 */
export function isCraftDevToolingSocket(
  rawUrl: string,
  protocols?: unknown,
): boolean {
  if (isMarkedDevToolingSocket(rawUrl, protocols)) return true;
  const url = parseSocketUrl(rawUrl);
  if (!url) return false;
  if (url.pathname === '/sessions/ws') return true;
  return (
    LOOPBACK_HOSTS.has(url.hostname) &&
    url.port === DEFAULT_MCP_BRIDGE_PORT &&
    url.pathname === '/'
  );
}

/** A socket a dev tool marked as its own, or Vite's HMR by its protocol. */
export function isMarkedDevToolingSocket(
  rawUrl: string,
  protocols?: unknown,
): boolean {
  const requested = Array.isArray(protocols) ? protocols : [protocols];
  if (requested.some((protocol) => DEV_SERVER_PROTOCOLS.has(String(protocol))))
    return true;
  const url = parseSocketUrl(rawUrl);
  return url !== undefined && devToolingSockets.has(socketKey(url));
}

function parseSocketUrl(rawUrl: string): URL | undefined {
  try {
    return new URL(rawUrl, globalThis.location?.href);
  } catch {
    return undefined;
  }
}
