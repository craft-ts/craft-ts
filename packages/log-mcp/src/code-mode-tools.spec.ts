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

/** The app catalog served at `${origin}/__craft/scenarios`. */
const CATALOG = {
  catalogVersion: 'ecommerce-6dcb8731a0d315e4',
  operations: [{ operationId: 'ecommerce.checkout', route: '/paiement' }],
  scenarios: [
    {
      operationId: 'ecommerce.checkout',
      scenarioId: 'croissant-order-placed',
      category: 'success',
    },
    {
      operationId: 'ecommerce.checkout',
      scenarioId: 'checkout-business-rejection',
      category: 'business-error',
    },
    {
      operationId: 'ecommerce.cart.get',
      scenarioId: 'cart-with-croissants',
      category: 'success',
    },
  ],
};

describe('code mode tools', () => {
  let directory: string;
  let client: Client;
  let posted: Record<string, unknown>[];
  let postStatus: number;
  let catalogDown: boolean;
  let catalogRequests: string[];
  let previousFetch: typeof fetch;
  let previousUrl: string | undefined;

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'log-mcp-code-mode-'));
    previousFetch = globalThis.fetch;
    previousUrl = process.env['LOG_SERVER_URL'];
    process.env['LOG_SERVER_URL'] = 'http://log.test';
    posted = [];
    postStatus = 201;
    catalogDown = false;
    catalogRequests = [];
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/__craft/scenarios') {
        catalogRequests.push(url.toString());
        if (catalogDown) throw new TypeError('fetch failed');
        const operationId = url.searchParams.get('operationId');
        const scenarioId = url.searchParams.get('scenarioId');
        if (operationId && scenarioId) {
          const found = CATALOG.scenarios.find(
            (scenario) =>
              scenario.operationId === operationId &&
              scenario.scenarioId === scenarioId,
          );
          return found
            ? Response.json({
                catalogVersion: CATALOG.catalogVersion,
                ...found,
                response: '{"id":"order-1"}',
              })
            : Response.json(
                { error: `Scénario inconnu : ${operationId}/${scenarioId}.` },
                { status: 404 },
              );
        }
        return Response.json({
          ...CATALOG,
          scenarios: CATALOG.scenarios.filter(
            (scenario) => !operationId || scenario.operationId === operationId,
          ),
        });
      }
      if (url.pathname === `/sessions/resume-requests/${REQUEST}`)
        return Response.json({
          request: {
            id: REQUEST,
            sessionId: SESSION,
            beforeSequence: 40,
            createdAt: '2026-10-26T10:00:00.000Z',
          },
        });
      if (url.pathname === `/sessions/${SESSION}`)
        return Response.json(archive);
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
          : Response.json(
              { error: 'steps must contain valid steps.' },
              { status: postStatus },
            );
      }
      if (url.pathname === '/sessions/recipes')
        return Response.json({
          recipes: [
            { id: RECIPE, name: 'Existing', steps: [{ type: 'goto' }] },
          ],
        });
      return new Response(null, { status: 404 });
    };
    const server = createLogMcpServer(new LogReader({ directory }));
    client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);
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
      throw new Error(
        `No structured result for ${name}: ${JSON.stringify(result)}`,
      );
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
      expect(JSON.stringify(result).length).toBeLessThan(
        JSON.stringify(story).length,
      );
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
      expect(result).toMatchObject({
        calls: 3,
        result: { http: expect.any(Number) },
      });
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
        maskSecrets({
          headers: { cookie: 'secret', accept: 'json' },
          password: 'x',
          nested: [{ authorization: 'Bearer y' }],
        }),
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
      ).resolves.toMatchObject({
        error: expect.stringContaining('bad filter'),
      });
    });

    it('cannot reach the network or write anything', async () => {
      const result = await call('session.execute', {
        requestId: REQUEST,
        code: `async () => ({ fetch: typeof fetch, keys: Object.keys(recipes), writes: typeof session.save })`,
      });
      expect(result).toMatchObject({
        result: {
          fetch: 'undefined',
          keys: ['list', 'get'],
          writes: 'undefined',
        },
      });
      expect(posted).toEqual([]);
    });

    it('reads the app scenario catalog from the session origin', async () => {
      const { tools } = await client.listTools();
      expect(
        tools.find(({ name }) => name === 'session.execute')?.description,
      ).toContain('declare const scenarios');
      const result = await call('session.execute', {
        requestId: REQUEST,
        code: `async () => {
          const [found, one] = await Promise.all([
            scenarios.search({ operationId: 'ecommerce.checkout', q: 'croissant' }),
            scenarios.get({ operationId: 'ecommerce.checkout', scenarioId: 'croissant-order-placed' }),
          ]);
          return { version: found.catalogVersion, ids: found.scenarios.map((s) => s.scenarioId), response: one.response };
        }`,
      });
      expect(result).toMatchObject({
        result: {
          version: CATALOG.catalogVersion,
          ids: ['croissant-order-placed', 'checkout-business-rejection'],
          response: '{"id":"order-1"}',
        },
      });
      // The fixture session started on http://localhost:4205/admin.
      expect(catalogRequests).toEqual([
        'http://localhost:4205/__craft/scenarios?operationId=ecommerce.checkout&q=croissant',
        'http://localhost:4205/__craft/scenarios?operationId=ecommerce.checkout&scenarioId=croissant-order-placed',
      ]);
    });

    it('explains an unknown scenario and needs both ids', async () => {
      const result = await call('session.execute', {
        requestId: REQUEST,
        code: `async () => {
          const errors = [];
          try { await scenarios.get({ operationId: 'ecommerce.checkout', scenarioId: 'nope' }); } catch (e) { errors.push(e.message); }
          try { await scenarios.get({ operationId: 'ecommerce.checkout' }); } catch (e) { errors.push(e.message); }
          return errors;
        }`,
      });
      expect(result['result']).toEqual([
        expect.stringContaining('Scénario inconnu : ecommerce.checkout/nope.'),
        expect.stringContaining('{ operationId, scenarioId }'),
      ]);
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
        objective: {
          goal: 'Edit a product as admin',
          mayWrite: false,
          exact: [],
          approximate: [],
        },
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
      expect(
        steps.filter((step) => step.type === 'act').length,
      ).toBeGreaterThan(0);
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
        code: `async () => { recipe.create('POST /api/carts/c1/lines', { body: { productId: 'p1' } }); }`,
      });
      expect(failing).toMatchObject({
        error: expect.stringContaining('needs a cleanup'),
      });
      expect(posted).toEqual([]);

      const undone = await call('recipe.compose', {
        ...base,
        dryRun: true,
        code: `async () => {
          recipe.create('POST /api/carts/c1/lines', { body: { productId: 'p1' }, cleanup: { method: 'DELETE', url: '/api/carts/c1' } });
          recipe.create('POST /api/ping', { cleanup: null });
        }`,
      });
      const steps = (undone['recipe'] as { steps: Record<string, unknown>[] })
        .steps;
      expect(steps[0]).toMatchObject({
        type: 'create',
        method: 'POST',
        url: '/api/carts/c1/lines',
        cleanup: { method: 'DELETE', url: '/api/carts/c1' },
      });
      expect(steps[1]).not.toHaveProperty('cleanup');
    });

    it('refuses a creation that does not name an HTTP request', async () => {
      await expect(
        call('recipe.compose', {
          ...base,
          code: `async () => { recipe.create('service:cart / method:add', { cleanup: null }); }`,
        }),
      ).resolves.toMatchObject({
        error: expect.stringContaining('METHOD /path'),
      });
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
        recipe: {
          network: { mode: 'mocked', mocks: [{ call: 'shop.cart.add' }] },
        },
      });
      postStatus = 400;
      await expect(
        call('recipe.compose', {
          ...base,
          code: `async () => { recipe.goto('/'); }`,
        }),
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
      expect(result).toMatchObject({
        recipe: { steps: [{ type: 'goto', route: '/ok' }] },
      });
    });

    describe('scenarios', () => {
      it('reads the catalog of the origin passed to compose', async () => {
        const result = await call('recipe.compose', {
          ...base,
          dryRun: true,
          origin: 'http://127.0.0.1:4204',
          code: `async () => {
            const { catalogVersion } = await scenarios.search({ route: '/paiement' });
            recipe.goto('/paiement').handoff(catalogVersion);
          }`,
        });
        expect(result).toMatchObject({
          recipe: {
            steps: [
              { type: 'goto' },
              { type: 'handoff', message: CATALOG.catalogVersion },
            ],
          },
        });
        expect(catalogRequests[0]).toBe(
          'http://127.0.0.1:4204/__craft/scenarios?route=%2Fpaiement',
        );
      });

      it('refuses to read a catalog outside a loopback origin', async () => {
        const result = await call('recipe.compose', {
          ...base,
          dryRun: true,
          origin: 'https://shop.example.com',
          code: `async () => { await scenarios.search(); recipe.goto('/'); }`,
        });
        expect(result).toMatchObject({
          error: expect.stringMatching(
            /loopback.*https:\/\/shop\.example\.com/,
          ),
        });
        expect(catalogRequests).toEqual([]);
      });

      const mocked = (scenario: Record<string, string>) => `async () => {
        recipe.profile('mocked', [{ call: 'POST /api/orders', cases: [
          { id: 'ok', kind: 'success', scenario: ${JSON.stringify(scenario)} },
          { id: 'ko', kind: 'failure', message: 'offline' },
        ] }]).network('mocked').handoff('Observez');
      }`;

      it('reports wrong scenario references as issues on a dry run', async () => {
        const stale = await call('recipe.compose', {
          ...base,
          dryRun: true,
          code: mocked({
            operationId: 'ecommerce.checkout',
            scenarioId: 'croissant-order-placed',
            catalogVersion: 'ecommerce-old',
          }),
        });
        expect(stale['issues']).toEqual([
          expect.stringMatching(
            /Mock "POST \/api\/orders" case "ok".*catalogVersion "ecommerce-old".*"ecommerce-6dcb8731a0d315e4"/,
          ),
        ]);

        const unknown = await call('recipe.compose', {
          ...base,
          dryRun: true,
          code: mocked({
            operationId: 'ecommerce.checkout',
            scenarioId: 'order-ok',
            catalogVersion: CATALOG.catalogVersion,
          }),
        });
        expect(unknown['issues']).toEqual([
          expect.stringMatching(
            /case "ok".*"ecommerce\.checkout\/order-ok".*croissant-order-placed, checkout-business-rejection/,
          ),
        ]);

        const valid = await call('recipe.compose', {
          ...base,
          dryRun: true,
          code: mocked({
            operationId: 'ecommerce.checkout',
            scenarioId: 'croissant-order-placed',
            catalogVersion: CATALOG.catalogVersion,
          }),
        });
        expect(valid['issues']).toEqual([]);
      });

      it('refuses to save a recipe whose scenario reference is wrong', async () => {
        const result = await call('recipe.compose', {
          ...base,
          code: mocked({
            operationId: 'ecommerce.payment',
            scenarioId: 'paid',
            catalogVersion: CATALOG.catalogVersion,
          }),
        });
        expect(result).toMatchObject({
          error: expect.stringMatching(
            /not saved.*case "ok".*operation "ecommerce\.payment".*catalogVersion ecommerce-6dcb8731a0d315e4/,
          ),
        });
        expect(posted).toEqual([]);
      });

      it('warns without blocking when the catalog is unreachable', async () => {
        catalogDown = true;
        const result = await call('recipe.compose', {
          ...base,
          code: mocked({
            operationId: 'ecommerce.checkout',
            scenarioId: 'croissant-order-placed',
            catalogVersion: 'ecommerce-old',
          }),
        });
        expect(result).toMatchObject({
          recipeId: RECIPE,
          warnings: [expect.stringContaining('not checked')],
        });
        expect(posted).toHaveLength(1);
      });
    });

    describe('builder helpers', () => {
      const story = JSON.stringify([
        {
          sequence: 10,
          kind: 'invocation',
          label: 'service:session / mutation:signInProcess / method:mutate',
          detail: {
            args: [{ email: 'leo@atelier.demo', password: '[REDACTED]' }],
          },
        },
        {
          sequence: 20,
          kind: 'interaction',
          label: 'EcommerceCataloguePage:button:add-product[croissant]:click',
        },
        {
          sequence: 21,
          kind: 'invocation',
          label: 'service:cart / state:cartLines / method:add',
          detail: { args: [{ productId: 'croissant', quantity: 1 }] },
        },
        {
          sequence: 22,
          kind: 'invocation',
          label: 'service:cart / mutation:syncServerCart / method:mutate',
          detail: {
            args: [[{ productId: 'croissant', quantity: 1 }]],
            nested: true,
          },
        },
        {
          sequence: 30,
          kind: 'invocation',
          label: 'service:cart / state:cartLines / method:shift',
          detail: { args: ['croissant|[]', 1] },
        },
        {
          sequence: 40,
          kind: 'invocation',
          label: 'service:cart / state:serverCart / method:replace',
          detail: { args: [{ id: 'craft-ref:62f7bd6e11e3fbb2', lines: [] }] },
        },
        {
          sequence: 50,
          kind: 'call',
          label: 'POST /api/orders',
          detail: { status: 200 },
        },
        { sequence: 51, kind: 'call', label: 'GET /api/cart' },
        { sequence: 52, kind: 'call', label: 'POST /api/orders' },
      ]);

      it('turns recorded invocations into invoke steps', async () => {
        const result = await call('recipe.compose', {
          ...base,
          dryRun: true,
          code: `async () => {
            const steps = ${story};
            recipe.fromInvocations(steps, /^service:cart \\//g).handoff('Observez');
          }`,
        });
        expect((result['recipe'] as { steps: unknown[] }).steps).toEqual([
          {
            type: 'invoke',
            address: 'service:cart / state:cartLines / method:add',
            args: [{ productId: 'croissant', quantity: 1 }],
          },
          {
            type: 'invoke',
            address: 'service:cart / state:cartLines / method:shift',
            args: ['croissant|[]', 1],
          },
          { type: 'handoff', message: 'Observez' },
        ]);
        expect(result['logs']).toEqual([
          expect.stringMatching(
            /skipped 1 .*masked.*service:cart \/ state:serverCart \/ method:replace \(#40\)/,
          ),
        ]);
      });

      it('keeps only the named methods and matches a string filter', async () => {
        const result = await call('recipe.compose', {
          ...base,
          dryRun: true,
          code: `async () => {
            const steps = ${story};
            recipe.fromInvocations(steps, 'service:', { only: ['add', 'method:mutate'] });
          }`,
        });
        expect(
          (result['recipe'] as { steps: { address: string }[] }).steps.map(
            (step) => step.address,
          ),
        ).toEqual(['service:cart / state:cartLines / method:add']);
        expect(result['logs']).toEqual([
          expect.stringContaining('signInProcess'),
        ]);
      });

      it('mocks every call with a success and the offline failure', async () => {
        const result = await call('recipe.compose', {
          ...base,
          dryRun: true,
          code: `async () => {
            const steps = ${story};
            const { catalogVersion } = await scenarios.search();
            recipe
              .profile('mocked', [{ call: 'GET /api/auth/me', cases: [{ id: 'me', kind: 'success', response: '{}' }] }])
              .mockAll(steps.filter((s) => s.kind === 'call'), {
                catalogVersion,
                success: {
                  'POST /api/orders': { operationId: 'ecommerce.checkout', scenarioId: 'croissant-order-placed' },
                  'GET /api/cart': { response: '{"id":"cart","lines":[]}' },
                },
                exceptions: { 'POST /api/orders': [{ tag: 'BusinessError', payload: { reason: 'formule' } }] },
                defaults: { 'POST /api/orders': 'offline' },
              })
              .network('mocked')
              .handoff('Observez');
          }`,
        });
        expect(result['issues']).toEqual([]);
        expect((result['recipe'] as { network: unknown }).network).toEqual({
          mode: 'mocked',
          mocks: [
            {
              call: 'GET /api/auth/me',
              cases: [{ id: 'me', kind: 'success', response: '{}' }],
            },
            {
              call: 'POST /api/orders',
              defaultCaseId: 'offline',
              cases: [
                {
                  id: 'croissant-order-placed',
                  kind: 'success',
                  scenario: {
                    operationId: 'ecommerce.checkout',
                    scenarioId: 'croissant-order-placed',
                    catalogVersion: CATALOG.catalogVersion,
                  },
                },
                {
                  id: 'offline',
                  kind: 'failure',
                  message: 'Transport simulé indisponible',
                },
                {
                  id: 'BusinessError',
                  kind: 'exception',
                  tag: 'BusinessError',
                  payload: { reason: 'formule' },
                },
              ],
            },
            {
              call: 'GET /api/cart',
              defaultCaseId: 'success',
              cases: [
                {
                  id: 'success',
                  kind: 'success',
                  response: '{"id":"cart","lines":[]}',
                },
                {
                  id: 'offline',
                  kind: 'failure',
                  message: 'Transport simulé indisponible',
                },
              ],
            },
          ],
        });
      });

      it('creates the mocked profile and names the call that has no success', async () => {
        const created = await call('recipe.compose', {
          ...base,
          dryRun: true,
          code: `async () => {
            recipe.mockAll(['GET /api/cart'], { success: { 'GET /api/cart': { operationId: 'ecommerce.cart.get', scenarioId: 'cart-with-croissants', catalogVersion: '${CATALOG.catalogVersion}' } } }).handoff('Observez');
          }`,
        });
        expect(created).toMatchObject({
          recipe: {
            network: {
              mode: 'mocked',
              mocks: [
                {
                  call: 'GET /api/cart',
                  defaultCaseId: 'cart-with-croissants',
                },
              ],
            },
          },
        });

        const missing = await call('recipe.compose', {
          ...base,
          dryRun: true,
          code: `async () => { recipe.mockAll(['POST /api/orders', 'GET /api/cart'], { success: { 'GET /api/cart': { response: '{}' } } }); }`,
        });
        expect(missing).toMatchObject({
          error: expect.stringContaining('"POST /api/orders" has no success'),
        });

        const shorthand = await call('recipe.compose', {
          ...base,
          dryRun: true,
          code: `async () => { recipe.mockAll(['POST /api/orders'], { success: { 'POST /api/orders': { operationId: 'ecommerce.checkout', scenarioId: 'croissant-order-placed' } } }); }`,
        });
        expect(shorthand).toMatchObject({
          error: expect.stringContaining('catalogVersion'),
        });
      });

      it('adds other catalog scenarios of a call as cases, one of them by default', async () => {
        const result = await call('recipe.compose', {
          ...base,
          dryRun: true,
          code: `async () => {
            const { catalogVersion } = await scenarios.search();
            recipe.mockAll(['POST /api/orders'], {
              catalogVersion,
              success: { 'POST /api/orders': { operationId: 'ecommerce.checkout', scenarioId: 'croissant-order-placed' } },
              scenarios: { 'POST /api/orders': ['checkout-business-rejection'] },
              defaults: { 'POST /api/orders': 'checkout-business-rejection' },
            }).network('mocked').handoff('Observez');
          }`,
        });
        expect(result['issues']).toEqual([]);
        expect((result['recipe'] as { network: unknown }).network).toEqual({
          mode: 'mocked',
          mocks: [
            {
              call: 'POST /api/orders',
              defaultCaseId: 'checkout-business-rejection',
              cases: [
                {
                  id: 'croissant-order-placed',
                  kind: 'success',
                  scenario: {
                    operationId: 'ecommerce.checkout',
                    scenarioId: 'croissant-order-placed',
                    catalogVersion: CATALOG.catalogVersion,
                  },
                },
                {
                  id: 'checkout-business-rejection',
                  kind: 'success',
                  scenario: {
                    operationId: 'ecommerce.checkout',
                    scenarioId: 'checkout-business-rejection',
                    catalogVersion: CATALOG.catalogVersion,
                  },
                },
                {
                  id: 'offline',
                  kind: 'failure',
                  message: 'Transport simulé indisponible',
                },
              ],
            },
          ],
        });
      });
    });
  });
});
