import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asyncProcess } from './async-process';
import { craftException } from './craft-exception';
import { ɵinjectCraftPrimitiveRegistry } from './craft-primitive-registry';
import { craftUse } from './craft-use';
import { craftSignal } from './host/craft-signal';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { mutation } from './mutation';
import { query } from './query';
import { setupCraftServiceTest } from './setup-craft-service-test';

type Answer = unknown;
type Loader = (id: string) => Promise<Answer>;
type Probe = {
  status(): unknown;
  list(): readonly { _tag: string; scope?: string; payload?: unknown }[];
  error(): unknown;
  run(id: string): void;
};

const read = (ref: any): Omit<Probe, 'run'> => ({
  status: () => craftUse(ref.status()),
  list: () => (craftUse(ref.exceptions()) as any).list,
  error: () => craftUse(ref.error()),
});

/** A method that refuses `'refused'`, as params that do not fit. */
const accept = (id: string) =>
  id === 'refused' ? craftException({ _tag: 'BAD_PARAMS' }) : id;

/** The three primitives behind the same few gestures. */
const primitives: [string, (loader: Loader) => Probe][] = [
  [
    'mutation',
    (loader) => {
      const ref = craftUse(
        mutation('ref', {
          method: accept,
          loader: ({ params }) => loader(params as string),
        }),
      ) as any;
      return { ...read(ref), run: (id) => ref.mutate(id) };
    },
  ],
  [
    'query',
    (loader) => {
      const id = craftSignal<string | undefined>(undefined);
      const ref = craftUse(
        query('ref', {
          params: () => {
            const value = id();
            return value === undefined ? undefined : accept(value);
          },
          loader: ({ params }) => loader(params as string),
        }),
      ) as any;
      return { ...read(ref), run: (next) => id.set(next) };
    },
  ],
  [
    'asyncProcess',
    (loader) => {
      const ref = craftUse(
        asyncProcess('ref', {
          method: accept,
          loader: ({ params }) => loader(params as string),
        }),
      ) as any;
      return { ...read(ref), run: (id) => ref.method(id) };
    },
  ],
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** One application: the primitive, and the registry a replay writes to. */
async function inApplication<T>(
  create: (loader: Loader) => Probe,
  loader: Loader,
  test: (
    probe: Probe,
    registry: ReturnType<typeof ɵinjectCraftPrimitiveRegistry>,
    address: string,
    published: () => string[],
  ) => Promise<T>,
): Promise<T> {
  return setupCraftServiceTest().injector.run(async () => {
    const registry = ɵinjectCraftPrimitiveRegistry();
    const probe = create(loader);
    const address = registry
      .list()
      .find((entry) => entry.name === 'ref')!.address;
    const statuses: string[] = [];
    registry.onChange(() => statuses.push(String(probe.status())));
    await vi.runAllTimersAsync();
    return test(probe, registry, address, () => statuses);
  });
}

const refused = () => craftException({ _tag: 'REFUSED' }, { reason: 'closed' });

describe.each(primitives)('the failure of a %s in a replay', (name, create) => {
  it.each([
    ['a returned exception', 'a', async () => refused()],
    ['refused params', 'refused', async () => 'unused'],
    ['a thrown error', 'a', async () => Promise.reject(new TypeError('boom'))],
  ])('publishes %s', async (_label, id, loader) => {
    await inApplication(create, loader, async (probe, _, __, published) => {
      probe.run(id);
      await vi.runAllTimersAsync();

      expect(published()).toContain('exception');
    });
  });

  // A query derives refused params from its sources: a replay restores
  // those, and there is nothing to put back.
  it.each(
    [
      ['a', 'loader', 'REFUSED', { reason: 'closed' }] as const,
      ['refused', 'params', 'BAD_PARAMS', undefined] as const,
    ].filter(([, scope]) => name !== 'query' || scope === 'loader'),
  )(
    'puts a captured exception back without a load (%s)',
    async (id, scope, tag, payload) => {
      const captured = await inApplication(
        create,
        async () => refused(),
        async (probe, registry) => {
          probe.run(id);
          await vi.runAllTimersAsync();
          return registry.capture();
        },
      );
      const loader = vi.fn(async () => 'loaded');

      await inApplication(create, loader, async (probe, registry, address) => {
        registry.restore(captured, { [address]: { status: 'exception' } });
        await vi.runAllTimersAsync();

        expect(probe.status()).toBe('exception');
        expect(probe.list()).toMatchObject([
          { _tag: tag, scope, ...(payload ? { payload } : {}) },
        ]);
        expect(loader).not.toHaveBeenCalled();
      });
    },
  );

  it('ignores a marker without the recorded status, as a checkpoint', async () => {
    await inApplication(
      create,
      async () => 'loaded',
      async (probe, registry, address) => {
        registry.restore({
          [address]: { $craftException: 'REFUSED', payload: {} },
        });
        await vi.runAllTimersAsync();

        expect(probe.status()).toBe('idle');
        expect(probe.list()).toEqual([]);
      },
    );
  });

  it('puts a thrown error back from its name and message', async () => {
    const loader = vi.fn(async () => 'loaded');
    await inApplication(create, loader, async (probe, registry, address) => {
      registry.restore(
        {},
        {
          [address]: {
            status: 'exception',
            error: { name: 'TypeError', message: 'boom' },
          },
        },
      );
      await vi.runAllTimersAsync();

      expect(probe.status()).toBe('exception');
      expect(String(probe.error())).toBe('TypeError: boom');
      expect(loader).not.toHaveBeenCalled();
      // Said once when it happened, not again by the replay.
      expect(console.error).not.toHaveBeenCalled();
    });
  });

  it('forgets the restored exception when a value is restored', async () => {
    await inApplication(
      create,
      async () => 'loaded',
      async (probe, registry, address) => {
        for (const id of ['loader', 'params']) {
          registry.restore(
            {
              [address]: {
                $craftException: 'REFUSED',
                scope: id,
                payload: {},
              },
            },
            { [address]: { status: 'exception' } },
          );
        }
        registry.restore(
          { [address]: 'kept' },
          { [address]: { status: 'resolved' } },
        );
        await vi.runAllTimersAsync();

        expect(probe.status()).toBe('resolved');
        expect(probe.list()).toEqual([]);
      },
    );
  });

  it.each([
    ['a success', 'loaded'],
    ['another exception', craftException({ _tag: 'LATE' })],
  ])(
    'keeps the restored exception when the run under way ends in %s',
    async (_label, late) => {
      let finish!: (answer: Answer) => void;
      await inApplication(
        create,
        () => new Promise((resolve) => (finish = resolve)),
        async (probe, registry, address) => {
          probe.run('a');
          await vi.runAllTimersAsync();
          registry.restore(
            {
              [address]: {
                $craftException: 'REFUSED',
                scope: 'loader',
                payload: {},
              },
            },
            { [address]: { status: 'exception' } },
          );
          finish(late);
          await vi.runAllTimersAsync();

          expect(probe.status()).toBe('exception');
          expect(probe.list()).toMatchObject([{ _tag: 'REFUSED' }]);
        },
      );
    },
  );
});

describe('restoring the failure of a mutation', () => {
  it('does not reload the queries that react to a failure', async () => {
    await setupCraftServiceTest().injector.run(async () => {
      const save = craftUse(
        mutation('save', {
          method: (id: string) => id,
          loader: async () => 'saved',
        }),
      );
      const reload = vi.fn(() => true);
      craftUse(
        query(
          'history',
          { params: () => 'a', loader: async () => 'initial' },
          insertReactOnMutation(save, {
            reload: { onMutationException: reload },
          }),
        ),
      );
      const registry = ɵinjectCraftPrimitiveRegistry();
      const { address } = registry.list().find(({ name }) => name === 'save')!;
      await vi.runAllTimersAsync();

      registry.restore(
        {
          [address]: {
            $craftException: 'REFUSED',
            scope: 'loader',
            payload: {},
          },
        },
        { [address]: { status: 'exception' } },
      );
      await vi.runAllTimersAsync();

      expect(reload).not.toHaveBeenCalled();
    });
  });
});
