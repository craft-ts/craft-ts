/**
 * The session of the Effect UI "Auth" example.
 *
 * Effect UI keeps a `SessionStore` behind two Commands (`SaveSession`,
 * `ClearSession`) and re-guards the route model every time the route or the
 * session changes. In Craft the session has its own state. A successful
 * sign-in supplies its value, signing out clears it, and live route guards
 * react to both transitions.
 *
 * Source: https://github.com/Effect-TS/ui/tree/main/examples/auth
 */
import {
  craftComputed,
  craftException,
  craftGen,
  craftService,
  craftSleep,
  insertStatePipe,
  insertStateReactOnMutation,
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

const noSession = (): Session | undefined => undefined;

/** The stand-in for the auth API: any email, with the password "password". */
function authenticate(email: string, password: string): Session | undefined {
  if (password !== 'password') return noSession();
  const [name] = email.split('@');
  return { userId: '1', email, name: name === '' ? email : (name ?? email) };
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
          // A sign-in that answered without a session was refused.
          errorMessage: yield* craftComputed('errorMessage', function* () {
            return yield* resource.matchStatus({
              loading: () => '',
              resolved: function* () {
                return (yield* resource.value()) === undefined
                  ? 'Invalid credentials'
                  : '';
              },
              otherwise: () => '',
            });
          }),
        };
      },
    );
    yield* state(
      'session',
      noSession(),
      insertStatePipe(
        insertStateReactOnMutation(signIn, {
          update: ({ mutationValue, stateValue }) =>
            mutationValue ?? stateValue,
        }),
        ({ set }) => ({ signOut: () => set(noSession()) }),
      ),
    );
  },
);

/** `canActivate` of every page that needs a session. */
export const effectSignedInGuard = craftGen(function* () {
  const { session } = yield* EffectAuthSession();
  return (yield* session()) ?? craftException({ _tag: 'NOT_AUTHENTICATED' });
});

/** `canActivate` of the sign-in page: a session has nothing to do there. */
export const effectGuestGuard = craftGen(function* () {
  const { session } = yield* EffectAuthSession();
  return (yield* session()) === undefined
    ? true
    : craftException({ _tag: 'ALREADY_SIGNED_IN' });
});
