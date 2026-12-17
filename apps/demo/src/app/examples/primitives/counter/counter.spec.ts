// @vitest-environment jsdom
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { mountCraftComponent } from '@craft-ts/component';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Counter from './counter';

function mount() {
  const element = document.createElement('div');
  document.body.append(element);
  const mounted = mountCraftComponent(
    Counter,
    element,
    CraftTestBed.inject(CraftInjector),
  );
  CraftTestBed.tick();
  return { element, mounted };
}

function button(element: HTMLElement, name: string) {
  const found = element.querySelector<HTMLButtonElement>(
    `button[data-craft-name="${name}"]`,
  );
  expect(found, `no button named "${name}"`).not.toBeNull();
  return found as HTMLButtonElement;
}

function click(element: HTMLElement, name: string) {
  button(element, name).dispatchEvent(
    new MouseEvent('click', { bubbles: true }),
  );
  CraftTestBed.tick();
}

function value(element: HTMLElement) {
  return element.querySelector('[data-testid="counter-value"]')?.textContent;
}

async function elapse(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  CraftTestBed.tick();
}

describe('Counter', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts at 0 and enabled: no reaction runs for what a stream has not produced yet', async () => {
    const { element, mounted } = mount();
    await elapse(0);

    expect(value(element)).toBe('0');
    expect(button(element, 'counter-reset').disabled).toBe(false);
    mounted.destroy();
  });

  it('resets to 0 one second after the request, and only then frees the button', async () => {
    const { element, mounted } = mount();
    click(element, 'counter-add');
    click(element, 'counter-add');
    expect(value(element)).toBe('2');

    click(element, 'counter-reset');
    expect(button(element, 'counter-reset').disabled).toBe(true);
    await elapse(999);
    expect(value(element)).toBe('2');
    expect(button(element, 'counter-reset').disabled).toBe(true);

    await elapse(1);
    expect(value(element)).toBe('0');
    expect(button(element, 'counter-reset').disabled).toBe(false);
    mounted.destroy();
  });

  it('resets again on the next request: a second completion is a new event', async () => {
    const { element, mounted } = mount();
    click(element, 'counter-reset');
    await elapse(1000);
    click(element, 'counter-add');
    click(element, 'counter-reset');
    await elapse(1000);

    expect(value(element)).toBe('0');
    expect(button(element, 'counter-reset').disabled).toBe(false);
    mounted.destroy();
  });

  it('counts one per second while auto-counting, and stops when toggled off', async () => {
    const { element, mounted } = mount();
    click(element, 'counter-auto-count');
    expect(value(element)).toBe('0');
    await elapse(1000);
    expect(value(element)).toBe('1');
    await elapse(1000);
    expect(value(element)).toBe('2');

    click(element, 'counter-auto-count');
    await elapse(3000);
    expect(value(element)).toBe('2');
    mounted.destroy();
  });
});
