import type { CraftSettledReadNotice } from '@craft-ts/core';
import { type EffectRef } from '../../host-runtime';
import { ɵdestroyCraftOwner } from '@craft-ts/core/internal';
import type {
  AsyncStateHandlerSet,
  AsyncStateTarget,
  CraftNode,
  CraftNodeChildren,
} from '../vnode';
import { signal } from '../../host-runtime';
import type { NativeNode, NativeParent } from './host-nodes';
import type { RenderContext } from './render-context';
import type { RenderedNode } from './rendered-children';
import {
  createFragment,
  type FragmentRenderedNode,
} from './fragment-rendered-nodes';
import { createRenderEffect } from './template-bindings';
import type { AsyncStateScope } from './async-state-scope';
import {
  noticeOfResource,
  registerAsyncStateTargets,
  carriedAsyncStateRegistration,
  type AsyncStateRegistration,
} from './async-state-notice';
import { announceStatus, alertStatus } from './boundary-rendered-nodes';

/** Whatever `asyncStateNode` produced: the member of `CraftNode`. */
type MountedAsyncStateNode = Extract<
  CraftNode,
  { readonly kind: 'async-state' }
>;

type StateView =
  | { readonly kind: 'none' }
  | { readonly kind: 'idle' | 'loading' | 'reloading' }
  | {
      readonly kind: 'exception';
      readonly tag: string;
      readonly exception: Parameters<
        NonNullable<AsyncStateHandlerSet['exception']>[string]
      >[0];
      /** The source still holds the value it had before it failed. */
      readonly hasValue: boolean;
    };

/** Where a source stands, read from the signals it reports through. */
function viewOf(notice: CraftSettledReadNotice): StateView {
  const status = notice.status();
  const value = notice.value();
  if (notice.hasException?.() || status === 'exception') {
    const exception = notice.exceptions?.().list[0];
    // A technical failure has no business exception: nothing to show here.
    if (!exception) return { kind: 'none' };
    return {
      kind: 'exception',
      tag: exception._tag,
      exception,
      hasValue: value !== undefined,
    };
  }
  if (value === undefined) {
    return { kind: status === 'idle' ? 'idle' : 'loading' };
  }
  return status === 'loading' || status === 'reloading'
    ? { kind: 'reloading' }
    : { kind: 'none' };
}

/** What a handler set renders for a state of its source. */
function childrenFor(
  handlers: AsyncStateHandlerSet,
  view: StateView,
): CraftNodeChildren | undefined {
  switch (view.kind) {
    case 'none':
      return undefined;
    case 'exception': {
      // An exception raised while the previous value is on screen may have its
      // own handler; without one, `exception` answers it too.
      const handler = view.hasValue
        ? (handlers.reloadException?.[view.tag] ??
          handlers.exception?.[view.tag])
        : handlers.exception?.[view.tag];
      return handler ? alertStatus(handler(view.exception)) : undefined;
    }
    default: {
      const handler = handlers[view.kind];
      return handler
        ? announceStatus(handler(), view.kind !== 'idle')
        : undefined;
    }
  }
}

/**
 * The `asyncStateNode`: reports the state of async sources at its own
 * position, hiding nothing. Several sources sharing one handler set show one
 * indicator; separate handler sets (`.each`) each show their own.
 *
 * What it answers was registered with the component when the node was created
 * (see {@link carryAsyncStateRegistration}); mounting adopts that registration, so
 * a read mounted before this node still finds its answer.
 */
export class AsyncStateRenderedNode implements RenderedNode {
  readonly kind = 'async-state';
  private readonly view: FragmentRenderedNode;
  private readonly context: RenderContext;
  private readonly scope: AsyncStateScope | undefined;
  private readonly descriptor;
  private registration: AsyncStateRegistration | undefined;
  private readonly effect: EffectRef;

  constructor(
    node: MountedAsyncStateNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.context = context;
    const declaration = node.declarationContext as RenderContext | undefined;
    this.scope = declaration?.asyncStates ?? context.asyncStates;
    this.descriptor = signal(node);
    this.registration = this.adopt(node);
    this.view = createFragment(
      parent,
      before,
      context,
      [],
      'craft-async-state',
    );
    this.effect = createRenderEffect(context, 'async-state', () =>
      this.render(),
    );
  }

  /** Takes over what the vnode registered at creation, or registers now. */
  private adopt(
    node: MountedAsyncStateNode,
  ): AsyncStateRegistration | undefined {
    if (node.mode !== 'component' || !this.scope) return undefined;
    const carried = carriedAsyncStateRegistration(node);
    const registration =
      carried?.scope === this.scope
        ? carried
        : registerAsyncStateTargets(
            this.scope,
            (node.declarationContext as RenderContext | undefined) ??
              this.context,
            node.targets,
          );
    registration.entries.forEach((entry) => this.scope!.claim(entry));
    return registration;
  }

  private noticeOf(
    target: AsyncStateTarget,
  ): CraftSettledReadNotice | undefined {
    if (target.resource) return noticeOfResource(target.resource, this.context);
    return target.name === undefined
      ? undefined
      : this.scope?.noticeOf(target.name);
  }

  private render(): void {
    const node = this.descriptor();
    const shown: CraftNodeChildren[] = [];
    const answered = new Set<AsyncStateHandlerSet>();
    for (const target of node.targets) {
      // One indicator per handler set: sources that share it are one report.
      if (answered.has(target.handlers)) continue;
      const notice = this.noticeOf(target);
      if (!notice) continue;
      const children = childrenFor(target.handlers, viewOf(notice));
      if (children === undefined) continue;
      answered.add(target.handlers);
      shown.push(children);
    }
    this.view.patchChildren(shown);
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'async-state') return false;
    const next: MountedAsyncStateNode = node;
    if (next.mode !== this.descriptor().mode) return false;
    const previous = this.registration;
    this.registration = this.adopt(next);
    if (previous && previous !== this.registration) previous.release();
    this.descriptor.set(next);
    return true;
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => this.registration?.release(),
      () => this.effect.destroy(),
      () => this.view.destroy(detached),
    ]);
  }
}
