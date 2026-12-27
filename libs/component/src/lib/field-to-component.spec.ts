// @vitest-environment jsdom
/**
 * A form field reaches a component as an input: a directive does not apply to
 * a component call, and `directives` is refused there.
 */
import {
  CraftFieldDirective,
  insertForm,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
  type CraftFieldTree,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { craftComponent, div, input, type Input } from '../index';
import { renderCraftComponent } from './testing';

const Field = craftComponent(
  'RecipeField',
  function* (inputs: { readonly field: Input<CraftFieldTree<string>> }) {
    const field = yield* inputs.field();
    return input('control', { type: 'text' }).pipe(CraftFieldDirective(field));
  },
);

describe('a form field given to a component', () => {
  it('binds through a reader input', async () => {
    let written = () => '';
    const view = await renderCraftComponent(
      craftComponent('RecipeForm', function* () {
        const box = yield* state(
          'box',
          { a: 'Ada' },
          insertForm(insertSelectFormTree('a', insertNoopTypingAnchor)),
        );
        written = () => box.form.selectA().value();
        return div([
          Field({
            field: function* () {
              return box.form.selectA();
            },
          }),
        ]);
      }),
    );
    const control = view.nativeElement.querySelector('input')!;
    expect(control.value).toBe('Ada');
    control.value = 'Grace';
    control.dispatchEvent(new Event('input'));
    expect(written()).toBe('Grace');
    view.destroy();
  });
});

describe('directives on a component call', () => {
  it('does not compile, unless the component declares that input', () => {
    const Plain = craftComponent('RecipePlain', () => div('plain'));
    const Own = craftComponent(
      'RecipeOwn',
      (_inputs: { readonly directives: Input<string> }) => div('own'),
    );
    const calls = () => {
      // @ts-expect-error `directives` does nothing on a component call
      Plain({ directives: [] });
      Own({
        directives: function* () {
          return 'mine';
        },
      });
    };
    expect(calls).toBeTypeOf('function');
  });
});
