// @vitest-environment jsdom
import { CraftTestBed } from './host/craft-test-bed';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';
import { asyncProcess } from './async-process';
import type {
  CraftSettledReloadSourcesOf,
  CraftSettledSourcesOf,
} from './craft-settled';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { insertReloadOnFocus } from './insert-reload-on-focus';
import { insertQueryPipe } from './insert-typed-pipes';
import { mutation } from './mutation';
import { query } from './query';
import { craftUse } from './craft-use';
import { craftMethod } from './craft-method';

/**
 * `reload` is a private write of the insertion context, next to `set` /
 * `update` / `patch`. A primitive does not expose it publicly: only an
 * insertion that publishes it does.
 */
describe('insertion reload', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('only declares reloads for enabled mutation reactions', () => {
    CraftTestBed.runInCraftContext(() => {
      const save = craftUse(
        mutation('save', {
          method: (id: string) => id,
          loader: async () => ({ id: 'x' }),
        }),
      );
      const config = {
        params: () => 'x' as const,
        loader: async () => ({ id: 'x' }),
      };
      const plain = craftUse(query('plain', config));
      const users = craftUse(
        query(
          'users',
          config,
          insertReactOnMutation(save, { reload: { onMutationResolved: true } }),
        ),
      );
      const conditional = craftUse(
        query(
          'conditional',
          config,
          insertReactOnMutation(save, {
            reload: {
              onMutationException: ({ mutationError }) => mutationError != null,
            },
          }),
        ),
      );
      const grouped = craftUse(
        query(
          'grouped',
          { ...config, identifier: (id: string) => id },
          insertReactOnMutation(save, {
            filter: ({ queryIdentifier, mutationParams }) =>
              queryIdentifier === mutationParams,
            reload: { onMutationLoading: true },
          }),
        ),
      );
      const selected = grouped.selectOrCreate('x');
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof selected.settledValue>
      >().toEqualTypeOf<'grouped'>();
      const noop = craftUse(
        query(
          'noop',
          config,
          insertReactOnMutation(save, { reload: { onMutationLoading: false } }),
        ),
      );
      const disabled = craftUse(
        query(
          'disabled',
          config,
          insertReactOnMutation(save, { reload: false }),
        ),
      );
      const update = craftUse(
        query(
          'update',
          config,
          insertReactOnMutation(save, {
            update: ({ mutationValue }) => mutationValue,
          }),
        ),
      );
      expectTypeOf<
        CraftSettledSourcesOf<typeof users.settledValue>
      >().toEqualTypeOf<'users'>();
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof users.settledValue>
      >().toEqualTypeOf<'users'>();
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof users.resource.settledValue>
      >().toEqualTypeOf<'users'>();
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof conditional.settledValue>
      >().toEqualTypeOf<'conditional'>();
      expectTypeOf<
        CraftSettledReloadSourcesOf<
          | typeof plain.settledValue
          | typeof noop.settledValue
          | typeof disabled.settledValue
          | typeof update.settledValue
        >
      >().toBeNever();
      expectTypeOf<keyof typeof users>().toEqualTypeOf<keyof typeof plain>();
      // Type-only markers must not create additional public members.
      for (const ref of [users, conditional, noop, disabled, update]) {
        expect(Object.keys(ref).sort()).toEqual(Object.keys(plain).sort());
      }
      expect(selected.settledValue).toBeTypeOf('function');
    });
  });

  it('keeps focus reloads on all resource kinds and in insertion pipes', () => {
    CraftTestBed.runInCraftContext(() => {
      const config = {
        method: (id: string) => id,
        loader: async () => ({ id: 'x' }),
      };
      const users = craftUse(query('users', config, insertReloadOnFocus));
      const save = craftUse(mutation('save', config, insertReloadOnFocus));
      const compute = craftUse(
        asyncProcess('compute', config, insertReloadOnFocus),
      );
      const piped = craftUse(
        query(
          'piped',
          config,
          insertQueryPipe(insertReloadOnFocus, function* () {
            yield* craftMethod('count', () => 1);
          }),
        ),
      );
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof users.settledValue>
      >().toEqualTypeOf<'users'>();
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof save.settledValue>
      >().toEqualTypeOf<'save'>();
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof compute.settledValue>
      >().toEqualTypeOf<'compute'>();
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof piped.settledValue>
      >().toEqualTypeOf<'piped'>();
      expect(piped.count).toBeTypeOf('function');
      // The marker must not change the runtime surface of any primitive.
      for (const [withFocus, plain] of [
        [users, craftUse(query('plainUsers', config))],
        [save, craftUse(mutation('plainSave', config))],
        [compute, craftUse(asyncProcess('plainCompute', config))],
      ] as const) {
        expect(Object.keys(withFocus).sort()).toEqual(
          Object.keys(plain).sort(),
        );
      }
    });
  });

  it('tracks a published reload by its write, not its method name', () => {
    CraftTestBed.runInCraftContext(() => {
      const config = {
        method: (id: string) => id,
        loader: async () => ({ id: 'x' }),
      };
      const users = craftUse(
        query('users', config, function* ({ reload }) {
          yield* craftMethod('refresh', () => reload());
        }),
      );
      const save = craftUse(
        mutation('save', config, function* ({ reload }) {
          yield* craftMethod('refresh', function* () {
            return yield* reload();
          });
        }),
      );
      const compute = craftUse(
        asyncProcess('compute', config, function* ({ reload }) {
          yield* craftMethod('again', () => reload());
        }),
      );
      // Calling the query again can itself refresh a previous result. Keep
      // the negative control on constant params, without a second trigger.
      const repeatable = craftUse(query('repeatable', config));
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof repeatable.settledValue>
      >().toEqualTypeOf<'repeatable'>();
      const fake = craftUse(
        query(
          'fake',
          { params: () => true as const, loader: config.loader },
          function* ({ cancelLoading }) {
            yield* craftMethod('reload', () => cancelLoading());
          },
        ),
      );
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof users.settledValue>
      >().toEqualTypeOf<'users'>();
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof save.settledValue>
      >().toEqualTypeOf<'save'>();
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof compute.settledValue>
      >().toEqualTypeOf<'compute'>();
      expectTypeOf<
        CraftSettledReloadSourcesOf<typeof fake.settledValue>
      >().toBeNever();
      for (const method of [
        users.refresh,
        save.refresh,
        compute.again,
        fake.reload,
      ]) {
        expect(method).toBeTypeOf('function');
      }
    });
  });

  it('query: is not part of the public type unless an insertion publishes it', () => {
    CraftTestBed.runInCraftContext(() => {
      const users = craftUse(
        query('users', {
          params: () => 'x',
          loader: async () => ({ id: 'x' }),
        }),
      );

      // @ts-expect-error `reload` is private to insertions
      void users.reload;
      // @ts-expect-error nor is it reachable through `resource`
      void users.resource.reload;
    });
  });

  it('query: an insertion can publish reload, which re-runs the loader', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const loader = vi.fn(async () => ({ id: 'x' }));
      const users = craftUse(
        query('users', { params: () => 'x', loader }, function* ({ reload }) {
          yield* craftMethod('reload', () => reload());
        }),
      );

      await vi.runAllTimersAsync();
      expect(loader).toHaveBeenCalledTimes(1);

      expect(craftUse(users.reload())).toBe(true);
      await vi.runAllTimersAsync();
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });

  it('query: reload keeps the value while it reloads', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const users = craftUse(
        query(
          'users',
          {
            params: () => 'x',
            loader: async () => {
              await new Promise((resolve) => setTimeout(resolve, 10));
              return { id: 'x' };
            },
          },
          function* ({ reload }) {
            yield* craftMethod('reload', () => reload());
          },
        ),
      );

      await vi.runAllTimersAsync();
      craftUse(users.reload());

      expect(craftUse(users.status())).toBe('reloading');
      expect(craftUse(users.value())).toEqual({ id: 'x' });
    });
  });

  it('query: reload resolves to false when no request has been made yet', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const loader = vi.fn(async () => ({ id: 'x' }));
      const users = craftUse(
        query(
          'users',
          { method: (_: undefined) => undefined, loader },
          function* ({ reload }) {
            yield* craftMethod('reload', () => reload());
          },
        ),
      );

      expect(craftUse(users.reload())).toBe(false);
      await vi.runAllTimersAsync();
      expect(loader).not.toHaveBeenCalled();
    });
  });

  it('query: reload re-runs a method-based query after its first call', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const loader = vi.fn(async () => ({ id: 'x' }));
      const users = craftUse(
        query(
          'users',
          { method: (_: undefined) => undefined, loader },
          function* ({ reload }) {
            yield* craftMethod('reload', () => reload());
          },
        ),
      );

      users.call(undefined as never);
      await vi.runAllTimersAsync();
      expect(loader).toHaveBeenCalledTimes(1);

      expect(craftUse(users.reload())).toBe(true);
      await vi.runAllTimersAsync();
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });

  it('mutation: an insertion can publish reload', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const loader = vi.fn(async () => undefined);
      const save = craftUse(
        mutation(
          'save',
          { method: (_: undefined) => undefined, loader },
          function* ({ reload }) {
            yield* craftMethod('reload', () => reload());
          },
        ),
      );

      save.mutate(undefined as never);
      await vi.runAllTimersAsync();
      expect(loader).toHaveBeenCalledTimes(1);

      expect(craftUse(save.reload())).toBe(true);
      await vi.runAllTimersAsync();
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });

  it('mutation: is not part of the public type unless an insertion publishes it', () => {
    CraftTestBed.runInCraftContext(() => {
      const save = craftUse(
        mutation('save', {
          method: (_: undefined) => undefined,
          loader: async () => undefined,
        }),
      );

      // @ts-expect-error `reload` is private to insertions
      void save.reload;
      // @ts-expect-error nor is it reachable through `resource`
      void save.resource.reload;
    });
  });
});
