import { getCurrentStartCorrelationId } from './correlation-id';
import { ɵHOST_TAG_LIST as HOST_TAG_LIST } from './craft-service';
import { executeGeneratorCompatibleFactory } from './craft-generator-runtime';
import {
  ɵbuildCraftFunctionRegistryKey,
  ɵregisterCraftRegistryBridgeMethods,
  type CraftFunctionRegistry,
} from './dev-tools-function-registry';
import { provideFnWrapObserver, provideFnWrapper } from './fn-wrapper';
import {
  injectPrimitiveMethodRuntimeContext,
  type PrimitiveMethodRuntimeContext,
} from './primitive-method-runtime-context';
import {
  providePrimitiveResourceRuntimeObserver,
  type PrimitiveResourceRuntimeContext,
} from './primitive-resource-runtime-context';
import {
  DestroyRef,
  inject,
  CraftInjector,
  provideAppStart,
  type Provider,
} from './host/craft-compat';

type RegistryFactory = (...args: unknown[]) => unknown;

const DOM_EVENT_NAMES =
  'abort|blur|change|click|contextmenu|dblclick|error|focus|input|keydown|keypress|keyup|load|mousedown|mouseenter|mouseleave|mousemove|mouseout|mouseover|mouseup|paste|pointerdown|pointerenter|pointerleave|pointermove|pointerup|reset|scroll|submit|touchend|touchmove|touchstart';
const DOM_EVENT_CORRELATION = new RegExp(`:(?:${DOM_EVENT_NAMES}):[^:]+$`);

/**
 * Fills `registry` with every Craft method and primitive value the app runs,
 * applies the runtime overrides installed through it, and answers `registry/*`
 * on the MCP bridge. Inert outside a browser.
 */
export function ɵprovideCraftFunctionRegistry(
  registry: CraftFunctionRegistry,
  isActive: () => boolean,
): Provider[] {
  // One click runs the overridden method once, even when its handler calls
  // the method again through another wrapper.
  const overriddenInteractions = new Set<string>();

  const ensureFunctionEntry = (
    factory: RegistryFactory,
    thisArg: unknown,
    runtimeContext: PrimitiveMethodRuntimeContext | undefined,
  ): string => {
    const { hostName, ancestry, key } = currentHost();
    if (registry.get(key) !== undefined) return key;
    // Wrapper boundary: keep the original scoped injector for registry/call.
    const destroyRef = inject(DestroyRef);
    const injector = inject(CraftInjector);
    destroyRef.onDestroy(
      registry.register(
        hostName,
        ancestry,
        (...args) =>
          executeGeneratorCompatibleFactory({
            factory,
            thisArg,
            getInjector: () => injector,
            args,
            invalidYieldErrorMessage:
              'Registry functions can only yield dependencies available in their original Craft context.',
            multipleAppStartErrorMessage:
              'Registry functions cannot declare multiple app-start hooks.',
            onAppStartNotSupportedErrorMessage:
              'Registry functions cannot declare app-start hooks.',
          }),
        runtimeContext,
      ),
    );
    return key;
  };

  const ensureResourceEntry = (
    resourceContext: PrimitiveResourceRuntimeContext,
  ): void => {
    const { hostName, ancestry, key } = currentHost();
    if (registry.get(key)?.primitive !== undefined) return;
    inject(DestroyRef).onDestroy(
      registry.registerResource(hostName, ancestry, resourceContext),
    );
  };

  return [
    provideAppStart(() => {
      if (!isActive()) return;
      inject(DestroyRef).onDestroy(
        ɵregisterCraftRegistryBridgeMethods(registry),
      );
    }),
    provideFnWrapObserver((factory) => {
      if (!isActive() || isRuntimeContextResolving()) return;
      const runtimeContext = injectPrimitiveMethodRuntimeContext();
      if (runtimeContext !== undefined)
        bestEffort(() =>
          ensureFunctionEntry(factory, undefined, runtimeContext),
        );
    }),
    providePrimitiveResourceRuntimeObserver((resourceContext) => {
      if (isActive()) bestEffort(() => ensureResourceEntry(resourceContext));
    }),
    provideFnWrapper(
      'Warning: dependency injection here is not type-safe and may fail at runtime',
      function* (factory, thisArg, args) {
        if (!isActive() || isRuntimeContextResolving())
          return yield* factory.apply(thisArg, args);
        const runtimeContext = injectPrimitiveMethodRuntimeContext();
        const key = bestEffort(() =>
          ensureFunctionEntry(factory, thisArg, runtimeContext),
        );
        if (key === undefined) return yield* factory.apply(thisArg, args);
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
          ? registry.executeOverride(key, args, runtimeContext)
          : { matched: false as const };
        if (!override.matched) return yield* factory.apply(thisArg, args);
        if (interactionKey !== undefined) {
          overriddenInteractions.add(interactionKey);
          queueMicrotask(() => overriddenInteractions.delete(interactionKey));
        }
        return override.result;
      },
    ),
  ];
}

/**
 * The registry is a development aid: a method it cannot register (no host,
 * no injection context) still runs, unregistered.
 */
function bestEffort<T>(register: () => T): T | undefined {
  try {
    return register();
  } catch {
    return undefined;
  }
}

function currentHost(): Readonly<{
  hostName: string;
  ancestry: readonly string[];
  key: string;
}> {
  const hostTags = inject(HOST_TAG_LIST);
  const hostName = hostTags[hostTags.length - 1] ?? 'unknown';
  const ancestry = hostTags.slice(0, -1);
  return {
    hostName,
    ancestry,
    key: ɵbuildCraftFunctionRegistryKey(hostName, ancestry),
  };
}

/**
 * The runtime context service itself runs through the wrapper: skip it, and
 * anything run outside an injection context.
 */
function isRuntimeContextResolving(): boolean {
  const hostTags = bestEffort(() =>
    inject(CraftInjector).get(HOST_TAG_LIST, []),
  );
  if (hostTags === undefined) return true;
  const currentHost = hostTags[hostTags.length - 1] ?? '';
  return (
    currentHost === 'service:PrimitiveMethodRuntimeContext' ||
    currentHost.startsWith('service:PrimitiveMethodRuntimeContext#')
  );
}
