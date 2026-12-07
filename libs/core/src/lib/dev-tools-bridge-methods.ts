import {
  applyCraftPageActions,
  collectCraftPageControls,
  collectCraftPageNotices,
  isCraftPageAction,
  settleCraftPage,
} from './dev-tools-page-actor';

/**
 * Methods a development tab answers over the MCP bridge, besides `page`.
 * Other libraries add their own (the guided resume adds `app/*`), so the
 * bridge stays one socket per tab whatever drives it.
 */
export type CraftMcpBridgeMethod = (
  params: Readonly<Record<string, unknown>>,
) => unknown;

const methods = new Map<string, CraftMcpBridgeMethod>();

/** Answers `name` from this tab; returns what removes it again. */
export function ɵregisterCraftMcpBridgeMethod(
  name: string,
  method: CraftMcpBridgeMethod,
): () => void {
  methods.set(name, method);
  return () => {
    if (methods.get(name) === method) methods.delete(name);
  };
}

export function ɵcraftMcpBridgeMethod(
  name: string,
): CraftMcpBridgeMethod | undefined {
  return methods.get(name);
}

/**
 * One request from the broker. `page` answers the page surface the broker
 * expects (`url`, `title`, `controls`, and `notices` when the page shows
 * some), after running `act` and letting the page it led to settle; any other
 * method is one a library registered.
 */
export async function ɵanswerCraftBridgeRequest(
  method: string,
  params: Readonly<Record<string, unknown>>,
  navigate: (path: string) => Promise<unknown>,
): Promise<unknown> {
  if (method === 'page') {
    const act = Array.isArray(params['act']) ? params['act'] : [];
    if (!act.every(isCraftPageAction)) throw new Error('page act has an invalid action');
    const pageDocument = globalThis.document;
    const hrefBefore = globalThis.location.href;
    const outcome = await applyCraftPageActions(pageDocument, act, navigate);
    if (act.length > 0)
      await settleCraftPage(pageDocument, {
        hrefBefore,
        navigated: act.some((action) => 'goto' in action),
        ...settleTimeout(params['timeoutMs']),
      });
    const notices = collectCraftPageNotices(pageDocument);
    return {
      url: globalThis.location.href,
      title: pageDocument.title,
      status: 'ready',
      controls: collectCraftPageControls(pageDocument),
      ...(notices.length === 0 ? {} : { notices }),
      ...outcome,
    };
  }
  const registered = ɵcraftMcpBridgeMethod(method);
  if (!registered) throw new Error(`This app does not answer ${method}.`);
  return registered(params);
}

/** The broker's deadline for the whole call, less the way back. */
function settleTimeout(timeoutMs: unknown): Readonly<{ timeoutMs?: number }> {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs)) return {};
  return { timeoutMs: Math.max(0, Math.min(timeoutMs * 0.8, timeoutMs - 200)) };
}
