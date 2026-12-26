/**
 * Boundary rendered nodes: `catch`, which swaps its content for a fallback
 * when it throws, and `pending`, which shows a fallback while it settles.
 */

import { CRAFT_NODE } from '../vnode';
import {
  ɵdestroyCraftOwner,
  ɵinjectDebugSessionRecorder,
  ɵinjectCorrelationIdService,
  ɵinjectCraftSsrPolicy,
  ɵcurrentCorrelationId,
  ɵcraftAppSequence,
  ɵinjectCraftAppState,
} from '@craft-ts/core/internal';
import {
  isCraftGenShortCircuit,
  type AnyCraftException,
  isCraftReplaying,
  runInCraftContext,
} from '@craft-ts/core';
import type {
  CraftNode,
  CraftNodeChildren,
  ElementNodeBase,
  CatchNode,
  PendingNode,
} from '../vnode';
import {
  CraftUnhandledExceptionError,
  resolveCatchHandler,
  type CatchPosition,
} from '../../catch-node';
import {
  type NativeNode,
  type NativeParent,
  type NativeElement,
  type NativeAnchor,
  type NativeHolder,
  removeNode,
  containsNode,
  detachRange,
  reattachRange,
} from './host-nodes';
import {
  type RenderContext,
  childContext,
  activeSsrRoute,
  isHydrating,
} from './render-context';
import {
  type RenderedNode,
  mountComment,
  abandonMount,
} from './rendered-children';
import {
  type FragmentRenderedNode,
  createFragment,
} from './fragment-rendered-nodes';

/** Stands in for reporters that do not identify themselves (component renders). */
const ANONYMOUS_EXCEPTION_REPORTER: object = {};

export class CatchRenderedNode implements RenderedNode {
  readonly kind = 'catch';
  private readonly start: NativeAnchor;
  private readonly end: NativeAnchor;
  private readonly sourceView: FragmentRenderedNode;
  private readonly fallbackView: FragmentRenderedNode;
  private handling = false;
  private fallbackVisible = false;
  private fallbackPosition: CatchPosition;
  private detached: NativeHolder | undefined;
  /** Reporters still failing. The fallback stays up until this empties. */
  private readonly failing = new Set<object>();

  private node: CatchNode<any, any, any, any, any>;
  private readonly parent: NativeParent;
  private readonly context: RenderContext;

