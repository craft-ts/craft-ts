import { signal } from './host/craft-compat';
import { craftException } from './craft-exception';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { mutation } from './mutation';
import { query } from './query';
import { craftUse } from './craft-use';
import { setupCraftServiceTest } from './setup-craft-service-test';

describe('insertReactOnMutation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
  });
  const runCraft = <T>(fn: () => T | Promise<T>) => {
    const { injector } = setupCraftServiceTest();
    return injector.run(fn);
  };
  it('a query can use insertReactOnMutation', async () => {
    await runCraft(async () => {
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (payload: { name: string }) => payload,
          loader: async ({ params }) => params,
        }),
      );

      const queryRef = craftUse(
        query(
          'queryRef',
          {
            params: () => '5',
            loader: async ({ params }) => ({
              id: params,
              name: 'John',
            }),
          },
          insertReactOnMutation(mutationRef, {
            patch: {
              name: ({ mutationParams }) => mutationParams.name,
            },
          }),
        ),
      );

      await vi.runAllTimersAsync();

      mutationRef.mutate({ name: 'new name' });

      await vi.runAllTimersAsync();
      expect(craftUse(queryRef.value())?.name).toBe('new name');
    });
  });

  it('passes each published result with its original mutation parameters', async () => {
    await runCraft(async () => {
      const save = craftUse(
        mutation('save', {
          method: (text: string) => ({ text }),
          loader: async () => ({ value: 'same result' }),
        }),
      );
      const seen: [string, string][] = [];
      const list = craftUse(
        query(
          'list',
          {
            params: () => true,
            loader: async () => ({ value: 'initial' }),
          },
          insertReactOnMutation(save, {
            update: ({ mutationValue, mutationParams }) => {
              expectTypeOf(mutationValue).toEqualTypeOf<{ value: string }>();
              expectTypeOf(mutationParams).toEqualTypeOf<{ text: string }>();
              seen.push([mutationParams.text, mutationValue.value]);
              return mutationValue;
            },
          }),
        ),
      );
      await vi.runAllTimersAsync();
      save.mutate('first');
      await vi.runAllTimersAsync();
      save.mutate('second');
      await vi.runAllTimersAsync();
      expect(seen).toEqual([
        ['first', 'same result'],
        ['second', 'same result'],
      ]);
      expect(craftUse(list.value())).toEqual({ value: 'same result' });
    });
  });

  it('a query with identifier can use insertReactOnMutation', async () => {
    await runCraft(async () => {
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (payload: { name: string; id: string }) => payload,
          loader: async ({ params }) => params,
        }),
      );

      const queryRef = craftUse(
        query(
          'queryRef',
          {
            params: () => '5',
            identifier: (params) => params,
            loader: async ({ params }) => ({
              id: params,
              name: 'John',
            }),
          },
          insertReactOnMutation(mutationRef, {
            filter: ({ queryIdentifier, mutationParams }) =>
              mutationParams.id === queryIdentifier,
            patch: {
              name: ({ mutationParams }) => mutationParams.name,
            },
          }),
        ),
      );

      await vi.runAllTimersAsync();

      mutationRef.mutate({ name: 'new name', id: '5' });

      await vi.runAllTimersAsync();
      const selected = queryRef.select('5');
      expect(selected ? craftUse(selected.value())?.name : undefined).toBe(
        'new name',
      );
    });
  });
  it('uses the right payload for each indexed attempt, including repeated refusals', async () => {
    await runCraft(async () => {
      const denied = craftException({ _tag: 'Refused' }, {});
      type Request = { id: string; text: string; fail: boolean };
      const send = craftUse(
        mutation('send', {
          method: (request: Request) => request,
          identifier: ({ id }: Request) => id,
          loader: async ({ params }) =>
            params.fail ? denied : { text: params.text.toUpperCase() },
        }),
      );
      const seen: unknown[] = [];
      const history = craftUse(
        query(
          'history',
          {
            params: () => 'a',
            identifier: (id: string) => id,
            loader: async () => ({ text: 'initial' }),
          },
          insertReactOnMutation(send, {
            filter: ({ queryIdentifier, mutationIdentifier }) =>
              queryIdentifier === mutationIdentifier,
            optimisticUpdate: (context) => {
              expectTypeOf(context).not.toHaveProperty('mutationValue');
              expectTypeOf(context.mutationParams).toEqualTypeOf<Request>();
              seen.push(['started', context.mutationParams.text]);
              return { text: 'pending' };
            },
            patch: { text: ({ mutationValue }) => mutationValue.text },
            reload: {
              onMutationResolved: ({ mutationValue, mutationParams }) => {
                seen.push([
                  'resolved',
                  mutationParams.text,
                  mutationValue.text,
                ]);
                return false;
              },
              onMutationException: (context) => {
                expectTypeOf(context).not.toHaveProperty('mutationValue');
                seen.push([
                  'failed',
                  context.mutationParams.text,
                  context.mutationError,
                ]);
                return false;
              },
            },
          }),
        ),
      );
      await vi.runAllTimersAsync();
      send.mutate({ id: 'a', text: 'first', fail: true });
      await vi.runAllTimersAsync();
      send.mutate({ id: 'a', text: 'second', fail: true });
      await vi.runAllTimersAsync();
      send.mutate({ id: 'b', text: 'other branch', fail: false });
      await vi.runAllTimersAsync();
      send.mutate({ id: 'a', text: 'third', fail: false });
      await vi.runAllTimersAsync();
      expect(seen).toEqual([
        ['started', 'first'],
        ['failed', 'first', denied],
        ['started', 'second'],
        ['failed', 'second', denied],
        ['started', 'third'],
        ['resolved', 'third', 'THIRD'],
      ]);
      const entry = history.select('a');
      expect(entry && craftUse(entry.value())).toEqual({ text: 'THIRD' });
    });
  });

  it('ignores a superseded completion and keeps void request parameters on the next success', async () => {
    await runCraft(async () => {
      type Result = { name: string };
      const finish: Array<(value: Result) => void> = [];
      const save = craftUse(
        mutation('save', {
          method: () => undefined,
          loader: () => new Promise<Result>((resolve) => finish.push(resolve)),
        }),
      );
      const update = vi.fn<(value: Result) => void>();
      const target = craftUse(
        query(
          'target',
          {
            params: () => true,
            loader: async () => ({ name: 'initial' }),
          },
          insertReactOnMutation(save, {
            update: ({ mutationValue, mutationParams }) => {
              expectTypeOf(mutationParams).toEqualTypeOf<undefined>();
              expect(mutationParams).toBeUndefined();
              update(mutationValue);
              return mutationValue;
            },
          }),
        ),
      );
      await vi.runAllTimersAsync();
      save.mutate(undefined);
      save.mutate(undefined);
      finish[0]({ name: 'stale' });
      finish[1]({ name: 'latest' });
      await vi.runAllTimersAsync();
      expect(update.mock.calls).toEqual([[{ name: 'latest' }]]);
      expect(craftUse(target.value())).toEqual({ name: 'latest' });
    });
  });
  it('says on the started event that a mutation asked for the reload', async () => {
    await runCraft(async () => {
      const save = craftUse(
        mutation('save', {
          method: (text: string) => text,
          loader: async ({ params }) => params,
        }),
      );
      const id = signal(1);
      const list = craftUse(
        query(
          'list',
          { params: id, loader: async ({ params }) => ({ id: params }) },
          insertReactOnMutation(save, { reload: { onMutationResolved: true } }),
        ),
      );
      await vi.runAllTimersAsync();
      const started: unknown[] = [];
      list.events$.subscribe((event) => {
        if (event.type === 'started') started.push(event.cause);
      });

      id.set(2);
      await vi.runAllTimersAsync();
      save.mutate('go');
      await vi.runAllTimersAsync();

      // A new parameter has no cause; the reload a mutation asked for names it.
      expect(started).toEqual([undefined, 'mutation']);
    });
  });

  it('sends the write when optimisticPatch runs before the first response', async () => {
    await runCraft(async () => {
      const write = vi.fn();
      const save = craftUse(
        mutation('save', {
          method: (name: string) => ({ name }),
          loader: async ({ params }) => {
            write(params.name);
            return params;
          },
        }),
      );
      const compute = vi.fn(
        ({ mutationParams }: { mutationParams: { name: string } }) =>
          mutationParams.name,
      );
      const user = craftUse(
        query(
          'user',
          {
            params: () => '1',
            loader: async () => {
              await new Promise((resolve) => setTimeout(resolve, 1000));
              return { name: 'Ada', age: 36 };
            },
          },
          insertReactOnMutation(save, { optimisticPatch: { name: compute } }),
        ),
      );

      await vi.advanceTimersByTimeAsync(10);
      expect(() => save.mutate('Grace')).not.toThrow();
      await vi.advanceTimersByTimeAsync(10);

      expect(write).toHaveBeenCalledWith('Grace');
      // Nothing to patch yet: no partial value is made up.
      expect(compute).not.toHaveBeenCalled();
      expect(craftUse(user.value())).toBeUndefined();

      await vi.runAllTimersAsync();
      expect(craftUse(user.value())).toEqual({ name: 'Ada', age: 36 });
    });
  });

  it('a reload on success replaces a first read sent before the write', async () => {
    await runCraft(async () => {
      let server = 'Ada';
      const save = craftUse(
        mutation('save', {
          method: (name: string) => ({ name }),
          loader: async ({ params }) => {
            server = params.name;
            return params;
          },
        }),
      );
      const user = craftUse(
        query(
          'user',
          {
            params: () => '1',
            loader: async () => {
              const read = server;
              await new Promise((resolve) => setTimeout(resolve, 1000));
              return { name: read };
            },
          },
          insertReactOnMutation(save, {
            optimisticPatch: {
              name: ({ mutationParams }) => mutationParams.name,
            },
            reload: { onMutationResolved: true },
          }),
        ),
      );

      await vi.advanceTimersByTimeAsync(10);
      save.mutate('Grace');
      await vi.runAllTimersAsync();

      expect(craftUse(user.value())).toEqual({ name: 'Grace' });
    });
  });
});
