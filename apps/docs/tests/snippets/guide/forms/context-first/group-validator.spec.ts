// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region group-logic
import {
  craftComponent,
  div,
  fieldErrorNode,
  input,
  loadCraftComponent,
  p,
} from '@craft-ts/component';
import {
  CraftFieldDirective,
  craftException,
  craftExpose,
  craftService,
  cValidate,
  formAttributes,
  insertForm,
  selectFormTree,
  state,
  withProviders,
} from '@craft-ts/core';

const { Registration, provideRegistration } = craftService(
  { name: 'Registration', providedIn: 'toProvide' },
  function* () {
    const registration = yield* state(
      'registration',
      { credentials: { password: '', confirmation: '' } },
      insertForm(function* (form) {
        yield* selectFormTree(form, 'credentials', function* (group) {
          yield* formAttributes(group, {
            validators: [
              cValidate({
                name: 'passwordsMatch',
                validWhen: () =>
                  group.field.value().password ===
                  group.field.value().confirmation,
                exception: () =>
                  craftException({ _tag: 'passwordMismatch' }, undefined),
              }),
            ],
          });
        });
      }),
    );
    // Selecting registers the validator; exposing the group declares its case.
    const credentials = registration.form.selectCredentials();
    yield* craftExpose('credentials', credentials);
    yield* craftExpose('password', credentials.password);
    yield* craftExpose('confirmation', credentials.confirmation);
  },
);
// #endregion group-logic

// #region group-template
const RegistrationForm = craftComponent('RegistrationForm', function* () {
  // Yielding the service brings its group case into the component.
  yield* Registration();

  return div([
    input('password', { type: 'password' }).pipe(
      CraftFieldDirective(Registration.password),
    ),
    input('confirmation', { type: 'password' }).pipe(
      CraftFieldDirective(Registration.confirmation),
    ),
  ]).pipe(
    fieldErrorNode.exhaustive({
      credentials: {
        passwordMismatch: () => p('Passwords do not match.'),
      },
    }),
  );
}).pipe(withProviders(() => [provideRegistration()]));
// #endregion group-template

// #region group-boundary
const BaseRegistrationForm = craftComponent(
  'BaseRegistrationForm',
  function* () {
    yield* Registration();

    return div([
      input('password', { type: 'password' }).pipe(
        CraftFieldDirective(Registration.password),
      ),
      input('confirmation', { type: 'password' }).pipe(
        CraftFieldDirective(Registration.confirmation),
      ),
    ]);
  },
).pipe(withProviders(() => [provideRegistration()]));

const SafeRegistrationForm = BaseRegistrationForm.pipe(
  fieldErrorNode.exhaustive({
    credentials: {
      passwordMismatch: () => p('Passwords do not match.'),
    },
  }),
);
// #endregion group-boundary

describe('guide/forms/exceptions.md #group-logic', () => {
  it('keeps the group case as an obligation of the component', async () => {
    // @ts-expect-error credentials.passwordMismatch remains unhandled.
    loadCraftComponent(async () => BaseRegistrationForm);
    loadCraftComponent(async () => RegistrationForm);
    loadCraftComponent(async () => SafeRegistrationForm);

    for (const component of [RegistrationForm, SafeRegistrationForm]) {
      const rendered = await renderCraftComponent(component);
      expect(rendered.element.textContent).not.toContain('do not match');
      const password =
        rendered.element.querySelector<HTMLInputElement>('input');
      expect(password).not.toBeNull();
      if (password) password.value = 'secret';
      password?.dispatchEvent(new Event('input', { bubbles: true }));
      password?.dispatchEvent(new Event('blur', { bubbles: true }));
      await rendered.flush();
      expect(rendered.element.textContent).toContain('Passwords do not match.');
      rendered.destroy();
    }
  });
});
