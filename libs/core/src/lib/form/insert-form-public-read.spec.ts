// @vitest-environment jsdom
import { craftUse } from '../craft-use';
import { CraftTestBed } from '../host/craft-test-bed';
import { state } from '../state';
import { CRAFT_FIELD_EXCEPTION_SOURCE } from './field-exception';
import { ɵgetCraftFieldInternals } from './craft-field';
import { insertForm } from './insert-form';
import { insertFormAttributes } from './insert-form-attributes';
import { insertNoopTypingAnchor } from '../insert-noop-typing-anchor';
import { insertSelectFormTree } from './insert-select-form-tree';
import { cRequired } from './validator';

// `yield*` itself: `craftUse(value)` would also accept a raw value.
const read = <Yielded, Value>(pending: Generator<Yielded, Value, unknown>) =>
  craftUse(
    (function* () {
      return yield* pending;
    })(),
  );

const login = () => {
  const created = craftUse(
    state(
      'login',
      { email: '', next: 'home', tags: ['a'] },
      insertForm(
        insertSelectFormTree(
          'email',
          insertNoopTypingAnchor,
          insertFormAttributes(() => ({ validators: [cRequired()] })),
        ),
      ),
    ),
  );
  // Validators register the first time the sub-form is selected.
  created.form.selectEmail();
  return created;
};

describe('public form members are read with yield*', () => {
  it('reads the root members', () => {
    CraftTestBed.runInCraftContext(() => {
      const { form } = login();

      expect(read(form.value())).toEqual({
        email: '',
        next: 'home',
        tags: ['a'],
      });
      expect(read(form.errors()).length).toBe(1);
      expect(read(form.valid())).toBe(false);
      expect(read(form.isValid())).toBe(false);
      expect(read(form.submitting())).toBe(false);
      expect(read(form.hasAttemptedSubmit())).toBe(false);
      expect(read(form.validatedFormValue())).toBeUndefined();
    });
  });

  it('reads the members of a field, a list and a list item', () => {
    CraftTestBed.runInCraftContext(() => {
      const { form } = login();

      expect(read(form.email.value())).toBe('');
      expect(read(form.email.errors()).length).toBe(1);
      expect(read(form.tags.length())).toBe(1);
      expect(read(form.tags.value())).toEqual(['a']);
    });
  });

  it('keeps a field named next', () => {
    CraftTestBed.runInCraftContext(() => {
      const { form } = login();

      expect(read(form.next.value())).toBe('home');
      form.next.set('away');
      expect(read(form.value()).next).toBe('away');
    });
  });

  it('keeps the symbol channels of a field raw', () => {
    CraftTestBed.runInCraftContext(() => {
      const { form } = login();

      const source = Reflect.get(form.email, CRAFT_FIELD_EXCEPTION_SOURCE);
      expect(source.validatorNames).toEqual(['cRequired']);
      expect(Object.keys(source.exceptions())).not.toEqual([]);
      expect(ɵgetCraftFieldInternals(form.email).value()).toBe('');
    });
  });

  it('reads a keyed form selected by identifier', () => {
    CraftTestBed.runInCraftContext(() => {
      const users = craftUse(
        state(
          'users',
          [{ id: 'a', name: 'Alpha' }],
          insertForm({ identifier: ({ item }) => item.id }),
        ),
      );

      const selected = users.select('a');

      expect(selected && read(selected.name.value())).toBe('Alpha');
      expect(selected && read(selected.valid())).toBe(true);
    });
  });
});
