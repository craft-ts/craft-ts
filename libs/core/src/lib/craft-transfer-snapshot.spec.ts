import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftUse } from './craft-use';
import { CraftPrimitiveRegistry } from './craft-primitive-registry';
import { setupCraftServiceTest } from './setup-craft-service-test';
import {
  captureCraftTransferSnapshot,
  primeCraftTransferSnapshot,
  serializeCraftTransferSnapshot,
} from './craft-transfer-snapshot';
import {
  createCraftSecurityPolicy,
  type CraftTransferPolicy,
} from './craft-security';

type CraftTransferPolicyInput = Partial<CraftTransferPolicy>;

describe('Craft transfer snapshots', () => {
  afterEach(() => vi.restoreAllMocks());

  it('captures state and query metadata and serializes script text safely', () => {
    const { injector } = setupCraftServiceTest();
    const registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
    registry.register('component:App / state:message', {
      kind: 'state',
      name: 'message',
      hostTags: ['component:App'],
      read: () => '</script><script>alert("x")</script>\u2028',
      write: () => undefined,
    });
    registry.register('component:App / query:users', {
      kind: 'query',
      name: 'users',
      hostTags: ['component:App'],
      read: () => [{ id: 42 }],
      write: () => undefined,
      status: () => 'error',
      error: () => new TypeError('network failed'),
    });

    const snapshot = captureCraftTransferSnapshot(registry);
    expect(Object.values(snapshot.values)).toEqual([
      '</script><script>alert("x")</script>\u2028',
    ]);
    expect(Object.values(snapshot.queries)).toEqual([
      {
        status: 'error',
        value: [{ id: 42 }],
        error: { name: 'TypeError', message: 'network failed' },
      },
    ]);

    const serialized = serializeCraftTransferSnapshot(snapshot);
    expect(serialized).not.toContain('<');
    expect(serialized).not.toContain('>');
    expect(serialized).not.toContain('\u2028');
    expect(serialized).toContain('\\u003c/script\\u003e');
    expect(JSON.parse(serialized)).toEqual(snapshot);
  });

  it('primes primitives that register after the browser reads the snapshot', () => {
    const { injector } = setupCraftServiceTest();
    const registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
    let restored: unknown;
    primeCraftTransferSnapshot(registry, {
      version: 1,
      values: { 'component:App / state:count#1': 42 },
      queries: {},
    });

    registry.register('component:App / state:count', {
      kind: 'state',
      name: 'count',
      hostTags: ['component:App'],
      read: () => restored,
      write: (value) => {
        restored = value;
      },
    });

    expect(restored).toBe(42);
  });

  it('rejects cycles and non-plain transferable values', () => {
    const cycle: { self?: unknown } = {};
    cycle.self = cycle;
    const { injector } = setupCraftServiceTest();
    const cyclicRegistry = injector.run(() =>
      craftUse(CraftPrimitiveRegistry()),
    );
    cyclicRegistry.register('state:cycle', {
      kind: 'state',
      name: 'cycle',
      hostTags: [],
      read: () => cycle,
      write: () => undefined,
    });

    expect(() => captureCraftTransferSnapshot(cyclicRegistry)).toThrow(
      'contains a cycle',
    );

    const { injector: classRegistryInjector } = setupCraftServiceTest();
    const classRegistry = classRegistryInjector.run(() =>
      craftUse(CraftPrimitiveRegistry()),
    );
    classRegistry.register('state:date', {
      kind: 'state',
      name: 'date',
      hostTags: [],
      read: () => new Date(),
      write: () => undefined,
    });
    expect(() => captureCraftTransferSnapshot(classRegistry)).toThrow(
      'plain objects and arrays',
    );
  });

  it('matches an allowlist entry whatever ordinals it was written with', () => {
    const registry = registryOf(
      'component:App#2 / route:data#34 / query:users#1',
      'component:App#2 / route:data#34 / state:draft#1',
    );
    for (const entry of [
      'component:App#6 / route:data#33 / query:users#1',
      'component:App / route:data / query:users',
    ]) {
      const snapshot = captureCraftTransferSnapshot(registry, {
        policy: { mode: 'allowlist', allow: [entry] },
      });
      expect(Object.keys(snapshot.queries)).toEqual([
        'component:App#2 / route:data#34 / query:users#1',
      ]);
      expect(snapshot.values).toEqual({});
    }
  });

  it('warns once when a listed name is rendered under another path', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = registryOf(
      'component:App#2 / component:Shell#3 / query:users#1',
    );
    const policy = {
      mode: 'allowlist',
      allow: ['component:App#2 / query:users#1'],
    } as const;

    const snapshot = captureCraftTransferSnapshot(registry, { policy });
    captureCraftTransferSnapshot(registry, { policy });

    expect(snapshot.queries).toEqual({});
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(
      'CRAFT_TRANSFER_ALLOWLIST_UNMATCHED',
    );
    expect(warn.mock.calls[0][0]).toContain(
      'replace the entry with "component:App / component:Shell / query:users"',
    );
  });

  it('stays silent when nothing was meant to travel', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = registryOf('component:App#2 / state:draft#1');
    const elsewhere = ['component:App / route:data / query:users'];

    for (const policy of [
      { mode: 'deny', allow: elsewhere },
      { mode: 'legacy', allow: elsewhere },
      { mode: 'allowlist' },
      { mode: 'allowlist', allow: [] },
      // Another page of the same application: the entry is simply not here.
      { mode: 'allowlist', allow: elsewhere },
      { mode: 'allowlist', allow: ['component:App / state:draft'] },
    ] as const) {
      captureCraftTransferSnapshot(registry, { policy });
    }

    expect(warn).not.toHaveBeenCalled();
  });

  it('never guesses between repeated instances', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = registryOf(
      'component:List#1 / component:Row#2 / state:label#1',
      'component:List#1 / component:Row#3 / state:label#1',
    );
    const capture = (entry: string) =>
      Object.keys(
        captureCraftTransferSnapshot(registry, {
          policy: { mode: 'allowlist', allow: [entry] },
        }).values,
      );

    expect(capture('component:List / component:Row / state:label')).toEqual([]);
    expect(warn.mock.calls[0]?.[0]).toContain('matches several instances');
    expect(
      capture('component:List#1 / component:Row#3 / state:label#1'),
    ).toEqual(['component:List#1 / component:Row#3 / state:label#1']);
  });
});

