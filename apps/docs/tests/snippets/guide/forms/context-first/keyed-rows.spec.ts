// @vitest-environment jsdom
import { CraftTestBed } from '@craft-ts/core/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region keyed-rows
import { input } from '@craft-ts/component';
import {
  CraftFieldDirective,
  craftGen,
  craftUse,
  insertForm,
  selectFormTree,
  state,
} from '@craft-ts/core';

type Field = { id: string; title: string };
const fields: Field[] = [
  { id: 'a', title: 'Alpha' },
  { id: 'b', title: 'Beta' },
];

const boardForm = craftGen(function* () {
  return yield* state(
    'board',
    { fields },
    insertForm(function* (form) {
      yield* selectFormTree(form, 'fields', function* (list) {
        yield* selectFormTree(list, 'field', {
          identifier: ({ item }) => item.id,
        });
      });
    }),
  );
});

// #endregion keyed-rows

describe('guide/forms/nested.md #keyed-rows', () => {
  it('keeps the handle of a row when an earlier row is removed', () => {
    CraftTestBed.runInCraftContext(() => {
      const board = craftUse(boardForm());

      // #region keyed-rows-bind
      const fieldList = board.form.selectFields();
      const beta = fieldList.selectField('b');
      if (beta) {
        // The field handle can be passed directly to a template binding.
        input('beta-title', { type: 'text', 'aria-label': 'Title' }).pipe(
          CraftFieldDirective(beta.title),
        );
      }
      // #endregion keyed-rows-bind

      board.form.fields.set([{ id: 'b', title: 'Beta' }]);

      expect(fieldList.selectField('b')).toBe(beta);
      expect(beta?.title.value()).toBe('Beta');
      expect(fieldList.selectField('a')).toBeUndefined();
    });
  });
});
