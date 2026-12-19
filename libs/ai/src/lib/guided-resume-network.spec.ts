// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resolveGuidedResumeScenarioReferences,
  resolveGuidedResumeMock,
  setGuidedResumeNetwork,
  type GuidedResumeNetwork,
} from './guided-resume-network';

const network: GuidedResumeNetwork = {
  mode: 'mocked',
  mocks: [
    {
      call: 'GET http://localhost/api/admin/overview',
      defaultCaseId: 'ready',
      cases: [
        { id: 'ready', kind: 'success', response: 'with-donut' },
        { id: 'deleted', kind: 'success', response: 'without-donut' },
        { id: 'offline', kind: 'failure', message: 'Offline' },
      ],
    },
    {
      call: 'DELETE /api/products/donut',
      defaultCaseId: 'removed',
      cases: [
        {
          id: 'removed',
          kind: 'success',
          response: 'deleted',
          nextChoices: { 'GET http://localhost/api/admin/overview': 'deleted' },
        },
        { id: 'offline', kind: 'failure', message: 'Offline' },
      ],
    },
  ],
};

beforeEach(() => vi.stubGlobal('location', { origin: 'http://localhost' }));
afterEach(() => {
  setGuidedResumeNetwork(undefined);
  vi.unstubAllGlobals();
});

describe('guided resume network mock transitions', () => {
  it('uses a success case transition for subsequent calls and resets on rearm', () => {
    const choices = {
      'GET http://localhost/api/admin/overview': 'ready',
      'DELETE /api/products/donut': 'removed',
    };
    const overview = { method: 'GET', url: '/api/admin/overview' };
    setGuidedResumeNetwork(network, choices);

    expect(resolveGuidedResumeMock(overview)).toEqual({
      active: true,
      value: 'with-donut',
    });
    expect(
      resolveGuidedResumeMock({ method: 'DELETE', url: '/api/products/donut' }),
    ).toEqual({ active: true, value: 'deleted' });
    expect(resolveGuidedResumeMock(overview)).toEqual({
      active: true,
      value: 'without-donut',
    });

    setGuidedResumeNetwork(network, choices);
    expect(resolveGuidedResumeMock(overview)).toEqual({
      active: true,
      value: 'with-donut',
    });
  });

  it('fails closed on a call no mock names', () => {
    setGuidedResumeNetwork(network, {});
    const resolution = resolveGuidedResumeMock({
      method: 'POST',
      url: '/api/orders',
    });
    expect(resolution).toMatchObject({ active: true });
    expect('error' in resolution && resolution.error.message).toContain(
      'POST http://localhost/api/orders',
    );
  });

  it('resolves a versioned scenario to its encoded transport response', async () => {
    const referenced: GuidedResumeNetwork = {
      mode: 'mocked',
      mocks: [
        {
          call: 'GET /api/catalog',
          defaultCaseId: 'catalog',
          cases: [
            {
              id: 'catalog',
              kind: 'success',
              scenario: {
                operationId: 'ecommerce.catalog',
                scenarioId: 'catalog-with-seasonal-products',
                catalogVersion: 'v1',
              },
            },
            { id: 'offline', kind: 'failure', message: 'Offline' },
          ],
        },
      ],
    };
    const resolved = await resolveGuidedResumeScenarioReferences(
      referenced,
      'http://localhost:4204',
      async (input) => {
        expect(String(input)).toContain('operationId=ecommerce.catalog');
        return Response.json({
          catalogVersion: 'v1',
          category: 'success',
          response: '{"products":[]}',
        });
      },
    );
    expect(resolved.mocks[0]?.cases[0]).toMatchObject({
      id: 'catalog',
      kind: 'success',
      response: '{"products":[]}',
      scenario: { catalogVersion: 'v1' },
    });
  });

  it('rejects stale scenario references instead of selecting different data', async () => {
    const referenced: GuidedResumeNetwork = {
      mode: 'mocked',
      mocks: [
        {
          call: 'GET /api/catalog',
          cases: [
            {
              id: 'catalog',
              kind: 'success',
              scenario: {
                operationId: 'ecommerce.catalog',
                scenarioId: 'catalog-with-seasonal-products',
                catalogVersion: 'v1',
              },
            },
          ],
        },
      ],
    };
    await expect(
      resolveGuidedResumeScenarioReferences(
        referenced,
        'http://localhost:4204',
        async () =>
          Response.json({
            catalogVersion: 'v2',
            category: 'success',
            response: '{}',
          }),
      ),
    ).rejects.toThrow('Référence périmée');
  });

  it('turns a business-error scenario into its Craft exception and a transport failure into a failure', async () => {
    const scenario = (scenarioId: string) => ({
      operationId: 'ecommerce.checkout',
      scenarioId,
      catalogVersion: 'v1',
    });
    const resolved = await resolveGuidedResumeScenarioReferences(
      {
        mode: 'mocked',
        mocks: [
          {
            call: 'POST /api/orders',
            cases: [
              {
                id: 'out-of-stock',
                kind: 'success',
                scenario: scenario('checkout-out-of-stock'),
              },
              {
                id: 'down',
                kind: 'success',
                scenario: scenario('checkout-down'),
              },
            ],
          },
        ],
      },
      'http://localhost:4204',
      async (input) =>
        String(input).includes('checkout-out-of-stock')
          ? Response.json({
              catalogVersion: 'v1',
              category: 'business-error',
              failure: {
                tag: 'StoreError',
                code: 'STORE_ERROR',
                message: 'Stock insuffisant : Croissant pur beurre.',
              },
            })
          : Response.json({
              catalogVersion: 'v1',
              category: 'transport-failure',
              failure: { message: 'Service indisponible.' },
            }),
    );
    expect(resolved.mocks[0]?.cases).toEqual([
      {
        id: 'out-of-stock',
        kind: 'exception',
        tag: 'StoreError',
        payload: {
          code: 'STORE_ERROR',
          message: 'Stock insuffisant : Croissant pur beurre.',
        },
      },
      { id: 'down', kind: 'failure', message: 'Service indisponible.' },
    ]);
  });
});
