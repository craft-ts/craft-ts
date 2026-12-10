// @vitest-environment jsdom
import { mountCraftComponent } from '@craft-ts/component';
import {
  CraftInjector,
  provideCraftTemporalRuntime,
  VirtualCraftTemporalRuntime,
} from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, QUIET_MS } from './undo-redo-model';
import { UndoRedoPage } from './undo-redo-page';

let clock: VirtualCraftTemporalRuntime;
let element: HTMLElement;
let mounted: { destroy(): void };

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  clock = new VirtualCraftTemporalRuntime(0);
  CraftTestBed.configureTestingModule({
    providers: [provideCraftTemporalRuntime(clock)],
  });
  element = document.createElement('div');
  document.body.append(element);
  mounted = mountCraftComponent(
    UndoRedoPage,
    element,
    CraftTestBed.inject(CraftInjector),
  );
  CraftTestBed.tick();
});

afterEach(() => {
  mounted.destroy();
  document.body.replaceChildren();
});

const field = () => element.querySelector<HTMLTextAreaElement>('textarea');
const status = () =>
  element.querySelector('[data-testid="burst-status"]')?.textContent ?? '';
const list = (id: 'past-list' | 'future-list') =>
  [...element.querySelectorAll<HTMLElement>(`[data-testid="${id}"] li`)].map(
    (item) => item.textContent,
  );

function type(value: string) {
  const input = field();
  expect(input).not.toBeNull();
  if (input) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  CraftTestBed.tick();
}

function press(name: 'undo' | 'redo') {
  element
    .querySelector<HTMLButtonElement>(`button[data-craft-name="${name}"]`)
    ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  CraftTestBed.tick();
}

async function wait(ms: number) {
  await clock.advanceBy(ms);
  CraftTestBed.tick();
}

describe('UndoRedoPage', () => {
  it('groups keystrokes that follow each other into one entry', async () => {
    type('a');
    expect(status()).toContain('editing');
    await wait(300);
    type('ab');
    await wait(300);
    type('abc');

    await wait(QUIET_MS - 1);
    expect(status()).toContain('editing');
    await wait(1);
    expect(status()).toContain('idle');

    expect(list('past-list')).toEqual(['∅']);
    expect(list('future-list')).toEqual([]);
    expect(field()?.value).toBe('abc');
  });

  it('undo restores the entry before the burst, redo brings it back', async () => {
    type('abc');
    await wait(QUIET_MS);
    type('abcd');
    await wait(QUIET_MS);
    expect(list('past-list')).toEqual(['∅', 'abc']);

    press('undo');
    expect(field()?.value).toBe('abc');
    expect(list('past-list')).toEqual(['∅']);
    expect(list('future-list')).toEqual(['abcd']);

    press('redo');
    expect(field()?.value).toBe('abcd');
    expect(list('past-list')).toEqual(['∅', 'abc']);
    expect(list('future-list')).toEqual([]);
  });

  it('undo ends a burst still in progress, the next keystroke opens a new entry', async () => {
    type('abc');
    await wait(QUIET_MS);
    type('abcd');
    expect(status()).toContain('editing');

    press('undo');
    expect(status()).toContain('idle');
    expect(field()?.value).toBe('abc');

    type('abcx');
    expect(list('past-list')).toEqual(['∅', 'abc']);
    expect(list('future-list')).toEqual([]);
  });

  it('a new edit after an undo clears the redo stack', async () => {
    type('abc');
    await wait(QUIET_MS);
    type('abcd');
    await wait(QUIET_MS);
    press('undo');
    expect(list('future-list')).toEqual(['abcd']);

    type('abx');
    expect(list('future-list')).toEqual([]);
    expect(field()?.value).toBe('abx');
  });

  it('keeps only the last HISTORY_LIMIT entries of the past stack', async () => {
    for (let index = 1; index <= HISTORY_LIMIT + 5; index += 1) {
      type(`v${index}`);
      await wait(QUIET_MS);
    }

    const past = list('past-list');
    expect(past).toHaveLength(HISTORY_LIMIT);
    expect(past[0]).toBe('v5');
    expect(past.at(-1)).toBe(`v${HISTORY_LIMIT + 4}`);
  });
});
