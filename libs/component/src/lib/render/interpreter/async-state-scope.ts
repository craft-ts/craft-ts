import type { CraftSettledReadNotice } from '@craft-ts/core';
import type { AsyncStateHandlerSet } from '../vnode';

/** What a suspended read is waiting for, as an `asyncStateNode` names it. */
export type AsyncStateAnswer = 'loading' | 'idle' | 'reloading';

/** One `asyncStateNode` target that answers states for a component. */
export interface AsyncStateAnswering {
  /**
   * The sources it answers, once known (a resource target learns it on mount).
   * A derived computed answers each resource it read.
   */
  readonly notices: () => readonly CraftSettledReadNotice[];
  readonly handlers: AsyncStateHandlerSet;
}

/**
 * The component-level register of an `asyncStateNode`'s answers.
 *
 * A boundary answers for what is rendered below it; an `asyncStateNode` answers
 * for a source wherever the template reads it. The two need a meeting point:
 * this scope, owned by one `craftComponent` and shared by all its nodes. A read
 * that suspends — or fails — with nothing above it to show the state asks the
 * scope whether the component answers it, and stays quiet if so.
 */
export class AsyncStateScope {
  private readonly answering = new Set<AsyncStateAnswering>();
  // A business exception can replace the resource value even though the last
  // successful DOM is still on screen. Remember it until idle or a fresh load.
  private readonly retained = new WeakSet<CraftSettledReadNotice>();

  recordValue(notice: CraftSettledReadNotice, available: boolean): void {
    if (available) this.retained.add(notice);
    else this.retained.delete(notice);
  }

  hasValue(notice: CraftSettledReadNotice): boolean {
    return this.retained.has(notice) || notice.value() !== undefined;
  }

  /**
   * Answers registered when a node is *created* — before it is mounted, so
   * that a read mounted earlier than the node still finds its answer — and not
   * yet adopted by a mounted node.
   */
  private readonly unclaimed = new Set<AsyncStateAnswering>();
  /** Registers what a node answers. Returns the release. */
  register(entry: AsyncStateAnswering): () => void {
    this.answering.add(entry);
    this.unclaimed.add(entry);
    return () => {
      this.answering.delete(entry);
      this.unclaimed.delete(entry);
    };
  }

  /** A mounted node adopts an entry its vnode registered at creation. */
  claim(entry: AsyncStateAnswering): void {
    this.unclaimed.delete(entry);
  }

  /**
   * Drops entries whose nodes were created and never mounted — the leftovers of
   * a template pass. Called as a component evaluates its template again.
   */
  sweep(): void {
    for (const entry of this.unclaimed) this.answering.delete(entry);
    this.unclaimed.clear();
  }

  answers(
    notice: CraftSettledReadNotice | undefined,
    state: AsyncStateAnswer,
  ): boolean {
    if (!notice) return false;
    for (const entry of this.answering) {
      if (entry.handlers[state] && entry.notices().includes(notice))
        return true;
    }
    return false;
  }

  answersException(
    notice: CraftSettledReadNotice | undefined,
    code: string,
  ): boolean {
    if (!notice) return false;
    for (const entry of this.answering) {
      if (!entry.notices().includes(notice)) continue;
      if (
        entry.handlers.exception?.[code] ||
        (this.hasValue(notice) && entry.handlers.reloadException?.[code])
      )
        return true;
    }
    return false;
  }
}
