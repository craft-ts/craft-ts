/**
 * The session of the Effect UI "Auth" example.
 *
 * Effect UI keeps a `SessionStore` behind two Commands (`SaveSession`,
 * `ClearSession`) and re-guards the route model every time the route or the
 * session changes. In Craft the session is the value of the sign-in mutation:
 * signing in writes it, signing out clears it, and nothing copies it into a
 * second state. The two guards below read it, and a route guard stays live
 * while its page is shown, so the session appearing or disappearing is enough
 * to move the user: no page navigates by hand.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/auth
 */
import {
  craftComputed,
  craftException,
  craftGen,
  craftService,
  craftSleep,
  mutation,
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

const noSession = (): Session | undefined => undefined;

/** The stand-in for the auth API: any email, with the password "password". */
function authenticate(email: string, password: string): Session | undefined {
  if (password !== 'password') return noSession();
  const [name] = email.split('@');
  return { userId: '1', email, name: name === '' ? email : (name ?? email) };
}

export const { DirectAuthSession } = craftService(
  { name: 'directAuthSession', providedIn: 'global' },
  function* () {
    yield* mutation(
      'session',
      {
        method: (credentials: NonNullable<ValidatedFormValue<Credentials>>) =>
          credentials,
        loader: function* ({ params }) {
          yield* craftSleep(1000, { owner: 'auth-sign-in' });
          return authenticate(params.email, params.password);
        },
      },
      function* ({ set, resource }) {
        return {
          signOut: () => set(noSession()),
          // A sign-in that answered without a session was refused.
          errorMessage: yield* craftComputed('errorMessage', function* () {
            const refused =
              (yield* resource.status()) === 'resolved' &&
              (yield* resource.value()) === undefined;
            return refused ? 'Invalid credentials' : '';
          }),
        };
      },
    );
  },
);

/** `canActivate` of every page that needs a session. */
export const directSignedInGuard = craftGen(function* () {
  const { session } = yield* DirectAuthSession();
  return (
    (yield* session.value()) ?? craftException({ _tag: 'NOT_AUTHENTICATED' })
  );
});

/** `canActivate` of the sign-in page: a session has nothing to do there. */
export const directGuestGuard = craftGen(function* () {
  const { session } = yield* DirectAuthSession();
  return (yield* session.value()) === undefined
    ? true
    : craftException({ _tag: 'ALREADY_SIGNED_IN' });
});
