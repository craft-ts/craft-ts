/**
 * The `MountNode` of the second engine. It takes no node kind over yet: every
 * node is handed to the current engine's dispatcher.
 */

import type { CraftNode } from '../vnode';
import { mountNode } from '../interpreter/mount-node';
import type { MountNode } from '../interpreter/rendered-children';

/** Which engine mounted a node. */
export type DirectMountEngine = 'direct' | 'delegated';

export type DirectMountObserver = (
  kind: CraftNode['kind'],
  engine: DirectMountEngine,
) => void;

export type DirectMountCounts = Readonly<
  Record<DirectMountEngine, Partial<Record<CraftNode['kind'], number>>>
>;

let observer: DirectMountObserver | undefined;

/** Replaces the observer; `undefined` removes it. */
export function observeDirectMounts(
  next: DirectMountObserver | undefined,
): void {
  observer = next;
}

/** Starts a fresh count and returns the live record. */
export function countDirectMounts(): DirectMountCounts {
  const counts: DirectMountCounts = { direct: {}, delegated: {} };
  observeDirectMounts((kind, engine) => {
    counts[engine][kind] = (counts[engine][kind] ?? 0) + 1;
  });
  return counts;
}

export const directMountNode: MountNode = (node, parent, before, context) => {
  // Told before mounting, so that an observer that throws leaves the DOM as is.
  if (observer !== undefined) observer(node.kind, 'delegated');
  return mountNode(node, parent, before, context);
};
