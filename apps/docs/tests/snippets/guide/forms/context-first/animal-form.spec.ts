// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region animal-form
import {
  button,
  craftComponent,
  fieldErrorNode,
  form,
  ifNode,
  input,
  label,
  p,
} from '@craft-ts/component';
import {
  cEmail,
  cRequired,
  CraftFieldDirective,
  craftException,
  formAttributes,
  insertForm,
  insertFormSubmit,
  mutation,
  selectFormTree,
  state,
  type ValidatedFormValue,
} from '@craft-ts/core';

type Animal = { name: string; email: string };

export const AnimalForm = craftComponent('AnimalForm', function* () {
  const saveAnimal = yield* mutation('saveAnimal', {
    method: (value: NonNullable<ValidatedFormValue<Animal>>) => value,
    loader: ({ params }) =>
      params.email.endsWith('@taken.test')
        ? craftException({ _tag: 'EMAIL_ALREADY_USED' }, { field: 'email' })
        : params,
  });

  const animal = yield* state(
    'animal',
    { name: '', email: '' } satisfies Animal,
    insertForm(function* (form) {
      yield* selectFormTree(form, 'name', function* (name) {
        yield* formAttributes(name, { validators: [cRequired()] });
      });
      yield* selectFormTree(form, 'email', function* (email) {
        yield* formAttributes(email, {
          validators: [cRequired(), cEmail()],
        });
      });
    }, insertFormSubmit(saveAnimal)),
  );

  return form(
    'animal-form',
    {
      *submit(event) {
        event.preventDefault();
        yield* animal.form.submit();
      },
    },
    [
      label({ htmlFor: 'animal-name' }, 'Name'),
      input('animal-name', { id: 'animal-name' })
        .pipe(CraftFieldDirective(animal.form.selectName()))
        .pipe(
          fieldErrorNode.exhaustive({
            required: () => p('Name is required.'),
          }),
        ),
      label({ htmlFor: 'animal-email' }, 'Email'),
      input('animal-email', { id: 'animal-email', type: 'email' })
        .pipe(CraftFieldDirective(animal.form.selectEmail()))
        .pipe(
          fieldErrorNode.exhaustive({
            required: () => p('Email is required.'),
            email: () => p('Enter a valid email.'),
          }),
        ),
      button(
        'animal-submit',
        { type: 'submit', disabled: animal.form.submitting },
        'Save',
      ),
      ifNode(saveAnimal.hasException, () =>
        p('The server rejected this animal.'),
      ),
    ],
  );
});
// #endregion animal-form

describe('guide/forms/index.md #animal-form', () => {
  it('shows the field errors on submit, then submits a valid value', async () => {
    const rendered = await renderCraftComponent(AnimalForm);
    const element = rendered.element;
    const text = () => element.textContent ?? '';
    const submit = async () => {
      const target = element.matches('form')
        ? element
        : element.querySelector('form');
      target?.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
      await rendered.flush();
    };
    const type = async (selector: string, value: string) => {
      const control = element.querySelector<HTMLInputElement>(selector);
      expect(control).not.toBeNull();
      if (control) control.value = value;
      control?.dispatchEvent(new Event('input', { bubbles: true }));
      await rendered.flush();
    };

    await submit();
    expect(text()).toContain('Name is required.');
    expect(text()).toContain('Email is required.');

    await type('#animal-name', 'Rex');
    await type('#animal-email', 'rex@taken.test');
    expect(text()).not.toContain('is required.');

    await submit();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await rendered.flush();
    expect(text()).toContain('The server rejected this animal.');
    rendered.destroy();
  });
});
