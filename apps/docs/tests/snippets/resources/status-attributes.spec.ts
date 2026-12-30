// @vitest-environment jsdom
// /resources/status says that some wrong HTML attributes compile. The day this
// file stops compiling, the limit is gone: remove it from the page.
import {
  button,
  craftComponent,
  renderCraftComponent,
} from '@craft-ts/component';
import { expect, it } from 'vitest';
import { useSnippetHarness } from '../snippet-harness';

useSnippetHarness();

it('accepts a wrong attribute value and a misspelled event', async () => {
  const Page = craftComponent('WrongAttributes', () =>
    button(
      'wrong',
      { type: 'button', disabled: 'non', clik: () => undefined },
      'Save',
    ),
  );

  const rendered = await renderCraftComponent(Page);
  expect(rendered.element.querySelector('button')).not.toBeNull();
  rendered.destroy();
});
