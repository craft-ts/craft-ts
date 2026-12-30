/**
 * The state a view needs to be kept in reserve (`keepAlive` on `ifNode` and
 * `forNode`): the reserve its effects belong to, the context it renders in,
 * and the holder of its nodes while they are out of the document.
 */

import {
  ɵcreateReserve,
  ɵholdReserve,
  ɵisReserveHeld,
  ɵonReserveChange,
  ɵrunInReserve,
  type ɵReserve,
} from '@craft-ts/core/internal';
import type { AnyCraftException } from '@craft-ts/core';
import {
  type NativeNode,
  type NativeParent,
  type NativeHolder,
  detachRange,
  reattachRange,
} from './host-nodes';
import { type RenderContext, childContext } from './render-context';

/** Stands in for the reporters that do not identify themselves. */
const ANONYMOUS_REPORTER: object = {};

export class KeptView {
  readonly reserve: ɵReserve;
  /** What the view renders in: the one of its node, seen through the reserve. */
  readonly context: RenderContext;
  private holder: NativeHolder | undefined;
  private unwatch: (() => void) | undefined;

  /** The new reserve is inside the one current when this is called. */
  constructor(outer: RenderContext) {
    this.reserve = ɵcreateReserve();
    this.context = this.boundedContext(outer);
  }

  /** Whether its nodes are out of the document. */
  get away(): boolean {
    return this.holder !== undefined;
  }

  /** Suspends the effects. An empty view has no range to take out. */
  hold(): void {
    ɵholdReserve(this.reserve);
  }

  /** Suspends the effects, then takes the range out of the document. */
  park(first: NativeNode, last: NativeNode): void {
    this.hold();
    this.holder = detachRange(this.context.renderer, first, last);
  }

  /** Puts the nodes back. The effects are woken apart, once all are in. */
  attach(before: NativeNode, parent: NativeParent): void {
    if (!this.holder) return;
    reattachRange(this.context.renderer, this.holder, before, parent);
    this.holder = undefined;
  }

  /** To call when the view is destroyed: its ancestors retain it otherwise. */
  dispose(): void {
    this.unwatch?.();
    this.unwatch = undefined;
    this.holder = undefined;
  }

  /**
   * A held view must not keep the fallback of a `pendingNode` or a
   * `catchNode` around it on screen. The bindings below report through this
   * context, which remembers what they hold: it is released when the view is
   * held, and reported again when it comes back. The boundary is always called
   * outside the reserve, or what it renders would be suspended with the view.
   */
  private boundedContext(outer: RenderContext): RenderContext {
    const { pendingBoundary, exceptionBoundary, exceptionBoundaryResolved } =
      outer;
    if (!pendingBoundary && !exceptionBoundary) return childContext(outer);

    const reserve = this.reserve;
    const outside = <T>(fn: () => T): T => ɵrunInReserve(reserve.parent, fn);
    const suspended = new Map<object, () => boolean>();
    const failed = new Map<object, AnyCraftException>();
    this.unwatch = ɵonReserveChange(reserve, (held) =>
      outside(() => {
        if (held) {
          for (const token of [...suspended.keys()]) {
            pendingBoundary?.resume(token);
          }
          for (const token of [...failed.keys()]) {
            exceptionBoundaryResolved?.(token);
          }
          return;
        }
        for (const [token, suspend] of [...suspended]) {
          if (!suspend()) suspended.delete(token);
        }
        for (const [token, exception] of [...failed]) {
          exceptionBoundary?.(exception, token);
        }
      }),
    );

    return childContext(outer, {
      ...(pendingBoundary && {
        pendingBoundary: {
          suspend: (
            token: object,
            source: string,
            cause: 'loading' | 'idle',
          ) => {
            const suspend = () => pendingBoundary.suspend(token, source, cause);
            const taken = outside(suspend);
            if (taken) suspended.set(token, suspend);
            else suspended.delete(token);
            return taken;
          },
          resume: (token: object) => {
            suspended.delete(token);
            // Already released while the view is held.
            if (ɵisReserveHeld(reserve)) return;
            outside(() => pendingBoundary.resume(token));
          },
        },
      }),
      ...(exceptionBoundary && {
        exceptionBoundary: (
          exception: AnyCraftException,
          token: object = ANONYMOUS_REPORTER,
        ) => {
          const handled = outside(() => exceptionBoundary(exception, token));
          if (handled) failed.set(token, exception);
          return handled;
        },
        exceptionBoundaryResolved: (token: object = ANONYMOUS_REPORTER) => {
          failed.delete(token);
          if (ɵisReserveHeld(reserve)) return;
          outside(() => exceptionBoundaryResolved?.(token));
        },
      }),
    });
  }
}
