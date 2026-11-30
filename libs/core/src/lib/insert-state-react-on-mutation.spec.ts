import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { insertStateReactOnMutation } from './insert-state-react-on-mutation';
import { mutation } from './mutation';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { state } from './state';

type Result = { readonly ok: boolean; readonly email: string };

function build() {
  const { Auth } = craftService(
    { name: 'Auth', providedIn: 'global' },
    function* () {
      const signIn = yield* mutation('signIn', {
        method: (credentials: { email: string; password: string }) =>
          credentials,
        loader: function* ({ params }) {
          return {
            ok: params.password === 'secret',
            email: params.email,
          } satisfies Result;
        },
      });
      yield* state(
        'session',
        'nobody',
        insertStateReactOnMutation(signIn, {
          filter: ({ mutationValue }) => mutationValue.ok,
          update: ({ mutationValue }) => mutationValue.email,
        }),
      );
    },
  );
  return Auth;
}

const runInInjectionContext = <T>(fn: () => T): T =>
  setupCraftServiceTest().injector.run(fn);

describe('insertStateReactOnMutation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('moves the state to what a successful mutation resolved with', async () => {
    await runInInjectionContext(async () => {
      const auth = craftUse(build()());
      expect(craftUse(auth.session())).toBe('nobody');

      craftUse(auth.signIn.mutate({ email: 'ada@x.io', password: 'secret' }));
      await vi.runAllTimersAsync();

      expect(craftUse(auth.session())).toBe('ada@x.io');
    });
  });

  it('leaves the state alone when the filter rejects the result', async () => {
    await runInInjectionContext(async () => {
      const auth = craftUse(build()());

      craftUse(auth.signIn.mutate({ email: 'ada@x.io', password: 'wrong' }));
      await vi.runAllTimersAsync();

      expect(craftUse(auth.session())).toBe('nobody');
    });
  });
});
