import {
  provideCraftPlatform,
  provideCraftSecurityPolicy,
  provideCraftCspNonce,
  provideCraftSsrRuntime,
  captureCraftTransferSnapshot,
  createCraftSecurityPolicy,
  createCraftRenderIdentity,
  createServerPlatform,
  serializeCraftTransferSnapshot,
  type CheckedAppConfig,
  type CraftInjector,
  type CraftSecurityPolicy,
  type CraftSecurityPolicyInput,
  type CraftRuntimeMode,
  type CraftTransferSnapshot,
  type CraftFormRender,
} from '@craft-ts/core';
import {
  ɵappStartCompletion,
  ɵrunCraftCleanups,
  ɵinjectCraftPrimitiveRegistry,
  ɵinjectCraftSecurityPolicy,
  ɵinjectCraftAppState,
  ɵinjectCraftPublicOrigin,
  ɵCRAFT_HEAD_STORE,
  ɵguardCraftErrorHandler,
  ɵprovideCraftFormRender,
  type ɵCraftHeadTag,
} from '@craft-ts/core/internal';
import {
  ɵcreateCraftApplicationInjector,
  ɵrunCraftAppInitializers,
  type CraftBootConfig,
} from './bootstrap';
import { runInCraftContext } from '@craft-ts/core';
import {
  ɵinjectCraftRootComponent,
  provideCraftRootComponent,
} from './craft-host-tokens';
import {
  mountInterpretedComponentWithOptions,
  type MountedCraftComponent,
} from './render/interpreter';
import { CraftSsrCoordinator } from './render/ssr-coordinator';
import {
  createStringDomAdapter,
  escapeAttribute,
  escapeText,
} from './render/string-dom';
import { completeServerForms, formResultScript } from './server-render-forms';
import { CRAFT_COMPONENT, type CraftComponent, type PropsOf } from './types';

export const CRAFT_TRANSFER_SCRIPT_ID = '__CRAFT_TRANSFER__';

export type RenderCraftOptions<
  Config = CraftBootConfig,
  Props extends object = object,
> = Readonly<{
  config: Config;
  url?: string;
  props?: Props;
  timeoutMs?: number;
  signal?: AbortSignal;
  includeSnapshotScript?: boolean;
  mode?: CraftRuntimeMode;
  securityPolicy?: CraftSecurityPolicyInput;
  /** Nonce CSP de la requête, lisible par l'application via `CraftCspNonce`. */
  cspNonce?: string;
  /**
   * The forms of this request, from `createServerForms(...).page(request)` or
   * from a refused post. Required by a page whose forms use `formProps`.
   */
  form?: CraftFormRender;
}>;

export type RenderCraftResult = Readonly<{
  html: string;
  rootHtml: string;
  /** Content for document-level portal targets, placed after the app root. */
  portalHtml: string;
  /**
   * The `<title>`, `<meta>`, `<link>` and JSON-LD of the routes on screen, to
   * write inside `<head>`; `''` when no route says anything. Not part of `html`.
   */
  headHtml: string;
  /**
   * The `lang` of the routes on screen, to write on `<html>`. Not escaped:
   * escape or check it as any attribute value.
   */
  htmlLang: string | undefined;
  snapshot: CraftTransferSnapshot;
}>;

/** Renders one fully isolated Craft application request to deterministic HTML. */
export async function renderCraft<
  const Config extends CraftBootConfig,
  Props extends object = {},
>(
  options: RenderCraftOptions<
    CheckedAppConfig<Config, Extract<keyof Props, string>>,
    Props
  >,
): Promise<RenderCraftResult> {
  return renderCraftApp(options as RenderCraftOptions);
}

