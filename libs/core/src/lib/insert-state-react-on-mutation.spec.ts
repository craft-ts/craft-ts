import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';
import { craftException } from './craft-exception';
import { craftGen } from './craft-gen';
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

const runInCraftContext = <T>(fn: () => T): T =>
  setupCraftServiceTest().injector.run(fn);

describe('insertStateReactOnMutation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('moves the state to what a successful mutation resolved with', async () => {
    await runInCraftContext(async () => {
      const auth = craftUse(build()());
      expect(craftUse(auth.session())).toBe('nobody');

      craftUse(auth.signIn.mutate({ email: 'ada@x.io', password: 'secret' }));
      await vi.runAllTimersAsync();

      expect(craftUse(auth.session())).toBe('ada@x.io');
    });
  });

  it('leaves the state alone when the filter rejects the result', async () => {
    await runInCraftContext(async () => {
      const auth = craftUse(build()());

      craftUse(auth.signIn.mutate({ email: 'ada@x.io', password: 'wrong' }));
      await vi.runAllTimersAsync();

      expect(craftUse(auth.session())).toBe('nobody');
    });
  });
  it('uses the params of each successful load even when the result is equal', async () => {
    await runInCraftContext(async () => {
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
    await runInCraftContext(async () => {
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
    await runInCraftContext(async () => {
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

  it('moves the state when the loader of the mutation ends with an exception', async () => {
    await runInCraftContext(async () => {
      const ensureWritable = craftGen(function* (storageFull: boolean) {
        return storageFull ? craftException({ _tag: 'STORAGE_FULL' }) : true;
      });
      const send = craftUse(
        mutation('send', {
          method: (message: { text: string; storageFull: boolean }) => message,
          loader: function* ({ params }) {
            yield* ensureWritable(params.storageFull);
            if (params.text === 'spam') {
              return craftException({ _tag: 'REFUSED' }, { reason: 'spam' });
            }
            return { sent: params.text };
          },
        }),
      );
      const draft = craftUse(
        state(
          'draft',
          '',
          insertStateReactOnMutation(send, {
            update: () => '',
            onMutationException: ({ mutationException, mutationParams }) => {
              expectTypeOf(mutationException._tag).toEqualTypeOf<
                'STORAGE_FULL' | 'REFUSED'
              >();
              expectTypeOf(mutationParams).toEqualTypeOf<{
                text: string;
                storageFull: boolean;
              }>();
              return mutationException._tag === 'REFUSED'
                ? `${mutationParams.text} (${mutationException.REFUSED.reason})`
                : mutationParams.text;
            },
          }),
        ),
      );

      craftUse(send.mutate({ text: 'hello', storageFull: true }));
      await vi.runAllTimersAsync();
      expect(craftUse(draft())).toBe('hello');

      craftUse(send.mutate({ text: 'spam', storageFull: false }));
      await vi.runAllTimersAsync();
      expect(craftUse(draft())).toBe('spam (spam)');

      craftUse(send.mutate({ text: 'hello', storageFull: false }));
      await vi.runAllTimersAsync();
      expect(craftUse(draft())).toBe('');
    });
  });

  it('reacts only to failures when onMutationException is given alone', async () => {
    await runInCraftContext(async () => {
      const save = craftUse(
        mutation('save', {
          method: (value: string) => value,
          loader: async ({ params }) =>
            params === 'fail'
              ? craftException({ _tag: 'REFUSED' })
              : { text: params },
        }),
      );
      const failures = craftUse(
        state(
          'failures',
          0,
          insertStateReactOnMutation(save, {
            onMutationException: ({ stateValue }) => stateValue + 1,
          }),
        ),
      );

      craftUse(save.mutate('ok'));
      await vi.runAllTimersAsync();
      craftUse(save.mutate('fail'));
      await vi.runAllTimersAsync();
      craftUse(save.mutate('fail'));
      await vi.runAllTimersAsync();

      expect(craftUse(failures())).toBe(2);
    });
  });

  it('ignores a failure superseded by a newer request', async () => {
    await runInCraftContext(async () => {
      const save = craftUse(
        mutation('save', {
          method: (value: string) => value,
          loader: async ({ params }) => {
            await new Promise((resolve) => setTimeout(resolve, 100));
            return params === 'fail'
              ? craftException({ _tag: 'REFUSED' })
              : { text: params };
          },
        }),
      );
      const failures = craftUse(
        state(
          'failures',
          0,
          insertStateReactOnMutation(save, {
            onMutationException: ({ stateValue }) => stateValue + 1,
          }),
        ),
      );

      craftUse(save.mutate('fail'));
      craftUse(save.mutate('ok'));
      await vi.runAllTimersAsync();

      expect(craftUse(failures())).toBe(0);
    });
  });
});
