// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region last-key
import { craftComponent, div, p } from '@craft-ts/component';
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
      return `Last key: ${params}`;
    },
  });

  return div([
    p(() => key() ?? 'Press a key'),
    p(function* () {
      return report.hasValue() ? yield* report.value() : '';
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
    expect(document.body.textContent).toBe('aLast key: A');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    await settle();
    expect(document.body.textContent).toBe('bLast key: B');
  });
});
