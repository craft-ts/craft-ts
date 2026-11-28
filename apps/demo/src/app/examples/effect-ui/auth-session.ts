/**
 * The session of the Effect UI "Auth" example.
 *
 * Effect UI keeps a `SessionStore` behind two Commands (`SaveSession`,
 * `ClearSession`) and re-guards the route model every time the route or the
 * session changes. In Craft the session is one global `state`, written only by
 * the sign-in `mutation` that lives next to it, and the guard is a plain
 * `craftGen` any route can put in `canActivate`: no route model to rebuild, no
 * page to redirect by hand.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/auth
 */
import {
  afterRecomputation,
  craftComputed,
  craftException,
  craftGen,
  craftService,
  craftSleep,
  mutation,
  state,
  type ValidatedFormValue,
} from '@craft-ts/core';

export type Credentials = {
  email: string;
  password: string;
};

export type Session = {
  readonly userId: string;
  readonly email: string;
  readonly name: string;
};

// One object shape for both outcomes: a union of results defeats the loader's
// inference.
type SignInResult = {
  readonly ok: boolean;
  readonly session: Session;
  readonly error: string;
};

const GUEST: Session = { userId: '', email: '', name: '' };
const noSession = (): Session | undefined => undefined;

/** The stand-in for the auth API: any email, with the password "password". */
function authenticate(email: string, password: string): SignInResult {
  if (password !== 'password') {
    return { ok: false, session: GUEST, error: 'Invalid credentials' };
  }
  const [name] = email.split('@');
  return {
    ok: true,
    session: { userId: '1', email, name: name === '' ? email : (name ?? email) },
    error: '',
  };
}

export const { EffectAuthSession } = craftService(
  { name: 'effectAuthSession', providedIn: 'global' },
  function* () {
    const signIn = yield* mutation(
      'signIn',
      {
        method: (credentials: NonNullable<ValidatedFormValue<Credentials>>) =>
          credentials,
        loader: function* ({ params }) {
          yield* craftSleep(1000, { owner: 'auth-sign-in' });
          return authenticate(params.email, params.password);
        },
      },
      function* ({ resource }) {
        return {
          errorMessage: yield* craftComputed('errorMessage', function* () {
            return (yield* resource.value())?.error ?? '';
          }),
        };
      },
    );

    yield* state('session', noSession(), ({ set, update }) => ({
      signOut: () => set(noSession()),
      // A successful sign-in is the only way a session appears.
      startOnSignIn: afterRecomputation(signIn.value, (result) =>
        update((current) => (result?.ok ? result.session : current)),
      ),
    }));
  },
);

/** `canActivate` of every page that needs a session. */
export const effectAuthGuard = craftGen(function* () {
  const { session } = yield* EffectAuthSession();
  const current = yield* session();
  return current ?? craftException({ _tag: 'NOT_AUTHENTICATED' });
});
