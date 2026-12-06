import {
  button,
  craftComponent,
  div,
  ifNode,
  li,
  span,
  type Input,
} from '@craft-ts/component';
import { lab } from './tree-lab.style';
import { AdventTreeView, type TreeRowView } from './tree-view-model';

export const TreeBranchRow = craftComponent(
  'TreeBranchRow',
  {},
  (input: { readonly entry: Input<TreeRowView> }) =>
    li(
      {
        class: lab.row,
        *'data-tree-node'() {
          return (yield* input.entry()).id;
        },
      },
      [
        div({ class: lab.nodeLabel }, [
          span({ class: lab.indent, 'aria-hidden': 'true' }, function* () {
            return (yield* input.entry()).indent;
          }),
          span({ class: lab.nodeName }, function* () {
            return (yield* input.entry()).name;
          }),
          span({ class: lab.relationship }, function* () {
            return (yield* input.entry()).relationship;
          }),
        ]),
        div({ class: lab.nodeControls }, [
          span({ class: lab.counter, 'data-testid': 'counter' }, function* () {
            return (yield* input.entry()).counter;
          }),
          button(
            'incrementNode',
            {
              type: 'button',
              class: lab.control,
              *'aria-label'() {
                return (yield* input.entry()).incrementLabel;
              },
              *click() {
                yield* AdventTreeView.treeSnapshot.incrementNode(
                  yield* input.entry(),
                );
              },
            },
            '+1',
          ),
          button(
            'appendChild',
            {
              type: 'button',
              class: lab.control,
              *'aria-label'() {
                return (yield* input.entry()).appendLabel;
              },
              *click() {
                yield* AdventTreeView.treeSnapshot.appendChild(
                  yield* input.entry(),
                );
              },
            },
            'Ajouter',
          ),
          ifNode(
            'branchIsRemovable',
            function* () {
              return (yield* input.entry()).removable;
            },
            () =>
              button(
                'pruneBranch',
                {
                  type: 'button',
                  class: lab.dangerControl,
                  *'aria-label'() {
                    return (yield* input.entry()).pruneLabel;
                  },
                  *click() {
                    yield* AdventTreeView.treeSnapshot.pruneBranch(
                      yield* input.entry(),
                    );
                  },
                },
                'Suppr.',
              ),
          ),
        ]),
      ],
    ),
);
