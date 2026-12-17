// @vitest-environment jsdom
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { mountCraftComponent } from '@craft-ts/component';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EffectCounter from './counter';

function mount() {
  const element = document.createElement('div');
  document.body.append(element);
  const mounted = mountCraftComponent(
    EffectCounter,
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
  return element.querySelector('[role="status"]')?.textContent;
}

async function elapse(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  CraftTestBed.tick();
}

describe('EffectCounter', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts at 0, with nothing reacting to a delay that has not run', async () => {
    const { element, mounted } = mount();
    click(element, 'increment');
    await elapse(0);

    expect(value(element)).toBe('1');
    mounted.destroy();
  });

  it('goes back to 0 only when the delay ends', async () => {
    const { element, mounted } = mount();
    click(element, 'increment');
    click(element, 'increment');
    click(element, 'reset-after-delay');
    expect(button(element, 'reset-after-delay').disabled).toBe(true);

    await elapse(999);
    expect(value(element)).toBe('2');
    await elapse(1);
    expect(value(element)).toBe('0');
    expect(button(element, 'reset-after-delay').disabled).toBe(false);
    mounted.destroy();
  });

  it('does not reset early on the second run: the run starting is not the delay ending', async () => {
    const { element, mounted } = mount();
    click(element, 'reset-after-delay');
    await elapse(1000);
    click(element, 'increment');
    click(element, 'reset-after-delay');
    await elapse(500);

    expect(value(element)).toBe('1');
    await elapse(500);
    expect(value(element)).toBe('0');
    mounted.destroy();
  });

  it('adds one per second while auto-counting, the first tick after one period', async () => {
    const { element, mounted } = mount();
    click(element, 'auto-count');
    expect(value(element)).toBe('0');
    await elapse(1000);
    expect(value(element)).toBe('1');
    click(element, 'auto-count');
    await elapse(3000);
    expect(value(element)).toBe('1');
    mounted.destroy();
  });
});
