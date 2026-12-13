/**
 * Boundary rendered nodes: `catch`, which swaps its content for a fallback
 * when it throws, and `pending`, which shows a fallback while it settles.
 */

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
  type CraftSettledReadNotice,
  type AnyCraftException,
  isCraftReplaying,
  runInCraftContext,
} from '@craft-ts/core';
import type { EffectRef } from '../../host-runtime';
import type {
  CraftNode,
  CraftNodeChildren,
  ElementNodeBase,
  CatchNode,
  PendingNode,
} from '../vnode';
import {
  CraftUnhandledPendingError,
  resolvePendingHandler,
  type PendingHandler,
  type PendingPosition,
} from '../../pending-node';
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
} from './render-context';
import { createEffectInInjector } from './template-bindings';
import { type RenderedNode, mountComment } from './rendered-children';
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
        this.fallbackView.destroy(detached);
      },
      () => {
        this.sourceView.destroy(detached);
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

/** What a suspended binding is waiting for, and why it has no value. */
interface HeldSuspension {
  readonly source: string;
  readonly cause: 'loading' | 'idle';
}

function a11yElement(
  tag: string,
  props: Readonly<Record<string, unknown>>,
  children: CraftNodeChildren = [],
): ElementNodeBase {
  return { kind: 'element', tag, props, children };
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
    },
    children,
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
 * Layout is fixed at construction — a fallback fragment and a source fragment,
 * ordered by `position` — so showing or hiding the fallback never reconciles
 * the source subtree.
 *
 * While at least one descendant binding holds a pending token, the fallback is
 * rendered and the source's DOM range is detached (its nodes are kept, not
 * destroyed). Keeping the subtree alive is what makes resumption work at all:
 * the suspended bindings stay subscribed to their source's `status`, so they
 * re-run — and release their token — the moment the data arrives.
 */
export class PendingRenderedNode implements RenderedNode {
  readonly kind = 'pending';
  private readonly boundaryId: number;
  private readonly start: NativeAnchor;
  private readonly end: NativeAnchor;
  private readonly sourceView: FragmentRenderedNode;
  private readonly fallbackView: FragmentRenderedNode;
  private readonly position: PendingPosition;
  /** Held tokens, by the binding that suspended, in suspension order. */
  private readonly held = new Map<object, HeldSuspension>();
  /** Each settled reader has a stable notice. Names only select the UI. */
  private readonly watched = new Map<CraftSettledReadNotice, number>();
  private reloadWatch: EffectRef | undefined;
  private reloadingSource: string | undefined;
  private pendingOperation:
    | Readonly<{
        id: string;
        source: string;
        mode: 'suspended' | 'reloading';
        correlationId?: string;
      }>
    | undefined;
  private pendingOperationSequence = 0;
  private detached: NativeHolder | undefined;
  /** Depth of an in-flight render into the source range. */
  private rendering = 0;
  /** A fallback render asked for while the source range was mid-render. */
  private renderDeferred = false;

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
    this.position = node.position;
    if (
      context.ssr &&
      node.ssr === 'client' &&
      !node.handlers &&
      !node.fallback
    ) {
      throw new Error(
        'pendingNode({ ssr: "client" }) requires an explicit fallback or shell.',
      );
    }
    this.start = mountComment(parent, 'craft-pending:start', before, context);
    this.end = mountComment(parent, 'craft-pending:end', before, context);

    // The fallback renders in the OUTER context: a fallback that suspends in
    // turn belongs to the next boundary up, never to this one.
    const createFallback = () =>
      createFragment(
        parent,
        this.end,
        this.context,
        [],
        'craft-pending-fallback',
      );
    const createSource = () =>
      createFragment(
        parent,
        this.end,
        this.boundaryContext(),
        [],
        'craft-pending-source',
      );

    // Both ranges are staked out EMPTY first. A binding below this boundary
    // suspends on its very first run, synchronously, from inside the source
    // range's own construction — so both views have to exist (and the range has
    // to be complete) before that first run happens.
    if (this.position === 'before') {
      this.fallbackView = createFallback();
      this.sourceView = createSource();
    } else {
      this.sourceView = createSource();
      this.fallbackView = createFallback();
    }

