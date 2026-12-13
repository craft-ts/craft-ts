import type { AsyncStateNode, CraftNode } from '../vnode';
import {
  type NativeAnchor,
  type NativeNode,
  type NativeParent,
  removeNode,
} from './host-nodes';
import type { RenderContext } from './render-context';
import { type RenderedNode, mountComment } from './rendered-children';

/** Placeholder until the runtime lands: renders only its anchor. */
export class AsyncStateRenderedNode implements RenderedNode {
  readonly kind = 'async-state';
  private readonly anchor: NativeAnchor;
  private readonly context: RenderContext;

  constructor(
    _node: AsyncStateNode<any, any, any, any>,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.context = context;
    this.anchor = mountComment(parent, 'craft-async-state', before, context);
  }

  firstNode(): NativeNode {
    return this.anchor;
  }

  lastNode(): NativeNode {
    return this.anchor;
  }

  patch(_node: CraftNode): boolean {
    return false;
  }

  destroy(detached?: boolean): void {
    if (!detached) removeNode(this.context.renderer, this.anchor);
  }
}
