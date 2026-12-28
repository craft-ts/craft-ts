// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component';
import { expect, it } from 'vitest';
import { useSnippetHarness } from '../snippet-harness';
import { Counter } from './counter';

useSnippetHarness();

it('renders the count and adds one', async () => {
  const rendered = await renderCraftComponent(Counter);
  const text = () => rendered.element.querySelector('p')?.textContent;

  expect(text()).toBe('0');
  rendered.element.querySelector('button')?.click();
  await Promise.resolve();
  expect(text()).toBe('1');
  rendered.destroy();
});
