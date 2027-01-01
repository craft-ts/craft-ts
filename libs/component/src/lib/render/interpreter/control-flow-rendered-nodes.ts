/**
 * Control-flow rendered nodes: keyed `for` lists, `if` and `match`.
 */

import {
  ɵrunCraftCleanups,
  ɵdestroyCraftOwner,
  ɵsettledReader,
  ɵsettledValueReader,
  ɵinjectCraftTemporalRuntime,
  ɵchildCraftRenderIdentity,
  ɵcraftBatch,
  ɵcraftRunWasReached,
  ɵcraftPrivateCell,
  ɵcurrentReserve,
  ɵisReserveHeld,
  ɵrunAsReserveHost,
  ɵrunInReserve,
  ɵwakeReserves,
  ɵwhenAwake,
  type ɵCraftPrivateCell,
} from '@craft-ts/core/internal';
import {
  isCraftDevMode,
  isDeepYieldable,
  SHORTCUT_MEMBER,
  deepYieldable,
  markYieldableValue,
  type AnyCraftException,
  runInCraftContext,
} from '@craft-ts/core';
import { signal, type EffectRef } from '../../host-runtime';
import type { InputValue } from '../../types';
import type {
  CraftNode,
  CraftNodeChildren,
  ForNode,
  IfNode,
  MatchNode,
} from '../vnode';
import { CraftUnhandledExceptionError } from '../../catch-node';
import {
  ɵinjectForSchedulerIn,
  createForScheduler,
  SyncForScheduler,
  type CancelHandle,
  type ForSchedulePolicy,
  type ForScheduler,
} from '../../for-scheduling';
import {
  type NativeNode,
  type NativeParent,
  type NativeAnchor,
  removeNode,
} from './host-nodes';
import {
  type RenderContext,
  type TemplateTraceState,
  ambientOf,
  childContext,
  isHydrating,
} from './render-context';
import {
  renderBlockChildren,
  createRenderEffect,
  executeTemplateCallback,
  resolveTemplateValue,
} from './template-bindings';
import {
  type RenderedNode,
  keepCleanupError,
  throwCleanupErrors,
  reportCleanupError,
  abandonMount,
} from './rendered-children';
import {
  type FragmentRenderedNode,
  createFragment,
} from './fragment-rendered-nodes';
import { KeptView } from './kept-view';

// Keep the reader's closure outside reconciliation: a surviving sibling must
// not retain the previous/next entry maps and the removed rows they contained.
function createForIndexReader(read: () => number): InputValue<number> {
  return ɵsettledReader(read) as InputValue<number>;
}

const MAX_FOR_SOURCE_PASSES = 8;

// Development only: the blocks already reported, by their place in the source.
const reportedReached = new Set<string>();

/**
 * What a block was mounting wrote a state the block had read. The kernel does
 * not run an effect again for a write made while it runs: the block keeps the
 * branch it chose before the write.
 *
 * Only the kernel's mark is read. Reading the condition again to be sure would
 * settle the pending write and change what the page does next.
 */
