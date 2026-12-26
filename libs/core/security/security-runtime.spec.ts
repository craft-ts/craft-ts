import { describe, expect, it } from 'vitest';
import { CraftPrimitiveRegistry } from '../src/lib/craft-primitive-registry';
import { craftUse } from '../src/lib/craft-use';
import { setupCraftServiceTest } from '../src/lib/setup-craft-service-test';
import {
  captureCraftTransferSnapshot,
  primeCraftTransferSnapshot,
} from '../src/lib/craft-transfer-snapshot';
import {
  CraftSecurityError,
  DEFAULT_CRAFT_SECURITY_POLICY,
} from '../src/lib/craft-security';
import { createServer } from '../src/lib/server';
import { serverFunction } from '../src/lib/server-function';
import type { StandardSchemaV1 } from '../src/lib/standard-schema';

const anySchema: StandardSchemaV1<unknown, unknown> = {
  '~standard': {
    version: 1,
    vendor: 'security-test',
    types: undefined,
    validate: (value) => ({ value }),
  },
};

function jsonRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request('https://craft.test/__server-functions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('core security runtime', () => {
  it('denies unlisted transfer entries and validates client snapshots', () => {
    const registryInjector = setupCraftServiceTest().injector;
    const registry = registryInjector.run(() =>
      craftUse(CraftPrimitiveRegistry()),
    );
    registry.register('state:public', {
      kind: 'state',
      name: 'public',
      hostTags: [],
      read: () => 'ok',
      write: () => undefined,
    });
    registry.register('state:secret', {
      kind: 'state',
      name: 'secret',
      hostTags: [],
      transfer: false,
      read: () => 'nope',
      write: () => undefined,
    });
    const snapshot = captureCraftTransferSnapshot(registry, {
      policy: { mode: 'allowlist', allow: ['state:public#1'], maxDepth: 2 },
    });
    expect(snapshot.values).toEqual({ 'state:public#1': 'ok' });
    expect(() =>
      primeCraftTransferSnapshot(
        registry,
        {
          version: 1,
          values: { 'state:public#1': { a: { b: { c: 1 } } } },
          queries: {},
        },
        { mode: 'allowlist', maxDepth: 2 },
      ),
    ).toThrow(CraftSecurityError);
  });

  it('transfers nothing under the default policy', () => {
    const registryInjector = setupCraftServiceTest().injector;
    const registry = registryInjector.run(() =>
      craftUse(CraftPrimitiveRegistry()),
    );
    // Ce que pose le framework pour une primitive ordinaire.
    registry.register('state:userEmail', {
      kind: 'state',
      name: 'userEmail',
      hostTags: [],
      transfer: true,
      read: () => 'romain@example.com',
      write: () => undefined,
    });
    const snapshot = captureCraftTransferSnapshot(registry, {
      policy: DEFAULT_CRAFT_SECURITY_POLICY.transfer,
    });
    expect(snapshot.values).toEqual({});
  });

  it('limits server-function bodies and hides unexpected errors', async () => {
    const fn = serverFunction('security.echo', anySchema, {
      exposure: 'client',
    })
      .handler(() => {
        throw new Error('private database details');
      })
      .exposeErrors({});
    const server = createServer({
      functions: [fn],
      runtimeOptions: { maxBodyBytes: 128, timeoutMs: 50 },
    });
    const oversized = await server.handle(
      jsonRequest({ id: 'security.echo', input: 'x'.repeat(300) }),
    );
    expect(oversized.status).toBe(413);
    const failed = await server.handle(
      jsonRequest({ id: 'security.echo', input: null }),
    );
    expect(failed.status).toBe(500);
    await expect(failed.json()).resolves.toEqual({
      error: {
        code: 'CRAFT_SERVER_FUNCTION_INTERNAL',
        message: 'The server function failed.',
      },
    });
    expect(failed.headers.get('cache-control')).toBe('no-store');
    expect(failed.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('rejects cross-site invocations of the server-function protocol', async () => {
    let called = false;
    const fn = serverFunction('security.delete', anySchema, {
      exposure: 'client',
    })
      .handler(() => {
        called = true;
        return 'deleted';
      })
      .exposeErrors({});
    const server = createServer({ functions: [fn] });

    // Requête « simple » d'un formulaire tiers : pas de préflight CORS.
    const simple = await server.handle(
      new Request('https://craft.test/__server-functions', {
        method: 'POST',
        headers: {
          'content-type': 'text/plain;charset=UTF-8',
          origin: 'https://evil.test',
        },
        body: JSON.stringify({ id: 'security.delete', input: null }),
      }),
    );
    expect(simple.status).toBe(415);

    const crossOrigin = await server.handle(
      jsonRequest(
        { id: 'security.delete', input: null },
        { origin: 'https://evil.test' },
      ),
    );
    expect(crossOrigin.status).toBe(403);

    const crossSite = await server.handle(
      jsonRequest(
        { id: 'security.delete', input: null },
        { 'sec-fetch-site': 'cross-site' },
      ),
    );
    expect(crossSite.status).toBe(403);
    expect(called).toBe(false);

    const sameOrigin = await server.handle(
      jsonRequest(
        { id: 'security.delete', input: null },
        { origin: 'https://craft.test' },
      ),
    );
    expect(sameOrigin.status).toBe(200);
    expect(called).toBe(true);
  });

  it('does not let an unknown function id be distinguished', async () => {
    const fn = serverFunction('security.known', anySchema, {
      exposure: 'client',
    })
      .handler(() => 'ok')
      .exposeErrors({});
    const server = createServer({ functions: [fn] });
    const unknown = await server.handle(
      jsonRequest({ id: 'security.unknown', input: null }),
    );
    expect(unknown.status).toBe(400);
    await expect(unknown.json()).resolves.toEqual({
      error: { code: 'CRAFT_SERVER_FUNCTION_REQUEST_INVALID' },
    });
  });

  it('refuses a chunked body larger than the limit without buffering it', async () => {
    const fn = serverFunction('security.echo', anySchema, {
      exposure: 'client',
    })
      .handler(() => 'ok')
      .exposeErrors({});
    const server = createServer({
      functions: [fn],
      runtimeOptions: { maxBodyBytes: 1_024 },
    });
    let produced = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        produced += 1;
        // Un client hostile n'annonce pas Content-Length et ne s'arrête pas.
        controller.enqueue(new TextEncoder().encode('x'.repeat(512)));
        if (produced > 1_000) controller.close();
      },
    });
    const response = await server.handle(
      new Request('https://craft.test/__server-functions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        // @ts-expect-error duplex fait partie de la requête streamée
        duplex: 'half',
      }),
    );
    expect(response.status).toBe(413);
    expect(produced).toBeLessThan(10);
  });

  it('keeps tagged failures private when no public exposure is declared', async () => {
    const failing = serverFunction('security.tagged', anySchema, {
      exposure: 'client',
    })
      .handler(() => {
        throw Object.assign(new Error('boom'), {
          _tag: 'InternalRepositoryError',
          connectionString: 'postgres://user:password@db/internal',
        });
      })
      .exposeErrors({});
    const server = createServer({
      functions: [failing],
    });
    const response = await server.handle(
      jsonRequest({ id: 'security.tagged', input: null }),
    );
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('postgres://');
  });

  it('refuses to serve over HTTP a function that did not declare exposure: client', () => {
    const declare = (id: string) =>
      serverFunction(id, anySchema)
        .handler(() => 'secret')
        .exposeErrors({});
    const first = declare('security.private');
    const second = serverFunction('security.explicit', anySchema, {
      exposure: 'server',
    })
      .handler(() => 'secret')
      .exposeErrors({});
    const open = serverFunction('security.open', anySchema, {
      exposure: 'client',
    })
      .handler(() => 'ok')
      .exposeErrors({});

    expect(() =>
      // @ts-expect-error only functions declared with exposure: 'client' are served
      createServer({ functions: [open, first, second] }),
    ).toThrow(
      /do not declare exposure: 'client': "security\.private", "security\.explicit"\. .*add \{ exposure: 'client' \}.*internalFunctions/,
    );
  });

  it('runs an internal function by invoke and answers over HTTP as for an unknown id', async () => {
    let calls = 0;
    const internal = serverFunction('security.private', anySchema)
      .handler(() => {
        calls += 1;
        return 'secret';
      })
      .exposeErrors({});
    const server = createServer({
      functions: [],
      internalFunctions: [internal],
    });

    const answer = async (request: Request) => {
      const response = await server.handle(request);
      return { status: response.status, body: await response.text() };
    };
    const forms = (id: string) => [
      jsonRequest({ id, input: null }),
      jsonRequest({ id, input: null }, { 'x-craft-function-id': id }),
      new Request(
        `https://craft.test/__server-functions?craft-function=${id}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id, input: null }),
        },
      ),
    ];
    const unknown = forms('security.unknown');
    for (const [index, request] of forms('security.private').entries()) {
      const hidden = await answer(request);
      expect(hidden.status).toBe(400);
      expect(hidden).toEqual(await answer(unknown[index] as Request));
    }
    expect(calls).toBe(0);
    await expect(server.invoke('security.private', null)).resolves.toBe(
      'secret',
    );
    expect(server.functions).toEqual([]);
  });

  it('refuses the same id in functions and internalFunctions', () => {
    const open = serverFunction('security.twice', anySchema, {
      exposure: 'client',
    })
      .handler(() => 'ok')
      .exposeErrors({});
    const hidden = serverFunction('security.twice', anySchema)
      .handler(() => 'secret')
      .exposeErrors({});
    expect(() =>
      createServer({ functions: [open], internalFunctions: [hidden] }),
    ).toThrow('Duplicate server function id "security.twice"');
  });
});
