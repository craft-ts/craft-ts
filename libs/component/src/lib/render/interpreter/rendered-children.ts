/**
 * The contract every rendered node implements, the cleanup helpers that
 * destroy a list of them, and the patching of a child list (mount, keep,
 * replace) shared by elements and fragments.
 */

import { ɵCraftErrorHandler } from '@craft-ts/core/internal';
import {
  normalizeChildren,
  type CraftNode,
  type CraftNodeChildren,
} from '../vnode';
import { HydrationMismatchError } from '../hydration';
import {
  type NativeNode,
  type NativeParent,
  type NativeAnchor,
  type Renderer,
  hostNode,
  insertBefore,
} from './host-nodes';
import {
  type RenderContext,
  childNodeContext,
  isHydrating,
} from './render-context';

export interface RenderedNode {
  readonly kind: CraftNode['kind'] | 'fragment';
  firstNode(): NativeNode;
  lastNode(): NativeNode;
  patch(node: CraftNode): boolean;
  /**
   * Releases what the node owns and takes its DOM out of the document.
   * `detached` says an ancestor element is being removed with everything
   * under it: a node that honors it releases what it owns and leaves its
   * own DOM where it is.
   */
  destroy(detached?: boolean): void;
}

/** Keeps the failure of one release so that the following ones still run. */
export function keepCleanupError(
  errors: unknown[] | undefined,
  error: unknown,
): unknown[] {
  if (errors === undefined) return [error];
  errors.push(error);
  return errors;
}

/** Surfaces what {@link keepCleanupError} kept, as `ɵrunCraftCleanups` does. */
export function throwCleanupErrors(errors: unknown[] | undefined): void {
  if (errors === undefined) return;
  if (errors.length === 1) throw errors[0];
  throw new AggregateError(errors, 'Craft cleanup failed.');
}

/**
 * What a re-render removed and could not release: reported, since throwing would
 * leave the replacement half done and stop whoever wrote the signal. So would a
 * handler that throws: what it threw reaches the page like any uncaught error.
 */
export function reportCleanupError(
  context: RenderContext,
  error: unknown,
): void {
  try {
    (
      context.injector.get(ɵCraftErrorHandler, null) ?? new ɵCraftErrorHandler()
    ).handleError(error);
  } catch (thrown) {
    if (typeof globalThis.reportError === 'function') {
      globalThis.reportError(thrown);
      return;
    }
    queueMicrotask(() => {
      throw thrown;
    });
  }
}

/** Mounts one virtual node before `before`, as `mount-node.ts` does. */
export type MountNode = (
  node: CraftNode,
  parent: NativeParent,
  before: NativeNode | null,
  context: RenderContext,
) => RenderedNode;

/**
 * `mountNode` of `mount-node.ts`, which imports every rendered node kind. The
 * child lists and fragments that mount children read it through this binding,
 * installed once by the `interpreter.ts` entry point, so that no module of the
 * interpreter imports back the dispatcher that imports it.
 */
export let mountNode: MountNode = () => {
  throw new Error('The Craft template interpreter is not installed.');
};

/** Installs the dispatcher `mountNode` reads; called by `interpreter.ts`. */
export function installMountNode(mount: MountNode): void {
  mountNode = mount;
}

/** Destroys every child, in order, whatever each of them throws. */
export function destroyRenderedChildren(
  children: readonly RenderedNode[],
  detached: boolean | undefined,
  errors: unknown[] | undefined,
): unknown[] | undefined {
  for (const child of children) {
    try {
      child.destroy(detached);
    } catch (error) {
      errors = keepCleanupError(errors, error);
    }
  }
  return errors;
}

/**
 * A mount that throws leaves nothing behind: nobody else holds what it built,
 * so `release` takes it back before the failure of the mount surfaces. While
 * hydrating, the server DOM stays where it is (`detached`).
 */
export function abandonMount(
  error: unknown,
  context: RenderContext,
  release: (detached: boolean) => void,
): never {
  try {
    release(isHydrating(context));
  } catch (releaseError) {
    // Reported apart: the failure of the mount is the one the caller handles.
    console.error(releaseError);
  }
  throw error;
}

export function mountComment(
  parent: NativeParent,
  value: string,
  before: NativeNode | null,
  context: RenderContext,
): NativeAnchor {
  if (isHydrating(context)) {
    try {
      return hostNode(
        context.hydration.claimBoundary(context.identity.hydrationKey, value),
      );
    } catch (error) {
      if (!(error instanceof HydrationMismatchError)) throw error;
      context.hydration.recordMismatch(error);
    }
  }
  const comment = context.renderer.createComment(
    context.emitHydrationKeys
      ? `${value}|hk:${context.identity.hydrationKey}`
      : value,
  );
  insertBefore(context.renderer, parent, comment, before);
  return comment;
}

export function patchRenderedChildren(
  parent: NativeParent,
  rendered: RenderedNode[],
  children: CraftNodeChildren,
  before: NativeNode | null,
  context: RenderContext,
  // The children of a component's root element are no longer at the root of
  // the component's scope: their contexts are created without it.
  clearRootScope = false,
  // The comment that opens the range, when the children live in one.
  rangeStart?: NativeNode,
): RenderedNode[] {
  const nextNodes = normalizeChildren(children);
  const sharedLength = Math.min(rendered.length, nextNodes.length);

  for (let index = 0; index < sharedLength; index += 1) {
    const current = rendered[index];
    const next = nextNodes[index];

    if (!current.patch(next)) {
      const replacement = mountNode(
        next,
        parent,
        current.firstNode(),
        childNodeContext(context, next, index, clearRootScope),
      );
      rendered[index] = replacement;
      try {
        current.destroy();
      } catch (error) {
        reportCleanupError(context, error);
      }
    }
  }

  if (rendered.length > nextNodes.length) {
    try {
      throwCleanupErrors(
        destroyRenderedChildren(
          rendered.splice(nextNodes.length).reverse(),
          false,
          undefined,
        ),
      );
    } catch (error) {
      reportCleanupError(context, error);
    }
  }

  for (let index = rendered.length; index < nextNodes.length; index += 1) {
    rendered.push(
      mountNode(
        nextNodes[index],
        parent,
        isHydrating(context)
          ? hydrationInsertionPoint(
              parent,
              rendered[index - 1],
              before,
              rangeStart,
              context.renderer,
            )
          : before,
        childNodeContext(context, nextNodes[index], index, clearRootScope),
      ),
    );
  }

  return rendered;
}

/**
 * While hydrating, the server nodes are claimed where they are instead of being
 * inserted at `before`, so a node the server did not render must not be
 * appended at the end of the range either: it goes right after its previous
 * sibling, or first in its range, ahead of the server nodes that follow it.
 */
function hydrationInsertionPoint(
  parent: NativeParent,
  previous: RenderedNode | undefined,
  before: NativeNode | null,
  rangeStart: NativeNode | undefined,
  renderer: Renderer,
): NativeNode | null {
  const next = previous
    ? renderer.nextOf(previous.lastNode())
    : rangeStart
      ? renderer.nextOf(rangeStart)
      : before === null
        ? renderer.firstChildOf(parent)
        : before;
  if (next === null || renderer.parentOf(next) !== parent) return before;
  return next;
}
