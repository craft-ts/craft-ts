// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region counter-locator
import { craftService, state, withProviders } from '@craft-ts/core';
import {
  craftComponent,
  div,
  ifNode,
  setupCraftComponentTemplateTest,
  span,
} from '@craft-ts/component';

const { StatusView, provideStatusView } = craftService(
  { name: 'statusView', providedIn: 'toProvide' },
  function* () {
    yield* state('isAuth', true);
    yield* state('brandedStatus', 'ready');
  },
);

const Status = craftComponent('Status', function* () {
  // `locator({ content })` matches the name of a value read from the yielded
  // service; the `StatusView.brandedStatus` shortcut does not carry it.
  // oxlint-disable-next-line craft-ts/no-component-service-binding
  const { isAuth, brandedStatus } = yield* StatusView();

  return ifNode(
    isAuth,
    () => div(span(brandedStatus)),
    () => [],
  );
}).pipe(withProviders(() => [provideStatusView()]));
// #endregion counter-locator

describe('guide/testing/type-level.md #counter-locator', () => {
  it('locates the element by the value it renders', async () => {
    // #region locate
    const test = await setupCraftComponentTemplateTest.byRegister(Status, {
      inputs: {},
      register: { statusView: 'provided' },
    });

    const statusElement = test.locator('span', { content: 'brandedStatus' });
    expect(statusElement?.textContent).toBe('ready');
    test.destroy();
    // #endregion locate
  });
});
