// #region session
import { craftMethod, craftService, state } from '@craft-ts/core';

export type User = {
  name: string;
  role: 'admin' | 'member';
  active: boolean;
  pizzeria?: string;
};

// Who is signed in. `null` means nobody is.
export const { Session } = craftService(
  { name: 'Session', providedIn: 'global' },
  function* () {
    yield* state('user', null as User | null, function* ({ set }) {
      yield* craftMethod('signIn', (user: User) => set(user));
      yield* craftMethod('signOut', () => set(null));
    });
  },
);
// #endregion session
