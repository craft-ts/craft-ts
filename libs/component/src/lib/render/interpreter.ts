/**
 * The template interpreter: mounts a component (or a bare template) on a
 * host and keeps the rendered tree in step with its bindings.
 *
 * This file is the entry point the rest of the package imports. The
 * interpreter itself lives in `./interpreter/`, one module per concern:
 * host primitives, render context, template bindings, element attributes,
 * one module per family of rendered nodes, and `mountNode`, which dispatches
 * a virtual node to the rendered node that mounts it.
 */

import { ɵdestroyCraftOwner, ɵinjectCraftHost } from '@craft-ts/core/internal';
import {
  createBrowserDomAdapter,
  isCraftGenShortCircuit,
  type CraftServiceProvider,
  type CraftHost,
  createCraftRenderIdentity,
  type CraftRenderIdentity,
} from '@craft-ts/core';
import type { CraftInjector } from '../host-runtime';
import { CRAFT_COMPONENT, type CraftComponent } from '../types';
import { CraftUnhandledExceptionError } from '../catch-node';
import type { RuntimeLocatorCriteria } from '../locator';
import type { HydrationCursor } from './hydration';
import type { CraftSsrCoordinator } from './ssr-coordinator';
import { domView, asRenderer, hostNode } from './interpreter/host-nodes';
import { rootRenderContext } from './interpreter/render-context';
import { ComponentRenderedNode } from './interpreter/component-rendered-node';
import { installMountNode } from './interpreter/rendered-children';
import { mountNode } from './interpreter/mount-node';

export { ɵassertSafeStyleValue } from './interpreter/element-attributes';

// The rendered nodes that mount children reach the dispatcher through this
// binding: `mount-node.ts` imports every node kind, so they cannot import it.
installMountNode(mountNode);

export interface MountedCraftComponent<Props extends object> {
  updateProps(props: Props): void;
  destroy(): void;
}

export interface MountedCraftTemplate<Context> {
  updateContext(context: Context): void;
  locator(tag: string, criteria: RuntimeLocatorCriteria): Element | undefined;
  destroy(): void;
}

export type InterpretedRenderOptions = Readonly<{
  /** The host to render on: the DOM adapter, the string DOM, the test host… */
  renderer: CraftHost<any>;
  mode?: 'create' | 'hydrate';
  identity?: CraftRenderIdentity;
  hydration?: HydrationCursor;
  emitHydrationKeys?: boolean;
  ssr?: CraftSsrCoordinator;
  /** Where component names are unique, see `scopeIdFor`. */
  scopeNames?: Map<string, object>;
}>;

export function mountInterpretedComponent<Props extends object>(
  component: CraftComponent<Props>,
  host: Element,
  injector: CraftInjector,
  props: Props,
  options: Pick<InterpretedRenderOptions, 'scopeNames'> = {},
): MountedCraftComponent<Props> {
  const craftInjector = injector;
  const renderer = asRenderer(
    ɵinjectCraftHost(injector) ?? createBrowserDomAdapter(host.ownerDocument),
  );
  return mountInterpretedComponentWithOptions(
    component,
    host,
    craftInjector,
    props,
    { ...options, renderer },
  );
}

export function mountInterpretedComponentWithOptions<Props extends object>(
  component: CraftComponent<Props>,
  host: Element,
  injector: CraftInjector,
  props: Props,
  options: InterpretedRenderOptions,
): MountedCraftComponent<Props> {
  const craftInjector = injector;
  const identity =
    options.identity ??
    createCraftRenderIdentity([component[CRAFT_COMPONENT].name, 0]);
  let instance: ComponentRenderedNode;
  try {
    instance = new ComponentRenderedNode(
      component as unknown as CraftComponent<object>,
      props,
      hostNode(host),
      null,
      rootRenderContext({
        renderer: asRenderer(options.renderer),
        injector: craftInjector,
        mode: options.mode ?? 'create',
        identity,
        hydration: options.hydration,
        emitHydrationKeys: options.emitHydrationKeys,
        ssr: options.ssr,
        scopeNames: options.scopeNames,
      }),
      hostNode(host),
    );
  } catch (error) {
    if (isCraftGenShortCircuit(error)) {
      throw new CraftUnhandledExceptionError(error.exception);
    }
    throw error;
  }

  return {
    updateProps(nextProps) {
      instance.updateProps(nextProps);
    },
    destroy() {
      ɵdestroyCraftOwner(this, [
        () => {
          instance.destroy();
        },
      ]);
    },
  };
}

export function mountInterpretedComponentTemplate<Context>(
  component: CraftComponent<any>,
  host: Element,
  injector: CraftInjector,
  context: Context,
  additionalProviders: readonly CraftServiceProvider[] = [],
  options: Pick<InterpretedRenderOptions, 'scopeNames'> = {},
): MountedCraftTemplate<Context> {
  const craftInjector = injector;
  const renderer = asRenderer(
    ɵinjectCraftHost(injector) ?? createBrowserDomAdapter(host.ownerDocument),
  );
  let instance: ComponentRenderedNode;
  try {
    instance = new ComponentRenderedNode(
      component as CraftComponent<object>,
      {},
      hostNode(host),
      null,
      rootRenderContext({
        renderer,
        injector: craftInjector,
        mode: 'create',
        scopeNames: options.scopeNames,
        identity: createCraftRenderIdentity([
          component[CRAFT_COMPONENT].name,
          0,
        ]),
      }),
      hostNode(host),
      { value: context },
      additionalProviders,
    );
  } catch (error) {
    if (isCraftGenShortCircuit(error)) {
      throw new CraftUnhandledExceptionError(error.exception);
    }
    throw error;
  }

  return {
    updateContext(nextContext) {
      instance.updateContext(nextContext);
    },
    locator(tag, criteria) {
      return domView(instance.locator(hostNode(host), tag, criteria));
    },
    destroy() {
      ɵdestroyCraftOwner(this, [
        () => {
          instance.destroy();
        },
      ]);
    },
  };
}
