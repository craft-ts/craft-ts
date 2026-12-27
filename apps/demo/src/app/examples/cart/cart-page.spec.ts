import { renderCraftComponent } from '@craft-ts/component';
import { describe, expect, it } from 'vitest';
import { CartPage } from './cart-page';

describe('the cart of the home page', () => {
  it('adds one item and updates the total', async () => {
    const rendered = await renderCraftComponent(CartPage);
    const text = () => rendered.element.querySelector('p')?.textContent;

    expect(text()).toBe('1 items: €12');
    rendered.element.querySelector('button')?.click();
    await Promise.resolve();
    expect(text()).toBe('2 items: €24');
    rendered.destroy();
  });
});
