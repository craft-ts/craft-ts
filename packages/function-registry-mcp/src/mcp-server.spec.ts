import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import { createRegistryMcpServer } from './mcp-server.js';

describe('registry MCP server', () => {
  it('answers the per-kind tool names of older clients only when asked to', async () => {
    const connect = async (legacyResourceTools: boolean) => {
      const request = vi.fn(async () => ({ ok: true }));
      const server = createRegistryMcpServer(
        { request },
        { legacyResourceTools },
      );
      const client = new Client({ name: 'older-client', version: '1.0.0' });
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
      await Promise.all([
        server.connect(serverTransport),
        client.connect(clientTransport),
      ]);
      return { client, request };
    };

    const legacy = await connect(true);
    const names = (await legacy.client.listTools()).tools.map(
      ({ name }) => name,
    );
    expect(
      names.filter((name) =>
        /^registry\.(query|mutation|asyncProcess|queryParams)\./.test(name),
      ),
    ).toHaveLength(16);
    await legacy.client.callTool({
      name: 'registry.query.update',
      arguments: {
        clientId: 'browser-a',
        key: 'products',
        id: 'page-1',
        source: '(current) => current',
      },
    });
    expect(legacy.request).toHaveBeenLastCalledWith(
      'registry/resource/update',
      {
        clientId: 'browser-a',
        key: 'products',
        id: 'page-1',
        source: '(current) => current',
        kind: 'query',
      },
    );
    await legacy.client.callTool({
      name: 'registry.queryParams.set',
      arguments: { key: 'queryParams', value: { page: 2 } },
    });
    expect(legacy.request).toHaveBeenLastCalledWith('registry/resource/set', {
      key: 'queryParams',
      value: { page: 2 },
      kind: 'queryParams',
    });

    const current = await connect(false);
    expect(
      (await current.client.listTools()).tools.map(({ name }) => name),
    ).not.toContain('registry.query.get');
    const refused = await current.client
      .callTool({ name: 'registry.query.get', arguments: { key: 'products' } })
      .catch((error: Error) => ({
        isError: true,
        content: [{ type: 'text', text: error.message }],
      }));
    expect(refused).toMatchObject({ isError: true });
    expect(current.request).not.toHaveBeenCalled();
  });

  it('exposes all registry capabilities and relays calls', async () => {
    const request = vi.fn(async () => [{ key: 'save' }]);
    const server = createRegistryMcpServer({ request });
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const tools = await client.listTools();
    expect(tools.tools.map(({ name }) => name)).toEqual([
      'page',
      'registry.clients',
      'bridge.timings',
      'registry.list',
      'registry.get',
      'registry.call',
      'registry.resource',
      'registry.override',
      'registry.restore',
      'registry.logs',
      'scenario.search',
      'scenario.get',
      'app.launch',
      'app.diff',
      'app.state',
      'app.replay',
      'app.handoff',
      'app.writes',
      'resume.doctor',
      'checkpoint.save',
      'checkpoint.list',
      'checkpoint.restore',
      'checkpoint.validate',
      'checkpoint.cleanup',
      'recipe.save',
      'recipe.run',
      'recipe.network',
      'recipe.repair',
    ]);

    await client.callTool({
      name: 'page',
      arguments: {
        clientId: 'browser-a',
        act: [{ id: 'email', fill: 'a@b.c' }],
        detail: 'controls',
        timeoutMs: 5_000,
      },
    });
    expect(request).toHaveBeenCalledWith('page', {
      clientId: 'browser-a',
      act: [{ id: 'email', fill: 'a@b.c' }],
      detail: 'controls',
      timeoutMs: 5_000,
    });

    await client.callTool({
      name: 'page',
      arguments: {
        act: [{ goto: '/login-form' }],
      },
    });
    expect(request).toHaveBeenCalledWith('page', {
      act: [{ goto: '/login-form' }],
    });

    await client.callTool({
      name: 'registry.clients',
      arguments: {},
    });
    expect(request).toHaveBeenCalledWith('registry/clients');

    await client.callTool({
      name: 'scenario.search',
      arguments: { clientId: 'browser-a', route: '/admin', q: 'staff' },
    });
    expect(request).toHaveBeenCalledWith('app/scenario-catalog', {
      clientId: 'browser-a',
      route: '/admin',
      q: 'staff',
    });
    await client.callTool({
      name: 'scenario.get',
      arguments: {
        operationId: 'ecommerce.catalog',
        scenarioId: 'catalog-with-seasonal-products',
      },
    });
    expect(request).toHaveBeenLastCalledWith('app/scenario-catalog', {
      operationId: 'ecommerce.catalog',
      scenarioId: 'catalog-with-seasonal-products',
    });

    const result = await client.callTool({
      name: 'registry.list',
      arguments: { clientId: 'browser-a' },
    });
    expect(request).toHaveBeenCalledWith('registry/list', {
      clientId: 'browser-a',
    });
    expect(result.structuredContent).toEqual({ result: [{ key: 'save' }] });

    await client.callTool({
      name: 'registry.resource',
      arguments: {
        clientId: 'browser-a',
        kind: 'query',
        op: 'update',
        key: 'query',
        id: 'page-1',
        source: '(current) => current',
      },
    });
    expect(request).toHaveBeenLastCalledWith('registry/resource/update', {
      clientId: 'browser-a',
      key: 'query',
      id: 'page-1',
      source: '(current) => current',
      kind: 'query',
    });

    await client.callTool({
      name: 'registry.resource',
      arguments: {
        clientId: 'browser-a',
        kind: 'queryParams',
        op: 'patch',
        key: 'queryParams',
        source: '() => ({ page: 2 })',
      },
    });
    expect(request).toHaveBeenLastCalledWith('registry/resource/patch', {
      clientId: 'browser-a',
      key: 'queryParams',
      source: '() => ({ page: 2 })',
      kind: 'queryParams',
    });

    await client.callTool({
      name: 'registry.override',
      arguments: {
        clientId: 'browser-a',
        key: 'increment',
        source: '({ state }) => state.update(value => value + 10)',
      },
    });
    expect(request).toHaveBeenLastCalledWith('registry/override', {
      clientId: 'browser-a',
      key: 'increment',
      source: '({ state }) => state.update(value => value + 10)',
    });

    await client.close();
    await server.close();
  });

  it('tells agents to omit clientId when exactly one tab is ready', async () => {
    const request = vi.fn(async () => []);
    const server = createRegistryMcpServer({ request });
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const tools = await client.listTools();
    const pageTool = tools.tools.find((tool) => tool.name === 'page');
    expect(pageTool?.description).toContain(
      'Omit clientId when exactly one tab is ready',
    );

    await client.close();
    await server.close();
  });

  it('serializes undefined tool results without invalid MCP content', async () => {
    const request = vi.fn(async () => undefined);
    const server = createRegistryMcpServer({ request });
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const result = await client.callTool({
      name: 'registry.resource',
      arguments: {
        clientId: 'browser-a',
        kind: 'query',
        op: 'patch',
        key: 'query',
        source: '(current) => current',
      },
    });

    expect(request).toHaveBeenCalledWith('registry/resource/patch', {
      clientId: 'browser-a',
      key: 'query',
      source: '(current) => current',
      kind: 'query',
    });
    expect(result.content).toEqual([{ type: 'text', text: 'null' }]);
    expect(result.structuredContent).toBeUndefined();

    await client.close();
    await server.close();
  });
  it('gives the person five minutes by default when handing off', async () => {
    const request = vi.fn(async () => ({ outcome: 'condition', waitedMs: 10 }));
    const server = createRegistryMcpServer({ request });
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    await client.callTool({
      name: 'app.handoff',
      arguments: {
        message: 'Connecte-toi en product-manager.',
        field: 'sign-in-password',
        until: {
          address: 'service:session / query:currentUser',
          path: 'role',
          equals: 'product-manager',
        },
      },
    });

    expect(request).toHaveBeenCalledWith('app/handoff', {
      message: 'Connecte-toi en product-manager.',
      field: 'sign-in-password',
      until: {
        address: 'service:session / query:currentUser',
        path: 'role',
        equals: 'product-manager',
      },
      timeoutMs: 300_000,
    });
    await client.close();
  });
  it('guides recipe authoring with typed hand-off steps and safe defaults', async () => {
    const posted: Record<string, unknown>[] = [];
    const appRequest = vi.fn(async () => ({
      catalogVersion: 'ecommerce-scenarios-1',
      operationId: 'ecommerce.product.delete',
      scenarioId: 'admin-deletes-croissant',
    }));
    const fetchStub = (async (
      _url: string | URL | Request,
      init?: RequestInit,
    ) => {
      posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({
        recipe: { id: '00000000-0000-4000-8000-000000000021' },
      });
    }) as typeof fetch;
    const server = createRegistryMcpServer(
      {
        request: appRequest,
      },
      { logServerUrl: 'http://log.test', fetch: fetchStub },
    );
    const client = new Client({
      name: 'recipe-authoring-test',
      version: '1.0.0',
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const listed = await client.listTools();
    const recipeSave = listed.tools.find(({ name }) => name === 'recipe.save');
    expect(recipeSave?.description).toContain('typed step schema');
    const deleteMock = {
      call: 'ecommerce.product.delete',
      defaultCaseId: 'removed',
      cases: [
        {
          id: 'removed',
          kind: 'success',
          scenario: {
            operationId: 'ecommerce.product.delete',
            scenarioId: 'admin-deletes-croissant',
            catalogVersion: 'ecommerce-scenarios-1',
          },
          nextChoices: { 'ecommerce.admin.overview': 'deleted' },
        },
      ],
    };
    const saveArguments = {
      sessionId: '00000000-0000-4000-8000-000000000001',
      beforeSequence: 40,
      origin: 'http://localhost:4300',
      name: 'Reprise après connexion',
      summary: 'Réouvre la session de démonstration.',
      objective: { goal: 'Reprendre après connexion' },
      network: { mode: 'mocked', mocks: [deleteMock] },
      steps: [
        { type: 'goto', route: '/connexion' },
        {
          type: 'handoff',
          message: 'Connecte-toi, puis je continue.',
          field: 'sign-in-password',
          until: {
            address: 'service:session / query:currentUser',
            path: 'token',
            unmasked: true,
          },
        },
        { type: 'checkpoint', ttlReason: 'Session de démonstration.' },
      ],
    };
    const savedResult = await client.callTool({
      name: 'recipe.save',
      arguments: saveArguments,
    });
    expect(savedResult.isError, JSON.stringify(savedResult)).not.toBe(true);

    expect(posted[0]).toMatchObject({
      objective: {
        goal: 'Reprendre après connexion',
        exact: [],
        approximate: [],
        mayWrite: false,
      },
      strategy: 'autonomous',
      network: { mode: 'mocked', mocks: [deleteMock] },
      steps: [
        { type: 'goto', route: '/connexion' },
        {
          type: 'handoff',
          field: 'sign-in-password',
          until: { path: 'token', unmasked: true },
        },
        { type: 'checkpoint' },
      ],
      cleanup: [],
      revisions: [],
    });
    expect(appRequest).toHaveBeenCalledWith('app/scenario-catalog', {
      operationId: 'ecommerce.product.delete',
      scenarioId: 'admin-deletes-croissant',
    });
    appRequest.mockResolvedValue({
      catalogVersion: 'stale-catalog-version',
      operationId: 'ecommerce.product.delete',
      scenarioId: 'admin-deletes-croissant',
    });
    const staleResult = await client.callTool({
      name: 'recipe.save',
      arguments: saveArguments,
    });
    expect(staleResult.isError).toBe(true);
    expect(posted).toHaveLength(1);
    await client.close();
  });
  it('keeps the recipe tool call open long enough for a human hand-off', async () => {
    const recipeId = '00000000-0000-4000-8000-000000000011';
    const request = vi.fn(async () => ({
      runId: '00000000-0000-4000-8000-000000000012',
      status: 'completed',
    }));
    const server = createRegistryMcpServer({ request });
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    await client.callTool({ name: 'recipe.run', arguments: { id: recipeId } });

    expect(request).toHaveBeenCalledWith('app/recipe/run', {
      id: recipeId,
      timeoutMs: 15 * 60_000,
    });
    await client.close();
  });
  it('freezes the tab state with the expiry the AI chose', async () => {
    const request = vi.fn(async (method: string) =>
      method === 'app/checkpoint/capture'
        ? {
            origin: 'http://localhost:4300',
            snapshot: { format: 'craft-debug-app-snapshot', route: '/admin' },
          }
        : [{ ok: true }],
    );
    const posted: Array<{ url: string; method?: string; body?: unknown }> = [];
    const fetchStub = (async (url: string, init?: RequestInit) => {
      posted.push({
        url,
        ...(init?.method ? { method: init.method } : {}),
        ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}),
      });
      return Response.json(
        init?.method === 'POST'
          ? { checkpoint: { id: 'c1' } }
          : { deleted: true },
      );
    }) as typeof fetch;
    const server = createRegistryMcpServer(
      { request },
      { logServerUrl: 'http://log.test/', fetch: fetchStub },
    );
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const before = Date.now();
    const saved = await client.callTool({
      name: 'checkpoint.save',
      arguments: {
        sessionId: '00000000-0000-4000-8000-000000000001',
        beforeSequence: 40,
        ttlMs: 2 * 60 * 60_000,
        ttlReason: 'jeton de session valable deux heures',
        probes: [{ url: '/api/products/flat-white', expect: { status: 200 } }],
        deviations: ['connectée avec ines@staging'],
      },
    });
    expect(saved.structuredContent).toEqual({ result: { id: 'c1' } });
    expect(request).toHaveBeenCalledWith('app/checkpoint/capture', {});
    const body = posted[0]!.body as Record<string, unknown>;
    expect(posted[0]!.url).toBe('http://log.test/sessions/checkpoints');
    expect(body).toMatchObject({
      sessionId: '00000000-0000-4000-8000-000000000001',
      origin: 'http://localhost:4300',
      snapshot: { route: '/admin' },
      ttlReason: 'jeton de session valable deux heures',
    });
    expect(
      Date.parse(String(body['expiresAt'])) - before,
    ).toBeGreaterThanOrEqual(2 * 60 * 60_000 - 1_000);

    const cleaned = await client.callTool({
      name: 'checkpoint.cleanup',
      arguments: { id: '00000000-0000-4000-8000-0000000000c1' },
    });
    expect(cleaned.structuredContent).toEqual({
      result: { cleaned: [{ ok: true }], forgotten: true },
    });
    expect(posted.at(-1)).toEqual({
      url: 'http://log.test/sessions/checkpoints/00000000-0000-4000-8000-0000000000c1',
      method: 'DELETE',
    });
    await client.close();
  });

  it('reads and writes every primitive value kind through registry.resource', async () => {
    const request = vi.fn(async () => ({ count: 1 }));
    const { client } = await connect(request);

    await client.callTool({
      name: 'registry.resource',
      arguments: { kind: 'mutation', op: 'get', key: 'save', id: 'a' },
    });
    expect(request).toHaveBeenLastCalledWith('registry/resource/get', {
      key: 'save',
      id: 'a',
      kind: 'mutation',
    });

    await client.callTool({
      name: 'registry.resource',
      arguments: { kind: 'asyncProcess', op: 'set', key: 'run', value: null },
    });
    expect(request).toHaveBeenLastCalledWith('registry/resource/set', {
      key: 'run',
      value: null,
      kind: 'asyncProcess',
    });

    // Fields another op does not take are not relayed.
    await client.callTool({
      name: 'registry.resource',
      arguments: {
        kind: 'query',
        op: 'get',
        key: 'list',
        value: 1,
        source: '() => 1',
      },
    });
    expect(request).toHaveBeenLastCalledWith('registry/resource/get', {
      key: 'list',
      kind: 'query',
    });

    request.mockClear();
    const missingValue = await client.callTool({
      name: 'registry.resource',
      arguments: { kind: 'query', op: 'set', key: 'list' },
    });
    expect(missingValue.isError).toBe(true);
    const missingSource = await client.callTool({
      name: 'registry.resource',
      arguments: { kind: 'query', op: 'update', key: 'list' },
    });
    expect(missingSource.isError).toBe(true);
    const groupedQueryParams = await client.callTool({
      name: 'registry.resource',
      arguments: { kind: 'queryParams', op: 'get', key: 'filters', id: 'x' },
    });
    expect(groupedQueryParams.isError).toBe(true);
    expect(request).not.toHaveBeenCalled();
    await client.close();
  });

  it('points to app.state and page when the tab has no registry bridge', async () => {
    const request = vi.fn(async (method: string) => {
      throw new Error(`This app does not answer ${method}.`);
    });
    const { client } = await connect(request);

    for (const [name, args] of [
      ['registry.list', {}],
      ['registry.resource', { kind: 'query', op: 'get', key: 'list' }],
    ] as const) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).toBe(true);
      const text = JSON.stringify(result.content);
      expect(text).toContain('app.state');
      expect(text).toContain('page');
      expect(text).not.toContain('This app does not answer registry/');
    }

    // Other failures keep their own message.
    request.mockRejectedValueOnce(
      new Error('Registry entry "x" is not available'),
    );
    const other = await client.callTool({
      name: 'registry.get',
      arguments: { key: 'x' },
    });
    expect(JSON.stringify(other.content)).toContain(
      'Registry entry \\"x\\" is not available',
    );
    await client.close();
  });

  it('accepts a visible-text condition wherever a condition is accepted', async () => {
    const request = vi.fn(async () => ({ outcome: 'condition', waitedMs: 1 }));
    const { client } = await connect(request);
    const handedOff = await client.callTool({
      name: 'app.handoff',
      arguments: {
        message: 'Valide le paiement.',
        until: { text: 'Commande confirmée' },
      },
    });
    expect(handedOff.isError, JSON.stringify(handedOff)).not.toBe(true);
    expect(request).toHaveBeenLastCalledWith('app/handoff', {
      message: 'Valide le paiement.',
      until: { text: 'Commande confirmée' },
      timeoutMs: 300_000,
    });
    await client.close();
  });

  it('answers recipe.repair with a summary, not the whole recipe', async () => {
    const recipeId = '00000000-0000-4000-8000-000000000031';
    const runId = '00000000-0000-4000-8000-000000000032';
    const stored = {
      id: recipeId,
      steps: [
        { type: 'goto', route: '/a' },
        { type: 'goto', route: '/b' },
        { type: 'goto', route: '/c' },
      ],
      revisions: [],
    };
    const posted: Record<string, unknown>[] = [];
    const fetchStub = (async (
      _url: string | URL | Request,
      init?: RequestInit,
    ) => {
      if (init?.method !== 'POST') return Response.json({ recipe: stored });
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posted.push(body);
      return Response.json({
        recipe: {
          ...body,
          validation: { status: 'draft', issues: [], updatedAt: 'now' },
        },
      });
    }) as typeof fetch;
    const request = vi.fn(async () => ({ updated: true, runId, nextStep: 1 }));
    const { client } = await connect(request, {
      logServerUrl: 'http://log.test',
      fetch: fetchStub,
    });

    const repaired = await client.callTool({
      name: 'recipe.repair',
      arguments: {
        id: recipeId,
        runId,
        fromStep: 1,
        steps: [
          {
            type: 'expect',
            level: 'essential',
            condition: { text: 'Bienvenue' },
          },
        ],
        reason: 'The page shows the outcome.',
      },
    });

    expect(repaired.isError, JSON.stringify(repaired)).not.toBe(true);
    expect(posted[0]?.['steps']).toEqual([
      { type: 'goto', route: '/a' },
      { type: 'expect', level: 'essential', condition: { text: 'Bienvenue' } },
    ]);
    expect(request).toHaveBeenCalledWith('app/recipe/repair', {
      id: recipeId,
      runId,
      fromStep: 1,
      steps: [
        {
          type: 'expect',
          level: 'essential',
          condition: { text: 'Bienvenue' },
        },
      ],
      reason: 'The page shows the outcome.',
    });
    expect(repaired.structuredContent).toEqual({
      result: {
        recipeId,
        validation: { status: 'draft', issues: [] },
        steps: 2,
        replaced: { fromStep: 1, count: 1 },
        runId,
        applied: { updated: true, runId, nextStep: 1 },
        next: expect.stringContaining('recipe.run'),
      },
    });
    await client.close();
  });

  it('keeps the tool definitions small', async () => {
    const { client } = await connect(vi.fn(async () => null));
    const { tools } = await client.listTools();
    const size = (name: string) =>
      JSON.stringify(tools.find((tool) => tool.name === name)).length;

    expect(tools).toHaveLength(28);
    // 43 tools and 55.7k characters before registry.resource and the shared
    // recipe step schema; recipe.save was 14.4k, recipe.repair 11k.
    expect(JSON.stringify(tools).length).toBeLessThan(34_000);
    expect(size('recipe.save')).toBeLessThan(9_000);
    expect(size('recipe.repair')).toBeLessThan(6_000);
    await client.close();
  });
});

async function connect(
  request: (
    method: string,
    params?: Record<string, unknown>,
  ) => Promise<unknown>,
  options: Parameters<typeof createRegistryMcpServer>[1] = {},
) {
  const server = createRegistryMcpServer(
    { request: request as never },
    options,
  );
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return { server, client };
}
