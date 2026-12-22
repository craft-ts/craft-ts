import type { Node, SyntaxKind, ts } from 'ts-morph';

type DescendantsByKind = Map<SyntaxKind, readonly Node[]>;

/**
 * Keyed by the compiler node, not by its ts-morph wrapper: an edit made through
 * ts-morph re-parses the file and gives the same wrapper a new compiler node,
 * so a migration never reads the descendants from before its own edit.
 */
const descendants = new WeakMap<ts.Node, DescendantsByKind>();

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
  let byKind = descendants.get(node.compilerNode);
  if (!byKind) {
    byKind = new Map();
    descendants.set(node.compilerNode, byKind);
  }
  let found = byKind.get(kind);
  if (!found) {
    found = node.getDescendantsOfKind(kind);
    byKind.set(kind, found);
  }
  return found as Result;
}
