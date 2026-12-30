import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { craftUse } from './craft-use';
import {
  CraftPrimitiveRegistry,
  ɵisCraftExceptionMarker,
  ɵregisterCraftPrimitive,
} from './craft-primitive-registry';
import { craftException } from './craft-exception';
import { craftService, ɵcreateHostTaggedInjector } from './craft-service';
import { craftSignal } from './host/craft-signal';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { state } from './state';
import { query } from './query';
import { craftMethod } from './craft-method';

const { Counter } = craftService(
  { name: 'Counter', providedIn: 'function' },
  function* () {
    yield* state('count', 0, function* ({ set }) {
      yield* craftMethod('to', (value: number) => set(value));
    });
  },
);

describe('craft primitive registry', () => {
  let injector: ReturnType<typeof setupCraftServiceTest>['injector'];
  let registry: CraftPrimitiveRegistry;

  beforeEach(() => {
    ({ injector } = setupCraftServiceTest());
    registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
  });

  it('addresses a primitive by its host chain and name', () => {
    injector.run(() => craftUse(Counter()));

    const entry = registry
      .list()
      .find((candidate) => candidate.name === 'count');

    expect(entry).toBeDefined();
    expect(entry?.kind).toBe('state');
    expect(entry?.address).toContain('state:count');
    // Every address carries its occurrence, like a component host tag does.
    expect(entry?.address).toMatch(/#\d+$/);
    expect(entry?.read()).toBe(0);
  });

  it('writes a value back through the address', () => {
    injector.run(() => craftUse(Counter()));

    const entry = registry.list().find((c) => c.name === 'count');
    entry?.write(7);

    expect(entry?.read()).toBe(7);
  });

  it('notifies observers when a registered state value changes', async () => {
    const store = injector.run(() => craftUse(Counter()));
    const changed: string[] = [];
    const disconnect = registry.onChange((address) => changed.push(address));

    craftUse(store.count.to(7));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(changed).toHaveLength(1);
    expect(changed[0]).toContain('state:count');
    disconnect();
  });

  it('observes resolved resource results even when the value equals its default', async () => {
    const value = craftSignal<{ result: string } | undefined>(undefined);
    const status = craftSignal('loading');
    const changed: string[] = [];
    const disconnect = registry.onChange((address) => changed.push(address));
    injector.run(() =>
      ɵregisterCraftPrimitive({
        kind: 'query',
        name: 'search',
        read: () => value(),
        write: (next) => value.set(next as { result: string } | undefined),
        status: () => status(),
        injector,
      }),
    );

    status.set('resolved');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(changed).toHaveLength(1);
    expect(changed[0]).toContain('query:search');
    disconnect();
  });

  it('restores a recorded resource failure without turning it into a success', () => {
    let current: unknown = undefined;
    let currentError: unknown;
    let currentStatus = 'loading';
    injector.run(() =>
      ɵregisterCraftPrimitive({
        kind: 'asyncProcess',
        name: 'load',
        read: () => current,
        write: (next) => {
          current = next;
          currentStatus = 'resolved';
        },
        restoreError: (error) => {
          current = undefined;
          currentError = error;
          currentStatus = 'error';
        },
        status: () => currentStatus,
        error: () => currentError,
        injector,
      }),
    );
    const entry = registry
      .list()
      .find((candidate) => candidate.name === 'load')!;

    registry.restore(
      { [entry.address]: undefined },
      { [entry.address]: { status: 'error', error: { message: 'recorded' } } },
    );

    expect(currentStatus).toBe('error');
    expect(currentError).toEqual({ message: 'recorded' });
  });

  describe('Craft exceptions', () => {
    const stockException = () =>
      craftException(
        { _tag: 'StoreError', scope: 'loader' },
        { message: 'Stock insuffisant', cause: new Error('stock') },
      );

    const registerProcess = (
      options: Partial<Parameters<typeof ɵregisterCraftPrimitive>[0]>,
    ) => {
      const writes: unknown[] = [];
      injector.run(() =>
        ɵregisterCraftPrimitive({
          kind: 'query',
          name: 'placeOrderProcess',
          read: () => undefined,
          write: (next) => writes.push(next),
          injector,
          ...options,
        }),
      );
      const entry = registry
        .list()
        .find((candidate) => candidate.name === 'placeOrderProcess')!;
      return { entry, writes };
    };

    it('captures an exception exposed by the primitive as a JSON-safe marker', () => {
      const { entry } = registerProcess({ exception: () => stockException() });

      const snapshot = registry.capture();

      expect(snapshot[entry.address]).toEqual({
        $craftException: 'StoreError',
        scope: 'loader',
        payload: {
          message: 'Stock insuffisant',
          cause: { name: 'Error', message: 'stock' },
        },
      });
      expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
      expect(ɵisCraftExceptionMarker(snapshot[entry.address])).toBe(true);
    });

    // What an iframe, or jsdom, throws: no instance of this realm's `Error`.
    it('keeps the name and message of an error of another realm', () => {
      class ForeignException {
        get name() {
          return 'NotAllowedError';
        }
        get message() {
          return 'Write permission denied.';
        }
        get [Symbol.toStringTag]() {
          return 'DOMException';
        }
      }
      const { entry } = registerProcess({
        exception: () =>
          craftException(
            { _tag: 'CLIPBOARD_DENIED' },
            { cause: new ForeignException() },
          ),
      });

      expect(registry.capture()[entry.address]).toMatchObject({
        payload: {
          cause: {
            name: 'NotAllowedError',
            message: 'Write permission denied.',
          },
        },
      });
    });

    it('captures an exception thrown or returned by read()', () => {
      const thrown = registerProcess({
        read: () => {
          throw stockException();
        },
      }).entry;
      const returned = injector.run(() => {
        ɵregisterCraftPrimitive({
          kind: 'mutation',
          name: 'pay',
          read: () => stockException(),
          write: () => undefined,
          injector,
        });
        return registry.list().find((candidate) => candidate.name === 'pay')!;
      });

      const snapshot = registry.capture();

      expect(snapshot[thrown.address]).toMatchObject({
        $craftException: 'StoreError',
        payload: { message: 'Stock insuffisant' },
      });
      expect(snapshot[returned.address]).toMatchObject({
        $craftException: 'StoreError',
      });
    });

    it('captures an invalid Date in an exception payload as "Invalid Date" and keeps the other primitives', () => {
      injector.run(() => craftUse(Counter()));
      const { entry } = registerProcess({
        exception: () =>
          craftException(
            { _tag: 'StoreError' },
            { message: 'Créneau inconnu', at: new Date(Number.NaN) },
          ),
      });

      const snapshot = registry.capture();

      expect(snapshot[entry.address]).toMatchObject({
        payload: { message: 'Créneau inconnu', at: 'Invalid Date' },
      });
      const count = registry
        .list()
        .find((candidate) => candidate.name === 'count')!;
      expect(snapshot[count.address]).toBe(0);
    });

    it('still skips a primitive whose read() throws a technical error', () => {
      const { entry } = registerProcess({
        read: () => {
          throw new Error('suspended');
        },
      });

      expect(entry.address in registry.capture()).toBe(false);
    });

    it('captures the exception a real query loader ended in', async () => {
      const { Checkout } = craftService(
        { name: 'Checkout', providedIn: 'function' },
        function* () {
          yield* query('placeOrderProcess', {
            params: () => 'order',
            loader: async () =>
              craftException(
                { _tag: 'StoreError' },
                { message: 'Stock insuffisant' },
              ),
          });
        },
      );
      injector.run(() => craftUse(Checkout()));
      for (let index = 0; index < 5; index++) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      const entry = registry
        .list()
        .find((candidate) => candidate.name === 'placeOrderProcess')!;

      expect(registry.capture()[entry.address]).toMatchObject({
        $craftException: 'StoreError',
        payload: { message: 'Stock insuffisant' },
      });
    });

    it('never writes a captured exception marker back into a primitive', () => {
      const { entry, writes } = registerProcess({
        exception: () => stockException(),
      });
      const snapshot = registry.capture();

      registry.restore(snapshot);
      registry.prime(snapshot);
      entry.write(snapshot[entry.address]);

      expect(writes).toEqual([]);
    });
  });

  it('captures and restores a snapshot', () => {
    const store = injector.run(() => craftUse(Counter()));

    const snapshot = registry.capture();
    craftUse(store.count.to(42));
    expect(craftUse(store.count())).toBe(42);

    registry.restore(snapshot);

    expect(craftUse(store.count())).toBe(0);
  });

  it('restores a replay snapshot when a unique primitive has a different instance ordinal', () => {
    injector.run(() => craftUse(Counter()));
    const entry = registry
      .list()
      .find((candidate) => candidate.name === 'count')!;
    const recordedAddress = entry.address.replace(/#\d+$/, '#99');

    registry.restore({ [recordedAddress]: 12 });

    expect(entry.read()).toBe(12);
  });

  it('does not carry a replay snapshot into a newly created primitive after release', () => {
    let current = ['Ada Lovelace', 'Grace Hopper'];
    const first = registry.register('component:componentDemo#1 / state:users', {
      kind: 'state',
      name: 'users',
      hostTags: ['component:componentDemo#1'],
      read: () => current,
      write: (next) => {
        current = next as string[];
      },
    });
    const recordedAddress = first.address
      .replace('componentDemo#1', 'componentDemo#99')
      .replace(/#\d+$/, '#99');
    registry.restore({
      [recordedAddress]: ['Ada Lovelace', 'Grace Hopper', 'User 7'],
    });
    first.release();

    current = ['Ada Lovelace', 'Grace Hopper'];
    registry.register('component:componentDemo#2 / state:users', {
      kind: 'state',
      name: 'users',
      hostTags: ['component:componentDemo#2'],
      read: () => current,
      write: (next) => {
        current = next as string[];
      },
    });

    expect(current).toEqual(['Ada Lovelace', 'Grace Hopper']);
  });

  it('does not restore an old instance snapshot while its primitive is still registered', () => {
    let previous = ['Ada Lovelace', 'Grace Hopper'];
    const first = registry.register('component:componentDemo#1 / state:users', {
      kind: 'state',
      name: 'users',
      hostTags: ['component:componentDemo#1'],
      read: () => previous,
      write: (next) => {
        previous = next as string[];
      },
    });
    const recordedAddress = first.address
      .replace('componentDemo#1', 'componentDemo#99')
      .replace(/#\d+$/, '#99');

    registry.restore({
      [recordedAddress]: ['Ada Lovelace', 'Grace Hopper', 'User 7'],
    });
    expect(previous).toEqual(['Ada Lovelace', 'Grace Hopper', 'User 7']);

    let next = ['Ada Lovelace', 'Grace Hopper'];
    registry.register('component:componentDemo#2 / state:users', {
      kind: 'state',
      name: 'users',
      hostTags: ['component:componentDemo#2'],
      read: () => next,
      write: (value) => {
        next = value as string[];
      },
    });

    expect(next).toEqual(['Ada Lovelace', 'Grace Hopper']);
    first.release();
    expect(next).toEqual(['Ada Lovelace', 'Grace Hopper']);
  });

  it('primes a replay snapshot for a primitive registered after its event', () => {
    let current = 0;
    registry.restore({ 'state:latePrimitive#4': 7 });

    const registerLatePrimitive = () =>
      ɵregisterCraftPrimitive({
        kind: 'state',
        name: 'latePrimitive',
        read: () => current,
        write: (next) => {
          current = next as number;
        },
        injector,
      });
    injector.run(registerLatePrimitive);

    expect(current).toBe(7);
  });

  it('keeps two instances of the same host apart', () => {
    const { Row } = craftService(
      { name: 'Row', providedIn: 'function' },
      function* () {
        yield* state('value', 'a');
      },
    );

    injector.run(() => {
      craftUse(Row());
      craftUse(Row());
    });

    const entries = registry.list().filter((entry) => entry.name === 'value');

    // Both instances are registered, and neither overwrote the other.
    expect(entries).toHaveLength(2);
    expect(new Set(entries.map((entry) => entry.address)).size).toBe(2);

    // A service that can exist several times at once says WHICH one it is, so
    // the two are told apart by their host chain rather than only by the
    // registry's own tiebreaker — which is what snapshots and logs read.
    const hostChains = entries.map((entry) => entry.hostTags.join(' / '));
    expect(new Set(hostChains).size).toBe(2);
    for (const chain of hostChains) {
      expect(chain).toMatch(/service:Row#\d+/);
    }
  });

  it('leaves a singleton host unnumbered', () => {
    const { Settings } = craftService(
      { name: 'Settings', providedIn: 'global' },
      function* () {
        yield* state('theme', 'light');
      },
    );

    injector.run(() => craftUse(Settings()));

    const entry = registry
      .list()
      .find((candidate) => candidate.name === 'theme');

    // There is exactly one of it, so a number would be noise in every log line.
    expect(entry?.hostTags).toContain('service:Settings');
  });

  it('keeps a global service lazily defined under a host out of that host', () => {
    // Defined after the root injector exists, like a service of a lazy route:
    // the first component to ask for it must not lend it its host or lifetime.
    const { LateDesk } = craftService(
      { name: 'LateDesk', providedIn: 'global' },
      function* () {
        yield* state('draft', 'espresso', function* ({ set }) {
          yield* craftMethod('edit', (value: string) => set(value));
        });
      },
    );
    const dashboard = injector.run(() =>
      ɵcreateHostTaggedInjector(injector, 'component:Dashboard#1'),
    );
    dashboard.run(() => craftUse(LateDesk()));
    (dashboard as unknown as { destroy(): void }).destroy();

    const entry = registry
      .list()
      .find((candidate) => candidate.name === 'draft');
    expect(entry?.address).toBe(
      'service:LateDesk / state:draft / state:draft#1',
    );
    expect(entry?.read()).toBe('espresso');
  });
});

describe('priming repeated rows', () => {
  afterEach(() => vi.restoreAllMocks());

  const rowAddress = (n: number) =>
    `component:List#1 / component:Row#${n} / state:label#1`;
  const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

  function setup(
    primed: Record<number, string>,
    serverRows?: readonly number[],
    {
      inRow = false,
      withheld = [],
    }: { inRow?: boolean; withheld?: readonly number[] } = {},
  ) {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { injector } = setupCraftServiceTest();
    const registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
    registry.prime(
      Object.fromEntries(
        Object.entries(primed).map(([n, value]) => [rowAddress(+n), value]),
      ),
      serverRows?.map(rowAddress),
      withheld.map(rowAddress),
    );
    const values: Record<number, unknown> = {};
    const mount = async (...rows: number[]) => {
      for (const n of rows) {
        const base = rowAddress(n).replace(/#\d+$/, '');
        values[n] = `initial ${n}`;
        registry.register(base, {
          kind: 'state',
          name: 'label',
          hostTags: base.split(' / ').slice(0, -1),
          read: () => values[n],
          write: (value) => (values[n] = value),
          repeated: () => inRow,
        });
      }
      await nextTask();
      return values;
    };
    return { mount, warn };
  }

  it('gives a lone value to neither of two live rows', async () => {
    const { mount, warn } = setup({ 3: 'of 3' });

    expect(await mount(2, 3)).toEqual({ 2: 'initial 2', 3: 'initial 3' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('CRAFT_TRANSFER_PRIMING_UNMATCHED');
  });

  it('ignores an exact address once the ordinals have shifted', async () => {
    const { mount, warn } = setup({ 3: 'first', 4: 'second' });

    expect(await mount(2, 3)).toEqual({ 2: 'initial 2', 3: 'initial 3' });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('gives no row a value, even when the addresses correspond', async () => {
    const { mount, warn } = setup({ 3: 'of 3', 4: 'of 4' });

    expect(await mount(3, 4)).toEqual({ 3: 'initial 3', 4: 'initial 4' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('CRAFT_TRANSFER_PRIMING_UNMATCHED');
  });

  it('gives a lone value to no row of a list, even a lone one', async () => {
    const { mount, warn } = setup({ 3: 'of 3' }, undefined, { inRow: true });

    expect(await mount(3)).toEqual({ 3: 'initial 3' });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('reports a row the server sent nothing for', async () => {
    const { mount, warn } = setup({}, undefined, {
      inRow: true,
      withheld: [3],
    });

    expect(await mount(3)).toEqual({ 3: 'initial 3' });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('follows a single primitive whose ordinals differ', async () => {
    const { mount, warn } = setup({ 3: 'of 3' });

    expect(await mount(6)).toEqual({ 6: 'of 3' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('knows that the server had rows it sent nothing for', async () => {
    const { mount } = setup({ 3: 'of 3' }, [3, 4]);

    expect(await mount(2)).toEqual({ 2: 'initial 2' });
  });
});
