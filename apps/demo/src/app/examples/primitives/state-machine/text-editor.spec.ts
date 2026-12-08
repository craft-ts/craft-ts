// @vitest-environment jsdom
import { CraftInjector } from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { mountCraftComponent } from '@craft-ts/component';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import TextEditorStateMachine from './text-editor';

function mount() {
  const element = document.createElement('div');
  document.body.append(element);
  const mounted = mountCraftComponent(
    TextEditorStateMachine,
    element,
    CraftTestBed.inject(CraftInjector),
  );
  CraftTestBed.tick();

  return { element, mounted };
}

function click(element: HTMLElement, name: string) {
  const button = element.querySelector<HTMLButtonElement>(
    `button[data-craft-name="${name}"]`,
  );
  expect(button, `no button named "${name}"`).not.toBeNull();
  button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  CraftTestBed.tick();
}

function type(element: HTMLElement, value: string) {
  const input = element.querySelector<HTMLInputElement>(
    'input[data-craft-name="text-input"]',
  );
  expect(input).not.toBeNull();
  if (input) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  CraftTestBed.tick();
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('TextEditorStateMachine', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
  });

  it('commits a changed value and cancels a later draft', () => {
    const { element, mounted } = mount();

    click(element, 'text-edit');
    type(element, 'Hello');
    click(element, 'text-commit');

    expect(element.textContent).toContain('Committed value: Hello');
    expect(element.textContent).toContain('Current value: Hello');

    click(element, 'text-edit');
    type(element, 'Hello world');
    click(element, 'text-cancel');

    expect(element.textContent).toContain('Committed value: Hello');
    expect(element.textContent).toContain('Current value: Hello');

    mounted.destroy();
  });
});
