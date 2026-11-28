/**
 * Effect UI "Auth", the login page.
 *
 * Effect UI keeps the form in a `Validation` model, sends `SubmittedForm`, runs
 * a `SimulateAuthRequest` Command and emits `SignedIn` to its parent. Craft
 * declares the form's rules on the form state itself and hands the form's
 * submit to the sign-in mutation owned by the session. Nobody emits `SignedIn`:
 * the page reacts to the session appearing and leaves for the dashboard.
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
  afterRecomputation,
  asyncProcess,
  CraftFieldDirective,
  CraftRouter,
  cEmail,
  craftExpose,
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
import { type Credentials, EffectAuthSession } from './auth-session';

const email = fieldControl('email');
const password = fieldControl('password');

export const { EffectAuthLoginView, provideEffectAuthLoginView } =
  craftService(
    { name: 'effectAuthLoginView', providedIn: 'toProvide' },
    function* () {
      const { signIn, session } = yield* EffectAuthSession();
      const router = yield* CraftRouter(undefined, ({ navigate }) => ({
        navigate,
      }));

      const loginForm = yield* state(
        'loginForm',
        { email: '', password: '' } satisfies Credentials,
        insertForm(
          insertFormSubmit(signIn),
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
      yield* craftExpose('emailField', loginForm.form.selectEmail());
      yield* craftExpose('passwordField', loginForm.form.selectPassword());

      // Whoever has a session has nothing to do on this page: the session
      // appearing starts the way out.
      yield* asyncProcess('leaveWhenSignedIn', {
        method: afterRecomputation(session, (current) => current),
        loader: function* () {
          void router.navigate({ to: 'effect-ui/auth/dashboard' });
          return {};
        },
      });
    },
  );

const EffectAuthLogin = craftComponent(
  'EffectAuthLogin',
  { providers: [provideEffectAuthLoginView()] },
  () =>
    form(
      'auth-login',
      {
        class: example.card,
        *submit(event) {
          event.preventDefault();
          yield* EffectAuthLoginView.loginForm.form.submit();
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
          input('auth-email', {
            ...email.input,
            class: example.input,
            'data-exampleField': 'wide',
            type: 'email',
            placeholder: 'you@example.com',
          }).pipe(CraftFieldDirective(EffectAuthLoginView.emailField)),
        ]),
        div({ class: example.fieldset }, [
          label(
            { ...password.label, class: example.label, htmlFor: 'password' },
            'Password',
          ),
          input('auth-password', {
            ...password.input,
            class: example.input,
            'data-exampleField': 'wide',
            type: 'password',
            placeholder: 'Enter your password',
          }).pipe(CraftFieldDirective(EffectAuthLoginView.passwordField)),
        ]),
        ifNode('signInRejected', EffectAuthSession.signIn.errorMessage, () =>
          p(
            {
              class: example.text,
              'data-exampleText': 'error',
              role: 'alert',
            },
            EffectAuthSession.signIn.errorMessage,
          ),
        ),
        button(
          'auth-submit',
          {
            class: buttonUi.root,
            'data-variant': 'primary',
            type: 'submit',
            disabled: EffectAuthSession.signIn.isLoading,
          },
          ifNode(
            EffectAuthSession.signIn.isLoading,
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

export default EffectAuthLogin;