export function reportReachedBlock(
  context: RenderContext,
  block: string,
): void {
  // Without the instance numbers: the rows of a list say it once.
  const owner = ambientOf(context).ownerTags.join(' > ').replace(/#\d+/g, '');
  const place = owner ? `${owner} > ${block}` : block;
  if (reportedReached.has(place)) return;
  reportedReached.add(place);
  console.warn(
    `[craft render] ${place} had read a state that was written while it rendered, most often by a component it was mounting. A block does not render again for that write: if the write changed what it chose, the branch it shows is out of date. Write from an event handler, a method or a mutation, or derive the value with craftComputed.`,
  );
}

/** Same rows in the same order: a derived source may rebuild its array. */
function sameForItems(
  next: readonly unknown[] | null | undefined,
  previous: readonly unknown[] | null | undefined,
): boolean {
  if (Object.is(next, previous)) return true;
  const nextItems = next ?? [];
  const previousItems = previous ?? [];
  return (
    nextItems.length === previousItems.length &&
    nextItems.every((item, index) => Object.is(item, previousItems[index]))
  );
}

interface ForRenderedEntry {
  readonly key: unknown;
  item: unknown;
  index: number;
  // Read only through `indexReader`: a renderer-private cell.
  readonly indexSignal: ɵCraftPrivateCell<number>;
  readonly indexReader: InputValue<number>;
  view: FragmentRenderedNode;
  /** Context of a view the ordering pass has yet to create. */
  pendingContext: RenderContext | undefined;
  readonly traceState: TemplateTraceState;
  /**
   * The context the item template runs in. One for the life of the row: the
   * content it declares captures it, and a projection keeps what it mounted only
   * while that context is the same.
   */
  itemContext: RenderContext | undefined;
  renderEffect?: EffectRef;
  rendered: boolean;
  /** Only for a row of a list with `keepAlive`: what holds it in reserve. */
  kept?: KeptView;
}

const NO_FOR_SOURCE = Symbol('no-for-source');

function isCallable(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === 'function';
}

/**
 * The member a service shortcut (`Rows.deep`) designates: the shortcut itself
 * does not carry the marks of what it reads.
 */
function shortcutMemberOf(source: unknown, context: RenderContext): unknown {
  if (typeof source !== 'function') return undefined;
  // A shortcut is a Proxy answering `get`, not `has`.
  const member: unknown = Reflect.get(source, SHORTCUT_MEMBER);
  // Driven, not read: the member carries the marks, its value does not.
  return isCallable(member)
    ? executeTemplateCallback(member, [], context)
    : undefined;
}

export class ForRenderedNode implements RenderedNode {
  readonly kind = 'for';
  private entries = new Map<unknown, ForRenderedEntry>();
  private emptyView: FragmentRenderedNode | undefined;
  /** Rows held in reserve, the one held for the longest first. */
  private reserved: Map<unknown, ForRenderedEntry> | undefined;
  /**
   * The template the rows are rendered from. Kept apart from `node`, which
   * takes a new descriptor even on a pass whose source is not settled.
   */
  private itemTemplate: ForNode<unknown, unknown>['itemTemplate'];
  /** The reserve the list itself is in, when a kept view contains it. */
  private readonly reserve = ɵcurrentReserve();
  private readonly descriptor;
  private readonly effectRef: EffectRef;

  private node: ForNode<unknown, unknown>;
  private readonly parent: NativeParent;
  private readonly start: NativeAnchor;
  private readonly end: NativeAnchor;
  private readonly context: RenderContext;
  private scheduler: ForScheduler & { destroy?(): void };
  private ownsScheduler = false;
  private schedulePolicy: ForSchedulePolicy | undefined;
  private schedulerConfigured = false;
  private readonly pendingTasks = new Set<CancelHandle>();
  private reconcileVersion = 0;
  private deepSourceOf: unknown = NO_FOR_SOURCE;
  private deepSource = false;

  constructor(
    node: ForNode<unknown, unknown>,
    parent: NativeParent,
    start: NativeAnchor,
    end: NativeAnchor,
    context: RenderContext,
  ) {
    this.node = node;
    this.itemTemplate = node.itemTemplate;
    this.parent = parent;
    this.start = start;
    this.end = end;
    this.context = context;
    this.scheduler = createForScheduler({
      enabled: false,
      strategy: 'sync',
      frameBudgetMs: 4,
    });
    this.configureScheduler(node.schedule);
    this.descriptor = signal(node);
    try {
      this.effectRef = createRenderEffect(
        context,
        'for-node',
        () => {
          this.node = this.descriptor();
          this.configureScheduler(this.node.schedule);
          let items = this.readSource();
          // Only once the source is read: the rows held by a list that is not
          // settled must still learn that their template changed.
          let itemTemplateChanged =
            this.node.itemTemplate !== this.itemTemplate;
          this.itemTemplate = this.node.itemTemplate;
          // Publish positions and commit DOM order before dependent effects flush.
          // The batch closes inside this effect, so it flushes the effects already
          // queued; one of them may publish a new source (a service shortcut's
          // reader) while this effect still runs, and that change does not run it
          // again. Read the source once more and reconcile until it holds still.
          for (let pass = 0; pass < MAX_FOR_SOURCE_PASSES; pass++) {
            const current = items;
            const templateChanged = itemTemplateChanged;
            ɵcraftBatch(() => this.reconcile(current, templateChanged));
            const next = this.readSource();
            if (sameForItems(next, current)) break;
            items = next;
            itemTemplateChanged = false;
          }
        },
        // A suspended collection is not a successful empty result.
        () => this.reconcile([], false, true),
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
    if (node.kind !== 'for') {
      return false;
    }
    this.descriptor.set(node);
    return true;
  }

  private readSource(): readonly unknown[] | null | undefined {
    return resolveTemplateValue(this.node.source, this.context) as
      | readonly unknown[]
      | null
      | undefined;
  }

  private reconcile(
    items: readonly unknown[] | null | undefined,
    itemTemplateChanged = false,
    suspended = false,
  ): void {
    const collection = items ?? [];

    const keys = collection.map((item, index) => this.node.track(item, index));
    const seenKeys = new Set<unknown>();
    keys.forEach((key) => {
      if (seenKeys.has(key)) {
        throw new Error(
          `forNode() received the duplicate key "${String(key)}".`,
        );
      }
      seenKeys.add(key);
    });

    this.reconcileVersion += 1;
    this.cancelPendingTasks();
    if (itemTemplateChanged) {
      this.reserved?.forEach((entry) => (entry.rendered = false));
    }

    if (collection.length === 0) {
      const leaving: ForRenderedEntry[] = [];
      this.entries.forEach((entry) => this.leave(entry, leaving));
      this.entries.clear();
      this.holdLeaving(leaving);

      if (!suspended && this.node.empty) {
        const emptyContext = childContext(this.context, {
          identity: ɵchildCraftRenderIdentity(this.context.identity, 'empty'),
        });
        if (this.emptyView) {
          this.emptyView.patchChildren(
            renderBlockChildren(emptyContext, 'empty', this.node.empty),
          );
        } else {
          this.emptyView = createFragment(
            this.parent,
            this.end,
            emptyContext,
            renderBlockChildren(emptyContext, 'empty', this.node.empty),
            'craft-empty',
          );
        }
      } else {
        this.dropEmptyView();
      }
      return;
    }

    this.dropEmptyView();

    const previous = this.entries;
    const next = new Map<unknown, ForRenderedEntry>();
    const nextOrdered: ForRenderedEntry[] = [];
    // A new entry is created where it belongs, by the ordering pass below: a
    // row inserted between two rows is one insertion, not a move of every row
    // around it. While server HTML is being claimed, boundaries are claimed
    // in document order, so entries are created here, in that order.
    const createInPlace = !isHydrating(this.context);

    const entriesToRender: ForRenderedEntry[] = [];
    const returning: KeptView[] = [];
    collection.forEach((item, index) => {
      const key = keys[index];
      let entry = previous.get(key);
      const back = entry ? undefined : this.reserved?.get(key);
      if (back?.kept) {
        // Out of the reserve before any eviction: it is coming back.
        this.reserved?.delete(key);
        returning.push(back.kept);
        entry = back;
      }
      if (entry) {
        if (
          itemTemplateChanged ||
          !Object.is(entry.item, item) ||
          !entry.rendered
        ) {
          entry.item = item;
          entriesToRender.push(entry);
        }
        if (entry.index !== index) {
          entry.index = index;
          entry.indexSignal.set(index);
        }
      } else {
        const traceState = { renderCount: 0 };
        const indexSignal = ɵcraftPrivateCell(index);
        const indexReader = createForIndexReader(indexSignal);
        const created: ForRenderedEntry = {
          key,
          item,
          index,
          indexSignal,
          indexReader,
          traceState,
          itemContext: undefined,
          rendered: false,
          pendingContext: undefined,
          view: undefined as unknown as FragmentRenderedNode,
        };
        if (this.keptLimit() > 0) created.kept = new KeptView(this.context);
        const entryContext = childContext(
          created.kept?.context ?? this.context,
          {
            identity: ɵchildCraftRenderIdentity(
              this.context.identity,
              `item:${String(key)}`,
            ),
            replayTargetStable:
              this.context.replayTargetStable !== false &&
              String(key) !== String(index),
            // The entry itself: an event reads its position when it fires.
            repeatedItem: created,
          },
        );
        if (createInPlace) {
          created.pendingContext = entryContext;
        } else {
          created.view = createFragment(
            this.parent,
            this.end,
            entryContext,
            [],
            `craft-for:${String(key)}`,
          );
        }
        entry = created;
        entriesToRender.push(entry);
      }

      next.set(key, entry);
      nextOrdered.push(entry);
    });

    const leaving: ForRenderedEntry[] = [];
    previous.forEach((entry, key) => {
      if (!next.has(key)) this.leave(entry, leaving);
    });
    this.holdLeaving(leaving);

    let before: NativeNode = this.end;
    for (let index = nextOrdered.length - 1; index >= 0; index -= 1) {
      const entry = nextOrdered[index];
      const entryContext = entry.pendingContext;
      if (entryContext !== undefined) {
        entry.pendingContext = undefined;
        entry.view = createFragment(
          this.parent,
          before,
          entryContext,
          [],
          `craft-for:${String(entry.key)}`,
        );
      } else if (entry.kept?.away) {
        entry.kept.attach(before, this.parent);
      } else if (
        this.context.renderer.nextOf(entry.view.lastNode()) !== before
      ) {
        entry.view.moveBefore(before);
      }
      before = entry.view.firstNode();
    }

    this.entries = next;
    // All in place: what changed while they were away runs, in one pass.
    if (returning.length > 0) {
      ɵwakeReserves(returning.map((kept) => kept.reserve));
    }

    entriesToRender.forEach((entry) => this.scheduleEntryRender(entry));
  }

  /** The rows this list may hold. A server renders once: none. */
  private keptLimit(): number {
    return this.context.ssr ? 0 : (this.node.keepAlive ?? 0);
  }

  /** Destroys a row that left, or sets it aside for `holdLeaving`. */
  private leave(entry: ForRenderedEntry, leaving: ForRenderedEntry[]): void {
    // A row whose first render never ran has nothing worth holding.
    if (entry.kept && entry.view.hasChildren()) {
      leaving.push(entry);
      return;
    }
    this.dropEntry(entry, false);
  }

  /** Holds the rows that left, within the cap: the oldest are evicted. */
  private holdLeaving(leaving: readonly ForRenderedEntry[]): void {
    if (!this.reserved && leaving.length === 0) return;
    const reserved = (this.reserved ??= new Map());
    let excess = reserved.size + leaving.length - this.keptLimit();
    for (const [key, entry] of reserved) {
      if (excess <= 0) break;
      excess -= 1;
      reserved.delete(key);
      // Already out of the document: only what it owns is released.
      this.dropEntry(entry, true);
    }
    for (const entry of leaving) {
      if (excess > 0 || !entry.kept) {
        excess -= 1;
        this.dropEntry(entry, false);
        continue;
      }
      entry.kept.park(entry.view.firstNode(), entry.view.lastNode());
      reserved.set(entry.key, entry);
    }
  }

  /**
   * Releases a row that a re-render takes away. What fails to end is reported:
   * the list finishes its update, and whoever wrote the signal goes on.
   */
  private dropEntry(entry: ForRenderedEntry, detached: boolean): void {
    // Written out: a long list drops its rows without a closure for each.
    try {
      entry.renderEffect?.destroy();
    } catch (error) {
      reportCleanupError(this.context, error);
    }
    try {
      entry.view.destroy(detached);
    } catch (error) {
      reportCleanupError(this.context, error);
    }
    entry.kept?.dispose();
  }

  private dropEmptyView(): void {
    const view = this.emptyView;
    this.emptyView = undefined;
    try {
      view?.destroy();
    } catch (error) {
      reportCleanupError(this.context, error);
    }
  }

  /** As `dropEntry`, for the teardown of the list: what fails is thrown. */
  private destroyEntry(entry: ForRenderedEntry, detached: boolean): void {
    ɵrunCraftCleanups([
      () => entry.renderEffect?.destroy(),
      () => entry.view.destroy(detached),
      () => entry.kept?.dispose(),
    ]);
  }

  private configureScheduler(policy: ForSchedulePolicy | undefined): void {
    if (this.schedulerConfigured && this.schedulePolicy === policy) return;

    if (this.ownsScheduler) this.scheduler.destroy?.();
    this.schedulePolicy = policy;
    this.schedulerConfigured = true;
    this.cancelPendingTasks();

    const injected = ɵinjectForSchedulerIn(this.context.injector);
    if (injected) {
      this.scheduler = injected;
      this.ownsScheduler = false;
      return;
    }

    this.scheduler = createForScheduler(
      policy ?? { enabled: false, strategy: 'sync', frameBudgetMs: 4 },
      () =>
        runInCraftContext(this.context.injector, () =>
          ɵinjectCraftTemporalRuntime(),
        ),
    );
    this.ownsScheduler = true;
  }

  private scheduleEntryRender(entry: ForRenderedEntry): void {
    // Cancelled pending updates must be scheduled again on the next reconcile.
    entry.rendered = false;
    // Retire its template subscription before publishing a moved index can
    // flush it, otherwise a deferred item update could render once now and
    // once again when its scheduled task runs. Descendant bindings stay live.
    entry.renderEffect?.destroy();
    entry.renderEffect = undefined;
    // The synchronous scheduler runs its task at once and has nothing to
    // cancel: the entry is rendered here, without a task to hand over.
    if (this.scheduler.constructor === SyncForScheduler) {
      this.renderEntry(entry);
      return;
    }
    const version = this.reconcileVersion;
    const scheduled = {
      completed: false,
      handle: undefined as CancelHandle | undefined,
    };
    const handle = this.scheduler.schedule(() => {
      scheduled.completed = true;
      if (scheduled.handle) this.pendingTasks.delete(scheduled.handle);
      if (version !== this.reconcileVersion || !this.entries.has(entry.key)) {
        return;
      }
      const reserve = entry.kept?.reserve ?? this.reserve;
      if (!reserve || !ɵisReserveHeld(reserve)) {
        this.renderEntry(entry);
        return;
      }
      // Held before its task ran: it renders when the view is back, unless
      // a new pass of the list cancels that first.
      const wake = {
        cancel: ɵwhenAwake(reserve, () => {
          this.pendingTasks.delete(wake);
          this.renderEntry(entry);
        }),
      };
      this.pendingTasks.add(wake);
    });
    scheduled.handle = handle;
    if (!scheduled.completed) this.pendingTasks.add(handle);
  }

  private renderEntry(entry: ForRenderedEntry): void {
    const context = entry.kept?.context ?? this.context;
    const render = () =>
      createRenderEffect(context, 'for-item', () =>
        entry.view.patchChildren(this.renderItem(entry, context)),
      );
    // A scheduled task runs outside every reserve: enter the row's own. The
    // row's effect guards its content, and keeps that place when created again.
    entry.renderEffect = entry.kept
      ? ɵrunAsReserveHost(entry.kept.reserve, render)
      : this.reserve
        ? ɵrunInReserve(this.reserve, render)
        : render();
    entry.rendered = true;
  }

  private cancelPendingTasks(): void {
    const pending = [...this.pendingTasks];
    this.pendingTasks.clear();
    ɵrunCraftCleanups(
      pending.map((handle) => () => {
        handle.cancel();
      }),
    );
  }

  private renderItem(
    entry: ForRenderedEntry,
    context: RenderContext,
  ): CraftNodeChildren {
    const { item, indexReader: index, traceState, key } = entry;
    traceState.renderCount += 1;
    // The item is known: reading it hands the value back, without a
    // generator object at each read.
    const itemReader = ɵsettledValueReader(item);
    const source = this.node.source;
    if (source !== this.deepSourceOf) {
      // Asked once for a source: it does not change with the row.
      this.deepSourceOf = source;
      this.deepSource = isDeepYieldable(
        shortcutMemberOf(source, this.context) ?? source,
      );
    }
    const itemInput = this.deepSource
      ? deepYieldable(
          markYieldableValue(
            itemReader,
            `${this.node.sourceName ?? 'forNode'}.item`,
          ),
        )
      : itemReader;

    return renderBlockChildren(
      (entry.itemContext ??= childContext(context, {
        traceState,
        identity: ɵchildCraftRenderIdentity(
          this.context.identity,
          `item:${String(key)}`,
        ),
      })),
      'for',
      this.node.itemTemplate,
      [itemInput, index],
    );
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.effectRef?.destroy();
      },
      () => {
        this.reconcileVersion += 1;
      },
      () => {
        this.cancelPendingTasks();
      },
      () => {
        if (this.ownsScheduler) this.scheduler.destroy?.();
      },
      () => {
        let errors: unknown[] | undefined;
        for (const entry of this.entries.values()) {
          try {
            entry.renderEffect?.destroy();
          } catch (error) {
            errors = keepCleanupError(errors, error);
          }
          try {
            entry.view.destroy(detached);
          } catch (error) {
            errors = keepCleanupError(errors, error);
          }
          entry.kept?.dispose();
        }
        throwCleanupErrors(errors);
      },
      () => {
        const reserved = [...(this.reserved?.values() ?? [])];
        this.reserved = undefined;
        ɵrunCraftCleanups(
          reserved.map((entry) => () => this.destroyEntry(entry, true)),
        );
      },
      () => {
        this.emptyView?.destroy(detached);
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

export class IfRenderedNode implements RenderedNode {
  readonly kind = 'if';
  private readonly view: FragmentRenderedNode;
  private active: boolean | undefined;
  private readonly descriptor;
  private readonly effectRef: EffectRef;

  private node: IfNode;
  private readonly context: RenderContext;

  constructor(
    node: IfNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.node = node;
    this.context = context;
    this.descriptor = signal(node);
    this.view = createFragment(
      parent,
      before,
      context,
      [],
      `craft-if:${node.conditionName}`,
    );
    try {
      this.effectRef = createRenderEffect(
        context,
        'if-node',
        () => {
          this.node = this.descriptor();
          this.active = this.isTrue();
          this.view.patchChildren(this.children());
          if (ɵcraftRunWasReached() && isCraftDevMode()) {
            reportReachedBlock(
              this.context,
              `ifNode "${this.node.conditionName}"`,
            );
          }
        },
        () => this.view.patchChildren([]),
      );
    } catch (error) {
      abandonMount(error, context, (detached) => this.view.destroy(detached));
    }
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (
      node.kind !== 'if' ||
      node.conditionName !== this.node.conditionName ||
      // Holding branches takes another rendered node, except on a server.
      (node.keepAlive && !this.context.ssr)
    ) {
      return false;
    }
    this.descriptor.set(node);
    return true;
  }

  private isTrue(): boolean {
    return Boolean(resolveTemplateValue(this.node.condition, this.context));
  }

  private children(): CraftNodeChildren {
    return this.active
      ? renderBlockChildren(
          this.context,
          this.node.conditionName,
          this.node.whenTrue,
        )
      : this.node.whenFalse
        ? renderBlockChildren(
            this.context,
            this.node.conditionName,
            this.node.whenFalse,
          )
        : [];
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.effectRef.destroy();
      },
      () => {
        this.view.destroy(detached);
      },
    ]);
  }
}

export class MatchRenderedNode implements RenderedNode {
  readonly kind = 'match';
  private readonly view: FragmentRenderedNode;
  private handledExceptionCode: string | undefined;
  private readonly descriptor;
  private readonly effectRef: EffectRef;

  private node: MatchNode;
  private readonly context: RenderContext;

  constructor(
    node: MatchNode,
    parent: NativeParent,
    before: NativeNode | null,
    context: RenderContext,
  ) {
    this.node = node;
    this.context = context;
    this.descriptor = signal(node);
    this.view = createFragment(parent, before, context, [], 'craft-match-node');
    try {
      this.effectRef = createRenderEffect(
        context,
        'match-node',
        () => {
          this.node = this.descriptor();
          this.view.patchChildren(this.children());
          if (ɵcraftRunWasReached() && isCraftDevMode()) {
            reportReachedBlock(
              this.context,
              `matchNode(${Object.keys(this.node.handlers).join(', ')})`,
            );
          }
        },
        () => this.view.patchChildren([]),
      );
    } catch (error) {
      abandonMount(error, context, (detached) => this.view.destroy(detached));
    }
  }

  firstNode(): NativeNode {
    return this.view.firstNode();
  }

  lastNode(): NativeNode {
    return this.view.lastNode();
  }

  patch(node: CraftNode): boolean {
    if (node.kind !== 'match' || node.key !== this.node.key) {
      return false;
    }
    this.descriptor.set(node);
    return true;
  }

  private children(): CraftNodeChildren {
    if (this.handledExceptionCode) {
      this.context.handledResourceExceptionCodes?.delete(
        this.handledExceptionCode,
      );
      this.handledExceptionCode = undefined;
    }
    const exception = resolveTemplateValue(this.node.source, this.context) as
      | AnyCraftException
      | undefined;
    if (!exception) return [];
    const code = (exception as Record<PropertyKey, unknown>)[this.node.key];
    // Resource exception buckets use an empty object when no exception is
    // present. Do not turn that implementation detail into an exception with
    // an `undefined` discriminator during a later component rerender.
    if (code === undefined || code === null) return [];
    const handler = this.node.handlers[String(code)];
    if (!handler) {
      throw new CraftUnhandledExceptionError(exception as AnyCraftException);
    }
    this.handledExceptionCode = String(code);
    this.context.handledResourceExceptionCodes?.add(this.handledExceptionCode);
    // In the context of this node: what the handler declares (`content()`) is
    // resolved from here, and stays the same from one run to the next.
    return renderBlockChildren(this.context, String(this.node.key), handler, [
      exception,
    ]);
  }

  destroy(detached?: boolean): void {
    ɵdestroyCraftOwner(this, [
      () => {
        this.effectRef.destroy();
      },
      () => {
        if (this.handledExceptionCode) {
          this.context.handledResourceExceptionCodes?.delete(
            this.handledExceptionCode,
          );
        }
      },
      () => {
        this.view.destroy(detached);
      },
    ]);
  }
}