    this.renderSource([node.source]);
  }

  /**
   * Fills the source range, deferring any fallback render that a synchronous
   * suspension asks for until the range is whole again. Rendering the fallback
   * mid-pass would detach the range out from under the insertion that is still
   * walking it.
   */
  private renderSource(children: CraftNodeChildren): void {
    this.rendering += 1;
    try {
      this.sourceView.patchChildren(children);
    } finally {
      this.rendering -= 1;
    }
    if (this.rendering === 0 && this.renderDeferred) {
      this.renderDeferred = false;
      this.renderFallback();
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
    if (next.position !== this.position) {
      return false;
    }
    this.node = next;
    // A re-render re-materialises the source range: hide it again.
    if (this.held.size > 0) this.detached = undefined;
    this.renderSource([next.source]);
    if (this.held.size > 0) this.showFallback();
    return true;
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.watched.clear();
        this.reloadWatch?.destroy();
      },
      () => {
        this.closePendingOperationOnDestroy();
      },
      () => {
        // A hidden source leaving with an ancestor stays where it is, and
        // nothing is left to give the focus back to.
        if (!detached) this.restoreSource();
      },
      () => {
        this.fallbackView.destroy(detached);
      },
      () => {
        this.sourceView.destroy(detached);
      },
      () => {
        if (!detached) removeNode(this.context.renderer, this.start);
      },
      () => {
        if (!detached) removeNode(this.context.renderer, this.end);
      },
    ]);
  }

  private boundaryContext(): RenderContext {
    return childContext(this.context, {
      pendingBoundary: {
        suspend: (token, source, cause) => this.suspend(token, source, cause),
        resume: (token) => this.resume(token),
      },
      settledReadObserver: (notice) => this.watch(notice),
    });
  }

  private handlesReload(source: string): boolean {
    if (!this.node.handlers) return !!this.node.reloading;
    const handler = this.node.handlers[source];
    return typeof handler === 'object' && !!handler.reloading;
  }

  /**
   * Records a source read below this boundary. A refetch throws nothing, so the
   * boundary cannot learn about it from the suspension channel: it watches the
   * source's own status instead, on its own effect, which keeps working even
   * when the binding that first reported it never re-runs.
   */
  private watch(notice: CraftSettledReadNotice): (() => void) | undefined {
    // A boundary can own the initial skeleton without owning refetch UI.
    // Only the nearest explicit reload slot should render an indicator.
    if (
      !this.handles(notice.source) ||
      (!this.handlesReload(notice.source) && this.context.settledReadObserver)
    ) {
      return this.context.settledReadObserver?.(notice);
    }
    const count = this.watched.get(notice) ?? 0;
    this.watched.set(notice, count + 1);
    if (!count) this.refreshWatch();
    return () => {
      const remaining = this.watched.get(notice);
      if (!remaining) return; // The boundary was destroyed before its children.
      if (remaining > 1) {
        this.watched.set(notice, remaining - 1);
        return;
      }
      this.watched.delete(notice);
      this.refreshWatch();
    };
  }

  private refreshWatch(): void {
    this.reloadWatch?.destroy();
    if (!this.watched.size) {
      this.reloadWatch = undefined;
      this.onReloadStateChange();
      return;
    }
    this.reloadWatch = createEffectInInjector(
      this.context.injector,
      'pending-reload-watch',
      () => this.onReloadStateChange(),
    );
  }

  private onReloadStateChange(): void {
    let reloading: string | undefined;
    for (const notice of this.watched.keys()) {
      const { source } = notice;
      const status = notice.status();
      // Refetching with something already on screen — the settled read returns
      // the stale value, so the subtree stays visible.
      if (
        notice.value() !== undefined &&
        (status === 'loading' || status === 'reloading')
      ) {
        // Keep reporting slotless reloads to the recorder, but never let
        // one hide a concurrent reload with visible UI.
        if (this.handlesReload(source)) {
          reloading = source;
          break;
        }
        reloading ??= source;
      }
    }

    if (reloading === this.reloadingSource) return;
    this.reloadingSource = reloading;
    // A suspension outranks a reload: it already owns the fallback slot.
    if (this.held.size === 0) this.requestFallbackRender();
  }

  /** Does this boundary have a slot for a source that has not started? */
  private answersIdle(source: string): boolean {
    if (!this.node.handlers) return !!this.node.idle;
    const handler = this.node.handlers[source];
    return typeof handler === 'object' && !!handler.idle;
  }

  private suspend(
    token: object,
    source: string,
    requested: 'loading' | 'idle' = 'loading',
  ): void {
    const answersIdle = requested === 'idle' && this.answersIdle(source);
    // A source that has not started is the loading case for a boundary with no
    // idle slot — unless the component answers idle itself, in which case this
    // boundary leaves it alone.
    const cause =
      requested === 'idle' &&
      (answersIdle || !this.context.asyncStates?.answers(source, 'idle'))
        ? answersIdle
          ? 'idle'
          : 'loading'
        : requested;
    const answers =
      cause === 'idle'
        ? answersIdle
        : this.node.handlers
          ? this.handles(source)
          : this.node.fallback;
    if (answers) {
      const routePolicy = ɵinjectCraftSsrPolicy();
      this.context.ssr?.suspend(
        token,
        source,
        this.node.ssr ?? routePolicy?.mode,
        {
          route: activeSsrRoute(this.context),
          timeoutMs: routePolicy?.timeoutMs,
        },
      );
      const wasIdle = this.held.size === 0;
      const previous = this.held.get(token);
      this.held.set(token, { source, cause });
      if (wasIdle) this.showFallback();
      else if (previous && previous.cause !== cause)
        this.requestFallbackRender();
      return;
    }

    // Not ours to handle (an `.exhaustive` boundary that does not list this
    // source): delegate outwards.
    if (!this.context.pendingBoundary) {
      // The component answers it with an `asyncStateNode`: nothing to show here.
      if (this.context.asyncStates?.answers(source, requested)) return;
      if (this.context.ssr) {
        this.context.ssr.unhandled(source, activeSsrRoute(this.context));
      }
      throw new CraftUnhandledPendingError(source);
    }
    this.context.pendingBoundary.suspend(token, source, requested);
  }

  private resume(token: object): void {
    const [shown] = this.held.values();
    if (!this.held.delete(token)) {
      this.context.pendingBoundary?.resume(token);
      return;
    }
    this.context.ssr?.resume(token);
    if (this.held.size === 0) this.hideFallback();
    // The shown source settled while another is still pending: switch to the
    // handler of the next one instead of keeping a stale skeleton.
    else if (this.node.handlers) {
      const next = this.held.values().next().value;
      if (next?.source !== shown?.source || next?.cause !== shown?.cause)
        this.requestFallbackRender();
    }
  }

  /** The catch-all form handles every source; `.exhaustive` only what it lists. */
  private handles(source: string): boolean {
    return !this.node.handlers || source in this.node.handlers;
  }

  private fallbackChildren(): CraftNodeChildren {
    const handlers = this.node.handlers;
    const suspended = this.held.size > 0;
    // Several listed sources may be pending at once — the first to suspend wins.
    const [firstSuspended] = this.held.values();
    const source = suspended ? firstSuspended?.source : this.reloadingSource;
    const idle = suspended && firstSuspended?.cause === 'idle';

    if (!source) return [];

    if (!handlers) {
      return this.announceFallback(
        idle
          ? (this.node.idle?.() ?? [])
          : suspended
            ? (this.node.fallback?.() ?? [])
            : (this.node.reloading?.() ?? []),
        !idle,
      );
    }

    const handler: PendingHandler | undefined = handlers[source];
    const inner = handler
      ? resolvePendingHandler(
          handler,
          idle ? 'idle' : suspended ? 'pending' : 'reloading',
        )
      : [];
    return this.announceFallback(inner, !idle);
  }

  private announceFallback(
    children: CraftNodeChildren,
    busy: boolean,
  ): CraftNodeChildren {
    return announceStatus(children, busy);
  }

  /** Renders whatever the current state calls for: a suspension, a reload, or nothing. */
  private renderFallback(): void {
    if (this.held.size > 0) {
      this.detachSource();
    } else {
      // A reload keeps the stale subtree on screen next to the indicator.
      this.restoreSource();
    }
    const fallback = this.fallbackChildren();
    this.fallbackView.patchChildren(fallback);
    this.recordPendingTransition(this.fallbackView.hasChildren());
  }

  /** Record only semantic fallback transitions, after the corresponding DOM patch. */
  private recordPendingTransition(fallbackRendered: boolean): void {
    const next =
      this.held.size > 0
        ? {
            source: this.held.values().next().value!.source,
            mode: 'suspended' as const,
          }
        : this.reloadingSource
          ? { source: this.reloadingSource, mode: 'reloading' as const }
          : undefined;
    const previous = this.pendingOperation;
    if (
      previous &&
      next?.source === previous.source &&
      next?.mode === previous.mode
    )
      return;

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
        name: `pending:${previous.mode}:${previous.source}`,
        operationId: previous.id,
        ...(previous.correlationId
          ? { correlationId: previous.correlationId }
          : {}),
        payload: {
          boundaryId: this.boundaryId,
          source: previous.source,
          mode: previous.mode,
          transition: 'settled',
          ...(isCraftReplaying() ? { replay: true } : {}),
        },
      });
    }

    this.pendingOperation = next
      ? {
          id: `pending:${this.boundaryId}:${++this.pendingOperationSequence}`,
          source: next.source,
          mode: next.mode,
          ...(correlationId ? { correlationId } : {}),
        }
      : undefined;
    if (next && this.pendingOperation) {
      session.capture('pending', 'started', {
        name: `pending:${next.mode}:${next.source}`,
        operationId: this.pendingOperation.id,
        ...(correlationId ? { correlationId } : {}),
        payload: {
          boundaryId: this.boundaryId,
          source: next.source,
          mode: next.mode,
          transition: 'visible',
          fallbackRendered,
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
        name: `pending:${pending.mode}:${pending.source}`,
        operationId: pending.id,
        ...(pending.correlationId
          ? { correlationId: pending.correlationId }
          : {}),
        payload: {
          boundaryId: this.boundaryId,
          source: pending.source,
          mode: pending.mode,
          transition: 'destroyed',
          ...(isCraftReplaying() ? { replay: true } : {}),
        },
      });
    this.pendingOperation = undefined;
  }

  private showFallback(): void {
    this.requestFallbackRender();
  }

  private hideFallback(): void {
    this.requestFallbackRender();
  }

  private requestFallbackRender(): void {
    if (this.rendering > 0) {
      this.renderDeferred = true;
      return;
    }
    this.renderFallback();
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
    // order (fallback / source) is preserved.
    const anchor =
      this.position === 'before' ? this.end : this.fallbackView.firstNode();
    reattachRange(this.context.renderer, this.detached, anchor, this.parent);
    this.detached = undefined;
    if (this.focused) this.context.renderer.focus?.(this.focused);
    this.focused = undefined;
  }
}
