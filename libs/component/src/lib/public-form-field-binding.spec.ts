// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  CraftFieldDirective,
  cRequired,
  insertForm,
  insertFormAttributes,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
} from '@craft-ts/core';
import { craftComponent, div, input, p } from '../index';
import { renderCraftComponent } from './testing';

describe('a field of a public form, bound in a component', () => {
  it('writes the input value back and reads its members', async () => {
    const Login = craftComponent('PublicFormLogin', function* () {
      const login = yield* state(
        'login',
        { email: 'a@b.c' },
        insertForm(
          insertSelectFormTree(
            'email',
            insertNoopTypingAnchor,
            insertFormAttributes(() => ({ validators: [cRequired()] })),
          ),
        ),
      );
      // Validators register the first time the sub-form is selected.
      login.form.selectEmail();
      return div([
        input('PublicEmail', {}).pipe(CraftFieldDirective(login.form.email)),
        p(function* () {
          return `value=${yield* login.form.email.value()}`;
        }),
        p(function* () {
          return `errors=${(yield* login.form.email.errors()).length}`;
        }),
      ]);
    });

    const view = await renderCraftComponent(Login);
    await view.flush();
    const field = view.element.querySelector<HTMLInputElement>('input');
    if (!field) throw new Error('the field is not rendered');
    expect(field.value).toBe('a@b.c');
    expect(view.element.textContent).toContain('value=a@b.cerrors=0');

    field.value = '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await view.flush();

    expect(view.element.textContent).toContain('value=errors=1');
  });
});
