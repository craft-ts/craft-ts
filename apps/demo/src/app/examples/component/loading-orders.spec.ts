import { renderCraftComponent } from '@craft-ts/component';
import { expect, it, vi } from 'vitest';
import { loadingOrders } from './loading-orders';

it('rolls back only the refused shipment while another row succeeds', async () => {
  vi.useFakeTimers();
  try {
    const page = await renderCraftComponent(loadingOrders);
    try {
      const advance = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        await page.flush();
      };
      const ship = (id: number) =>
        page.element.querySelector<HTMLButtonElement>(
          '[aria-label="Expédier la commande ' + id + '"]',
        );
      const refresh = () =>
        page.element.querySelector<HTMLButtonElement>(
          '[data-craft-name="refreshRecentOrders"]',
        )!;
      expect(page.element.textContent).toContain('Chargement des commandes…');
      await advance(910);
      const [first, second] = page.element.querySelectorAll('li');
      ship(4821)!.click();
      await advance(5);
      expect(first.textContent).toContain('Expédition en cours…');
      expect(first.textContent).toContain('Expédiée');
      expect(ship(4820)?.disabled).toBe(false);
      ship(4820)!.click();
      await advance(5);
      expect(second.textContent).toContain('Expédition en cours…');
      await advance(910);
      expect(first.textContent).toContain('Transporteur indisponible');
      expect(first.textContent).not.toContain('Expédiée');
      expect(second.textContent).toContain('Expédiée');
      expect(ship(4820)).toBeNull();
      ship(4821)!.click();
      await advance(910);
      expect(first.textContent).toContain('Expédiée');
      expect(first.textContent).not.toContain('Transporteur indisponible');
      refresh().click();
      await advance(5);
      expect(page.element.textContent).toContain('Actualisation…');
      expect(page.element.querySelector('li')).toBe(first);
      await advance(910);
      expect(ship(4821)).toBeNull();
      expect(ship(4820)).toBeNull();
    } finally {
      page.destroy();
    }
  } finally {
    vi.useRealTimers();
  }
});