  constructor(
    node: CatchNode<any, any, any, any, any>,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.node = node;
    this.parent = parent;
    this.context = context;
    this.fallbackPosition = node.position;
    this.start = mountComment(
      parent,
      'craft-catch-node:start',
      before,
      context,
    );
    this.end = mountComment(parent, 'craft-catch-node:end', before, context);

    try {
      // The fallback renders in the OUTER context: an exception thrown by a
      // fallback belongs to the next boundary up, never to this one.
      const createFallback = () =>
        createFragment(
          parent,
          this.end,
          this.context,
          [],
          'craft-catch-fallback',
        );
      const createSource = () =>
        createFragment(
          parent,
          this.end,
          this.boundaryContext(),
          [],
          'craft-catch-source',
        );

      if (this.fallbackPosition === 'before') {
        this.fallbackView = createFallback();
        this.sourceView = createSource();
      } else {
        this.sourceView = createSource();
        this.fallbackView = createFallback();
      }

      try {
        this.sourceView.patchChildren([this.node.source]);
      } catch (error) {
        if (!isCraftGenShortCircuit(error)) throw error;
        this.handle(error.exception);
      }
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
    if (node.kind !== 'catch' || node.position !== this.node.position) {
      return false;
    }
    this.node = node;
    try {
      this.sourceView.patchChildren([node.source]);
      if (this.detached) {
        // A re-render re-materialises the source range: hide it again.
        this.detached = undefined;
        this.hideSource();
      }
    } catch (error) {
      if (!isCraftGenShortCircuit(error)) throw error;
      this.handle(error.exception);
    }
    return true;
  }

  private boundaryContext(): RenderContext {
    return childContext(this.context, {
      exceptionBoundary: (exception, token) => this.handle(exception, token),
      exceptionBoundaryResolved: (token) => this.resolved(token),
    });
  }

  private handle(exception: AnyCraftException, token?: object): boolean {
    if (this.handling) {
      return (
        this.context.exceptionBoundary?.(exception, token) ??
        this.unhandled(exception)
      );
    }

    const handler = this.node.handlers[exception._tag];
    if (!handler) {
      return (
        this.context.exceptionBoundary?.(exception, token) ??
        this.unhandled(exception)
      );
    }

    this.failing.add(token ?? ANONYMOUS_EXCEPTION_REPORTER);
    this.handling = true;
    this.fallbackVisible = true;
    try {
      const resolved = resolveCatchHandler(
        handler,
        exception,
        true,
        this.node.position,
      );
      this.applyPosition(resolved.position);
      this.fallbackView.patchChildren(
        hasLiveRegion(resolved.children)
          ? resolved.children
          : a11yElement('div', { role: 'alert' }, resolved.children),
      );
      if (resolved.showSource) {
        this.restoreSource();
      } else {
        this.hideSource();
      }
    } finally {
      this.handling = false;
    }
    return true;
  }

  private resolved(token?: object): void {
    this.failing.delete(token ?? ANONYMOUS_EXCEPTION_REPORTER);
    if (this.handling || !this.fallbackVisible || this.failing.size > 0) return;
    this.fallbackVisible = false;
    this.applyPosition(this.node.position);
    this.fallbackView.patchChildren([]);
    this.restoreSource();
  }

  private applyPosition(position: CatchPosition): void {
    if (position === this.fallbackPosition) return;
    this.fallbackPosition = position;
    this.fallbackView.moveBefore(
      position === 'before' ? this.sourceFirstNode() : this.end,
    );
  }

  private sourceFirstNode(): NativeNode {
    return this.detached ? this.end : this.sourceView.firstNode();
  }

  /**
   * A hidden source is detached from the DOM but stays mounted. Destroying it
   * would take its bindings with it — and those bindings are the only channel
   * that reports the exception is gone, so the fallback could never be removed.
   */
  private hideSource(): void {
    if (this.detached) return;
    this.detached = detachRange(
      this.context.renderer,
      this.sourceView.firstNode(),
      this.sourceView.lastNode(),
    );
  }

  private restoreSource(): void {
    if (!this.detached) return;

    const anchor =
      this.fallbackPosition === 'before'
        ? this.end
        : this.fallbackView.firstNode();
    reattachRange(this.context.renderer, this.detached, anchor, this.parent);
    this.detached = undefined;
  }

  private unhandled(exception: AnyCraftException): never {
    throw new CraftUnhandledExceptionError(exception);
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        // A hidden source leaving with an ancestor stays where it is.
        if (!detached) this.restoreSource();
      },
      () => {
        this.fallbackView?.destroy(detached);
      },
      () => {
        this.sourceView?.destroy(detached);
      },
      () => {
        if (!detached) removeNode(this.context.renderer, this.start);
      },
      () => {
        if (!detached) removeNode(this.context.renderer, this.end);
      },
    ]);
  }
}
const PENDING_BOUNDARY_IDS = ɵcraftAppSequence('CraftPendingBoundaryIds');

function a11yElement(
  tag: string,
  props: Readonly<Record<string, unknown>>,
  children: CraftNodeChildren = [],
): ElementNodeBase {
  return { kind: 'element', [CRAFT_NODE]: true, tag, props, children };
}

/** A status indicator announced politely, `busy` while something is in flight. */
export function announceStatus(
  children: CraftNodeChildren,
  busy: boolean,
): CraftNodeChildren {
  if (!children || (Array.isArray(children) && children.length === 0)) {
    return [];
  }
  return a11yElement(
    'span',
    {
      'aria-live': 'polite',
      'aria-atomic': 'true',
      'aria-busy': busy ? 'true' : 'false',
      // The container's slot strategy (overlay / reserved / …) styles this box.
      ...(busy ? { 'data-craft-async-slot': '' } : {}),
    },
    children,
  );
}

/**
 * The live region of an indicator that is not on screen yet: empty, and busy.
 * It carries no slot mark — an empty box must not take the slot's place, nor
 * intercept anything — and the indicator, when it comes, fills this very box.
 */
export function busyStatus(): CraftNodeChildren {
  return a11yElement(
    'span',
    { 'aria-live': 'polite', 'aria-atomic': 'true', 'aria-busy': 'true' },
    [],
  );
}

/** An exception shown where it is reported: a live region, like a `catchNode`. */
export function alertStatus(children: CraftNodeChildren): CraftNodeChildren {
  return hasLiveRegion(children)
    ? children
    : a11yElement('div', { role: 'alert' }, children);
}

function firstElementChild(
  value: CraftNodeChildren,
): ElementNodeBase | undefined {
  const list = Array.isArray(value) ? value : [value];
  for (const child of list) {
    if (
      child &&
      typeof child === 'object' &&
      'kind' in child &&
      child.kind === 'element'
    ) {
      return child as ElementNodeBase;
    }
  }
  return undefined;
}

function hasLiveRegion(children: CraftNodeChildren): boolean {
  const element = firstElementChild(children);
  if (!element) return false;
  const role = element.props['role'];
  const live = element.props['aria-live'];
  return (
    role === 'alert' ||
    role === 'status' ||
    live === 'polite' ||
    live === 'assertive'
  );
}

