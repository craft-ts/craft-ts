// @vitest-environment jsdom
import { mountCraftComponent } from '@craft-ts/component';
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { installCraftEffectBridge, provideLayer } from '@craft-ts/effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EffectI18nComponent from './effect-i18n';
import { I18nLive, i18nRuntime, renderReceipt } from '../../shared/i18n-domain';

const ORDER = {
  totalCents: 128_450,
  lineCount: 3,
  placedAt: Date.UTC(2026, 7, 25, 14, 30),
};

describe('demo: translating inside an Effect program', () => {
  let disposeBridge: () => void;

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    document.body.replaceChildren();
    i18nRuntime.setLocale('en-US');
    disposeBridge = installCraftEffectBridge();
  });

  afterEach(() => {
    disposeBridge();
    i18nRuntime.setLocale('en-US');
    CraftTestBed.resetTestingModule();
  });

  it('renders the receipt and switches every string with the locale', async () => {
    const element = document.createElement('div');
    document.body.append(element);
    const routeInjector = CraftInjector.create({
      providers: [provideLayer(I18nLive)],
      parent: CraftTestBed.rootInjector,
    });

    const mounted = mountCraftComponent(
      EffectI18nComponent,
      element,
      routeInjector,
    );
    CraftTestBed.tick();

    await vi.waitFor(() => {
      expect(element.textContent).toContain('Your receipt');
      expect(element.textContent).toContain('3 lines on this order.');
    });

    element
      .querySelector<HTMLButtonElement>('button[aria-pressed="false"]')
      ?.click();
    CraftTestBed.tick();

    await vi.waitFor(() => {
      expect(element.textContent).toContain('Votre reçu');
      expect(element.textContent).toContain('3 lignes sur cette commande.');
    });

    mounted.destroy();
    routeInjector.destroy();
  });

  it('returns exactly what the framework-independent runtime returns', async () => {
    const { Effect } = await import('effect');
    const receipt = await Effect.runPromise(
      renderReceipt(ORDER).pipe(Effect.provide(I18nLive)),
    );

    expect(receipt.heading).toBe(i18nRuntime.t('receipt.heading'));
    expect(receipt.lines).toBe(
      i18nRuntime.t('receipt.lines', { count: ORDER.lineCount }),
    );
    expect(receipt.total).toBe(
      i18nRuntime.t('receipt.total', { total: ORDER.totalCents / 100 }),
    );
  });
});
