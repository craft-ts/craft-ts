// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createBrowserDomAdapter } from '../host/craft-dom';
import { CraftInjector } from '../host/craft-compat';
import { CraftTestBed } from '../host/craft-test-bed';
import { craftField } from './craft-field';
import { bindCraftField } from './craft-field.directive';

function bind<Value>(initial: Value) {
  const element = document.createElement('input');
  element.type = 'number';
  const model = CraftTestBed.runInCraftContext(() => {
    const field = craftField(initial);
    bindCraftField(
      element,
      field,
      createBrowserDomAdapter(document),
      CraftTestBed.inject(CraftInjector),
    );
    return field;
  });
  /**
   * What the browser reports after a key: the value is empty while the text on
   * screen is not a number yet (`-`, `1.`, `1e`).
   */
  const report = (...values: readonly string[]) => {
    for (const value of values) {
      element.value = value;
      element.dispatchEvent(new Event('input'));
      CraftTestBed.tick();
    }
  };
  return { element, model, report };
}

describe('CraftFieldDirective on a number input', () => {
  it.each([
    [['', '-5'], -5],
    [['1', '', '1.5'], 1.5],
    [['1', '', '1e3'], 1000],
  ])('stores a number after %j', (typed, expected) => {
    const { model, report } = bind<number | string>(0);

    report(...typed);

    expect(model.value()).toBe(expected);
  });

  it('empties the field, then stores a number again', () => {
    const { model, report } = bind<number | string>(12);

    report('');
    expect(model.value()).toBe('');

    report('3');
    expect(model.value()).toBe(3);
  });

  it('keeps null as the empty value of a field that started with it', () => {
    const { model, report } = bind<number | null>(null);

    report('', '-5');
    expect(model.value()).toBe(-5);
  });

  it('keeps storing strings in a field that holds a string', () => {
    const { model, report } = bind('');

    report('', '-5');

    expect(model.value()).toBe('-5');
  });

  it('follows the type a program gives the field', () => {
    const { model, report } = bind<number | string>('1');

    model.set(2);
    CraftTestBed.tick();
    report('', '-5');

    expect(model.value()).toBe(-5);
  });

  it.each(['1e3', '1.50', '-0'])(
    'leaves %s on screen while it is typed',
    (text) => {
      const { element, report } = bind<number | string>(0);

      report(text);

      expect(element.value).toBe(text);
    },
  );
});
