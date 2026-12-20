import { renderCraftComponent } from '@craft-ts/component';
import { expect, it, vi } from 'vitest';
import { loadingFeed } from './loading-feed';

it('keeps earlier rows while scrolling or manually requesting the next page', async () => {
  vi.useFakeTimers();
  try {
    const page = await renderCraftComponent(loadingFeed);
    try {
      const advance = async () => {
        await vi.advanceTimersByTimeAsync(810);
        await page.flush();
      };
      const rows = () => page.element.querySelectorAll('li');
      const more = () =>
        page.element.querySelector<HTMLButtonElement>(
          '[data-craft-name="loadMoreActivity"]',
        );
      expect(page.element.textContent).toContain('Chargement du journal…');
      await advance();
      expect(rows()).toHaveLength(4);
      const first = rows()[0];
      const port = page.element.querySelector<HTMLElement>(
        '[data-craft-name="activityScroll"]',
      )!;
      Object.defineProperties(port, {
        scrollHeight: { value: 240 },
        clientHeight: { value: 160 },
      });
      port.scrollTop = 20;
      port.dispatchEvent(new Event('scroll'));
      await page.flush();
      expect(more()?.disabled).toBe(false);
      port.scrollTop = 80;
      port.dispatchEvent(new Event('scroll'));
      await page.flush();
      expect(more()?.disabled).toBe(true);
      expect(page.element.textContent).toContain(
        'Chargement des opérations précédentes…',
      );
      expect(rows()).toHaveLength(4);
      port.dispatchEvent(new Event('scroll'));
      await advance();
      expect(rows()).toHaveLength(8);
      expect(rows()[0]).toBe(first);
      more()!.click();
      await page.flush();
      expect(rows()).toHaveLength(8);
      await advance();
      expect(rows()).toHaveLength(12);
      expect(more()).toBeNull();
      expect(page.element.textContent).toContain('Début du journal');
      expect(page.element.textContent).not.toContain('Chargement');
    } finally {
      page.destroy();
    }
  } finally {
    vi.useRealTimers();
  }
});
