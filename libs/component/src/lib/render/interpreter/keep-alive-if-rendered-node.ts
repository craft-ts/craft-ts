/**
 * An `ifNode` with `keepAlive`: the branch it leaves is held in reserve
 * instead of destroyed. It renders the two comments of an `IfRenderedNode`
 * around the shown branch, so that the server markup is the same.
 */

import { isCraftDevMode } from '@craft-ts/core';
import {
  ɵcraftPrivateCell,
  ɵcraftRunWasReached,
  ɵdestroyCraftOwner,
  ɵrunInReserve,
  ɵwakeReserves,
  type ɵCraftPrivateCell,
} from '@craft-ts/core/internal';
import { signal, type EffectRef } from '../../host-runtime';
import type { CraftNode, IfNode } from '../vnode';
import {
  type NativeNode,
  type NativeParent,
  type NativeAnchor,
  removeNode,
} from './host-nodes';
import type { RenderContext } from './render-context';
import {
  renderBlockChildren,
  createRenderEffect,
  resolveTemplateValue,
} from './template-bindings';
import {
  type RenderedNode,
  abandonMount,
  mountComment,
} from './rendered-children';
import { FragmentRenderedNode } from './fragment-rendered-nodes';
import { reportReachedBlock } from './control-flow-rendered-nodes';
import { KeptView } from './kept-view';

interface Branch {
  readonly kept: KeptView;
  readonly view: FragmentRenderedNode;
  /**
   * The descriptor the branch renders from, read by its own effect: what the
   * template of a held branch reads makes that branch stale, not the node.
   */
  readonly node: ɵCraftPrivateCell<IfNode>;
  effect?: EffectRef;
}

function templateOf(node: IfNode, side: boolean) {
  return side ? node.whenTrue : node.whenFalse;
}

export class KeepAliveIfRenderedNode implements RenderedNode {
  readonly kind = 'if';
  private readonly start: NativeAnchor;
  private readonly end: NativeAnchor;
  private readonly branches = new Map<boolean, Branch>();
  private shown: boolean | undefined;
  private readonly descriptor;
  private readonly effectRef: EffectRef;

  private node: IfNode;
  private readonly parent: NativeParent;
  private readonly context: RenderContext;

  constructor(
    node: IfNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.node = node;
    this.parent = parent;
    this.context = context;
    this.descriptor = signal(node);
    const label = `craft-if:${node.conditionName}`;
    this.start = mountComment(parent, `${label}:start`, before, context);
    this.end = mountComment(parent, `${label}:end`, before, context);
    try {
      this.effectRef = createRenderEffect(
        context,
        'if-node',
        () => {
          this.node = this.descriptor();
          this.show(
            Boolean(resolveTemplateValue(this.node.condition, this.context)),
          );
          if (ɵcraftRunWasReached() && isCraftDevMode()) {
            reportReachedBlock(
              this.context,
              `ifNode "${this.node.conditionName}"`,
            );
          }
        },
        // A condition that is not settled shows nothing, and destroys nothing.
        () => this.show(undefined),
      );
    } catch (error) {
      abandonMount(error, context, (detached) => this.destroy(detached));
    }
  }

  firstNode(): NativeNode {
    return this.start;
  }

  lastNode(): NativeNode {
    return this.end;
  }

  patch(node: CraftNode): boolean {
    if (
      node.kind !== 'if' ||
      node.conditionName !== this.node.conditionName ||
      !node.keepAlive
    ) {
      return false;
    }
    this.descriptor.set(node);
    return true;
  }

  private show(next: boolean | undefined): void {
    for (const [side, branch] of this.branches) {
      if (templateOf(this.node, side)) branch.node.set(this.node);
      else this.evict(side, branch);
    }

    if (next !== this.shown) {
      this.leave();
      this.shown = next;
      const back = next === undefined ? undefined : this.branches.get(next);
      if (back) {
        back.kept.attach(this.end, this.parent);
        ɵwakeReserves([back.kept.reserve]);
      }
    }

    if (
      next !== undefined &&
      !this.branches.has(next) &&
      templateOf(this.node, next)
    ) {
      this.mount(next);
    }
  }

  private leave(): void {
    if (this.shown === undefined) return;
    const branch = this.branches.get(this.shown);
    if (!branch) return;
    const renderer = this.context.renderer;
    const first = renderer.nextOf(this.start);
    if (!first || first === this.end) {
      branch.kept.hold();
      return;
    }
    let last = first;
    for (
      let node = renderer.nextOf(first);
      node && node !== this.end;
      node = renderer.nextOf(node)
    ) {
      last = node;
    }
    branch.kept.park(first, last);
  }

  private mount(side: boolean): void {
    const kept = new KeptView(this.context);
    ɵrunInReserve(kept.reserve, () => {
      const branch: Branch = {
        kept,
        view: new FragmentRenderedNode(
          this.parent,
          this.start,
          this.end,
          kept.context,
          [],
        ),
        node: ɵcraftPrivateCell(this.node),
      };
      this.branches.set(side, branch);
      try {
        branch.effect = createRenderEffect(
          kept.context,
          'if-branch',
          () => {
            const node = branch.node();
            const template = templateOf(node, side);
            branch.view.patchChildren(
              template
                ? renderBlockChildren(
                    kept.context,
                    node.conditionName,
                    template,
                  )
                : [],
            );
          },
          () => branch.view.patchChildren([]),
        );
      } catch (error) {
        this.evict(side, branch);
        throw error;
      }
    });
  }

  /** Destroys a branch while the node stays: its two comments must too. */
  private evict(side: boolean, branch: Branch): void {
    this.branches.delete(side);
    branch.effect?.destroy();
    // Destroying the view would take the shared comments out with it: the
    // nodes on screen go first, then only what they own is released.
    if (side === this.shown) branch.view.patchChildren([]);
    branch.view.destroy(true);
    branch.kept.dispose();
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => this.effectRef?.destroy(),
      ...[...this.branches].flatMap(([side, branch]) => [
        () => branch.effect?.destroy(),
        // A held branch is out of the document: nothing of it to remove.
        () => branch.view.destroy(side === this.shown ? detached : true),
        () => branch.kept.dispose(),
      ]),
      () => {
        if (!detached) removeNode(this.context.renderer, this.start);
      },
      () => {
        if (!detached) removeNode(this.context.renderer, this.end);
      },
    ]);
  }
}
