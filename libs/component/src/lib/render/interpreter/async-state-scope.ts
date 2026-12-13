import type { CraftSettledReadNotice } from '@craft-ts/core';
import type { AsyncStateHandlerSet } from '../vnode';
import { signal } from '../../host-runtime';

/** What a suspended read is waiting for, as an `asyncStateNode` names it. */
export type AsyncStateAnswer = 'loading' | 'idle' | 'reloading';

/** One `asyncStateNode` target that answers states for a component. */
export interface AsyncStateAnswering {
  /** The source it answers, once known (a resource target learns it on mount). */
  readonly name: () => string | undefined;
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
 *
 * It also relays the settled reads of the component, so that
 * `asyncStateNode.each` — which names a source rather than holding it — can find
 * the resource behind the name.
 */
export class AsyncStateScope {
  private readonly answering = new Set<AsyncStateAnswering>();
  /**
   * Answers registered when a node is *created* — before it is mounted, so
   * that a read mounted earlier than the node still finds its answer — and not
   * yet adopted by a mounted node.
   */
  private readonly unclaimed = new Set<AsyncStateAnswering>();
  private readonly read = new Map<
    string,
    Map<CraftSettledReadNotice, number>
  >();
  private readonly version = signal(0);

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

  /** Does the component answer this state of this source? */
  answers(source: string, state: AsyncStateAnswer): boolean {
    for (const entry of this.answering) {
      if (entry.name() !== source) continue;
      if (entry.handlers[state]) return true;
    }
    return false;
  }

  /** Does the component answer this exception code of any source? */
  answersException(code: string): boolean {
    for (const entry of this.answering) {
      if (
        entry.handlers.exception?.[code] ||
        entry.handlers.reloadException?.[code]
      )
        return true;
    }
    return false;
  }

  /** A settled read of the component reports its source. Returns the release. */
  observe(notice: CraftSettledReadNotice): () => void {
    let notices = this.read.get(notice.source);
    if (!notices) this.read.set(notice.source, (notices = new Map()));
    const count = notices.get(notice) ?? 0;
    notices.set(notice, count + 1);
    if (!count) this.version.update((value) => value + 1);
    return () => {
      const current = this.read.get(notice.source);
      const remaining = current?.get(notice);
      if (!current || !remaining) return;
      if (remaining > 1) {
        current.set(notice, remaining - 1);
        return;
      }
      current.delete(notice);
      if (current.size === 0) this.read.delete(notice.source);
      this.version.update((value) => value + 1);
    };
  }

  /** The notice of a source read by the component, reactively. */
  noticeOf(source: string): CraftSettledReadNotice | undefined {
    this.version();
    return this.read.get(source)?.keys().next().value;
  }
}