/**
 * The `pendingNode` boundary.
 *
 * It renders nothing of its own: only a source range, between two comment
 * markers. While at least one descendant binding is suspended on a source that
 * is loading, that range is detached from the document (its nodes are kept, not
 * destroyed). Keeping the subtree alive is what makes resumption work at all:
 * the suspended bindings stay subscribed to their source's `status`, so they
 * re-run — and release their token — the moment the data arrives. Every
 * indicator belongs to an `asyncStateNode`, which lives outside the range.
 */
export class PendingRenderedNode implements RenderedNode {
  readonly kind = 'pending';
  private readonly boundaryId: number;
  private readonly start: NativeAnchor;
  private readonly end: NativeAnchor;
  private readonly sourceView: FragmentRenderedNode;
  /** Held tokens, by the binding that suspended, in suspension order. */
  private readonly held = new Map<object, string>();
  private pendingOperation:
    | Readonly<{
        id: string;
        source: string;
        correlationId?: string;
      }>
    | undefined;
  private pendingOperationSequence = 0;
  private detached: NativeHolder | undefined;
  /** Depth of an in-flight render into the source range. */
  private rendering = 0;
  /** A detach asked for while the source range was mid-render. */
  private syncDeferred = false;

  private node: PendingNode<any, any, any, any>;
  private readonly parent: NativeParent;
  private readonly context: RenderContext;

  constructor(
    node: PendingNode<any, any, any, any>,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.boundaryId = ɵinjectCraftAppState(
      PENDING_BOUNDARY_IDS,
      context.injector,
    ).next();
    this.node = node;
    this.parent = parent;
    this.context = context;
    this.start = mountComment(parent, 'craft-pending:start', before, context);
    const afterStart = context.renderer.nextOf(this.start);
    this.end = mountComment(parent, 'craft-pending:end', before, context);
    // The server detaches a source it does not wait for, so its two markers
    // come out side by side: there is nothing to claim, and creating the
    // source is not a mismatch.
    const leftOut = isHydrating(context) && afterStart === this.end;

    // The range is staked out EMPTY first. A binding below this boundary
    // suspends on its very first run, synchronously, from inside the range's
    // own construction — so the range has to exist (and be complete) before
    // that first run happens.
    try {
      this.sourceView = createFragment(
        parent,
        this.end,
        this.boundaryContext(leftOut),
        [],
        'craft-pending-source',
      );

      this.renderSource([node.source]);
    } catch (error) {
      abandonMount(error, context, (detached) => this.destroy(detached));
    }
  }

  /**
   * Fills the source range, deferring any detach that a synchronous suspension
   * asks for until the range is whole again. Detaching mid-pass would pull the
   * range out from under the insertion that is still walking it.
   */
  private renderSource(children: CraftNodeChildren): void {
    this.rendering += 1;
    try {
      this.sourceView.patchChildren(children);
    } finally {
      this.rendering -= 1;
    }
    if (this.rendering === 0 && this.syncDeferred) {
      this.syncDeferred = false;
      this.syncSource();
    }
  }

  firstNode(): NativeNode {
    return this.start;
  }

