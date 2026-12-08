// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanUpCheckpoint,
  reopenCheckpointFromUrl,
  decodedAnswer,
  fillTemplate,
  runProbes,
  validateCheckpoint,
} from './guided-resume-checkpoints';

const state = {
  'service:session#3 / query:signInProcess#1': {
    token: 'tok-123',
    user: { id: 'u-7' },
  },
  'component:ProductEditor#2 / state:productId': 'p-9034',
};
const registry = { capture: () => state };

function checkpoint(overrides: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    origin: location.origin,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    ttlReason: 'jeton valable une heure',
    snapshot: {},
    probes: [
      {
        url: '/api/products/{{state component:ProductEditor / state:productId .}}',
        headers: {
          authorization:
            'Bearer {{state service:session / query:signInProcess token}}',
        },
        expect: { status: 200, match: ['Flat white'] },
      },
    ],
    created: [
      {
        kind: 'product',
        id: 'p-9034',
        cleanup: {
          method: 'DELETE',
          url: '/api/products/p-9034',
          expect: { status: 204 },
        },
      },
    ],
    ...overrides,
  };
}

describe('resume checkpoints in the tab', () => {
  const nativeFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = nativeFetch;
    history.replaceState(null, '', '/');
    document
      .querySelectorAll('[data-craft-resume-checkpoint-notice]')
      .forEach((notice) => notice.remove());
  });

  it('fills probes from the live state', () => {
    expect(
      fillTemplate(
        {
          id: '{{state component:ProductEditor / state:productId .}}',
          user: '{{state service:session / query:signInProcess user}}',
          note: 'pour {{state service:session / query:signInProcess user.id}}',
        },
        state,
      ),
    ).toEqual({ id: 'p-9034', user: { id: 'u-7' }, note: 'pour u-7' });
    expect(() =>
      fillTemplate('{{state component:Nope / state:x .}}', state),
    ).toThrow('no live state');
  });

  it('runs probes as the tab and tells which one fails', async () => {
    const seen: Array<[string, string | null]> = [];
    let product = 'Flat white';
    globalThis.fetch = async (input, init) => {
      seen.push([
        String(input),
        new Headers(init?.headers).get('authorization'),
      ]);
      return new Response(JSON.stringify({ name: product }), { status: 200 });
    };

    await expect(
      validateCheckpoint(checkpoint(), registry),
    ).resolves.toMatchObject({ valid: true });
    expect(seen[0]).toEqual([
      `${location.origin}/api/products/p-9034`,
      'Bearer tok-123',
    ]);

    product = 'Espresso';
    await expect(
      validateCheckpoint(checkpoint(), registry),
    ).resolves.toMatchObject({
      valid: false,
      probes: [{ ok: false, missing: ['Flat white'] }],
    });
  });

  it('never probes another origin, an expired point or one taken elsewhere', async () => {
    globalThis.fetch = async () => new Response('', { status: 200 });
    await expect(
      runProbes([{ url: 'https://api.example.com/me', expect: {} }], registry),
    ).resolves.toEqual([
      expect.objectContaining({
        ok: false,
        error: expect.stringContaining('l’app elle-même'),
      }),
    ]);
    await expect(
      validateCheckpoint(
        checkpoint({ expiresAt: '2001-01-01T00:00:00Z' }),
        registry,
      ),
    ).resolves.toMatchObject({ valid: false, expired: true, probes: [] });
    await expect(
      validateCheckpoint(
        checkpoint({ origin: 'https://staging.example.com' }),
        registry,
      ),
    ).resolves.toMatchObject({ valid: false, originMatches: false });
  });

  it('lets application startup finish while an expired point starts its linked recipe', async () => {
    history.replaceState(null, '', '/admin?craft-resume-checkpoint=c1');
    globalThis.fetch = async () =>
      Response.json({
        checkpoint: checkpoint({
          id: 'c1',
          expiresAt: '2001-01-01T00:00:00.000Z',
          recipeId: 'recipe-1',
        }),
      });
    let finishRecipe!: () => void;
    const recipeWait = new Promise<void>((resolve) => {
      finishRecipe = resolve;
    });
    let startedRecipe = false;

    await reopenCheckpointFromUrl(
      'http://log.test',
      { registry, storageRegistry: { capture: async () => [] } } as never,
      async (id) => {
        expect(id).toBe('recipe-1');
        startedRecipe = true;
        await recipeWait;
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(startedRecipe).toBe(true);
    expect(location.search).toBe('');
    finishRecipe();
  });

  it('cleans up what the resume created', async () => {
    const calls: string[] = [];
    globalThis.fetch = async (input, init) => {
      calls.push(`${init?.method} ${String(input)}`);
      return new Response(null, { status: 204 });
    };
    await expect(cleanUpCheckpoint(checkpoint(), registry)).resolves.toEqual([
      expect.objectContaining({
        kind: 'product',
        id: 'p-9034',
        ok: true,
        status: 204,
      }),
    ]);
    expect(calls).toEqual([`DELETE ${location.origin}/api/products/p-9034`]);
  });

  it('matches a probe against the decoded answer of a server function', async () => {
    // Server functions answer a JSON string that holds JSON.
    const answer = JSON.stringify(
      JSON.stringify({ token: 't', user: { role: 'admin' } }),
    );
    expect(decodedAnswer(answer)).toBe('{"token":"t","user":{"role":"admin"}}');
    globalThis.fetch = async () => new Response(answer, { status: 200 });
    await expect(
      runProbes(
        [
          {
            method: 'POST',
            url: '/__server-functions',
            expect: { status: 200, match: ['"role":"admin"'] },
          },
        ],
        registry,
      ),
    ).resolves.toEqual([expect.objectContaining({ ok: true })]);
  });
});
