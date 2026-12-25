// @vitest-environment jsdom
import { CraftTestBed } from '@craft-ts/core/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region creation-form
import {
  cEmail,
  cMin,
  cPattern,
  CraftHttpClient,
  craftGen,
  craftUse,
  cRequired,
  formAttributes,
  insertForm,
  insertFormSubmit,
  mutation,
  selectFormTree,
  state,
  type ValidatedFormValue,
} from '@craft-ts/core';

type User = {
  name: string;
  email: string;
  age: number;
};

const createUserForm = craftGen(function* () {
  const createUser = yield* mutation('createUser', {
    method: (data: NonNullable<ValidatedFormValue<User>>) => data,
    loader: function* ({ params: user }) {
      return yield* CraftHttpClient.post(({ response }) => ({
        url: '/api/users',
        payload: user,
        success: response<User>(),
        exceptions: [],
      }));
    },
  });

  return yield* state(
    'userForm',
    { name: '', email: '', age: 0 } satisfies User,
    insertForm(function* (form) {
      yield* selectFormTree(form, 'name', function* (name) {
        yield* formAttributes(name, { validators: [cRequired()] });
      });
      yield* selectFormTree(form, 'email', function* (email) {
        yield* formAttributes(email, {
          validators: [cRequired(), cEmail()],
        });
      });
      yield* selectFormTree(form, 'age', function* (age) {
        yield* formAttributes(age, { validators: [cMin({ min: 18 })] });
      });
    }, insertFormSubmit(createUser)),
  );
});
// #endregion creation-form

// #region nested-form
type Address = {
  id: string;
  street: string;
  city: string;
  zipCode: string;
};

const addressBookForm = craftGen(function* () {
  return yield* state(
    'addressBook',
    {
      name: '',
      addresses: [
        { id: 'home', street: '', city: '', zipCode: '' },
      ] as Address[],
    },
    insertForm(function* (form) {
      yield* selectFormTree(form, 'name', function* (name) {
        yield* formAttributes(name, { validators: [cRequired()] });
      });
      yield* selectFormTree(form, 'addresses', function* (addresses) {
        // applied to each address, typed by its identifier
        yield* selectFormTree(
          addresses,
          'address',
          { identifier: ({ item }) => item.id },
          function* (address) {
            yield* selectFormTree(address, 'street', function* (street) {
              yield* formAttributes(street, { validators: [cRequired()] });
            });
            yield* selectFormTree(address, 'city', function* (city) {
              yield* formAttributes(city, { validators: [cRequired()] });
            });
            yield* selectFormTree(address, 'zipCode', function* (zipCode) {
              yield* formAttributes(zipCode, {
                validators: [cRequired(), cPattern({ pattern: /^\d{5}$/ })],
              });
            });
          },
        );
      });
    }),
  );
});
// #endregion nested-form

describe('guide/forms/examples.md', () => {
  it('validates the creation form', () => {
    CraftTestBed.runInCraftContext(() => {
      const user = craftUse(createUserForm());
      const age = user.form.selectAge();

      expect(age.exceptions().byValidator.cMin?._tag).toBe('min');
      expect(user.form.selectName().errors().length).toBe(1);
    });
  });

  it('validates the zip code of one address', () => {
    CraftTestBed.runInCraftContext(() => {
      const book = craftUse(addressBookForm());
      const zip = book.form
        .selectAddresses()
        .selectAddress('home')
        ?.selectZipCode();

      zip?.set('abc');

      expect(zip?.exceptions().byValidator.cPattern?._tag).toBe('pattern');
    });
  });
});
