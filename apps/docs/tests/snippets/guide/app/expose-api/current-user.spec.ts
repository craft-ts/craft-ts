// @vitest-environment jsdom
import { craftUse } from '@craft-ts/core';
import { setupCraftServiceTestingByRegister } from '@craft-ts/core/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region current-user
import { craftExpose, craftService, state } from '@craft-ts/core';

const { UsersApi } = craftService(
  { name: 'UsersApi', providedIn: 'global' },
  function* () {
    yield* state('currentUser', {
      id: '1',
      name: 'Ada',
    });
    yield* craftExpose('updateUser', (user: { id: string; name: string }) =>
      Promise.resolve(user),
    );
  },
);

const { CurrentUser } = craftService(
  { name: 'CurrentUser', providedIn: 'global' },
  function* () {
    yield* UsersApi.currentUser();
  },
);
// #endregion current-user

describe('guide/app/expose-api.md #current-user', () => {
  it('tracks only the currentUser property shortcut', async () => {
    const { sut } = await setupCraftServiceTestingByRegister(CurrentUser, {
      CurrentUser: 'real',
      UsersApi: 'real',
    });

    expect(craftUse(sut.currentUser())).toEqual({ id: '1', name: 'Ada' });
  });
});
