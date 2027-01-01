import {
  DestroyRef,
  provideAppStart,
  CraftInjector,
  runInCraftContext,
} from '@craft-ts/core';
import {
  ɵcraftNavigationWithin,
  ɵinject as inject,
  ɵinjectCraftRandomRuntime,
  ɵinject,
} from '@craft-ts/core/internal';
import {
  BrowserDocument,
  BrowserLocation,
  CraftRouter,
  craftUse,
  executeGeneratorCompatibleFactory,
  getCurrentStartCorrelationId,
  HOST_TAG_LIST,
  injectPrimitiveMethodRuntimeContext,
  provideFnWrapper,
  type PrimitiveMethodRuntimeContext,
  type PrimitiveResourceRuntimeContext,
} from '@craft-ts/core';
import {
  buildFunctionRegistryKey,
  getFunctionEntryByKey,
  registerFunctionEntry,
  registerResourceEntry,
} from './function-registry';
import { provideFnWrapObserver } from '@craft-ts/core';
import { providePrimitiveResourceRuntimeObserver } from '@craft-ts/core';
import { functionRegistry } from './function-registry';
import {
  FunctionRegistryBridgeUrl,
  FunctionRegistryClientId,
  createFunctionRegistryClientId,
  provideFunctionRegistryBridgeUrl,
  provideFunctionRegistryClientId,
  startFunctionRegistryBridge,
} from './function-registry-bridge';
import { toCraftGotoTarget } from './page-actor';

type RegistryFactory = (...args: unknown[]) => unknown;
const DOM_EVENT_NAMES =
  'abort|blur|change|click|contextmenu|dblclick|error|focus|input|keydown|keypress|keyup|load|mousedown|mouseenter|mouseleave|mousemove|mouseout|mouseover|mouseup|paste|pointerdown|pointerenter|pointerleave|pointermove|pointerup|reset|scroll|submit|touchend|touchmove|touchstart';
const DOM_EVENT_CORRELATION = new RegExp(`:(?:${DOM_EVENT_NAMES}):[^:]+$`);
const overriddenInteractions = new Set<string>();

export function ensureFunctionRegistryEntry(
  factory: RegistryFactory,
  thisArg: unknown,
  runtimeContext: PrimitiveMethodRuntimeContext | undefined,
): string {
  const hostTags = ɵinject(HOST_TAG_LIST);
  const hostName = hostTags[hostTags.length - 1] ?? 'unknown';
  const ancestry = hostTags.slice(0, -1);
  const key = buildFunctionRegistryKey(hostName, ancestry);
  if (getFunctionEntryByKey(key) !== undefined) {
    return key;
  }

  // Wrapper boundary: retain the original scoped injector for remote replay.
  const destroyRef = inject(DestroyRef);
  const injector = inject(CraftInjector);
  const cleanup = registerFunctionEntry(
    hostName,
    ancestry,
    (...registryArgs) =>
      executeGeneratorCompatibleFactory({
        factory,
        thisArg,
        getInjector: () => injector,
        args: registryArgs,
        invalidYieldErrorMessage:
          'Registry functions can only yield dependencies available in their original Craft context.',
        multipleAppStartErrorMessage:
          'Registry functions cannot declare multiple app-start hooks.',
        onAppStartNotSupportedErrorMessage:
          'Registry functions cannot declare app-start hooks.',
      }),
    runtimeContext,
  );
  destroyRef.onDestroy(cleanup);
  return key;
}

export function ensureResourceRegistryEntry(
  resourceContext: PrimitiveResourceRuntimeContext,
): string {
  const hostTags = ɵinject(HOST_TAG_LIST);
  const hostName = hostTags[hostTags.length - 1] ?? 'unknown';
  const ancestry = hostTags.slice(0, -1);
  const key = buildFunctionRegistryKey(hostName, ancestry);
  if (getFunctionEntryByKey(key)?.primitive !== undefined) {
    return key;
  }

  // Primitive value boundary: expose the live primitive instance for dev-only MCP
  // reads and mutations.
  const destroyRef = inject(DestroyRef);
  const cleanup = registerResourceEntry(hostName, ancestry, resourceContext);
  destroyRef.onDestroy(cleanup);
  return key;
}

