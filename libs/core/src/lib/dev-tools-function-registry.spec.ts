import { describe, expect, it, vi } from 'vitest';
import type {
  PrimitiveMethodRuntimeContext,
  PrimitiveMethodRuntimeKind,
} from './primitive-method-runtime-context';
import type { PrimitiveResourceRuntimeContext } from './primitive-resource-runtime-context';
import { ɵanswerCraftBridgeRequest } from './dev-tools-bridge-methods';
import {
  ɵanswerCraftRegistryRequest,
  ɵcreateCraftFunctionRegistry,
  ɵregisterCraftRegistryBridgeMethods,
} from './dev-tools-function-registry';

describe('dev tools function registry', () => {
  it('publishes registrations and cleanup, and tells its listeners', () => {
    const registry = ɵcreateCraftFunctionRegistry();
    const changed = vi.fn();
    registry.subscribe(changed);

    const cleanup = registry.register(
      'save',
      ['Editor', 'Document'],
      () => undefined,
    );

    expect(registry.entries()).toEqual([
      {
        key: 'save <= Editor > Document',
        hostName: 'save',
        ancestry: ['Editor', 'Document'],
        capabilities: [],
        overrideActive: false,
      },
    ]);
    expect(changed).toHaveBeenCalled();
    cleanup();
    expect(registry.entries()).toEqual([]);
  });

  it('invokes the current entry and logs the call', () => {
    const registry = ɵcreateCraftFunctionRegistry();
    const functionRef = vi.fn(
      (left: unknown, right: unknown) => Number(left) + Number(right),
    );
    registry.register('sum', [], functionRef);

    expect(registry.invoke('sum', [2, 3])).toBe(5);
    expect(functionRef).toHaveBeenCalledWith(2, 3);
    expect(registry.logs().map(({ event }) => event)).toEqual([
      'registered',
      'call-started',
      'call-succeeded',
    ]);
  });

  it('does not let stale cleanup remove a replacement entry', () => {
    const registry = ɵcreateCraftFunctionRegistry();
    const staleCleanup = registry.register('save', [], () => 'old');
    registry.register('save', [], () => 'new');
    staleCleanup();
    expect(registry.invoke('save')).toBe('new');
  });

  it('reports unavailable entries and asynchronous failures', async () => {
    const registry = ɵcreateCraftFunctionRegistry();
    expect(() => registry.invoke('missing')).toThrow(
      'Registry entry "missing" is not available',
    );
    registry.register('fail', [], async () => {
      throw new Error('boom');
    });
    await expect(registry.invoke('fail')).rejects.toThrow('boom');
    expect(registry.logs().at(-1)).toMatchObject({
      event: 'call-failed',
      key: 'fail',
      message: 'Call to fail failed: boom',
    });
  });

  it('replaces a state method at runtime and restores the original behavior', () => {
    const registry = ɵcreateCraftFunctionRegistry();
    const state = primitiveContext('state', 0);
    const original = vi.fn(() =>
      state.update((current) => Number(current) + 1),
    );
    registry.register('method:increment', ['state'], original, state);

    const details = registry.override(
      'method:increment <= state',
      '({ state }) => state.update(current => current + 10)',
    );
    expect(
      registry.executeOverride('method:increment <= state', [], state).matched,
    ).toBe(true);
    expect(state.get()).toBe(10);
    expect(original).not.toHaveBeenCalled();
    expect(details).toMatchObject({
      capabilities: ['state.get', 'state.set', 'state.update', 'state.patch'],
      overrideActive: true,
      originalSource: '() => update(current => current + 1)',
      override: {
        source: '({ state }) => state.update(current => current + 10)',
      },
    });

    registry.restore('method:increment <= state');
    original();
    expect(state.get()).toBe(11);
    expect(registry.get('method:increment <= state')?.overrideActive).toBe(
      false,
    );
  });

  it('rejects invalid, unavailable and non-primitive overrides, and never falls back', () => {
    const registry = ɵcreateCraftFunctionRegistry();
    const state = primitiveContext('state', 0);
    const original = vi.fn();
    registry.register('plain', [], () => undefined);
    registry.register('state-method', [], original, state);

    expect(() => registry.override('missing', '() => undefined')).toThrow(
      'Registry entry "missing" is not available',
    );
    expect(() => registry.override('plain', '() => undefined')).toThrow(
      'does not expose primitive runtime capabilities',
    );
    expect(() => registry.override('state-method', '({')).toThrow(
      'Invalid override source',
    );
    expect(registry.get('state-method')?.overrideActive).toBe(false);

    registry.override(
      'state-method',
      '() => { throw new Error("override boom") }',
    );
    expect(() => registry.executeOverride('state-method', [], state)).toThrow(
      'override boom',
    );
    expect(original).not.toHaveBeenCalled();
    expect(registry.logs().at(-1)).toMatchObject({
      event: 'override-failed',
      key: 'state-method',
    });
  });

  it('reads and mutates primitive values directly, grouped ones by id', () => {
    const registry = ɵcreateCraftFunctionRegistry();
    registry.registerResource(
      'queryParams',
      ['component:List#1'],
      resourceContext('queryParams', { count: 0 }),
    );
    const key = 'queryParams <= component:List#1';

    expect(registry.get(key)).toMatchObject({
      capabilities: [
        'queryParams.get',
        'queryParams.set',
        'queryParams.update',
        'queryParams.patch',
      ],
      primitive: { kind: 'queryParams', grouped: false, ids: [] },
    });
    expect(registry.resourceSet(key, { count: 1 })).toEqual({ count: 1 });
    expect(
      registry.resourceUpdate(
        key,
        '(current) => ({ count: current.count + 10 })',
      ),
    ).toEqual({ count: 11 });
    expect(registry.resourcePatch(key, '() => ({ extra: true })')).toEqual({
      count: 11,
      extra: true,
    });
    expect(registry.resourceGet(key)).toEqual({ count: 11, extra: true });
    expect(registry.logs().map(({ event }) => event)).toEqual([
      'registered',
      'primitive-mutated',
      'primitive-mutated',
      'primitive-mutated',
      'primitive-read',
    ]);

    registry.registerResource(
      'query',
      ['component:List#1'],
      groupedResourceContext(),
    );
    const grouped = 'query <= component:List#1';
    registry.resourceSet(grouped, { name: 'first' }, 'page-1');
    expect(registry.resourceGet(grouped, 'page-1')).toEqual({ name: 'first' });
    expect(registry.get(grouped)?.capabilities).toContain('query.select');
    expect(registry.get(grouped)?.primitive?.ids).toEqual(['page-1']);

    registry.register('plain', [], () => undefined);
    expect(() => registry.resourceSet('plain', 1)).toThrow(
      'does not expose primitive value capabilities',
    );
  });
});

