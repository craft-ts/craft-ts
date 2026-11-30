/**
 * Effect UI "Auth", the login page.
 *
 * Effect UI keeps the form in a `Validation` model, sends `SubmittedForm`, runs
 * a `SimulateAuthRequest` Command and emits `SignedIn` to its parent. Craft
 * declares the form's rules on the form state itself and hands the form's
 * submit to the sign-in mutation owned by the session. Nobody emits `SignedIn`
 * and the page never navigates: its route only admits guests, so the session
 * appearing is what sends the user to the dashboard.
 */
import {
  button,
  craftComponent,
  div,
  fieldControl,
  fieldErrorNode,
  form,
  heading,
  ifNode,
  input,
  label,
  p,
} from '@craft-ts/component';
import {
  CraftFieldDirective,
  cEmail,
  craftService,
  cRequired,
  insertForm,
  insertFormAttributes,
  insertFormSubmit,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { example } from '../shared/example.style';
import { type Credentials, DirectAuthSession } from './auth-session';

const email = fieldControl('email');
const password = fieldControl('password');

export const { DirectAuthLoginView, provideDirectAuthLoginView } =
  craftService(
    { name: 'directAuthLoginView', providedIn: 'toProvide' },
    function* () {
      const { session } = yield* DirectAuthSession();

      yield* state(
        'loginForm',
        { email: '', password: '' } satisfies Credentials,
        insertForm(
          insertFormSubmit(session),
          insertSelectFormTree(
            'email',
            insertNoopTypingAnchor,
            insertFormAttributes(() => ({
              validators: [cRequired(), cEmail()],
            })),
          ),
          insertSelectFormTree(
            'password',
            insertNoopTypingAnchor,
            insertFormAttributes(() => ({ validators: [cRequired()] })),
          ),
        ),
      );
    },
  );

const DirectAuthLogin = craftComponent(
  'DirectAuthLogin',
  { providers: [provideDirectAuthLoginView()] },
  () =>
    form('direct-auth-login',
      {
        class: example.card,
        *submit(event) {
          event.preventDefault();
          yield* DirectAuthLoginView.loginForm.form.submit();
        },
      },
      [
        heading({ class: example.title }, 'Sign in'),
        p(
          { class: example.text, 'data-exampleText': 'muted' },
          'Hint: use any email with the password "password".',
        ),
        div({ class: example.fieldset }, [
          label(
            { ...email.label, class: example.label, htmlFor: 'email' },
            'Email',
          ),
          input('direct-auth-email', {
            ...email.input,
            class: example.input,
            'data-exampleField': 'wide',
            type: 'email',
            placeholder: 'you@example.com',
          }).pipe(CraftFieldDirective(DirectAuthLoginView.loginForm.form.selectEmail)),
        ]),
        div({ class: example.fieldset }, [
          label(
            { ...password.label, class: example.label, htmlFor: 'password' },
            'Password',
          ),
          input('direct-auth-password', {
            ...password.input,
            class: example.input,
            'data-exampleField': 'wide',
            type: 'password',
            placeholder: 'Enter your password',
          }).pipe(CraftFieldDirective(DirectAuthLoginView.loginForm.form.selectPassword)),
        ]),
        ifNode('signInRejected', DirectAuthSession.session.errorMessage, () =>
          p(
            {
              class: example.text,
              'data-exampleText': 'error',
              role: 'alert',
            },
            DirectAuthSession.session.errorMessage,
          ),
        ),
        button('direct-auth-submit',
          {
            class: buttonUi.root,
            'data-variant': 'primary',
            type: 'submit',
            disabled: DirectAuthSession.session.isLoading,
          },
          ifNode(
            DirectAuthSession.session.isLoading,
            () => 'Signing in...',
            () => 'Sign in',
          ),
        ),
      ],
    ).pipe(
      fieldErrorNode.exhaustive({
        email: {
          required: () =>
            p(
              { class: example.text, 'data-exampleText': 'error' },
              'Email is required.',
            ),
          email: () =>
            p(
              { class: example.text, 'data-exampleText': 'error' },
              'Please enter a valid email.',
            ),
        },
        password: {
          required: () =>
            p(
              { class: example.text, 'data-exampleText': 'error' },
              'Password is required.',
            ),
        },
      }),
    ),
);

export default DirectAuthLogin;
