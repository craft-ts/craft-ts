import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LogReader } from './log-reader.js';
import { createLogMcpServer } from './mcp-server.js';
import { maskSecrets } from './resume-execute.js';

const SESSION = '00000000-0000-4000-8000-000000000001';
const REQUEST = '00000000-0000-4000-8000-000000000003';
const RECIPE = '00000000-0000-4000-8000-000000000002';
const archive = JSON.parse(
  gunzipSync(
    readFileSync(
      new URL(
        '../../session-trace/src/__fixtures__/admin.edit-product.session.json.gz',
        import.meta.url,
      ),
    ),
  ).toString('utf8'),
) as { events: Record<string, unknown>[]; startUrl?: string };

describe('code mode tools', () => {
  let directory: string;
  let client: Client;
  let posted: Record<string, unknown>[];
  let postStatus: number;
  let previousFetch: typeof fetch;
  let previousUrl: string | undefined;

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'log-mcp-code-mode-'));
    previousFetch = globalThis.fetch;
    previousUrl = process.env['LOG_SERVER_URL'];
    process.env['LOG_SERVER_URL'] = 'http://log.test';
    posted = [];
    postStatus = 201;
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === `/sessions/resume-requests/${REQUEST}`)
        return Response.json({
          request: {
            id: REQUEST,
            sessionId: SESSION,
            beforeSequence: 40,
            createdAt: '2026-10-26T10:00:00.000Z',
          },
        });
      if (url.pathname === `/sessions/${SESSION}`) return Response.json(archive);
      if (url.pathname === '/sessions/recipes' && init?.method === 'POST') {
        posted.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return postStatus === 201
          ? Response.json(
              {
                recipe: {
                  id: RECIPE,
                  validation: { status: 'draft', issues: [] },
                },
              },
              { status: 201 },
            )
          : Response.json({ error: 'steps must contain valid steps.' }, { status: postStatus });
      }
      if (url.pathname === '/sessions/recipes')
        return Response.json({
          recipes: [{ id: RECIPE, name: 'Existing', steps: [{ type: 'goto' }] }],
        });
      return new Response(null, { status: 404 });
    };
    const server = createLogMcpServer(new LogReader({ directory }));
    client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  });

  afterEach(() => {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env['LOG_SERVER_URL'];
    else process.env['LOG_SERVER_URL'] = previousUrl;
    rmSync(directory, { recursive: true, force: true });
  });

  async function call(name: string, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name, arguments: args });
    const structured = result.structuredContent as
      | { result?: Record<string, unknown> }
      | undefined;
    if (!structured?.result)
      throw new Error(`No structured result for ${name}: ${JSON.stringify(result)}`);
    return structured.result;
  }

  describe('session.execute', () => {
    it('lists the tools with their types so no discovery call is needed', async () => {
      const { tools } = await client.listTools();
      const execute = tools.find(({ name }) => name === 'session.execute');
      expect(execute?.description).toContain('declare const session');
      expect(execute?.annotations).toMatchObject({ readOnlyHint: true });
      expect(tools.some(({ name }) => name === 'recipe.compose')).toBe(true);
    });

    it('answers a question about the session with a small computed value', async () => {
      const story = await call('session.story', { requestId: REQUEST });
      const result = await call('session.execute', {
        requestId: REQUEST,
        code: `async () => {
          const { steps } = await session.story({ limit: 1000 });
          const byKind = {};
          for (const step of steps) byKind[step.kind] = (byKind[step.kind] ?? 0) + 1;
          console.log('steps', steps.length);
          return byKind;
        }`,
      });
      const expected: Record<string, number> = {};
      for (const step of story['steps'] as { kind: string }[])
        expected[step.kind] = (expected[step.kind] ?? 0) + 1;
      expect(result).toMatchObject({
        result: expected,
        logs: [`steps ${(story['steps'] as unknown[]).length}`],
        calls: 1,
      });
      // The point of the tool: the model reads the answer, not the story.
      expect(JSON.stringify(result).length).toBeLessThan(JSON.stringify(story).length);
    });

    it('chains several reads in one call', async () => {
      const result = await call('session.execute', {
        requestId: REQUEST,
        code: `async () => {
          const [target, prerequisites, events] = await Promise.all([
            session.target(), session.prerequisites(), session.events({ kind: 'http' }),
          ]);
          return { route: target.route, open: prerequisites.session.open, http: events.length };
        }`,
      });
      expect(result).toMatchObject({ calls: 3, result: { http: expect.any(Number) } });
    });

    it('keeps events inside the point and masks secrets', async () => {
      const result = await call('session.execute', {
        requestId: REQUEST,
        code: `async () => (await session.events()).map((event) => event.sequence)`,
      });
      const sequences = result['result'] as number[];
      expect(sequences.length).toBeGreaterThan(0);
      expect(Math.max(...sequences)).toBeLessThan(40);
      expect(
        maskSecrets({ headers: { cookie: 'secret', accept: 'json' }, password: 'x', nested: [{ authorization: 'Bearer y' }] }),
      ).toEqual({
        headers: { cookie: '[REDACTED]', accept: 'json' },
        password: '[REDACTED]',
        nested: [{ authorization: '[REDACTED]' }],
      });
    });

    it('reports a script error without failing the tool', async () => {
      await expect(
        call('session.execute', {
          requestId: REQUEST,
          code: `async () => { throw new Error('bad filter'); }`,
        }),
      ).resolves.toMatchObject({ error: expect.stringContaining('bad filter') });
    });

    it('cannot reach the network or write anything', async () => {
      const result = await call('session.execute', {
        requestId: REQUEST,
        code: `async () => ({ fetch: typeof fetch, keys: Object.keys(recipes), writes: typeof session.save })`,
      });
      expect(result).toMatchObject({
        result: { fetch: 'undefined', keys: ['list', 'get'], writes: 'undefined' },
      });
      expect(posted).toEqual([]);
    });
  });

  describe('recipe.compose', () => {
    const base = {
      requestId: REQUEST,
      name: 'Edit a product',
      summary: 'Sign in then edit a product.',
      objective: { goal: 'Edit a product as admin', mayWrite: false },
    };

    it('builds the steps from code and saves the plain recipe', async () => {
      const result = await call('recipe.compose', {
        ...base,
        code: `async () => {
          const { steps } = await session.story();
          recipe
            .goto('/connexion')
            .handoff('Connectez-vous', { until: { address: 'service:session / state:currentSession', path: 'token', unmasked: true } });
          for (const step of steps.filter((step) => step.kind === 'interaction').slice(0, 2))
            recipe.act({ id: 'control-' + step.sequence });
          recipe
            .expect('essential', { route: '/admin' })
            .handoff('Observez le résultat')
            .checkpoint();
        }`,
      });
      expect(result).toMatchObject({
        recipeId: RECIPE,
        validation: { status: 'draft' },
      });
      expect(posted).toHaveLength(1);
      const saved = posted[0]!;
      expect(saved).toMatchObject({
        sessionId: SESSION,
        beforeSequence: 40,
        origin: expect.stringMatching(/^https?:\/\/[^/]+$/),
        name: 'Edit a product',
        strategy: 'autonomous',
        objective: { goal: 'Edit a product as admin', mayWrite: false, exact: [], approximate: [] },
        cleanup: [],
        revisions: [{ by: 'ai' }],
      });
      const steps = saved['steps'] as { type: string }[];
      expect(steps.map((step) => step.type)).toEqual([
        'goto',
        'handoff',
        ...steps.filter((step) => step.type === 'act').map(() => 'act'),
        'expect',
        'handoff',
        'checkpoint',
      ]);
      expect(steps.filter((step) => step.type === 'act').length).toBeGreaterThan(0);
    });

    it('returns the steps without saving on a dry run', async () => {
      const result = await call('recipe.compose', {
        ...base,
        dryRun: true,
        code: `async () => { recipe.goto('/admin').expect('essential', { route: '/admin' }); }`,
      });
      expect(result).toMatchObject({
        dryRun: true,
        recipe: { steps: [{ type: 'goto' }, { type: 'expect' }] },
      });
      expect(posted).toEqual([]);
    });

    it('reuses a function as a sub-recipe', async () => {
      const result = await call('recipe.compose', {
        ...base,
        dryRun: true,
        code: `async () => {
          const signIn = (r, route) => r.goto(route).handoff('Connectez-vous');
          recipe.use(signIn, '/connexion').use(signIn, '/admin/connexion');
        }`,
      });
      expect((result['recipe'] as { steps: unknown[] }).steps).toHaveLength(4);
    });

    it('refuses a creation that has no cleanup', async () => {
      const failing = await call('recipe.compose', {
        ...base,
        code: `async () => { recipe.create('service:cart / method:add', { args: [1] }); }`,
      });
      expect(failing).toMatchObject({ error: expect.stringContaining('needs a cleanup') });
      expect(posted).toEqual([]);

      const undone = await call('recipe.compose', {
        ...base,
        dryRun: true,
        code: `async () => {
          recipe.create('service:cart / method:add', { args: [1], cleanup: { address: 'service:cart / method:clear' } });
          recipe.create('service:ui / method:open', { cleanup: null });
        }`,
      });
      const steps = (undone['recipe'] as { steps: Record<string, unknown>[] }).steps;
      expect(steps[0]).toMatchObject({ cleanup: { address: 'service:cart / method:clear' } });
      expect(steps[1]).not.toHaveProperty('cleanup');
    });

    it('rejects bad builder input with a readable message', async () => {
      await expect(
        call('recipe.compose', {
          ...base,
          code: `async () => { recipe.expect('maybe', { route: '/' }); }`,
        }),
      ).resolves.toMatchObject({ error: expect.stringContaining('essential') });
      await expect(
        call('recipe.compose', { ...base, code: `async () => {}` }),
      ).resolves.toMatchObject({ error: expect.stringContaining('no step') });
    });

    it('carries a mocked network profile and surfaces the log server refusal', async () => {
      const result = await call('recipe.compose', {
        ...base,
        dryRun: true,
        code: `async () => {
          recipe.profile('mocked', [{ call: 'shop.cart.add', cases: [{ id: 'ok', kind: 'success', response: '{}' }, { id: 'ko', kind: 'failure', message: 'offline' }] }])
            .network('mocked')
            .handoff('Observez');
        }`,
      });
      expect(result).toMatchObject({
        recipe: { network: { mode: 'mocked', mocks: [{ call: 'shop.cart.add' }] } },
      });
      postStatus = 400;
      await expect(
        call('recipe.compose', { ...base, code: `async () => { recipe.goto('/'); }` }),
      ).resolves.toMatchObject({ error: 'steps must contain valid steps.' });
    });

    it('never leaves the builder writable from the code', async () => {
      const result = await call('recipe.compose', {
        ...base,
        dryRun: true,
        code: `async () => {
          try { recipe.goto = () => 1; } catch (e) {}
          recipe.goto('/ok');
        }`,
      });
      expect(result).toMatchObject({ recipe: { steps: [{ type: 'goto', route: '/ok' }] } });
    });
  });
});
