// @vitest-environment jsdom
import { CraftTestBed } from '@craft-ts/core/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region email-availability
import {
  cAsyncValidate,
  craftException,
  craftGen,
  craftUse,
  insertForm,
  insertFormAttributes,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  query,
  state,
} from '@craft-ts/core';

// Stands for the call to your server.
const isEmailAvailable = (email: string) =>
  Promise.resolve({ available: email !== 'taken@example.com' });

const signupForm = craftGen(function* () {
  // The validator calls `method` with the value of the field it validates.
  const checkEmailQuery = yield* query('checkEmailQuery', {
    method: (email: string) => email,
    loader: ({ params }) => isEmailAvailable(params),
  });

  return yield* state(
    'signup',
    { email: '' },
    insertForm(
      insertSelectFormTree(
        'email',
        insertNoopTypingAnchor,
        insertFormAttributes(() => ({
          validators: [
            cAsyncValidate(checkEmailQuery, {
              name: 'emailAvailability',
              exceptionsOnSuccess: ({ validateAsyncCraftResource }) =>
                craftUse(validateAsyncCraftResource.value())?.available
                  ? undefined
                  : craftException({ _tag: 'email-taken' }, undefined),
            }),
          ],
        })),
      ),
    ),
  );
});
// #endregion email-availability

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('guide/forms/validation.md #email-availability', () => {
  it('rejects a taken email and accepts a free one', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const signup = craftUse(signupForm());
      const email = signup.form.selectEmail();
      const codes = () =>
        Object.keys(
          craftUse(signup.form.selectEmail().exceptions()).byValidator,
        );

      email.set('taken@example.com');
      await settle();
      expect(codes()).toEqual(['emailAvailability']);

      email.set('free@example.com');
      await settle();
      expect(codes()).toEqual([]);
    });
  });
});
