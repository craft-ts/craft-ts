import { describe, expect, it } from 'vitest';
import {
  addChild,
  increment,
  largeTree,
  removeBranch,
  sampleTree,
  treeRows,
} from './tree';

describe('normalised tree transitions', () => {
  it('projects nodes in pre-order with their real parent and depth', () => {
    expect(
      treeRows(sampleTree()).map(({ id, parentId, depth }) => [
        id,
        parentId,
        depth,
      ]),
    ).toEqual([
      [0, null, 0],
      [1, 0, 1],
      [2, 1, 2],
      [3, 2, 3],
      [4, 0, 1],
      [5, 4, 2],
      [6, 0, 1],
    ]);
  });

  it('increments only the requested counter and preserves other node entries', () => {
    const before = sampleTree();
    const after = increment(before, 4);
    expect(after.nodes.get(4)).toEqual({ counter: 1, childIds: [5] });
    expect(after.nodes.get(1)).toBe(before.nodes.get(1));
    expect(before.nodes.get(4)?.counter).toBe(0);
  });

  it('publishes the new node and its parent edge in the same snapshot', () => {
    const before = sampleTree();
    const after = addChild(before, 2);
    expect(after.nodes.get(2)?.childIds).toEqual([3, 7]);
    expect(after.nodes.get(7)).toEqual({ counter: 0, childIds: [] });
    expect(after.nextId).toBe(8);
    expect(before.nodes.has(7)).toBe(false);
    expect(before.nodes.get(2)?.childIds).toEqual([3]);
  });

  it('removes descendants and the parent edge without touching siblings', () => {
    const before = addChild(increment(sampleTree(), 4), 2);
    const after = removeBranch(before, 1, 0);
    expect([...after.nodes.keys()]).toEqual([0, 4, 5, 6]);
    expect(after.nodes.get(0)?.childIds).toEqual([4, 6]);
    expect(after.nodes.get(4)).toBe(before.nodes.get(4));
    expect(after.nodes.get(4)?.counter).toBe(1);
    expect(before.nodes.size).toBe(8);
    expect(addChild(after, 4).nodes.has(8)).toBe(true);
  });

  it('does not change the root or act on invalid or stale node references', () => {
    const tree = sampleTree();
    expect(removeBranch(tree, 0, null)).toBe(tree);
    expect(removeBranch(tree, 2, 0)).toBe(tree);
    expect(removeBranch(tree, 7, 0)).toBe(tree);
    expect(addChild(tree, 7)).toBe(tree);
    expect(increment(tree, 7)).toBe(tree);
  });

  it('builds a reproducible 1,000-entry tree without orphaned nodes', () => {
    const tree = largeTree();
    const rows = treeRows(tree);
    expect(tree.nodes.size).toBe(1_000);
    expect(new Set(rows.map(({ id }) => id)).size).toBe(1_000);
    expect(
      rows.every(({ id, parentId }) =>
        parentId === null ? id === 0 : parentId < id,
      ),
    ).toBe(true);
    expect(largeTree()).toEqual(tree);
  });
});
