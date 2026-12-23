import type { Node, SyntaxKind } from './graph-ast.js';

type DescendantsByKind = Map<SyntaxKind, readonly Node[]>;

/** A project is read-only: the descendants of a node never change. */
const descendants = new WeakMap<Node, DescendantsByKind>();

/**
 * `node.getDescendantsOfKind(kind)`, walked once per node and kind. The graph
 * asks the same question of the same nodes many times over; the result is
 * shared between callers, hence read-only.
 */
export function descendantsOfKind<TKind extends SyntaxKind>(
  node: Node,
  kind: TKind,
) {
  type Result = readonly ReturnType<
    typeof node.getDescendantsOfKind<TKind>
  >[number][];
  let byKind = descendants.get(node);
  if (!byKind) {
    byKind = new Map();
    descendants.set(node, byKind);
  }
  let found = byKind.get(kind);
  if (!found) {
    found = node.getDescendantsOfKind(kind);
    byKind.set(kind, found);
  }
  return found as Result;
}
