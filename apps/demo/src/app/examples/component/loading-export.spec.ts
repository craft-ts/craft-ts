// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component';
import { expect, it, vi } from 'vitest';
import { loadingExport } from './loading-export';

it('reports completed batches, cancels and restarts the export from zero', async () => {
  vi.useFakeTimers();
  const page = await renderCraftComponent(loadingExport);
  const control = (name: string) =>
    page.element.querySelector<HTMLButtonElement>(
      '[data-craft-name="' + name + '"]',
    )!;
  const meter = () => page.element.querySelector('progress');
  const advance = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    await page.flush();
  };
  try {
    expect(page.element.textContent).toContain('128 commandes de la veille');
    control('startOrderExport').click();
    await advance(0);
    expect(meter()?.value).toBe(0);
    expect(meter()?.max).toBe(128);
    await advance(799);
    expect(meter()?.value).toBe(16);
    await advance(1);
    expect(meter()?.value).toBe(32);
    control('cancelOrderExport').click();
    await advance(0);
    expect(page.element.textContent).toContain('Export annulé');
    expect(meter()).toBeNull();
    control('startOrderExport').click();
    await advance(0);
    expect(meter()?.value).toBe(0);
    await advance(2400);
    expect(meter()?.value).toBe(96);
    expect(page.element.querySelector('textarea')).toBeNull();
    await advance(800);
    expect(meter()).toBeNull();
    const lines = page.element.querySelector('textarea')?.value.split('\n');
    expect(lines).toHaveLength(129);
    expect(lines?.[1]).toBe('4526;En ligne;55');
    expect(lines?.at(-1)).toBe('4653;Boutique;45');
  } finally {
    page.destroy();
    vi.useRealTimers();
  }
});

it('restores the complete previous CSV when the next export is cancelled', async () => {
  vi.useFakeTimers();
  const page = await renderCraftComponent(loadingExport);
  const control = (name: string) =>
    page.element.querySelector<HTMLButtonElement>(
      '[data-craft-name="' + name + '"]',
    )!;
  try {
    control('startOrderExport').click();
    await vi.advanceTimersByTimeAsync(3200);
    await page.flush();
    const previous = page.element.querySelector('textarea')?.value;
    expect(previous).toContain('4653;Boutique;45');
    control('startOrderExport').click();
    await vi.advanceTimersByTimeAsync(400);
    await page.flush();
    expect(page.element.querySelector('progress')?.value).toBe(16);
    control('cancelOrderExport').click();
    await vi.advanceTimersByTimeAsync(3200);
    await page.flush();
    expect(page.element.querySelector('progress')).toBeNull();
    expect(page.element.textContent).toContain(
      'Export annulé · Afficher le CSV précédent',
    );
    expect(page.element.querySelector('textarea')?.value).toBe(previous);
  } finally {
    page.destroy();
    vi.useRealTimers();
  }
});
