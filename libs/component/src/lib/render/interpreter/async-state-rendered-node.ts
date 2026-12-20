import { viewOf, type StateView } from './async-state-view';
import { type EffectRef } from '../../host-runtime';
import { ɵdestroyCraftOwner } from '@craft-ts/core/internal';
import type {
  AsyncStateHandlerSet,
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
  noticesOfResource,
  registerAsyncStateTargets,
  carriedAsyncStateRegistration,
  type AsyncStateRegistration,
} from './async-state-notice';
import { announceStatus, alertStatus } from './boundary-rendered-nodes';
import { reportShownAsyncFeedback } from './async-feedback-probe';

/** Whatever `asyncStateNode` produced: the member of `CraftNode`. */
type MountedAsyncStateNode = Extract<
  CraftNode,
  { readonly kind: 'async-state' }
>;

/** What a handler set renders for a state of its source. */
function childrenFor(
  handlers: AsyncStateHandlerSet,
  view: StateView,
): CraftNodeChildren | undefined {
  switch (view.kind) {
    case 'technical':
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
 * activity indicator. Each business failure remains independently visible.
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

  private render(): void {
    const node = this.descriptor();
    const shown: CraftNodeChildren[] = [];
    // Never short-circuit observation: later sources may fail independently.
    // Share only activity. An idle slot (even an empty one) cannot mask work.
    let activity:
      | { handlers: AsyncStateHandlerSet; view: StateView; priority: number }
      | undefined;
    for (const target of node.targets) {
      for (const notice of noticesOfResource(target.resource, this.context)) {
        const view = viewOf(notice);
        const handlers = target.handlers;
        if (view.kind === 'exception') {
          const children = childrenFor(
            handlers,
            this.scope?.hasValue(notice) ? { ...view, hasValue: true } : view,
          );
          if (children !== undefined) shown.push(children);
          continue;
        }
        this.scope?.recordValue(
          notice,
          view.kind === 'none' || view.kind === 'reloading',
        );
        if (view.kind === 'none' || view.kind === 'technical') continue;
        // A repeated mutation is another save, not a query refresh. Keep
        // announcing the action unless the author supplied a separate slot.
        const kind =
          view.kind === 'reloading' &&
          !handlers.reloading &&
          'mutate' in target.resource
            ? 'loading'
            : view.kind;
        if (!handlers[kind]) continue;
        const priority = kind === 'loading' ? 3 : kind === 'reloading' ? 2 : 1;
        if (!activity || priority > activity.priority)
          activity = { handlers, view: { kind }, priority };
      }
    }
    if (activity && (activity.priority > 1 || !shown.length)) {
      const children = childrenFor(activity.handlers, activity.view);
      if (children !== undefined) {
        shown.push(children);
        if (activity.view.kind === 'loading' || activity.view.kind === 'reloading')
          this.reportShown(node, activity.view.kind);
      }
    }
    this.view.patchChildren(shown);
  }

  /** Tells an e2e probe, when one listens, that this feedback is on screen. */
  private reportShown(
    node: MountedAsyncStateNode,
    phase: 'loading' | 'reloading',
  ): void {
    const context =
      (node.declarationContext as RenderContext | undefined) ?? this.context;
    const sources = node.targets.flatMap((target) =>
      noticesOfResource(target.resource, this.context).map(
        (notice) => notice.source,
      ),
    );
    reportShownAsyncFeedback(context.componentName, sources, phase);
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
