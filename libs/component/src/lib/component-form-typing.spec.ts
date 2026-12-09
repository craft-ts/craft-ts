// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  CraftFieldDirective,
  craftException,
  insertForm,
  insertFormAttributes,
  insertFormSubmit,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  mutation,
  state,
  cRequired,
} from '@craft-ts/core';
import { button, craftComponent, div, input, p } from '../index';
import { renderCraftComponent } from './testing';

async function type(view: any, value: string) {
  const el = view.element.querySelector('input') as HTMLInputElement;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  await view.flush();
}

describe('form declared in a component', () => {
  it('updates the state when typing in a root field', async () => {
    const Form = craftComponent('TypingForm', function* () {
      const name = yield* state(
        'name',
        'Ada',
        insertForm(insertFormAttributes(() => ({ validators: [cRequired()] }))),
      );
      return div([
        input('TypingInput', {}).pipe(CraftFieldDirective(name.form)),
        p(function* () {
          return `value:${yield* name()}`;
        }),
      ]);
    });
    const view = await renderCraftComponent(Form);
    await view.flush();
    expect(view.element.textContent).toContain('value:Ada');
    await type(view, 'Grace');
    expect(view.element.textContent).toContain('value:Grace');
  });

  it('updates the state when typing in a tree field', async () => {
    const Form = craftComponent('TypingTreeForm', function* () {
      const user = yield* state(
        'user',
        { name: 'Ada' },
        insertForm(
          insertSelectFormTree('name', insertNoopTypingAnchor),
        ),
      );
      return div([
        input('TypingTreeInput', {}).pipe(
          CraftFieldDirective(user.form.selectName()),
        ),
        p(function* () {
          return `value:${(yield* user()).name}`;
        }),
      ]);
    });
    const view = await renderCraftComponent(Form);
    await view.flush();
    await type(view, 'Grace');
    expect(view.element.textContent).toContain('value:Grace');
  });

  it('reads the submit members of a form with yield*', async () => {
    const Form = craftComponent('SubmitReadsForm', function* () {
      const save = yield* mutation('save', {
        method: (value: { name: string }) => value,
        loader: async () => craftException({ _tag: 'TAKEN' }, { name: 'Ada' }),
      });
      const user = yield* state(
        'user',
        { name: 'Ada' },
        insertForm(insertFormSubmit(save)),
      );
      return div([
        button(
          'SubmitButton',
          {
            type: 'button',
            disabled: user.form.submitting,
            *click() {
              yield* user.form.submit();
            },
          },
          'Save',
        ),
        p(function* () {
          const exceptions = yield* user.form.submitExceptions();
          const has = yield* user.form.hasSubmitExceptions();
          const submitting = yield* user.form.submitting();
          return `exceptions:${exceptions.length} has:${has} submitting:${submitting}`;
        }),
      ]);
    });
    const view = await renderCraftComponent(Form);
    await view.flush();
    expect(view.element.textContent).toContain(
      'exceptions:0 has:false submitting:false',
    );
    expect(view.element.querySelector('button')?.disabled).toBe(false);
    view.element.querySelector('button')?.click();
    await view.flush();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await view.flush();
    expect(view.element.textContent).toContain('exceptions:1 has:true');
  });
});
