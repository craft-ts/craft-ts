// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ɵguidedResumeWriteJournal,
  ɵreadGuidedResumeWrites,
} from './guided-resume';
import { setGuidedResumeNetwork } from './guided-resume-network';
import {
  repairResumeRecipeRun,
  runResumeRecipe,
  ɵclaimResumeRecipeLaunch,
} from './guided-resume-recipes';

const RECIPE_ID = '00000000-0000-4000-8000-000000000011';
const RUN_ID = '00000000-0000-4000-8000-000000000012';
const SESSION_ID = '00000000-0000-4000-8000-000000000013';
const previousFetch = globalThis.fetch;

function makeRecipe(
  steps: readonly Record<string, unknown>[],
  cleanup: readonly Record<string, unknown>[] = [],
) {
  return {
    id: RECIPE_ID,
    sessionId: SESSION_ID,
    beforeSequence: 4,
    origin: location.origin,
    objective: {
      goal: 'Reopen an espresso draft',
      exact: ['price'],
      approximate: [],
      mayWrite: true,
    },
    strategy: 'autonomous',
    steps,
    cleanup,
  };
}

function mockRuntime(
  recipe: ReturnType<typeof makeRecipe>,
  capture: Record<string, unknown>,
  serverCalls: unknown[] = [],
) {
  const state = { ...capture };
  globalThis.fetch = vi.fn(async (input, init) => {
    const url = new URL(String(input), location.origin);
    if (url.pathname.endsWith(`/sessions/recipes/${RECIPE_ID}`))
      return Response.json({ recipe });
    if (
      url.pathname.endsWith(`/sessions/recipes/${RECIPE_ID}/runs`) &&
      init?.method === 'POST'
    )
      return Response.json({ run: { id: RUN_ID } }, { status: 201 });
    if (url.pathname.includes(`/sessions/recipes/${RECIPE_ID}/runs/`))
      return Response.json({ run: { id: RUN_ID } });
    if (url.pathname === '/sessions/resume-requests/latest')
      return Response.json({ request: null });
    if (url.pathname.startsWith('/api/products')) {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      serverCalls.push({
        method: init?.method,
        path: url.pathname,
        headers: init?.headers,
        body,
      });
      return Response.json({ id: url.pathname.split('/').pop() });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const runtime = {
    logServerUrl: location.origin,
    registry: { capture: () => state },
    methods: {
      invoke: vi.fn(
        async (
          address: string,
          _receiver: unknown,
          args: readonly unknown[],
        ) => {
          if (address.endsWith('method:edit')) {
            const draft = state['adminDesk / state:productDraft'] as Record<
              string,
              unknown
            >;
            Object.assign(draft, args[0]);
            return draft;
          }
          return args[0];
        },
      ),
    },
    navigate: vi.fn(async (route: string) => {
      history.replaceState(null, '', route);
    }),
    checkpoint: {
      registry: { capture: () => state },
      storageRegistry: { capture: async () => [] },
    },
  };
  return { runtime: runtime as never, state, serverCalls };
}

afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = previousFetch;
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

describe('guided resume recipe runner', () => {
  it('creates run-scoped data, invokes Craft methods, checks the expectation and records completion', async () => {
    const serverCalls: unknown[] = [];
    const recipe = makeRecipe([
      {
        type: 'create',
        method: 'PUT',
        url: '/api/products/resume-{{run}}',
        headers: {
          authorization: 'Bearer {{state adminDesk / state:session token}}',
        },
        body: { id: 'resume-{{run}}', name: 'Espresso {{run}}' },
        as: 'product',
      },
      {
        type: 'invoke',
        address: 'adminDesk / state:productDraft / method:edit',
        args: [{ price: '4.83' }],
      },
      {
        type: 'expect',
        level: 'essential',
        timeoutMs: 20,
        condition: {
          address: 'adminDesk / state:productDraft',
          path: 'price',
          equals: '4.83',
        },
      },
    ]);
    const { runtime, state } = mockRuntime(
      recipe,
      {
        'adminDesk / state:productDraft': { price: '3.50' },
        'adminDesk / state:session': { token: 'live-token' },
      },
      serverCalls,
    );

    await expect(
      runResumeRecipe({ id: RECIPE_ID }, runtime),
    ).resolves.toMatchObject({ status: 'completed', runId: RUN_ID });
    expect(serverCalls[0]).toMatchObject({
      method: 'PUT',
      path: `/api/products/resume-${RUN_ID}`,
      headers: { authorization: 'Bearer live-token' },
      body: { name: `Espresso ${RUN_ID}` },
    });
    expect(state['adminDesk / state:productDraft']).toMatchObject({
      price: '4.83',
    });
  });

  it('runs one step at a time in supervised mode and resumes from the saved step', async () => {
    const recipe = makeRecipe([
      {
        type: 'invoke',
        address: 'adminDesk / state:productDraft / method:edit',
        args: [{ price: '4.00' }],
      },
      {
        type: 'invoke',
        address: 'adminDesk / state:productDraft / method:edit',
        args: [{ price: '4.83' }],
      },
    ]);
    const { runtime, state } = mockRuntime(recipe, {
      'adminDesk / state:productDraft': { price: '3.50' },
    });

    const first = (await runResumeRecipe(
      { id: RECIPE_ID, supervised: true },
      runtime,
    )) as Record<string, unknown>;
    expect(first).toMatchObject({
      runId: RUN_ID,
      completedStep: 0,
      nextStep: 1,
    });
    await expect(
      runResumeRecipe(
        { id: RECIPE_ID, runId: RUN_ID, supervised: true },
        runtime,
      ),
    ).resolves.toMatchObject({ completedStep: 1, nextStep: 2 });
    expect(state['adminDesk / state:productDraft']).toMatchObject({
      price: '4.83',
    });
  });

  it('waits through successive human hand-offs, then continues the recipe', async () => {
    vi.useFakeTimers();
    const recipe = makeRecipe([
      {
        type: 'handoff',
        message: 'Connecte-toi avec le compte de démonstration.',
        until: {
          address: 'adminDesk / state:session',
          path: 'token',
          unmasked: true,
        },
      },
      {
        type: 'handoff',
        message: 'Confirme le choix d’espace de travail.',
        field: 'workspace-choice',
        until: {
          address: 'adminDesk / state:workspace',
          path: 'confirmed',
          equals: true,
        },
      },
      {
        type: 'invoke',
        address: 'adminDesk / state:productDraft / method:edit',
        args: [{ price: '4.83' }],
      },
    ]);
    const { runtime, state } = mockRuntime(recipe, {
      'adminDesk / state:session': { token: 'craft-ref:masked-session' },
      'adminDesk / state:productDraft': { price: '3.50' },
      'adminDesk / state:workspace': { confirmed: false },
    });

    const pending = runResumeRecipe({ id: RECIPE_ID }, runtime);
    await vi.advanceTimersByTimeAsync(0);
    expect(
      document.querySelector('[data-craft-guided-resume-handoff]'),
    ).not.toBeNull();

    await vi.advanceTimersByTimeAsync(16_000);
    expect(
      document.querySelector('[data-craft-guided-resume-handoff]'),
    ).not.toBeNull();

    state['adminDesk / state:session'] = { token: 'live-session-token' };
    await vi.advanceTimersByTimeAsync(250);
    expect(
      document.querySelector('[data-craft-guided-resume-handoff]')?.textContent,
    ).toContain('Confirme le choix d’espace de travail.');
    state['adminDesk / state:workspace'] = { confirmed: true };
    await vi.advanceTimersByTimeAsync(250);
    await expect(pending).resolves.toMatchObject({
      status: 'completed',
      runId: RUN_ID,
    });
    expect(state['adminDesk / state:productDraft']).toMatchObject({
      price: '4.83',
    });
    expect(
      document.querySelector('[data-craft-guided-resume-handoff]'),
    ).toBeNull();
  });

  it('cleans created data and reports the failed essential expectation for repair', async () => {
    const serverCalls: unknown[] = [];
    const recipe = makeRecipe(
      [
        {
          type: 'create',
          method: 'PUT',
          url: '/api/products/resume-{{run}}',
          body: { id: 'resume-{{run}}', name: 'Espresso {{run}}' },
          as: 'product',
        },
        {
          type: 'expect',
          level: 'essential',
          timeoutMs: 1,
          condition: {
            address: 'adminDesk / state:productDraft',
            path: 'price',
            equals: '4.83',
          },
        },
      ],
      [
        {
          method: 'DELETE',
          url: '/api/products/{{created.product.id}}',
        },
      ],
    );
    const { runtime } = mockRuntime(
      recipe,
      { 'adminDesk / state:productDraft': { price: '3.50' } },
      serverCalls,
    );

    await expect(
      runResumeRecipe({ id: RECIPE_ID }, runtime),
    ).resolves.toMatchObject({
      status: 'failed',
      failedStep: 1,
      repairRequired: true,
    });
    expect(serverCalls).toMatchObject([
      { method: 'PUT', path: `/api/products/resume-${RUN_ID}` },
      { method: 'DELETE', path: `/api/products/resume-${RUN_ID}` },
    ]);
  });

  it('lets a read-only recipe click a named control while its network is simulated', async () => {
    const clicked = vi.fn();
    const button = document.createElement('button');
    button.setAttribute('data-craft-name', 'confirm-order');
    button.textContent = 'Confirmer la commande';
    button.addEventListener('click', clicked);
    document.body.append(button);
    const readOnly = (network: Record<string, unknown> | undefined) => ({
      ...makeRecipe([{ type: 'act', action: { id: 'confirm-order' } }]),
      objective: {
        goal: 'Refuser une commande',
        exact: [],
        approximate: [],
        mayWrite: false,
      },
      ...(network ? { network } : {}),
    });
    try {
      const simulated = readOnly({
        mode: 'mocked',
        mocks: [
          {
            call: 'POST /api/orders',
            defaultCaseId: 'refused',
            cases: [
              { id: 'placed', kind: 'success', response: '{}' },
              {
                id: 'refused',
                kind: 'exception',
                tag: 'StoreError',
                payload: { message: 'Stock insuffisant' },
              },
            ],
          },
        ],
      });
      await expect(
        runResumeRecipe({ id: RECIPE_ID }, mockRuntime(simulated, {}).runtime),
      ).resolves.toMatchObject({ status: 'completed' });
      expect(clicked).toHaveBeenCalledTimes(1);

      sessionStorage.clear();
      await expect(
        runResumeRecipe(
          { id: RECIPE_ID },
          mockRuntime(readOnly(undefined), {}).runtime,
        ),
      ).resolves.toMatchObject({
        status: 'failed',
        error: expect.stringContaining('act was blocked'),
      });
      expect(clicked).toHaveBeenCalledTimes(1);
    } finally {
      button.remove();
    }
  });

  it('expects on the payload of a Craft exception the registry captured', async () => {
    const refused = makeRecipe([
      {
        type: 'expect',
        level: 'essential',
        timeoutMs: 30,
        condition: {
          address: 'route:paiement / query:placeOrderProcess',
          path: 'payload.message',
          matches: 'Stock insuffisant',
        },
      },
    ]);
    const { runtime } = mockRuntime(refused, {
      'route:paiement#4 / query:placeOrderProcess#1': {
        $craftException: 'StoreError',
        scope: 'loader',
        payload: { message: 'Stock insuffisant : Croissant pur beurre.' },
      },
    });

    await expect(
      runResumeRecipe({ id: RECIPE_ID }, runtime),
    ).resolves.toMatchObject({ status: 'completed' });
  });

  it('matches a list or an object on its JSON', async () => {
    const cart = (matches: string) =>
      makeRecipe([
        {
          type: 'expect',
          level: 'essential',
          timeoutMs: 30,
          condition: { address: 'service:cart / state:cartLines', matches },
        },
      ]);
    const lines = {
      'service:cart / state:cartLines': [
        { productId: 'croissant', quantity: 1 },
      ],
    };

    await expect(
      runResumeRecipe(
        { id: RECIPE_ID },
        mockRuntime(cart('"productId":"croissant"'), lines).runtime,
      ),
    ).resolves.toMatchObject({ status: 'completed' });
    await expect(
      runResumeRecipe(
        { id: RECIPE_ID },
        mockRuntime(cart('object Object'), lines).runtime,
      ),
    ).resolves.toMatchObject({ status: 'failed' });
  });

  it('blocks a read-only invoke unless the simulated network is active at that step', async () => {
    const readOnly = (network?: Record<string, unknown>) => ({
      ...makeRecipe([
        {
          type: 'invoke',
          address: 'service:cart / state:cartLines / method:add',
          args: [{ productId: 'croissant', quantity: 1 }],
        },
      ]),
      objective: {
        goal: 'Refuser une commande',
        exact: [],
        approximate: [],
        mayWrite: false,
      },
      ...(network ? { network } : {}),
    });

    const functional = mockRuntime(readOnly(), {});
    await expect(
      runResumeRecipe({ id: RECIPE_ID }, functional.runtime),
    ).resolves.toMatchObject({
      status: 'failed',
      error: expect.stringContaining('invoke was blocked'),
    });
    expect(
      (
        functional.runtime as unknown as {
          methods: { invoke: ReturnType<typeof vi.fn> };
        }
      ).methods.invoke,
    ).not.toHaveBeenCalled();

    sessionStorage.clear();
    const mocked = mockRuntime(
      readOnly({
        mode: 'mocked',
        mocks: [
          {
            call: 'POST /api/carts/lines',
            defaultCaseId: 'added',
            cases: [
              { id: 'added', kind: 'success', response: '{}' },
              {
                id: 'refused',
                kind: 'failure',
                message: 'Panier indisponible',
              },
            ],
          },
        ],
      }),
      {},
    );
    await expect(
      runResumeRecipe({ id: RECIPE_ID }, mocked.runtime),
    ).resolves.toMatchObject({ status: 'completed' });
    expect(
      (
        mocked.runtime as unknown as {
          methods: { invoke: ReturnType<typeof vi.fn> };
        }
      ).methods.invoke,
    ).toHaveBeenCalledTimes(1);
  });

  describe('write journal', () => {
    const readOnlyGoto = () => ({
      ...makeRecipe([{ type: 'goto', route: '/paiement' }]),
      objective: {
        goal: 'Observer le paiement',
        exact: [],
        approximate: [],
        mayWrite: false,
      },
    });
    const runUpdates = () =>
      vi
        .mocked(globalThis.fetch)
        .mock.calls.filter(([input]) =>
          String(input).includes(`/sessions/recipes/${RECIPE_ID}/runs/`),
        )
        .map(
          ([, init]) =>
            JSON.parse(String(init?.body)) as {
              events?: Record<string, unknown>[];
            },
        );

    it('activates the journal before the first step and reports it with the write count', async () => {
      const order: string[] = [];
      let active = false;
      const { runtime } = mockRuntime(readOnlyGoto(), {});
      const withJournal = {
        ...(runtime as object),
        navigate: vi.fn(async (route: string) => {
          order.push(`goto ${route} (journal ${active ? 'on' : 'off'})`);
          history.replaceState(null, '', route);
        }),
        writeJournal: {
          activate: () => {
            order.push('activate');
            active = true;
          },
          isActive: () => active,
        },
      };

      await expect(
        runResumeRecipe({ id: RECIPE_ID }, withJournal as never),
      ).resolves.toMatchObject({ status: 'completed' });

      expect(order).toEqual(['activate', 'goto /paiement (journal on)']);
      const checked = runUpdates()
        .flatMap((update) => update.events ?? [])
        .find((event) => event['kind'] === 'writes-checked');
      expect(checked).toMatchObject({ detail: '0', journalActive: true });
    });

    it('reports an inactive journal, so "0 writes" proves nothing', async () => {
      const { runtime } = mockRuntime(readOnlyGoto(), {});

      await runResumeRecipe({ id: RECIPE_ID }, runtime);

      const checked = runUpdates()
        .flatMap((update) => update.events ?? [])
        .find((event) => event['kind'] === 'writes-checked');
      expect(checked).toMatchObject({ detail: '0', journalActive: false });
    });

    it('counts the writes journaled since the run started, even when the journal rolled over', async () => {
      const entry = (at: string) => ({
        at,
        method: 'POST',
        url: `${location.origin}/api/orders`,
        transport: 'fetch',
        status: 'allowed',
      });
      sessionStorage.setItem(
        'craft-ts.guided-resume.writes',
        JSON.stringify(
          Array.from({ length: 200 }, () => entry('2020-01-01T00:00:00.000Z')),
        ),
      );
      const { runtime } = mockRuntime(readOnlyGoto(), {});
      const withJournal = {
        ...(runtime as object),
        navigate: vi.fn(async (route: string) => {
          // The journal keeps its last 200 entries: a write pushes one out.
          const journal = JSON.parse(
            sessionStorage.getItem('craft-ts.guided-resume.writes') ?? '[]',
          ) as unknown[];
          sessionStorage.setItem(
            'craft-ts.guided-resume.writes',
            JSON.stringify(
              [...journal, entry(new Date().toISOString())].slice(-200),
            ),
          );
          history.replaceState(null, '', route);
        }),
        writeJournal: { activate: () => undefined, isActive: () => true },
      };

      await expect(
        runResumeRecipe({ id: RECIPE_ID }, withJournal as never),
      ).resolves.toMatchObject({
        status: 'failed',
        error: expect.stringContaining('1 écriture'),
      });
    });
  });

  it('does not wait for ever on the answer of a goto', async () => {
    const { runtime } = mockRuntime(
      makeRecipe([{ type: 'goto', route: '/paiement', timeoutMs: 100 }]),
      {},
    );
    const held = {
      ...(runtime as object),
      navigate: (route: string) => {
        history.replaceState(null, '', route);
        return new Promise(() => undefined);
      },
    };

    await expect(
      runResumeRecipe({ id: RECIPE_ID }, held as never),
    ).resolves.toMatchObject({ status: 'completed' });
  });

  it('proves a fresh tab only for the first run of the recipe the dashboard launched the tab with', async () => {
    const recipe = makeRecipe([{ type: 'goto', route: '/paiement' }]);
    const freshTabs: unknown[] = [];
    const { runtime } = mockRuntime(recipe, {});
    const answer = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input, init) => {
      if (
        String(input).endsWith(`/sessions/recipes/${RECIPE_ID}/runs`) &&
        init?.method === 'POST'
      )
        freshTabs.push(JSON.parse(String(init.body))['freshTab']);
      return answer(input, init);
    }) as typeof fetch;
    const launch = (recipeId: string, launchId: string) => {
      // What the app initializer does with the dashboard's launch URL.
      history.replaceState(
        null,
        '',
        `/?craft-resume-recipe=${recipeId}&craft-resume-recipe-launch=${launchId}`,
      );
      ɵclaimResumeRecipeLaunch(location.search);
      history.replaceState(
        null,
        '',
        `/?craft-resume-recipe-launch=${launchId}`,
      );
    };
    // Even a recorder stamping a launch id on the URL must not count.
    const stamp = () =>
      history.replaceState(
        null,
        '',
        `${location.pathname}?craft-resume-recipe-launch=00000000-0000-4000-8000-000000000099`,
      );
    window.addEventListener('craft-debug-session-recipe-run', stamp);
    try {
      // An agent run, then a re-run without navigation.
      await runResumeRecipe({ id: RECIPE_ID }, runtime);
      await runResumeRecipe({ id: RECIPE_ID }, runtime);
      // A launch for another recipe proves nothing for this one.
      launch(
        '00000000-0000-4000-8000-000000000097',
        '00000000-0000-4000-8000-000000000096',
      );
      await runResumeRecipe({ id: RECIPE_ID }, runtime);
      // The dashboard launch of this recipe: its first run only.
      launch(RECIPE_ID, '00000000-0000-4000-8000-000000000095');
      await runResumeRecipe({ id: RECIPE_ID }, runtime);
      await runResumeRecipe({ id: RECIPE_ID }, runtime);
    } finally {
      window.removeEventListener('craft-debug-session-recipe-run', stamp);
    }

    expect(freshTabs).toEqual([false, false, false, true, false]);
  });

  it('holds the native form post a read-only page action submits under the simulated network', async () => {
    const form = document.createElement('form');
    form.method = 'post';
    form.action = '/commande';
    const coupon = document.createElement('input');
    coupon.setAttribute('data-craft-name', 'coupon');
    form.append(coupon);
    document.body.append(form);
    const submitted: Event[] = [];
    form.addEventListener('submit', (event) => submitted.push(event));
    const requestSubmit = vi.spyOn(form, 'requestSubmit');
    const logServerUrl = 'http://127.0.0.1:4319';
    const recipe = {
      ...makeRecipe([
        { type: 'act', action: { id: 'coupon', press: 'Enter' } },
      ]),
      objective: {
        goal: 'Observer le paiement',
        exact: [],
        approximate: [],
        mayWrite: false,
      },
      network: {
        mode: 'mocked',
        mocks: [
          {
            call: 'POST /api/orders',
            defaultCaseId: 'placed',
            cases: [{ id: 'placed', kind: 'success', response: '{}' }],
          },
        ],
      },
    };
    const { runtime } = mockRuntime(recipe, {});
    try {
      const result = await runResumeRecipe({ id: RECIPE_ID }, {
        ...(runtime as object),
        logServerUrl,
        setNetwork: setGuidedResumeNetwork,
        writeJournal: ɵguidedResumeWriteJournal(logServerUrl),
      } as never);

      expect(requestSubmit).toHaveBeenCalledTimes(1);
      expect(submitted).toHaveLength(1);
      // Prevented: the browser does not post the form.
      expect(submitted[0]?.defaultPrevented).toBe(true);
      expect(ɵreadGuidedResumeWrites()).toContainEqual(
        expect.objectContaining({
          method: 'POST',
          url: `${location.origin}/commande`,
          transport: 'form',
          status: 'held',
        }),
      );
      expect(result).toMatchObject({
        status: 'failed',
        error: expect.stringContaining('1 écriture'),
      });
    } finally {
      setGuidedResumeNetwork(undefined);
      form.remove();
    }
  });

  it('expects a text the page shows, without reading the agent panels', async () => {
    const notice = document.createElement('p');
    const chat = document.createElement('aside');
    chat.setAttribute('data-craft-guided-resume-chat', '');
    chat.textContent = 'Recette démarrée : refuser avec « Stock insuffisant ».';
    document.body.append(notice, chat);
    const expectText = makeRecipe([
      {
        type: 'expect',
        level: 'essential',
        timeoutMs: 30,
        condition: { text: 'Stock insuffisant' },
      },
    ]);
    try {
      await expect(
        runResumeRecipe({ id: RECIPE_ID }, mockRuntime(expectText, {}).runtime),
      ).resolves.toMatchObject({ status: 'failed', failedStep: 0 });

      sessionStorage.clear();
      notice.textContent = 'Stock insuffisant : Croissant pur beurre.';
      await expect(
        runResumeRecipe({ id: RECIPE_ID }, mockRuntime(expectText, {}).runtime),
      ).resolves.toMatchObject({ status: 'completed' });
    } finally {
      notice.remove();
      chat.remove();
    }
  });

  it('lets the page render before an ensure decides its remedy is needed', async () => {
    const page = document.createElement('main');
    document.body.append(page);
    const signedOut = makeRecipe([
      {
        type: 'ensure',
        condition: { text: 'Se connecter en tant que' },
        // Would fail: the control does not exist. It must not run.
        remedy: { type: 'act', action: { id: 'sign-out' } },
      },
    ]);
    const rendered = setTimeout(
      () => (page.textContent = 'Se connecter en tant que Léo'),
      150,
    );
    try {
      await expect(
        runResumeRecipe({ id: RECIPE_ID }, mockRuntime(signedOut, {}).runtime),
      ).resolves.toMatchObject({ status: 'completed' });
    } finally {
      clearTimeout(rendered);
      page.remove();
    }
  });

  it('applies an expectation remedy and records accessory deviations without failing', async () => {
    const recipe = makeRecipe([
      {
        type: 'expect',
        level: 'essential',
        timeoutMs: 1,
        condition: {
          address: 'adminDesk / state:productDraft',
          path: 'price',
          equals: '4.83',
        },
        remedy: {
          type: 'invoke',
          address: 'adminDesk / state:productDraft / method:edit',
          args: [{ price: '4.83' }],
        },
      },
      {
        type: 'expect',
        level: 'accessory',
        timeoutMs: 1,
        condition: { response: 'product', path: 'sort', equals: 'name' },
      },
    ]);
    const { runtime, state } = mockRuntime(recipe, {
      'adminDesk / state:productDraft': { price: '3.50' },
    });

    await expect(
      runResumeRecipe({ id: RECIPE_ID }, runtime),
    ).resolves.toMatchObject({
      status: 'completed',
      deviations: [expect.stringContaining('sort')],
    });
    expect(state['adminDesk / state:productDraft']).toMatchObject({
      price: '4.83',
    });
  });

  it('moves a failed run back to the repaired step boundary', async () => {
    const recipe = makeRecipe([
      {
        type: 'invoke',
        address: 'adminDesk / state:productDraft / method:edit',
        args: [{ price: '4.00' }],
      },
    ]);
    const { runtime } = mockRuntime(recipe, {
      'adminDesk / state:productDraft': { price: '3.50' },
    });
    const run = (await runResumeRecipe(
      { id: RECIPE_ID, supervised: true },
      runtime,
    )) as { runId: string };

    expect(
      repairResumeRecipeRun({ runId: run.runId, fromStep: 0 }),
    ).toMatchObject({ updated: true, nextStep: 0 });
    await expect(
      runResumeRecipe(
        { id: RECIPE_ID, runId: run.runId, supervised: true },
        runtime,
      ),
    ).resolves.toMatchObject({ completedStep: 0 });
  });

  it('continues a failed run from a repaired step instead of replaying its prefix', async () => {
    const steps: Record<string, unknown>[] = [
      {
        type: 'expect',
        level: 'essential',
        timeoutMs: 1,
        condition: {
          address: 'adminDesk / state:productDraft',
          path: 'price',
          equals: '4.83',
        },
      },
      {
        type: 'invoke',
        address: 'adminDesk / state:productDraft / method:edit',
        args: [{ price: '3.50' }],
      },
    ];
    const recipe = makeRecipe(steps);
    const { runtime, state } = mockRuntime(recipe, {
      'adminDesk / state:productDraft': { price: '3.50' },
    });
    const failed = (await runResumeRecipe({ id: RECIPE_ID }, runtime)) as {
      runId: string;
      status: string;
    };
    expect(failed).toMatchObject({ status: 'failed', failedStep: 0 });

    steps[0] = {
      type: 'invoke',
      address: 'adminDesk / state:productDraft / method:edit',
      args: [{ price: '4.83' }],
    };
    expect(
      repairResumeRecipeRun({ runId: failed.runId, fromStep: 0 }),
    ).toMatchObject({ updated: true });
    await expect(
      runResumeRecipe({ id: RECIPE_ID, runId: failed.runId }, runtime),
    ).resolves.toMatchObject({ status: 'completed' });
    expect(state['adminDesk / state:productDraft']).toMatchObject({
      price: '3.50',
    });
  });
});
