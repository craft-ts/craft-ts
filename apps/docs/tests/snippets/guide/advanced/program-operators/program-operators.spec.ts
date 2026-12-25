// @vitest-environment jsdom
import { craftComponent, div } from '@craft-ts/component';
import { renderCraftComponent } from '@craft-ts/component/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region loader
import {
  craftException,
  craftGen,
  craftService,
  query,
  retry,
  state,
  withProviders,
} from '@craft-ts/core';

type User = { id: string; name: string };

const loadUser = craftGen(function* (id: string) {
  if (id !== '1') return craftException({ _tag: 'USER_NOT_FOUND' }, { id });
  return { id, name: 'Ada' } as User;
});

const { UserPage, provideUserPage } = craftService(
  { name: 'UserPage', providedIn: 'toProvide' },
  function* () {
    const userId = yield* state('userId', '42');

    yield* query('userQuery', {
      params: function* () {
        return yield* userId();
      },
      loader: function* ({ params }) {
        return yield* loadUser(params).pipe(
          retry({ times: 3, backoff: 'exponential', delayMs: 200 }),
        );
      },
    });
  },
);
// #endregion loader

const Probe = craftComponent('Probe', function* () {
  const { userQuery } = yield* UserPage();

  return div(function* () {
    // #region read
    const status = yield* userQuery.status(); // 'exception'
    const failed = yield* userQuery.hasException(); // true
    const exception = yield* userQuery.exception();
    const tag = exception?._tag; // 'USER_NOT_FOUND'
    // #endregion read

    return `${status} ${failed} ${tag}`;
  });
}).pipe(withProviders(() => [provideUserPage()]));

describe('guide/advanced/program-operators.md', () => {
  it('feeds an uncaught program exception to the query', async () => {
    await renderCraftComponent(Probe, {});
    await new Promise((resolve) => setTimeout(resolve, 2500));

    expect(document.body.textContent).toBe('exception true USER_NOT_FOUND');
  });
});