/** `renderCraft` for a config whose needs nothing checks. */
async function renderCraftApp(
  options: RenderCraftOptions,
): Promise<RenderCraftResult> {
  const requestedPolicy = options.securityPolicy
    ? createCraftSecurityPolicy(options.securityPolicy)
    : undefined;
  const defaultPolicy = requestedPolicy ?? createCraftSecurityPolicy();
  const controller = new AbortController();
  const removeExternalAbort = forwardAbort(options.signal, controller);
  const timeoutMs = options.timeoutMs ?? defaultPolicy.ssr.timeoutMs;
  const timeout = setTimeout(
    () =>
      controller.abort(
        new Error(
          [
            `Craft SSR timed out after ${timeoutMs}ms.`,
            ...coordinator.ɵwaits,
          ].join(' '),
        ),
      ),
    timeoutMs,
  );
  const dom = createStringDomAdapter();
  const platform = createServerPlatform({
    url: options.url,
    document: dom.document,
    signal: controller.signal,
  });
  const coordinator = new CraftSsrCoordinator(
    (source, mode) => platform.serverResources?.decide(source, mode),
    defaultPolicy.ssr.sourceTimeoutMs,
  );
  const providers: unknown[] = [
    provideCraftPlatform(platform),
    provideCraftSsrRuntime(coordinator),
    ...(requestedPolicy ? [provideCraftSecurityPolicy(requestedPolicy)] : []),
    ...(options.cspNonce ? [provideCraftCspNonce(options.cspNonce)] : []),
    ...(options.form ? [ɵprovideCraftFormRender(options.form)] : []),
  ];
  const boot = (more: readonly unknown[]) =>
    ɵcreateCraftApplicationInjector(
      options.config,
      [...providers, ...more],
      options.mode,
    );
  // A first injector, which builds nothing, says which handler the app declares.
  const errorHandler = ɵguardCraftErrorHandler(
    boot([]),
    () => injector,
    coordinator,
  );
  const injector: CraftInjector = boot([errorHandler]);
  let mounted: MountedCraftComponent<object> | undefined;
  try {
    const securityPolicy = runInCraftContext(injector, () =>
      ɵinjectCraftSecurityPolicy(),
    );
    const startWork = ɵappStartCompletion(ɵrunCraftAppInitializers(injector));
    // Bounded by the request: a stream that never completes must not hold it.
    if (startWork) await untilAborted(startWork, controller.signal);
    const root = runInCraftContext(
      injector,
      () => ɵinjectCraftRootComponent() as CraftComponent<object>,
    );
    if (!root) {
      throw new Error(
        'renderCraft found no root component. Add provideCraftRootComponent(App) to your app config.',
      );
    }

    const identity = createCraftRenderIdentity([root[CRAFT_COMPONENT].name, 0]);
    const host = dom.createHost();
    dom.adapter.setAttribute(host, 'data-craft-hk', identity.hydrationKey);
    mounted = mountInterpretedComponentWithOptions(
      root,
      host,
      injector,
      (options.props ?? {}) as object,
      {
        renderer: dom.adapter,
        identity,
        emitHydrationKeys: true,
        ssr: coordinator,
      },
    );

    await coordinator.untilSettled(timeoutMs, controller.signal);

    const registry = runInCraftContext(injector, () =>
      ɵinjectCraftPrimitiveRegistry(),
    );
    const snapshot = captureCraftTransferSnapshot(registry, {
      policy: securityPolicy.transfer,
    });
    // After the snapshot: a token never travels in the hydration data.
    await untilAborted(
      completeServerForms(
        [host, dom.document.body],
        dom.document,
        options.form,
      ),
      controller.signal,
    );
    const rootHtml = dom.serialize(host);
    const portalHtml = [...dom.document.body.childNodes]
      .map((node) => dom.serialize(node))
      .join('');
    const head = runInCraftContext(injector, () => ({
      store: ɵinjectCraftAppState(ɵCRAFT_HEAD_STORE),
      origin: ɵinjectCraftPublicOrigin(),
    }));
    const { tags, lang: htmlLang } = head.store.render({
      document: null,
      origin: head.origin,
      nonce: options.cspNonce ?? null,
    });
    const headHtml = serializeHead(tags);
    // The browser reads it back for `formResult`, along with its snapshot.
    const formHtml =
      options.includeSnapshotScript === false
        ? ''
        : formResultScript(options.form?.result, options.url);
    const htmlSize = byteLength(rootHtml + portalHtml + headHtml + formHtml);
    if (htmlSize > securityPolicy.ssr.maxHtmlBytes) {
      throw new Error(
        `CRAFT_SSR_HTML_TOO_LARGE: generated HTML exceeds ${securityPolicy.ssr.maxHtmlBytes} bytes.`,
      );
    }
    const snapshotHtml =
      options.includeSnapshotScript === false
        ? ''
        : `<script id="${CRAFT_TRANSFER_SCRIPT_ID}" type="application/json">${serializeCraftTransferSnapshot(snapshot, securityPolicy.transfer)}</script>`;
    return {
      html: `${rootHtml}${portalHtml}${formHtml}${snapshotHtml}`,
      rootHtml,
      portalHtml,
      headHtml,
      htmlLang,
      snapshot,
    };
  } finally {
    ɵrunCraftCleanups([
      () => clearTimeout(timeout),
      removeExternalAbort,
      () => coordinator.dispose(),
      () => mounted?.destroy(),
      () => platform.history.dispose(),
      () => (injector as { destroy?(): void }).destroy?.(),
    ]);
  }
}

export type RenderToStringOptions<Component extends CraftComponent<any>> =
  Readonly<{
    props?: PropsOf<Component>;
    providers?: readonly unknown[];
    url?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
    mode?: CraftRuntimeMode;
    securityPolicy?: CraftSecurityPolicyInput;
    cspNonce?: string;
  }>;

/** Low-level component convenience API built on the same per-request runtime. */
export async function renderToString<Component extends CraftComponent<any>>(
  component: Component,
  options: RenderToStringOptions<Component> = {},
): Promise<string> {
  const result = await renderCraftApp({
    config: {
      providers: [
        provideCraftRootComponent(component),
        ...(options.providers ?? []),
      ],
    },
    props: options.props as object | undefined,
    url: options.url,
    timeoutMs: options.timeoutMs,
    signal: options.signal,
    mode: options.mode,
    ...(options.securityPolicy
      ? { securityPolicy: options.securityPolicy }
      : {}),
    ...(options.cspNonce ? { cspNonce: options.cspNonce } : {}),
  });
  return result.html;
}

function serializeHead(tags: readonly ɵCraftHeadTag[]): string {
  return tags
    .map(({ tag, attributes, text }) => {
      const written = attributes
        .map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
        .join('');
      if (tag === 'meta' || tag === 'link') return `<${tag}${written}>`;
      // A script is raw text: its JSON already escapes what could close it.
      const content = tag === 'script' ? (text ?? '') : escapeText(text ?? '');
      return `<${tag}${written}>${content}</${tag}>`;
    })
    .join('');
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

/** `work`, or the abort reason when `signal` aborts first. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    void work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

function forwardAbort(
  source: AbortSignal | undefined,
  target: AbortController,
): () => void {
  if (!source) return () => undefined;
  const abort = () => target.abort(source.reason);
  if (source.aborted) abort();
  else source.addEventListener('abort', abort, { once: true });
  return () => source.removeEventListener('abort', abort);
}

/** Kept type-visible for adapters that need to share the request injector. */
export type CraftServerInjector = CraftInjector;
