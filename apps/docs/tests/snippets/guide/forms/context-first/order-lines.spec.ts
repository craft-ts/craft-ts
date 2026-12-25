// @vitest-environment jsdom
import { CraftTestBed } from '@craft-ts/core/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region order-lines
import {
  cMin,
  craftGen,
  craftUse,
  formAttributes,
  insertForm,
  selectFormTree,
  state,
} from '@craft-ts/core';

const orderForm = craftGen(function* () {
  return yield* state(
    'order',
    {
      lines: [
        { sku: 'tea', qty: 1 },
        { sku: 'jam', qty: 2 },
      ],
    },
    insertForm(function* (form) {
      yield* selectFormTree(form, 'lines', function* (lines) {
        yield* selectFormTree(
          lines,
          'line',
          { identifier: ({ item }) => item.sku },
          function* (line) {
            yield* selectFormTree(line, 'qty', function* (qty) {
              yield* formAttributes(qty, { validators: [cMin({ min: 1 })] });
            });
          },
        );
      });
    }),
  );
});
// #endregion order-lines

describe('guide/forms/nested.md #order-lines', () => {
  it('keeps the field of a line when the lines are reordered', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const order = craftUse(orderForm());

      // #region order-lines-select
      const lines = order.form.selectLines();
      const jam = lines.selectLine('jam'); // by identifier, not by position
      // #endregion order-lines-select
      const qty = jam?.selectQty();

      order.form.lines.set([
        { sku: 'jam', qty: 2 },
        { sku: 'tea', qty: 1 },
      ]);
      qty?.set(0);

      expect(lines.selectLine('jam')).toBe(jam);
      expect(qty?.exceptions().byValidator.cMin?._tag).toBe('min');
      expect(lines.selectLine('missing')).toBeUndefined();
    });
  });
});