  lastNode(): NativeNode {
    return this.end;
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'pending') {
      return false;
    }
    const next = node as PendingNode<any, any, any, any>;
    this.node = next;
    // A re-render re-materialises the source range: hide it again.
    if (this.held.size > 0) this.detached = undefined;
    this.renderSource([next.source]);
    if (this.held.size > 0) this.requestSync();
    return true;
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.closePendingOperationOnDestroy();
      },
      () => {
        // A hidden source leaving with an ancestor stays where it is, and
        // nothing is left to give the focus back to.
        if (!detached) this.restoreSource();
      },
      () => {
        this.sourceView?.destroy(detached);
      },
      () => {
        if (!detached) removeNode(this.context.renderer, this.start);
      },
      () => {
        if (!detached) removeNode(this.context.renderer, this.end);
      },
    ]);
  }

  private boundaryContext(leftOut: boolean): RenderContext {
    return childContext(this.context, {
      pendingBoundary: {
        suspend: (token, source, cause) => this.suspend(token, source, cause),
        resume: (token) => this.resume(token),
      },
      ...(leftOut ? { mode: 'create', hydration: undefined } : {}),
    });
  }

  /**
   * A source that is loading holds the boundary. A source that has not started
   * has no value to wait for, so it never does: its state is `idle`, and an
   * `asyncStateNode` answers it.
   */
  private suspend(
    token: object,
    source: string,
    cause: 'loading' | 'idle',
  ): boolean {
    if (cause === 'idle') {
      this.resume(token);
      return false;
    }
    if (this.context.ssr) {
      const routePolicy = ɵinjectCraftSsrPolicy();
      this.context.ssr.suspend(
        token,
        source,
        this.node.ssr ?? routePolicy?.mode,
        {
          route: activeSsrRoute(this.context),
          timeoutMs: routePolicy?.timeoutMs,
        },
      );
    }
    const wasHeld = this.held.size > 0;
    const previous = this.held.get(token);
    this.held.set(token, source);
    if (!wasHeld || previous !== source) this.requestSync();
    return true;
  }

  private resume(token: object): void {
    if (!this.held.delete(token)) return;
    this.context.ssr?.resume(token);
    this.requestSync();
  }

  private requestSync(): void {
    if (this.rendering > 0) {
      this.syncDeferred = true;
      return;
    }
    this.syncSource();
  }

  /** Detaches the source range while something below loads, else restores it. */
  private syncSource(): void {
    if (this.held.size > 0) this.detachSource();
    else this.restoreSource();
    this.recordPendingTransition();
  }

  /** Record only semantic transitions, after the corresponding DOM change. */
  private recordPendingTransition(): void {
    const first = this.held.values().next().value;
    const next = first === undefined ? undefined : { source: first };
    const previous = this.pendingOperation;
    if (previous && next?.source === previous.source) return;

    const session = runInCraftContext(this.context.injector, () =>
      ɵinjectDebugSessionRecorder(),
    );
    if (!session?.activeClip) return;
    const correlationId = runInCraftContext(
      this.context.injector,
      () => ɵcurrentCorrelationId(ɵinjectCorrelationIdService()) ?? undefined,
    );

    if (previous) {
      session.capture('pending', 'succeeded', {
        name: `pending:suspended:${previous.source}`,
        operationId: previous.id,
        ...(previous.correlationId
          ? { correlationId: previous.correlationId }
          : {}),
        payload: {
          boundaryId: this.boundaryId,
          source: previous.source,
          mode: 'suspended',
          transition: 'settled',
          ...(isCraftReplaying() ? { replay: true } : {}),
        },
      });
    }

    this.pendingOperation = next
      ? {
          id: `pending:${this.boundaryId}:${++this.pendingOperationSequence}`,
          source: next.source,
          ...(correlationId ? { correlationId } : {}),
        }
      : undefined;
    if (next && this.pendingOperation) {
      session.capture('pending', 'started', {
        name: `pending:suspended:${next.source}`,
        operationId: this.pendingOperation.id,
        ...(correlationId ? { correlationId } : {}),
        payload: {
          boundaryId: this.boundaryId,
          source: next.source,
          mode: 'suspended',
          transition: 'visible',
          // The boundary renders no fallback: an `asyncStateNode` does.
          fallbackRendered: false,
          ...(isCraftReplaying() ? { replay: true } : {}),
        },
      });
    }
  }

  private closePendingOperationOnDestroy(): void {
    const pending = this.pendingOperation;
    if (!pending) return;
    const session = runInCraftContext(this.context.injector, () =>
      ɵinjectDebugSessionRecorder(),
    );
    if (session?.activeClip)
      session.capture('pending', 'failed', {
        name: `pending:suspended:${pending.source}`,
        operationId: pending.id,
        ...(pending.correlationId
          ? { correlationId: pending.correlationId }
          : {}),
        payload: {
          boundaryId: this.boundaryId,
          source: pending.source,
          mode: 'suspended',
          transition: 'destroyed',
          ...(isCraftReplaying() ? { replay: true } : {}),
        },
      });
    this.pendingOperation = undefined;
  }

  private focused: NativeElement | undefined;

  private detachSource(): void {
    if (this.detached) return;
    const active = this.context.renderer.activeElementOf?.(this.parent) ?? null;
    if (active && this.sourceContains(active)) {
      this.focused = active;
    }
    this.detached = detachRange(
      this.context.renderer,
      this.sourceView.firstNode(),
      this.sourceView.lastNode(),
    );
  }

  private sourceContains(node: NativeNode): boolean {
    let current: NativeNode | null = this.sourceView.firstNode();
    const end = this.sourceView.lastNode();
    while (current) {
      if (current === node) return true;
      if (containsNode(this.context.renderer, current, node)) return true;
      if (current === end) break;
      current = this.context.renderer.nextOf(current);
    }
    return false;
  }

  private restoreSource(): void {
    if (!this.detached) return;

    // Back before the marker that follows the source range, so the original
    // order is preserved.
    reattachRange(this.context.renderer, this.detached, this.end, this.parent);
    this.detached = undefined;
    if (this.focused) this.context.renderer.focus?.(this.focused);
    this.focused = undefined;
  }
}
