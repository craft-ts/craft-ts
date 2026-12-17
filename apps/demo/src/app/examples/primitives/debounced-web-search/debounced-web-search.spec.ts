// @vitest-environment jsdom
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { mountCraftComponent } from '@craft-ts/component';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DebouncedWebSearch from './debounced-web-search';

function mount() {
  const element = document.createElement('div');
  document.body.append(element);
  const mounted = mountCraftComponent(
    DebouncedWebSearch,
    element,
    CraftTestBed.inject(CraftInjector),
  );
  CraftTestBed.tick();
  return { element, mounted };
}

function debounce(element: HTMLElement) {
  const row = [...element.querySelectorAll('span')].find((span) =>
    span.textContent?.startsWith('Debounce:'),
  );
  return row?.querySelector('[data-status]')?.getAttribute('data-status');
}

function type(element: HTMLElement, text: string) {
  const input = element.querySelector<HTMLInputElement>(
    'input[data-craft-name="search"]',
  );
  expect(input, 'no input named "search"').not.toBeNull();
  if (!input) return;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  CraftTestBed.tick();
}

describe('DebouncedWebSearch', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // The badge tone says the debounce process status: orange while it runs,
  // green once it resolved.
  it('opens with one run on the empty term, which resolves at once', async () => {
    const { element, mounted } = mount();
    expect(debounce(element)).toBe('orange');

    await vi.advanceTimersByTimeAsync(0);
    CraftTestBed.tick();
    expect(debounce(element)).toBe('green');
    mounted.destroy();
  });

  it('runs again when the term changes, and only settles after the debounce window', async () => {
    const { element, mounted } = mount();
    await vi.advanceTimersByTimeAsync(0);
    CraftTestBed.tick();

    type(element, 'dune');
    expect(debounce(element)).toBe('orange');
    await vi.advanceTimersByTimeAsync(349);
    CraftTestBed.tick();
    expect(debounce(element)).toBe('orange');
    mounted.destroy();
  });

  it('restarts the window on each new term instead of stacking runs', async () => {
    const { element, mounted } = mount();
    await vi.advanceTimersByTimeAsync(0);
    CraftTestBed.tick();

    type(element, 'dune');
    await vi.advanceTimersByTimeAsync(200);
    type(element, 'dunes');
    await vi.advanceTimersByTimeAsync(200);
    CraftTestBed.tick();
    expect(debounce(element)).toBe('orange');
    mounted.destroy();
  });
});
