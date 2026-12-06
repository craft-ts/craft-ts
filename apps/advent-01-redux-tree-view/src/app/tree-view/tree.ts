export const ROOT_ID = 0;

interface TreeNode {
  readonly counter: number;
  readonly childIds: readonly number[];
}

export interface Tree {
  readonly nodes: ReadonlyMap<number, TreeNode>;
  readonly nextId: number;
}

const newNode = (): TreeNode => ({ counter: 0, childIds: [] });

export function sampleTree(): Tree {
  const childIds = [[1, 4, 6], [2], [3], [], [5], [], []];
  return {
    nodes: new Map(
      childIds.map((ids, id) => [id, { counter: 0, childIds: ids }]),
    ),
    nextId: childIds.length,
  };
}

// Upstream's parent distribution, with a fixed seed so the example is replayable.
export function largeTree(): Tree {
  let seed = 20261206;
  const nodes = new Map<number, { counter: number; childIds: number[] }>([
    [ROOT_ID, { counter: 0, childIds: [] }],
  ]);
  for (let id = 1; id < 1_000; id++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const parentId = Math.floor((seed / 2 ** 32) ** 2 * id);
    nodes.set(id, { counter: 0, childIds: [] });
    nodes.get(parentId)?.childIds.push(id);
  }
  return { nodes, nextId: 1_000 };
}

export function increment(tree: Tree, id: number): Tree {
  const node = tree.nodes.get(id);
  if (!node) return tree;
  const nodes = new Map(tree.nodes);
  nodes.set(id, { ...node, counter: node.counter + 1 });
  return { ...tree, nodes };
}

export function addChild(tree: Tree, parentId: number): Tree {
  const parent = tree.nodes.get(parentId);
  if (!parent) return tree;
  const id = tree.nextId;
  const nodes = new Map(tree.nodes);
  nodes.set(id, newNode());
  nodes.set(parentId, { ...parent, childIds: [...parent.childIds, id] });
  return { nodes, nextId: id + 1 };
}

export interface TreeRow {
  readonly id: number;
  readonly parentId: number | null;
  readonly depth: number;
  readonly node: TreeNode;
}

function* walkBranch(nodes: Tree['nodes'], id: number): Generator<TreeRow> {
  const stack: { id: number; parentId: number | null; depth: number }[] = [
    { id, parentId: null, depth: 0 },
  ];
  while (stack.length) {
    const entry = stack.pop();
    if (!entry) break;
    const node = nodes.get(entry.id);
    if (!node) continue;
    yield { ...entry, node };
    for (const childId of [...node.childIds].reverse()) {
      stack.push({ id: childId, parentId: entry.id, depth: entry.depth + 1 });
    }
  }
}

export function treeRows(tree: Tree): readonly TreeRow[] {
  return [...walkBranch(tree.nodes, ROOT_ID)];
}

export function removeBranch(
  tree: Tree,
  id: number,
  parentId: number | null,
): Tree {
  if (id === ROOT_ID || parentId === null) return tree;
  const parent = tree.nodes.get(parentId);
  if (!parent?.childIds.includes(id)) return tree;

  const nodes = new Map(tree.nodes);
  for (const { id: branchId } of walkBranch(tree.nodes, id))
    nodes.delete(branchId);
  nodes.set(parentId, {
    ...parent,
    childIds: parent.childIds.filter((childId) => childId !== id),
  });
  return { ...tree, nodes };
}
