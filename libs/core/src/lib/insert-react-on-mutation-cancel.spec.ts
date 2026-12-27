import { craftMethod } from './craft-method';
import { craftPipe } from './craft-pipe';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { mutation } from './mutation';
import { query } from './query';
import { craftUse } from './craft-use';
import { setupCraftServiceTest } from './setup-craft-service-test';

type User = { name: string; age: number; tags: string[] };
type Change = { id: string; value: string };

describe('insertReactOnMutation: a cancelled mutation', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const flush = () => vi.advanceTimersByTimeAsync(10);
  const initial: User = { name: 'Ada', age: 36, tags: [] };

  function setup() {
    const { injector } = setupCraftServiceTest();
    return injector.run(() => {
      const finish = new Map<string, () => void>();
      const write = (name: string) =>
        mutation(
          name,
          {
            method: (change: Change) => change,
            identifier: ({ id }: Change) => id,
            loader: ({ params }) =>
              new Promise<Change>((resolve) =>
                finish.set(params.id, () => resolve(params)),
              ),
          },
          function* ({ resourceById }) {
            yield* craftMethod('cancel', function* (id: string) {
              const entries = yield* resourceById();
              entries[id]?.cancelLoading();
            });
          },
        );
      const rename = craftUse(write('rename'));
      const tag = craftUse(write('tag'));
      let server = initial;
      const user = craftUse(
        query(
          'user',
          { params: () => '1', loader: async () => server },
          function* (context) {
            yield* craftPipe(
              context,
              insertReactOnMutation(rename, {
                filter: () => true,
                optimisticPatch: {
                  name: ({ mutationParams }) => mutationParams.value,
                },
              }),
              insertReactOnMutation(tag, {
                filter: () => true,
                optimisticUpdate: ({ queryResource, mutationParams }) => {
                  const current = queryResource.value()!;
                  return {
                    ...current,
                    tags: [...current.tags, mutationParams.value],
                  };
                },
              }),
            );
            yield* craftMethod('overwrite', (next: User) => context.set(next));
            yield* craftMethod('refresh', () => context.reload());
          },
        ),
      );
      return {
        user,
        rename,
        tag,
        finish,
        read: () => craftUse(user.value()),
        serve: (next: User) => (server = next),
      };
    });
  }
  const cancel = (resource: ReturnType<typeof setup>['rename'], id: string) =>
    craftUse(resource.cancel(id));

  it('brings the previous value back', async () => {
    const t = setup();
    await flush();
    t.rename.mutate({ id: 'a', value: 'Grace' });
    await flush();
    expect(t.read()?.name).toBe('Grace');

    cancel(t.rename, 'a');
    await flush();

    expect(t.read()).toEqual(initial);
  });

  it.each([
    ['the first', 'a', { name: 'Ada', age: 36, tags: ['admin'] }],
    ['the second', 'b', { name: 'Grace', age: 36, tags: [] }],
  ] as const)(
    'keeps the other pending change when %s of two is cancelled',
    async (_, cancelled, expected) => {
      const t = setup();
      await flush();
      t.rename.mutate({ id: 'a', value: 'Grace' });
      await flush();
      t.tag.mutate({ id: 'b', value: 'admin' });
      await flush();

      cancel(cancelled === 'a' ? t.rename : t.tag, cancelled);
      await flush();

      expect(t.read()).toEqual(expected);
    },
  );

  it('replays a later change of the same list', async () => {
    const t = setup();
    await flush();
    t.tag.mutate({ id: 'a', value: 'first' });
    await flush();
    t.tag.mutate({ id: 'b', value: 'second' });
    await flush();

    cancel(t.tag, 'a');
    await flush();
    expect(t.read()?.tags).toEqual(['second']);

    cancel(t.tag, 'b');
    await flush();
    expect(t.read()).toEqual(initial);
  });

  it('keeps a later change that has already succeeded', async () => {
    const t = setup();
    await flush();
    t.tag.mutate({ id: 'a', value: 'first' });
    await flush();
    t.tag.mutate({ id: 'b', value: 'second' });
    await flush();
    t.finish.get('b')!();
    await flush();

    cancel(t.tag, 'a');
    await flush();

    expect(t.read()?.tags).toEqual(['second']);
  });

  it('does not overwrite what the server answered since', async () => {
    const t = setup();
    await flush();
    t.rename.mutate({ id: 'a', value: 'Grace' });
    await flush();
    t.serve({ ...initial, name: 'Grace', age: 37 });
    craftUse(t.user.refresh());
    await flush();

    cancel(t.rename, 'a');
    await flush();

    expect(t.read()).toEqual({ ...initial, name: 'Grace', age: 37 });
  });

  it('leaves a value written directly since', async () => {
    const t = setup();
    await flush();
    t.rename.mutate({ id: 'a', value: 'Grace' });
    await flush();
    craftUse(t.user.overwrite({ ...initial, name: 'Linus' }));
    await flush();

    cancel(t.rename, 'a');
    await flush();

    expect(t.read()?.name).toBe('Linus');
  });

  it('keeps the change of an attempt superseded by a newer call', async () => {
    const t = setup();
    await flush();
    t.rename.mutate({ id: 'a', value: 'Grace' });
    await flush();
    t.rename.mutate({ id: 'a', value: 'Linus' });
    await flush();
    expect(t.read()?.name).toBe('Linus');

    // Only the newer attempt is cancelled: the first write may have arrived.
    cancel(t.rename, 'a');
    await flush();

    expect(t.read()?.name).toBe('Grace');
  });
});
