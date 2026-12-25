// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region last-key
import {
  asyncStateNode,
  craftComponent,
  div,
  noFeedback,
  p,
} from '@craft-ts/component';
import { asyncProcess, computedSource, sourceFromEvent } from '@craft-ts/core';

export const LastKey = craftComponent('LastKey', function* () {
  // Holds the latest value: `undefined` until the first key press.
  const key = sourceFromEvent(document, 'keydown', {
    computedValue: (event: KeyboardEvent) => event.key,
  });

  // Runs each time the source emits.
  const report = yield* asyncProcess('report', {
    method: computedSource(key, (pressed) => pressed.toUpperCase()),
    loader: function* ({ params }) {
      return { label: `Last key: ${params}` };
    },
  });

  return div([
    asyncStateNode(report, {
      idle: () => p('Press a key'), // nothing has been emitted yet
      busy: noFeedback('The loader answers at once.'),
    }),
    p(function* () {
      return (yield* report.settledValue())?.label ?? '';
    }),
  ]);
});
// #endregion last-key

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('guide/reactivity/source-from-event.md #last-key', () => {
  it('exposes the latest event and drives the process', async () => {
    await renderCraftComponent(LastKey, {});
    await settle();
    expect(document.body.textContent).toBe('Press a key');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    await settle();
    expect(document.body.textContent).toBe('Last key: A');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    await settle();
    expect(document.body.textContent).toBe('Last key: B');
  });
});
