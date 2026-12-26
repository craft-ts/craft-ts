import { describe, expect, it } from 'vitest';
import { content, p, renderCraftComponent } from '@craft-ts/component';
import { DocHome } from './home.ts';

const reader = <T>(value: T) =>
  function* () {
    return value;
  };

const home = (slots: object) =>
  renderCraftComponent(DocHome as never, {
    props: {
      hero: reader({ name: '@craft-ts', text: 'A promise.', actions: [] }),
      features: reader([]),
      base: reader('/'),
      extra: content(() => p('Under the plate')),
      ...slots,
    } as never,
  });

describe('the plate of DocHome', () => {
  it('is the craft-ts mark when the site gives no drawing', async () => {
    const rendered = await home({});
    const figure = rendered.element.querySelector('figure');
    expect(figure?.querySelector('[data-craft-root="DocLogo"]')).not.toBeNull();
    expect(figure?.textContent).toBe('Under the plate');
    rendered.destroy();
  });

  it("is the site's drawing, in place of the mark, when it gives one", async () => {
    const rendered = await home({
      drawing: content(() => p('The drawing')),
    });
    const figure = rendered.element.querySelector('figure');
    expect(figure?.querySelector('[data-craft-root="DocLogo"]')).toBeNull();
    expect(figure?.textContent).toBe('The drawingUnder the plate');
    rendered.destroy();
  });

  it('writes the rest of the page after the figure, only when there is one', async () => {
    const without = await home({});
    const rendered = await home({ rest: content(() => p('Below the cards')) });
    expect(without.element.textContent).not.toContain('Below the cards');
    expect(rendered.element.textContent).toMatch(/Below the cards$/);
    expect(rendered.element.querySelector('figure')?.textContent).not.toContain(
      'Below the cards',
    );
    without.destroy();
    rendered.destroy();
  });
});
