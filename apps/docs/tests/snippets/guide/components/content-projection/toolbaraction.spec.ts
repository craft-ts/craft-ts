// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region toolbaraction
import {
  button,
  craftComponent,
  renderContent,
  type ContentSlot,
  type Output,
} from '@craft-ts/component';

const ToolbarAction = craftComponent(
  'ToolbarAction',
  (input: {
    readonly content: ContentSlot;
    readonly trigger: Output<() => void>;
  }) =>
    button(
      'action',
      { type: 'button', click: input.trigger },
      renderContent(input.content),
    ),
);
// #endregion toolbaraction

describe('guide/components/content-projection.md #toolbaraction', () => {
  it('loads the documented snippet', () => {
    expect(true).toBe(true);
  });
});
