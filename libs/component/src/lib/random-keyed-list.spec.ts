// @vitest-environment jsdom
/**
 * Random reorderings of a keyed list: after each one the DOM shows what a fresh
 * render would, and a surviving row keeps its node.
 */
import { craftSignal } from '@craft-ts/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
// A test helper shared with core, which neither library may ship.
// oxlint-disable-next-line @nx/enforce-module-boundaries
import {
  RANDOM_TIMEOUT,
  withReplay,
} from '../../../../test-support/random-run';
import { craftComponent } from './component';
import { forNode } from './for-node';
import { div, li, p } from './hyperscript';
import { ifNode } from './if-node';
import { renderCraftComponent } from './testing';

type Row = { id: number; label: string };

const IDS = Array.from({ length: 12 }, (_, id) => id);

// Each row has one, two or three roots: moving a row moves all of them.
const hasExtra = (row: Row) => row.id % 3 === 0;
const hasParity = (row: Row, parity: number) => row.id % 2 === parity;

const expected = (rows: readonly Row[], parity: number) => [
  'before',
  ...(rows.length
    ? rows.flatMap((row) => [
        row.label,
        ...(hasExtra(row) ? [`extra ${row.label}`] : []),
        ...(hasParity(row, parity) ? ['parity'] : []),
      ])
    : ['empty']),
  'after',
];

const shown = (root: Element) =>
  Array.from(root.querySelectorAll('p,li'), (node) => node.textContent);

const nodesById = (root: Element) =>
  new Map(
    Array.from(root.querySelectorAll('li'), (node) => [
      node.getAttribute('data-id'),
      node,
    ]),
  );

let views = 0;

const mountList = async () => {
  const data = craftSignal<Row[]>([]);
  const parity = craftSignal(0);
  const View = craftComponent(`RandomList${++views}`, function* () {
    return div([
      p('before'),
      forNode(
        data,
        { track: (row: Row) => row.id, empty: () => p('empty') },
        (row) => [
          li(
            {
              'data-id': function* () {
                return (yield* row()).id;
              },
            },
            function* () {
              return (yield* row()).label;
            },
          ),
          ifNode(
            'extra',
            function* () {
              return hasExtra(yield* row());
            },
            () =>
              p(function* () {
                return `extra ${(yield* row()).label}`;
              }),
          ),
          ifNode(
            'parity',
            function* () {
              return hasParity(yield* row(), parity());
            },
            () => p('parity'),
          ),
        ],
      ),
      p('after'),
    ]);
  });
  return { data, parity, view: await renderCraftComponent(View) };
};

const step = fc.record({
  ids: fc.shuffledSubarray(IDS),
  parity: fc.nat(1),
  relabel: fc.boolean(),
});

describe('a keyed list under random reorderings', () => {
  it(
    'matches a fresh render and keeps the nodes of surviving rows',
    {
      timeout: RANDOM_TIMEOUT,
    },
    async () => {
      await withReplay(60, (run) =>
        fc.assert(
          fc.asyncProperty(
            fc.array(step, { minLength: 1, maxLength: 8 }),
            async (steps) => {
              const { data, parity, view } = await mountList();
              try {
                for (const [
                  turn,
                  { ids, parity: next, relabel },
                ] of steps.entries()) {
                  const before = nodesById(view.element);
                  const rows = ids.map((id) => ({
                    id,
                    label: relabel ? `${id}-${turn}` : `${id}`,
                  }));
                  parity.set(next);
                  data.set(rows);
                  await view.flush();

                  expect(shown(view.element)).toEqual(expected(rows, next));
                  for (const [id, node] of nodesById(view.element)) {
                    if (before.has(id)) expect(node).toBe(before.get(id));
                  }
                }
              } finally {
                view.destroy();
              }
            },
          ),
          run,
        ),
      );
    },
  );
});
