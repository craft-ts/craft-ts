/**
 * `mountNode`: dispatches a virtual node to the rendered node that mounts it.
 * It imports every rendered node kind, so the nodes that mount children reach
 * it through the late binding of `rendered-children.ts`.
 */

import {
  type CraftNode,
  type CraftTextBinding,
  ɵunmountNotices,
} from '../vnode';
import {
  type NativeNode,
  type NativeParent,
  insertBefore,
  createNativeElement,
} from './host-nodes';
import {
  type RenderContext,
  childContext,
  isHydrating,
} from './render-context';
import { executeTemplateCallback } from './template-bindings';
import { type RenderedNode, mountComment } from './rendered-children';
import {
  createElementForRender,
  createTextForRender,
  TextRenderedNode,
  ReactiveTextRenderedNode,
  ElementRenderedNode,
  HeadingRenderedNode,
} from './element-rendered-node';
import {
  CraftDirectiveRenderedNode,
  ProjectionRenderedNode,
  PortalRenderedNode,
  TemplateRenderedNode,
  HeadingSectionRenderedNode,
  NavigationsRenderedNode,
} from './fragment-rendered-nodes';
import {
  ForRenderedNode,
  IfRenderedNode,
  MatchRenderedNode,
} from './control-flow-rendered-nodes';
import { KeepAliveIfRenderedNode } from './keep-alive-if-rendered-node';
import {
  CatchRenderedNode,
  PendingRenderedNode,
} from './boundary-rendered-nodes';
import { AsyncStateRenderedNode } from './async-state-rendered-node';
import { FieldErrorRenderedNode } from './field-error-rendered-node';
import { ComponentRenderedNode } from './component-rendered-node';
import { DeferRenderedNode } from './defer-rendered-node';

export function mountNode(
  node: CraftNode,
  parent: NativeParent,
  before: NativeNode | null,
  context: RenderContext,
): RenderedNode {
  switch (node.kind) {
    case 'text': {
      if (!context.emitHydrationKeys && !isHydrating(context)) {
        const text = context.renderer.createText(node.value);
        insertBefore(context.renderer, parent, text, before);
        return new TextRenderedNode(text, node.value, context.renderer);
      }
      const created = createTextForRender(
        node.value,
        parent,
        before,
        context,
        true,
      );
      return new TextRenderedNode(
        created.text,
        node.value,
        created.context.renderer,
      );
    }
    case 'reactive-text': {
      if (!context.emitHydrationKeys && !isHydrating(context)) {
        const text = context.renderer.createText('');
        insertBefore(context.renderer, parent, text, before);
        return new ReactiveTextRenderedNode(text, node.binding, context);
      }
      const created = createTextForRender('', parent, before, context, false);
      return new ReactiveTextRenderedNode(
        created.text,
        node.binding,
        created.context,
      );
    }
    case 'service-shortcut-text': {
      const resolved = executeTemplateCallback(
        () => node.shortcut,
        [],
        context,
      );
      if (typeof resolved === 'function') {
        const created = createTextForRender('', parent, before, context, false);
        return new ReactiveTextRenderedNode(
          created.text,
          resolved as CraftTextBinding,
          created.context,
        );
      }
      const value =
        resolved === null || resolved === undefined || resolved === false
          ? ''
          : String(resolved);
      const created = createTextForRender(value, parent, before, context, true);
      return new TextRenderedNode(
        created.text,
        value,
        created.context.renderer,
      );
    }
    case 'element': {
      if (!isHydrating(context)) {
        const element = createNativeElement(context.renderer, node.tag, parent);
        if (context.emitHydrationKeys) {
          context.renderer.setAttribute(
            element,
            'data-craft-hk',
            context.identity.hydrationKey,
          );
        }
        insertBefore(context.renderer, parent, element, before);
        if (context.rootScope) {
          context.renderer.setAttribute(
            element,
            'data-craft-root',
            context.rootScope,
          );
        }
        return new ElementRenderedNode(element, node.tag, context, node);
      }
      const created = createElementForRender(node.tag, parent, before, context);
      if (created.context.rootScope) {
        created.context.renderer.setAttribute(
          created.element,
          'data-craft-root',
          created.context.rootScope,
        );
      }
      return new ElementRenderedNode(
        created.element,
        node.tag,
        created.context,
        node,
      );
    }
    case 'component':
      try {
        const instance = new ComponentRenderedNode(
          node.component,
          node.props,
          parent,
          before,
          node.injector
            ? childContext(context, { injector: node.injector })
            : context,
          undefined,
          undefined,
          [],
          node.declarationContext as RenderContext | undefined,
        );
        instance.beforeDestroy = ɵunmountNotices.get(node);
        // Only what a template writes: a forwarded inputs object and the page
        // an outlet mounts are given more than they have to read.
        if (typeof node.props === 'object' && !node.ɵroutedInputs) {
          instance.reportUnreadInputs();
        }
        return instance;
      } catch (error) {
        node.ɵonMountError?.(error);
        throw error;
      }
    case 'directive':
      return new CraftDirectiveRenderedNode(node, parent, before, context);
    case 'for': {
      const start = mountComment(parent, 'craft-for:start', before, context);
      const end = mountComment(parent, 'craft-for:end', before, context);
      return new ForRenderedNode(node, parent, start, end, context);
    }
    case 'if': {
      // A server renders once: it has nothing to hold.
      return node.keepAlive && !context.ssr
        ? new KeepAliveIfRenderedNode(node, parent, before, context)
        : new IfRenderedNode(node, parent, before, context);
    }
    case 'heading': {
      return new HeadingRenderedNode(node, parent, before, context);
    }
    case 'heading-section': {
      return new HeadingSectionRenderedNode(node, parent, before, context);
    }
    case 'navigations': {
      return new NavigationsRenderedNode(node, parent, before, context);
    }
    case 'pending': {
      return new PendingRenderedNode(node, parent, before, context);
    }
    case 'async-state': {
      return new AsyncStateRenderedNode(node, parent, before, context);
    }
    case 'catch': {
      return new CatchRenderedNode(node, parent, before, context);
    }
    case 'field-error': {
      return new FieldErrorRenderedNode(node, parent, before, context);
    }
    case 'match': {
      return new MatchRenderedNode(node, parent, before, context);
    }
    case 'defer':
      return new DeferRenderedNode(node, parent, before, context);
    case 'projection':
      return new ProjectionRenderedNode(node, parent, before, context);
    case 'portal':
      return new PortalRenderedNode(node, parent, before, context);
    case 'template':
      return new TemplateRenderedNode(node, parent, before, context);
  }
}