describe('registry bridge requests', () => {
  it('answers list, call, logs and errors like the demo bridge did', async () => {
    const registry = ɵcreateCraftFunctionRegistry();
    registry.register('save', ['Editor'], () => undefined);
    const send = vi.fn((value: unknown) => `received:${String(value)}`);
    registry.register('send', [], send);
    const answer = (
      method: Parameters<typeof ɵanswerCraftRegistryRequest>[1],
      params = {},
    ) => ɵanswerCraftRegistryRequest(registry, method, params);

    expect(answer('registry/list')).toEqual([
      expect.objectContaining({ key: 'save <= Editor', capabilities: [] }),
      expect.objectContaining({ key: 'send' }),
    ]);
    expect(answer('registry/call', { key: 'send', args: [42] })).toBe(
      'received:42',
    );
    expect(() => answer('registry/call', { key: 'send', args: 1 })).toThrow(
      'params.args must be an array',
    );
    expect(() => answer('registry/get', { key: 'nope' })).toThrow(
      'Registry entry "nope" is not available',
    );

    const lastId = registry.logs().at(-1)?.id ?? 0;
    registry.register('later', [], () => undefined);
    expect(answer('registry/logs', { sinceId: lastId })).toEqual([
      expect.objectContaining({ event: 'registered', key: 'later' }),
    ]);
  });

  it('routes primitive value requests with kind validation, and overrides', () => {
    const registry = ɵcreateCraftFunctionRegistry();
    registry.registerResource(
      'query',
      [],
      resourceContext('query', { count: 0 }),
    );
    const state = primitiveContext('state', 0);
    registry.register('increment', [], () => undefined, state);
    const answer = (
      method: Parameters<typeof ɵanswerCraftRegistryRequest>[1],
      params = {},
    ) => ɵanswerCraftRegistryRequest(registry, method, params);

    answer('registry/resource/set', {
      key: 'query',
      kind: 'query',
      value: { count: 1 },
    });
    expect(
      answer('registry/resource/update', {
        key: 'query',
        kind: 'query',
        source: '(current) => ({ count: current.count + 2 })',
      }),
    ).toEqual({ count: 3 });
    expect(() =>
      answer('registry/resource/get', { key: 'query', kind: 'mutation' }),
    ).toThrow('exposes query capabilities, not mutation');
    expect(() => answer('registry/resource/set', { key: 'query' })).toThrow(
      'params.value is required',
    );
    expect(() =>
      answer('registry/resource/patch', {
        key: 'query',
        source: 'x'.repeat(20_001),
      }),
    ).toThrow('exceeds 20000 characters');

    expect(
      answer('registry/override', {
        key: 'increment',
        source: '({ state }) => state.update(value => value + 10)',
      }),
    ).toMatchObject({ overrideActive: true });
    registry.executeOverride('increment', [], state);
    expect(state.get()).toBe(10);
    expect(answer('registry/restore', { key: 'increment' })).toMatchObject({
      overrideActive: false,
    });
  });

  it('answers registry/* over the MCP bridge once registered, and stops after', async () => {
    const registry = ɵcreateCraftFunctionRegistry();
    registry.register('save', [], () => 'saved');
    const unregister = ɵregisterCraftRegistryBridgeMethods(registry);
    const navigate = async () => undefined;

    await expect(
      ɵanswerCraftBridgeRequest('registry/call', { key: 'save' }, navigate),
    ).resolves.toBe('saved');
    unregister();
    await expect(
      ɵanswerCraftBridgeRequest('registry/list', {}, navigate),
    ).rejects.toThrow('does not answer registry/list');
  });
});

