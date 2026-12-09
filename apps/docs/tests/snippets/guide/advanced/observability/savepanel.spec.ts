// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region savepanel
import { craftComponent, withProviders, button } from '@craft-ts/component';
import { provideCraftDomEventHook } from '@craft-ts/core';

const save = () => console.debug('saved');

export const SavePanel = craftComponent('SavePanel', () =>
  button('save', { type: 'button', click: save }, 'Save'),
).pipe(
  withProviders(() => [
    provideCraftDomEventHook((interaction, next) => {
      console.debug(interaction.interactionName, interaction.event);
      return next();
    }),
  ]),
);
// #endregion savepanel

describe('guide/advanced/observability.md #savepanel', () => {
  it('loads the documented snippet', () => {
    expect(true).toBe(true);
  });
});
