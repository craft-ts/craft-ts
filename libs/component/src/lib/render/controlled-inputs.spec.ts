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

describe('controlled text across the event orders of a composition', () => {
  const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const compose = (field: HTMLInputElement, type: 'start' | 'end') =>
    field.dispatchEvent(
      new CompositionEvent(`composition${type}`, { bubbles: true }),
    );

  // Firefox's last `input`: the text is already in the field, so the event must
  // not write it again, which would hide its loss.
  const lastInput = (field: HTMLInputElement) =>
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));

  const mountField = async (
    accept: (next: string) => string | undefined = (next) => next,
  ) => {
    const text = craftSignal('');
    const view = await mount(() =>
      input({
        type: 'text',
        value: () => text(),
        input: (event: Event) => {
          const next = accept((event.target as HTMLInputElement).value);
          if (next !== undefined) text.set(next);
        },
      }),
    );
    return { text, view, field: view.element.querySelector('input')! };
  };

  it('keeps the text when `compositionend` precedes the only `input` (Firefox)', async () => {
    const { text, view, field } = await mountField();
    compose(field, 'start');
    field.value = 'ê';
    compose(field, 'end');
    lastInput(field);
    expect(text()).toBe('ê');
    expect(field.value).toBe('ê');
    await nextTask();
    expect(field.value).toBe('ê');
    view.destroy();
  });

  it('keeps the final text over the one of an earlier `input` (Firefox)', async () => {
    const { text, view, field } = await mountField();
    compose(field, 'start');
    type(field, 'か', { isComposing: true });
    field.value = '火';
    compose(field, 'end');
    lastInput(field);
    expect(text()).toBe('火');
    expect(field.value).toBe('火');
    view.destroy();
  });

  it('keeps the text when the last `input` precedes `compositionend` (Chromium)', async () => {
    const { text, view, field } = await mountField();
    compose(field, 'start');
    type(field, 'か', { isComposing: true });
    type(field, '火', { isComposing: true });
    compose(field, 'end');
    await nextTask();
    expect(text()).toBe('火');
    expect(field.value).toBe('火');
    view.destroy();
  });

  it.each([
    ['Firefox', false],
    ['Chromium', true],
  ])(
    'writes a transformed value once the composition is read (%s order)',
    async (_browser, inputFirst) => {
      const { text, view, field } = await mountField((next) =>
        next.toUpperCase(),
      );
      compose(field, 'start');
      type(field, 'n', { isComposing: true });
      field.value = 'ni';
      if (inputFirst) type(field, 'ni', { isComposing: true });
      compose(field, 'end');
      if (!inputFirst) lastInput(field);
      expect(text()).toBe('NI');
      expect(field.value).toBe('NI');
      view.destroy();
    },
  );

  it.each([
    ['Firefox', false],
    ['Chromium', true],
  ])(
    'puts the state back over a refused composition (%s order)',
    async (_browser, inputFirst) => {
      const { text, view, field } = await mountField((next) =>
        /^\d*$/.test(next) ? next : undefined,
      );
      compose(field, 'start');
      field.value = 'ê';
      if (inputFirst) type(field, 'ê', { isComposing: true });
      compose(field, 'end');
      if (!inputFirst) lastInput(field);
      expect(text()).toBe('');
      expect(field.value).toBe('');
      view.destroy();
    },
  );

  it('writes a state changed from outside when no `input` follows', async () => {
    const { text, view, field } = await mountField();
    compose(field, 'start');
    field.value = 'ni';
    text.set('reset');
    compose(field, 'end');
    expect(field.value).toBe('ni');
    await Promise.resolve();
    expect(field.value).toBe('ni');
    await nextTask();
    expect(field.value).toBe('reset');
    view.destroy();
  });

  it('cancels the pending write when a new composition starts', async () => {
    const { view, field } = await mountField();
    compose(field, 'start');
    field.value = '火';
    compose(field, 'end');
    compose(field, 'start');
    await nextTask();
    expect(field.value).toBe('火');
    view.destroy();
  });

  it('writes nothing once destroyed while waiting', async () => {
    const { view, field } = await mountField();
    compose(field, 'start');
    field.value = '火';
    compose(field, 'end');
    view.destroy();
    await nextTask();
    expect(field.value).toBe('火');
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
