// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  repairResumeRecipeRun,
  runResumeRecipe,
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
    if (url.pathname === '/__server-functions') {
      const request = JSON.parse(String(init?.body)) as Record<string, unknown>;
      serverCalls.push(request);
      return Response.json({
        products: [{ id: (request['input'] as Record<string, unknown>)['id'] }],
      });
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
        address: 'ecommerce.product.save',
        input: {
          token: '{{state adminDesk / state:session token}}',
          id: 'resume-{{run}}',
          name: 'Espresso {{run}}',
        },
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
      id: 'ecommerce.product.save',
      input: {
        token: 'live-token',
        id: `resume-${RUN_ID}`,
        name: `Espresso ${RUN_ID}`,
      },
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
          address: 'ecommerce.product.save',
          input: { id: 'resume-{{run}}', name: 'Espresso {{run}}' },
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
          address: 'ecommerce.product.delete',
          input: { id: '{{created.product.id}}' },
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
    expect(
      serverCalls.map((call) => (call as Record<string, unknown>)['id']),
    ).toEqual(['ecommerce.product.save', 'ecommerce.product.delete']);
    expect((serverCalls[1] as Record<string, unknown>)['input']).toMatchObject({
      id: 'resume-' + RUN_ID,
    });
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
      objective: { goal: 'Refuser une commande', exact: [], approximate: [], mayWrite: false },
      ...(network ? { network } : {}),
    });
    try {
      const simulated = readOnly({
        mode: 'mocked',
        mocks: [
          {
            call: 'ecommerce.checkout',
            defaultCaseId: 'refused',
            cases: [
              { id: 'placed', kind: 'success', response: '{}' },
              { id: 'refused', kind: 'exception', tag: 'StoreError', payload: { message: 'Stock insuffisant' } },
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
        runResumeRecipe({ id: RECIPE_ID }, mockRuntime(readOnly(undefined), {}).runtime),
      ).resolves.toMatchObject({
        status: 'failed',
        error: expect.stringContaining('act was blocked'),
      });
      expect(clicked).toHaveBeenCalledTimes(1);
    } finally {
      button.remove();
    }
  });

  it('reports a fresh tab only when the dashboard launched it, not when the run marks the session', async () => {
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
    // The session recorder stamps a launch id on the URL when a run marks it.
    const stamp = () =>
      history.replaceState(null, '', `${location.pathname}?craft-resume-recipe-launch=00000000-0000-4000-8000-000000000099`);
    window.addEventListener('craft-debug-session-recipe-run', stamp);
    try {
      await runResumeRecipe({ id: RECIPE_ID }, runtime);
      sessionStorage.clear();
      history.replaceState(null, '', '/?craft-resume-recipe-launch=00000000-0000-4000-8000-000000000098');
      await runResumeRecipe({ id: RECIPE_ID }, runtime);
    } finally {
      window.removeEventListener('craft-debug-session-recipe-run', stamp);
    }

    expect(freshTabs).toEqual([false, true]);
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