export const provideMcpExperimentation = () => [
  provideFunctionRegistryBridgeUrl(
    () =>
      globalThis.__CRAFT_FUNCTION_REGISTRY_BRIDGE_URL__ ??
      'ws://127.0.0.1:3333',
  ),
  provideFunctionRegistryClientId(() =>
    createFunctionRegistryClientId(
      // This value is resolved while the root injector is bootstrapping.
      // oxlint-disable-next-line craft-ts/prefer-browser-boundaries
      globalThis.sessionStorage,

      () => ɵinjectCraftRandomRuntime().uuid(),
    ),
  ),
  provideAppStart(() => {
    // Bootstrap boundary: the bridge lifetime follows the application injector.
    const destroyRef = inject(DestroyRef);
    const injector = inject(CraftInjector);
    const { url, clientId } = craftUse(function* () {
      return {
        url: yield* FunctionRegistryBridgeUrl(),
        clientId: yield* FunctionRegistryClientId(),
      };
    });
    const stopBridge = startFunctionRegistryBridge({
      injector,
      url,
      clientId,
      getPageInfo: () =>
        runInCraftContext(injector, () =>
          craftUse(function* () {
            return {
              pageUrl: yield* BrowserLocation.href(),
              pageTitle: yield* BrowserDocument.title(),
            };
          }),
        ),
      navigate: (url) =>
        ɵcraftNavigationWithin(
          runInCraftContext(injector, () =>
            craftUse(function* () {
              const router = yield* CraftRouter();
              return router.navigateByUrl({
                to: toCraftGotoTarget(url),
              } as Parameters<CraftRouter['navigateByUrl']>[0]);
            }),
          ),
          // A page can wait for ever: the bridge answers with what it shows.
          5_000,
        ).then((matched) => {
          if (matched === false) {
            throw new Error(`goto "${url}" did not reach its page`);
          }
        }),
    });
    destroyRef.onDestroy(stopBridge);
  }),
  provideFnWrapObserver((factory) => {
    if (isPrimitiveMethodRuntimeContextResolving()) {
      return;
    }
    const runtimeContext = injectPrimitiveMethodRuntimeContext();
    if (runtimeContext !== undefined) {
      ensureFunctionRegistryEntry(factory, undefined, runtimeContext);
    }
  }),
  // Web MCP experimentation: expose primitive resources to the runtime registry.
  providePrimitiveResourceRuntimeObserver((resourceContext) => {
    ensureResourceRegistryEntry(resourceContext);
  }),
  provideFnWrapper(
    'Warning: dependency injection here is not type-safe and may fail at runtime',
    function* (factory, thisArg, args) {
      if (isPrimitiveMethodRuntimeContextResolving()) {
        return yield* factory.apply(thisArg, args);
      }
      const runtimeContext = injectPrimitiveMethodRuntimeContext();
      const key = ensureFunctionRegistryEntry(factory, thisArg, runtimeContext);
      const correlationId = getCurrentStartCorrelationId();
      const interactionKey =
        correlationId && DOM_EVENT_CORRELATION.test(correlationId)
          ? `${key}\u0000${correlationId}`
          : undefined;
      const isDomEventInvocation = args.some(
        (arg) => typeof Event !== 'undefined' && arg instanceof Event,
      );
      const shouldApplyOverride =
        interactionKey === undefined ||
        (isDomEventInvocation && !overriddenInteractions.has(interactionKey));
      const override = shouldApplyOverride
        ? functionRegistry.executeOverride(key, args, runtimeContext)
        : { matched: false as const };
      if (override.matched) {
        if (interactionKey !== undefined) {
          overriddenInteractions.add(interactionKey);
          queueMicrotask(() => overriddenInteractions.delete(interactionKey));
        }
        return override.result;
      }
      return yield* factory.apply(thisArg, args);
    },
  ),
];

function isPrimitiveMethodRuntimeContextResolving(): boolean {
  const hostTags = ɵinject(CraftInjector).get(HOST_TAG_LIST, []);
  const currentHost = hostTags[hostTags.length - 1] ?? '';
  return (
    currentHost === 'service:PrimitiveMethodRuntimeContext' ||
    currentHost.startsWith('service:PrimitiveMethodRuntimeContext#')
  );
}
