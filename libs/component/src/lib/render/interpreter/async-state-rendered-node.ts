import { viewOf, type StateView } from './async-state-view';
import {
  AsyncPresence,
  bypassesTiming,
  type AsyncActivity,
} from '../../async-presence';
import { ɵholdSettledRead } from '@craft-ts/core/internal';
import type { CraftSettledReadNotice } from '@craft-ts/core';
import { type EffectRef } from '../../host-runtime';
import { ɵdestroyCraftOwner, ɵrunCraftCleanups } from '@craft-ts/core/internal';
import type {
  AsyncStateHandlerSet,
  CraftNode,
  CraftNodeChildren,
} from '../vnode';
import { signal } from '../../host-runtime';
import type { NativeNode, NativeParent } from './host-nodes';
import type { RenderContext } from './render-context';
import { abandonMount, type RenderedNode } from './rendered-children';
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
import {
  announceStatus,
  alertStatus,
  busyStatus,
} from './boundary-rendered-nodes';
import { reportShownAsyncFeedback } from './async-feedback-probe';

/** Whatever `asyncStateNode` produced: the member of `CraftNode`. */
type MountedAsyncStateNode = Extract<
  CraftNode,
  { readonly kind: 'async-state' }
>;

/** `noFeedback(reason)` renders nothing and says so: it owes no live region. */
function isNoFeedback(handler: unknown): boolean {
  return typeof (handler as { readonly reason?: unknown }).reason === 'string';
}

/** A mutation or an asyncProcess: the answer to something the user did. */
function isUserAction(notice: CraftSettledReadNotice): boolean {
  return notice.kind === 'mutation' || notice.kind === 'asyncProcess';
}

function sourceNotices(
  node: MountedAsyncStateNode,
  context: RenderContext,
): readonly CraftSettledReadNotice[] {
  return node.targets.flatMap((target) =>
    noticesOfResource(target.resource, context),
  );
}

/**
 * `timing` of the site, else `immediate` when every source it reports on is a
 * user action (mutation, asyncProcess): a click is acknowledged at once, where
 * a query follows params and may take its time.
 */
function timingOf(node: MountedAsyncStateNode): 'smart' | 'immediate' {
  const declared = node.targets.find((target) => target.handlers.timing)
    ?.handlers.timing;
  if (declared) return declared;
  const context = node.declarationContext as RenderContext | undefined;
  if (!context) return 'smart';
  const notices = sourceNotices(node, context);
  return notices.length > 0 && notices.every(isUserAction)
    ? 'immediate'
    : 'smart';
}

/**
 * Does the loading indicator of this site stand in for its content? The
 * container's `asyncSlot` says so — `overlay` leaves the data where it is, any
 * other strategy puts the indicator in its place — so the site declares
 * nothing and cannot contradict its container. Without a slot to read (a class
 * built elsewhere) a query replaces and a user action does not. Either way
 * there must be something to withhold: a user action's own result never is.
 */
function replacesContent(
  node: MountedAsyncStateNode,
  slot: 'over' | 'replace' | undefined,
): boolean {
  const context = node.declarationContext as RenderContext | undefined;
  if (!context) return slot !== 'over';
  return (
    slot !== 'over' &&
    sourceNotices(node, context).some((notice) => !isUserAction(notice))
  );
}

/** The sources whose settled read an indicator that replaces content withholds. */
function heldNotices(
  node: MountedAsyncStateNode,
  context: RenderContext,
): readonly CraftSettledReadNotice[] {
  return sourceNotices(node, context).filter((notice) => !isUserAction(notice));
}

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
  /**
   * Compared by {@link patch}, which runs inside the render of the component:
   * reading `descriptor` there would subscribe that render to a signal it is
   * about to write.
   */
  private readonly mode: MountedAsyncStateNode['mode'];
  private readonly descriptor;
  private registration: AsyncStateRegistration | undefined;
  private readonly effect: EffectRef;
  private readonly presence: AsyncPresence;
  /** What the indicator last announced: it lingers on this for its minimum. */
  private lastActivity:
    | { handlers: AsyncStateHandlerSet; kind: AsyncActivity }
    | undefined;
  private releaseHold: (() => void)[] = [];

  constructor(
    node: MountedAsyncStateNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.context = context;
    const declaration = node.declarationContext as RenderContext | undefined;
    this.scope = declaration?.asyncStates ?? context.asyncStates;
    this.mode = node.mode;
    this.descriptor = signal(node);
    this.presence = new AsyncPresence({
      injector: context.injector,
      immediate: timingOf(node) === 'immediate',
      replacesContent: replacesContent(node, context.asyncSlotPlacement),
      bypass: () => bypassesTiming(context),
      onHold: (holding) => this.hold(holding),
    });
    this.registration = this.adopt(node);
    try {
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
    } catch (error) {
      abandonMount(error, context, (detached) =>
        ɵrunCraftCleanups([
          () => this.registration?.release(),
          () => this.presence.destroy(),
          () => this.view?.destroy(detached),
        ]),
      );
    }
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
    // Idle is a state, not a wait: it shows at once. Only activity — loading
    // and reloading — goes through the tiers of smart loading.
    const idle =
      activity?.view.kind === 'idle' && !shown.length
        ? childrenFor(activity.handlers, activity.view)
        : undefined;
    if (idle !== undefined) shown.push(idle);
    const raw =
      activity &&
      activity.priority > 1 &&
      (activity.view.kind === 'loading' || activity.view.kind === 'reloading')
        ? activity.view.kind
        : undefined;
    if (raw && activity)
      this.lastActivity = { handlers: activity.handlers, kind: raw };
    // What is on screen is the real phase, delayed: nothing for a fast answer,
    // the indicator after `after`, and — once it appeared — at least `minimum`.
    const seen = this.presence.read(raw);
    if (seen.kind && this.lastActivity) {
      const { handlers } = this.lastActivity;
      const handler =
        (seen.slow ? handlers.slow : undefined) ?? handlers[seen.kind];
      const children = handler ? announceStatus(handler(), true) : undefined;
      if (children !== undefined) {
        shown.push(children);
        this.reportShown(node, seen.kind);
      }
    } else if (raw && activity) {
      // The wait before the indicator: the live region is already there and
      // already busy — `aria-busy` is the truth at once, the indicator is not.
      const handler = activity.handlers[raw];
      if (handler && !isNoFeedback(handler)) shown.push(busyStatus());
    }
    this.view.patchChildren(shown);
  }

  /**
   * Keeps what the replaced content would show suspended while the indicator
   * that replaces it owes its minimum time. Only the settled read is withheld;
   * the source's own status and value are untouched.
   */
  private hold(holding: boolean): void {
    for (const release of this.releaseHold.splice(0)) release();
    if (!holding) return;
    const node = this.descriptor();
    for (const notice of heldNotices(node, this.context)) {
      this.releaseHold.push(ɵholdSettledRead(notice));
    }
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
    if (next.mode !== this.mode) return false;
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
      () => this.presence.destroy(),
      () => this.view.destroy(detached),
    ]);
  }
}
