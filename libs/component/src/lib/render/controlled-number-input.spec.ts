// @vitest-environment jsdom
import { craftSignal } from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { craftComponent } from '../component';
import { input } from '../hyperscript';
import { renderCraftComponent } from '../testing';

let names = 0;
const mountNumber = async (
  value: () => unknown,
  onInput: (field: HTMLInputElement) => void,
) => {
  const view = (await renderCraftComponent(
    craftComponent(`ControlledNumber${++names}`, (() =>
      input({
        type: 'number',
        value: () => value(),
        input: (event: Event) => onInput(event.target as HTMLInputElement),
      })) as never) as never,
  )) as { element: HTMLElement; destroy(): void };
  return { view, field: view.element.querySelector('input')! };
};

/**
 * What a browser does while `1.` or `-` is on screen: `value` reads '' and any
 * write to it, even of '', erases the text. jsdom cannot show that text, so the
 * writes are counted.
 */
const watchWrites = (field: HTMLInputElement) => {
  const native = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!;
  const writes: unknown[] = [];
  Object.defineProperty(field, 'value', {
    configurable: true,
    get: () => native.get!.call(field),
    set: (next: unknown) => {
      writes.push(next);
      native.set!.call(field, next);
    },
  });
  return {
    writes,
    typed: (shown: string) => {
      native.set!.call(field, shown);
      field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    },
  };
};

describe('controlled number input', () => {
  it('does not write back the value the field already holds', async () => {
    const text = craftSignal('1');
    const { view, field } = await mountNumber(
      () => text(),
      (target) => text.set(target.value),
    );
    const { writes, typed } = watchWrites(field);
    typed('');
    expect(text()).toBe('');
    expect(writes).toEqual([]);
    view.destroy();
  });

  it('keeps the text of a number that the state spells otherwise', async () => {
    const amount = craftSignal(1);
    const { view, field } = await mountNumber(
      () => amount(),
      (target) => amount.set(Number(target.value)),
    );
    const { writes, typed } = watchWrites(field);
    typed('1.0');
    typed('1e3');
    expect(amount()).toBe(1000);
    expect(writes).toEqual([]);
    view.destroy();
  });

  it('leaves the focused field alone while its text is not a number yet', async () => {
    const amount = craftSignal(0);
    const { view, field } = await mountNumber(
      () => amount(),
      (target) => amount.set(Number(target.value)),
    );
    document.body.append(view.element);
    field.focus();
    Object.defineProperty(field, 'validity', {
      configurable: true,
      get: () => ({ badInput: true }),
    });
    const { writes, typed } = watchWrites(field);
    typed('');
    expect(writes).toEqual([]);
    view.destroy();
    view.element.remove();
  });

  it('still writes a value the state decides', async () => {
    const amount = craftSignal(12);
    const { view, field } = await mountNumber(
      () => amount(),
      () => undefined,
    );
    amount.set(3);
    await Promise.resolve();
    expect(field.value).toBe('3');
    field.value = '30';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(field.value).toBe('3');
    view.destroy();
  });
});