function primitiveContext<Kind extends PrimitiveMethodRuntimeKind>(
  kind: Kind,
  initialValue: unknown,
): PrimitiveMethodRuntimeContext<Kind> {
  let value = initialValue;
  return {
    kind,
    get: () => value,
    set: (next) => (value = next),
    update: (updater) => (value = updater(value)),
    patch: (updater) => (value = { ...(value as object), ...updater(value) }),
    originalSource: '() => update(current => current + 1)',
  };
}

function resourceContext(
  kind: PrimitiveResourceRuntimeContext['kind'],
  initialValue: unknown,
): PrimitiveResourceRuntimeContext {
  let value = initialValue;
  return {
    kind,
    grouped: false,
    ids: () => [],
    get: () => value,
    set: (next) => (value = next),
    update: (updater) => (value = updater(value)),
    patch: (updater) => (value = { ...(value as object), ...updater(value) }),
  };
}

function groupedResourceContext(): PrimitiveResourceRuntimeContext {
  const values = new Map<string, unknown>();
  const read = (id?: string) =>
    id === undefined ? Object.fromEntries(values) : values.get(id);
  return {
    kind: 'query',
    grouped: true,
    ids: () => [...values.keys()],
    get: read,
    set: (next, id) => (id === undefined ? next : values.set(id, next)),
    update: (updater, id) =>
      id === undefined ? undefined : values.set(id, updater(read(id))),
    patch: (updater, id) =>
      id === undefined
        ? undefined
        : values.set(id, { ...(read(id) as object), ...updater(read(id)) }),
  };
}