function registryOf(...addresses: readonly string[]) {
  const { injector } = setupCraftServiceTest();
  const registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
  for (const address of addresses) {
    const base = address.replace(/#\d+$/, '');
    registry.register(base, {
      kind: base.includes('query:') ? 'query' : 'state',
      name: base.slice(base.lastIndexOf(':') + 1),
      hostTags: base.split(' / ').slice(0, -1),
      read: () => address,
      write: () => undefined,
    });
  }
  return registry;
}

describe('Craft transfer redaction', () => {
  afterEach(() => vi.restoreAllMocks());

  const capture = (
    registry: ReturnType<typeof holding>,
    transfer: CraftTransferPolicyInput = {},
  ) =>
    captureCraftTransferSnapshot(registry, {
      policy: createCraftSecurityPolicy({
        transfer: { mode: 'legacy', ...transfer },
      }).transfer,
    }).values;

  it('keeps redacting when the ordinals of an address change', () => {
    const registry = holding({
      'component:App#6 / state:user#2': { email: 'ada@example.com', id: 1 },
    });

    const values = capture(registry, {
      redact: {
        // Written against the render the author read, with other ordinals.
        'component:App#2 / state:user#1': (value) => ({
          ...(value as object),
          email: undefined,
        }),
      },
    });

    expect(JSON.stringify(values)).not.toContain('ada@example.com');
  });

  it('redacts every instance of a declaration and tells them apart', () => {
    const registry = holding({
      'component:Row#2 / state:note#1': 'private 2',
      'component:Row#3 / state:note#1': 'private 3',
    });
    const seen: string[] = [];

    const values = capture(registry, {
      redact: {
        'component:Row / state:note': (_value, instanceAddress) => {
          seen.push(instanceAddress);
          return '***';
        },
      },
    });

    expect(Object.values(values)).toEqual(['***', '***']);
    expect(seen).toEqual([
      'component:Row#2 / state:note#1',
      'component:Row#3 / state:note#1',
    ]);
  });

  it('warns once when a redactor misses a primitive that travels', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = holding({
      'component:App#2 / component:Shell#3 / state:user#1': 'ada',
    });
    const redact = { 'component:App / state:user': () => undefined };

    capture(registry, { redact });
    capture(registry, { redact });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('CRAFT_TRANSFER_REDACT_UNMATCHED');
    expect(warn.mock.calls[0][0]).toContain(
      'replace the key with "component:App / component:Shell / state:user"',
    );
  });

  it('stays silent when nothing at risk is left unredacted', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = holding({ 'component:App#2 / state:draft#1': 'd' });
    const redact = { 'component:Other / state:user': () => undefined };

    capture(registry, { redact });
    // Same name, but it stays on the server: nothing can leak.
    captureCraftTransferSnapshot(registry, {
      policy: {
        mode: 'allowlist',
        allow: [],
        redact: { 'component:Other / state:draft': () => undefined },
      },
    });

    expect(warn).not.toHaveBeenCalled();
  });

  it('refuses the former function form instead of ignoring it', () => {
    const redact = (() => undefined) as never;

    expect(() => createCraftSecurityPolicy({ transfer: { redact } })).toThrow(
      'CRAFT_SECURITY_POLICY_INVALID',
    );
    expect(() =>
      captureCraftTransferSnapshot(holding({}), {
        policy: { mode: 'legacy', redact },
      }),
    ).toThrow('CRAFT_SECURITY_POLICY_INVALID');
  });

  // Real addresses end in "#n", which hid the name from the built-in filter.
  it('drops a primitive with a sensitive name from a real address', () => {
    const registry = holding({
      'component:App#2 / state:token#1': 's3cr3t-a',
      'state:password / state:password#1': 's3cr3t-b',
      'component:App#2 / state:title#1': 'hello',
    });

    expect(Object.values(capture(registry))).toEqual(['hello']);
  });

  it('says so when the built-in filter withholds a listed primitive', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registry = holding({ 'component:App#2 / state:session#1': 'abc' });

    const { values } = captureCraftTransferSnapshot(registry, {
      policy: {
        mode: 'allowlist',
        allow: ['component:App / state:session'],
      },
    });

    expect(values).toEqual({});
    expect(warn.mock.calls[0]?.[0]).toContain(
      'CRAFT_TRANSFER_SENSITIVE_WITHHELD',
    );
  });
});

