// @vitest-environment jsdom
import { expectRouteToSettle, renderCraftComponent } from '@craft-ts/component';
import { provideAsyncTimings } from '@craft-ts/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { demoRoutes } from '../../app.routes';
import { loadingLab } from './loading-lab';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('settles without starting another refresh on its own', async () => {
  await expectRouteToSettle(demoRoutes.toRoutes(), '/loading-lab', {
    wait: async (ms) => {
      await vi.advanceTimersByTimeAsync(ms);
    },
  });
});

it('shows early results and keeps the shared indicator until both sales reads finish', async () => {
  const page = await renderCraftComponent(loadingLab);
  const advance = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    await page.flush();
  };
  const content = () => page.element.textContent?.replace(/\s/g, '');
  try {
    await advance(500);
    expect(content()).toContain('10656€');
    expect(content()).toContain('Chargementdesventes…');
    expect(content()).not.toContain('148commandes');
    await advance(1000);
    expect(content()).toContain('148commandes');
    expect(content()).not.toContain('Chargementdesventes…');
    page.element
      .querySelector<HTMLButtonElement>('[data-craft-name="refreshDashboard"]')!
      .click();
    await page.flush();
    await advance(900);
    expect(content()).toContain('10728€');
    expect(content()).toContain('148commandes');
    expect(content()).toContain('21min');
    expect(content()).not.toContain('Estimation…');
    expect(content()).toContain('Actualisationdesventes…');
    await advance(600);
    expect(content()).toContain('149commandes');
    expect(content()).not.toContain('Actualisationdesventes…');
  } finally {
    page.destroy();
  }
});

it('delays only the bar, after 300 ms, and keeps it visible for 400 ms even when the quote arrives earlier', async () => {
  // This spec is about the tiers: the suite's instant timings do not apply.
  const page = await renderCraftComponent(loadingLab, {
    providers: [provideAsyncTimings({ after: 300, minimum: 400 })],
  });
  const panel = page.element.querySelector('[data-testid="quote-lab"]')!;
  const bar = () => panel.querySelector('[data-testid="quote-bar"]');
  const advance = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    await page.flush();
  };
  const request = async (name: string) => {
    panel
      .querySelector<HTMLButtonElement>('[data-craft-name="' + name + '"]')!
      .click();
    await advance(0);
  };
  try {
    await request('quoteFast');
    await advance(80);
    expect(panel.textContent).toContain('4,80 €');
    await advance(140);
    expect(bar()).toBeNull();
    await request('quoteShort');
    // Launched by the user: the skeleton is acknowledged at once…
    expect(panel.textContent).toContain('4,80 €');
    expect(
      panel.querySelector('[data-testid="quote-skeleton"]'),
    ).not.toBeNull();
    // …the decorative bar waits for `after`.
    await advance(299);
    expect(bar()).toBeNull();
    await advance(1);
    expect(bar()).not.toBeNull();
    await advance(150);
    expect(panel.textContent).toContain('5,10 €');
    expect(panel.querySelector('[data-testid="quote-skeleton"]')).toBeNull();
    // The answer is in, the bar stays until it has been shown `minimum`.
    await advance(249);
    expect(bar()).not.toBeNull();
    await advance(1);
    expect(bar()).toBeNull();
    await request('quoteSlow');
    await advance(1200);
    expect(bar()).not.toBeNull();
    await advance(600);
    expect(bar()).toBeNull();
    expect(panel.textContent).toContain('5,60 €');
  } finally {
    page.destroy();
  }
});
