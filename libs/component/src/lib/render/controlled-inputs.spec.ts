// @vitest-environment jsdom
import { craftSignal } from '@craft-ts/core';
import { describe, expect, it, vi } from 'vitest';
import { craftComponent } from '../component';
import { button, div, input, p } from '../hyperscript';
import { renderCraftComponent } from '../testing';

let names = 0;
const mount = (template: () => unknown) =>
  renderCraftComponent(
    craftComponent(`ControlledInputs${++names}`, template as never) as never,
  ) as Promise<{ element: HTMLElement; destroy(): void }>;

const type = (
  field: HTMLInputElement,
  value: string,
  init?: InputEventInit,
) => {
  field.value = value;
  field.dispatchEvent(new InputEvent('input', { bubbles: true, ...init }));
};

describe('controlled value / checked', () => {
  it('puts the state back when a handler refuses the edit', async () => {
    const text = craftSignal('12');
    const view = await mount(() =>
      input({
        type: 'text',
        value: () => text(),
        input: (event: Event) => {
          const next = (event.target as HTMLInputElement).value;
          if (/^\d*$/.test(next)) text.set(next);
        },
      }),
    );
    const field = view.element.querySelector('input')!;
    type(field, '12a');
    expect(text()).toBe('12');
    expect(field.value).toBe('12');
    type(field, '123');
    expect(field.value).toBe('123');
    view.destroy();
  });

  it('puts `checked` back when a handler refuses the change', async () => {
    const on = craftSignal(false);
    const allow = craftSignal(true);
    const view = await mount(() =>
      input({
        type: 'checkbox',
        checked: () => on(),
        change: (event: Event) => {
          if (allow()) on.set((event.target as HTMLInputElement).checked);
        },
      }),
    );
    const box = view.element.querySelector('input')!;
    box.click();
    expect(box.checked).toBe(true);
    allow.set(false);
    box.click();
    expect(on()).toBe(true);
    expect(box.checked).toBe(true);
    view.destroy();
  });

  it('leaves the text alone during an IME composition, then writes the state', async () => {
    const text = craftSignal('');
    const view = await mount(() =>
      input({
        type: 'text',
        value: () => text(),
        input: (event: Event) =>
          text.set((event.target as HTMLInputElement).value.toUpperCase()),
      }),
    );
    const field = view.element.querySelector('input')!;
    field.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true }),
    );
    type(field, 'ni', { isComposing: true });
    expect(text()).toBe('NI');
    expect(field.value).toBe('ni');
    field.dispatchEvent(
      new CompositionEvent('compositionend', { bubbles: true }),
    );
    expect(field.value).toBe('NI');
    view.destroy();
  });
});

describe('DOM event handlers', () => {
  it('publish the writes of one handler together', async () => {
    const a = craftSignal(0);
    const b = craftSignal(0);
    const renders = vi.fn();
    const view = await mount(() =>
      div([
        button(
          {
            click: () => {
              a.update((n) => n + 1);
              b.update((n) => n + 1);
            },
          },
          'x',
        ),
        p(() => {
          renders();
          return `${a()}-${b()}`;
        }),
      ]),
    );
    renders.mockClear();
    view.element.querySelector('button')!.click();
    expect(view.element.querySelector('p')!.textContent).toBe('1-1');
    expect(renders).toHaveBeenCalledTimes(1);
    view.destroy();
  });
});
