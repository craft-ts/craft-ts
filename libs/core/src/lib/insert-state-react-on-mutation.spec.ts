import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftException } from './craft-exception';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { craftMethod } from './craft-method';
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
  it('uses the params of each successful load even when the result is equal', async () => {
    await runInInjectionContext(async () => {
      const save = craftUse(
        mutation('save', {
          method: (id: string) => id,
          loader: async () => 'saved',
          preservePreviousValue: () => true,
        }),
      );
      const saved = craftUse(
        state(
          'saved',
          Array<string>(),
          insertStateReactOnMutation(save, {
            update: ({ mutationParams, stateValue }) => [
              ...stateValue,
              mutationParams,
            ],
          }),
        ),
      );

      craftUse(save.mutate('a'));
      await vi.runAllTimersAsync();
      craftUse(save.mutate('b'));
      await vi.runAllTimersAsync();

      expect(craftUse(saved())).toEqual(['a', 'b']);
    });
  });

  it('ignores default values, local writes, failures and superseded results', async () => {
    await runInInjectionContext(async () => {
      const save = craftUse(
        mutation(
          'save',
          {
            defaultValue: { text: 'default' },
            method: (value: string) => value,
            loader: async ({ params }) => {
              if (params === 'fail') return craftException({ _tag: 'REFUSED' });
              if (params === 'slow')
                await new Promise((resolve) => setTimeout(resolve, 100));
              return { text: params };
            },
          },
          function* ({ set }) {
            yield* craftMethod('replace', (value: string) =>
              set({ text: value }),
            );
          },
        ),
      );
      const saved = craftUse(
        state(
          'saved',
          Array<string>(),
          insertStateReactOnMutation(save, {
            update: ({ mutationValue, stateValue }) => [
              ...stateValue,
              mutationValue.text,
            ],
          }),
        ),
      );
      await vi.runAllTimersAsync();
      craftUse(save.replace('local'));
      craftUse(save.mutate('fail'));
      await vi.runAllTimersAsync();
      craftUse(save.mutate('slow'));
      craftUse(save.mutate('fast'));
      await vi.runAllTimersAsync();

      expect(craftUse(saved())).toEqual(['fast']);
    });
  });

  it('uses void loader completions with the same request semantics', async () => {
    await runInInjectionContext(async () => {
      const remove = craftUse(
        mutation('remove', {
          method: (id: string) => id,
          loader: async () => undefined,
        }),
      );
      const removed = craftUse(
        state(
          'removed',
          Array<string>(),
          insertStateReactOnMutation(remove, {
            update: ({ mutationParams, stateValue }) => [
              ...stateValue,
              mutationParams,
            ],
          }),
        ),
      );
      craftUse(remove.mutate('a'));
      await vi.runAllTimersAsync();
      expect(craftUse(removed())).toEqual(['a']);
    });
  });
});
