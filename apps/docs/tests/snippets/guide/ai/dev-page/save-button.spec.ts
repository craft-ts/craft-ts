// @vitest-environment jsdom
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { mountCraftComponent } from '@craft-ts/component';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region save-button
import { button, craftComponent } from '@craft-ts/component';

const SaveToolbar = craftComponent('SaveToolbar', {}, () =>
  button('save', { type: 'button' }, 'Save'),
);
// #endregion save-button

describe('guide/ai/dev-page.md #save-button', () => {
  it('renders the local name as data-craft-name', () => {
    const host = document.createElement('div');
    document.body.append(host);
    mountCraftComponent(SaveToolbar, host, CraftTestBed.inject(CraftInjector));
    CraftTestBed.tick();
    expect(host.querySelector('[data-craft-name="save"]')).not.toBeNull();
  });
});
