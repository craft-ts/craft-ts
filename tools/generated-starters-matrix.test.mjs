import assert from 'node:assert/strict';
import test from 'node:test';

import {
  backends,
  cells,
  cellsForProfile,
  features,
  releaseCells,
} from './generated-starters-matrix.mjs';

test('defines the complete 8-cell starter matrix', () => {
  assert.equal(backends.length, 2);
  assert.equal(features.length, 4);
  assert.equal(cells.length, 8);
  assert.equal(new Set(cells.map((cell) => JSON.stringify(cell))).size, 8);
});

test('defines the 5-cell release smoke matrix', () => {
  assert.equal(releaseCells.length, 5);
  assert.equal(
    new Set(releaseCells.map((cell) => JSON.stringify(cell))).size,
    5,
  );

  assert.deepEqual(
    releaseCells.slice(0, 2).map(({ backendRuntime }) => backendRuntime),
    ['none', 'promise'],
  );
  assert.equal(
    new Set(
      releaseCells
        .slice(2)
        .map(({ i18n, designSystem }) =>
          JSON.stringify({ i18n, designSystem }),
        ),
    ).size,
    3,
  );
});

test('selects a full-matrix cell by its stable one-based index', () => {
  assert.deepEqual(cellsForProfile('full', 1), [cells[0]]);
  assert.deepEqual(cellsForProfile('static', 8), [cells[7]]);
});
