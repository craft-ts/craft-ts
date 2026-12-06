import {
  craftComputed,
  craftMethod,
  craftService,
  state,
} from '@craft-ts/core';
import {
  addChild,
  increment,
  largeTree,
  removeBranch,
  sampleTree,
  treeRows,
  type TreeRow,
} from './tree';

export const { AdventTreeView, provideAdventTreeView } = craftService(
  { name: 'AdventTreeView', providedIn: 'toProvide' },
  function* () {
    yield* state('treeSnapshot', sampleTree(), function* ({ state, update }) {
      yield* craftMethod('incrementNode', ({ id }: { id: number }) =>
        update((tree) => increment(tree, id)),
      );
      yield* craftMethod('appendChild', ({ id }: { id: number }) =>
        update((tree) => addChild(tree, id)),
      );
      yield* craftMethod(
        'pruneBranch',
        ({ id, parentId }: { id: number; parentId: number | null }) =>
          update((tree) => removeBranch(tree, id, parentId)),
      );
      yield* craftMethod('loadSampleTree', () => update(sampleTree));
      yield* craftMethod('loadLargeTree', () => update(largeTree));
      yield* craftComputed('treeRows', function* () {
        return treeRows(yield* state()).map(toRowView);
      });
      yield* craftComputed('treeNodeTotal', function* () {
        return (yield* state()).nodes.size;
      });
    });
  },
);

function toRowView({ id, parentId, depth, node }: TreeRow) {
  return {
    id,
    parentId,
    name: `#${id}`,
    counter: node.counter,
    indent: depth ? `${'│ '.repeat(depth - 1)}└─ ` : '◆ ',
    relationship: parentId === null ? 'racine' : `parent #${parentId}`,
    removable: parentId !== null,
    incrementLabel: `Incrémenter le compteur de #${id}`,
    appendLabel: `Ajouter un enfant à #${id}`,
    pruneLabel: `Supprimer la branche #${id}`,
  };
}

export type TreeRowView = ReturnType<typeof toRowView>;
