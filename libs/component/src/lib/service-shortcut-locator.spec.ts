// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { craftService, state, withProviders } from '@craft-ts/core';
import { craftComponent } from './component';
import { div, span } from './hyperscript';
import { setupCraftComponentTemplateTest } from './testing';

const { Rows, provideRows } = craftService(
  { name: 'Rows', providedIn: 'toProvide' },
  function* () {
    yield* state('status', 'ready');
  },
);

describe('locator on content read through a service shortcut', () => {
  it('finds it under the name of the member', async () => {
    const Status = craftComponent('Status', () => div(span(Rows.status))).pipe(
      withProviders(() => [provideRows()]),
    );
    const test = await setupCraftComponentTemplateTest.byRegister(Status, {
      inputs: {},
      register: { Rows: 'provided' },
    });

    expect(test.locator('span', { content: 'status' }).textContent).toBe(
      'ready',
    );
    test.destroy();
  });
});