function holding(values: Record<string, unknown>) {
  const { injector } = setupCraftServiceTest();
  const registry = injector.run(() => craftUse(CraftPrimitiveRegistry()));
  for (const [address, value] of Object.entries(values)) {
    const base = address.replace(/#\d+$/, '');
    registry.register(base, {
      kind: 'state',
      name: base.slice(base.lastIndexOf(':') + 1),
      hostTags: base.split(' / ').slice(0, -1),
      read: () => value,
      write: () => undefined,
    });
  }
  return registry;
}

describe('Craft transfer of repeated instances', () => {
  it('tells the browser about the rows it sends nothing for', async () => {
    const address = (n: number) => `component:Row#${n} / state:label#1`;
    const snapshot = captureCraftTransferSnapshot(
      registryOf(address(3), address(4)),
      { policy: { mode: 'allowlist', allow: [address(4)] } },
    );

    expect(snapshot.values).toEqual({ [address(4)]: address(4) });
    expect(snapshot.untransferred).toEqual([address(3)]);
    expect(() =>
      primeCraftTransferSnapshot(registryOf(), {
        ...snapshot,
        untransferred: ['not an address'],
      }),
    ).toThrow('CRAFT_TRANSFER_SNAPSHOT_INVALID');

    // The browser draws 4 for what was the server's row 3.
    const browser = registryOf();
    primeCraftTransferSnapshot(browser, snapshot);
    let value = 'initial';
    for (const n of [4, 5]) {
      browser.register(address(n).replace(/#\d+$/, ''), {
        kind: 'state',
        name: 'label',
        hostTags: [`component:Row#${n}`],
        read: () => value,
        write: (next) => {
          if (n === 4) value = next as string;
        },
      });
    }
    await Promise.resolve();

    expect(value).toBe('initial');
  });
});
