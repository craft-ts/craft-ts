import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  analyzeDependencyGraph,
  type DependencyGraph,
} from '@craft-ts/dev-tools/dependency-graph';
import {
  normalizeSessionTrace,
  sessionCoverageUnits,
} from '@craft-ts/session-trace';
import {
  changesFromUnifiedDiff,
  relevantGoldenSessions,
  type GoldenSetForImpact,
} from './relevant-sessions.js';

const repository = fileURLToPath(new URL('../../..', import.meta.url));
const app = `${repository}apps/demo-ecommerce`;
const fixtures = `${repository}packages/session-trace/src/__fixtures__`;

describe('changesFromUnifiedDiff', () => {
  it('reads the changed lines of each file, new side', () => {
    const diff = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -3 +3 @@ export const a = 1;',
      '@@ -10,0 +11,4 @@',
      '@@ -20,2 +24,0 @@',
      'diff --git a/src/gone.ts b/src/gone.ts',
      '--- a/src/gone.ts',
      '+++ /dev/null',
      '@@ -1,5 +0,0 @@',
    ].join('\n');
    expect(changesFromUnifiedDiff(diff)).toEqual([
      // The two lines removed after line 24: between 24 and 25, nothing new.
      {
        file: 'src/a.ts',
        lines: [
          [3, 3],
          [11, 14],
          [25, 24],
        ],
      },
      { file: 'src/gone.ts' },
    ]);
  });
});

describe('relevantGoldenSessions on the e-commerce demo', () => {
  let graph: DependencyGraph;
  let goldenSet: GoldenSetForImpact;
  const node = (
    kind: string,
    test: (details: Record<string, unknown>, label: string) => boolean,
  ) => {
    const found = graph.nodes.find(
      (candidate) =>
        candidate.kind === kind &&
        test(candidate.details ?? {}, candidate.label),
    );
    if (!found?.filePath || found.line === undefined)
      throw new Error(`${kind} introuvable`);
    return found as typeof found & { filePath: string; line: number };
  };
  const relevant = (changes: Parameters<typeof relevantGoldenSessions>[2]) =>
    relevantGoldenSessions(graph, goldenSet, changes, { rootDir: app });
  const hits = (result: ReturnType<typeof relevant>) =>
    Object.fromEntries(
      result.sessions.map((session) => [session.sessionId, session.hit]),
    );

  beforeAll(() => {
    graph = analyzeDependencyGraph({
      rootDir: app,
      tsConfigFilePath: 'tsconfig.json',
    });
    // The sessions the demo's e2e recorded: a purchase, a product edit, an admin in two tabs.
    goldenSet = {
      sessions: [
        'shop.checkout',
        'admin.edit-product',
        'admin.multicontext',
      ].map((sessionId) => ({
        sessionId,
        recordedAt: '2026-11-01T00:00:00.000Z',
        units: sessionCoverageUnits(
          normalizeSessionTrace(
            JSON.parse(
              gunzipSync(
                readFileSync(`${fixtures}/${sessionId}.session.json.gz`),
              ).toString('utf8'),
            ) as { events: Record<string, unknown>[] },
          ),
        ),
      })),
    };
    // Analysing a whole app takes several seconds.
  }, 120_000);

  it('replays the purchase first when the confirmation button changes', () => {
    const button = node(
      'template-element',
      (details) => details['localName'] === 'confirm-order',
    );
    const result = relevant([
      { file: button.filePath, lines: [[button.line, button.line]] },
    ]);
    expect(hits(result)).toEqual({ 'shop.checkout': 'direct' });
    expect(result.sessions[0]).toMatchObject({
      sessionId: 'shop.checkout',
      units: expect.arrayContaining([
        'interaction:EcommerceCheckoutPage:button:confirm-order:click',
      ]),
      because: expect.arrayContaining(['template-element:confirm-order']),
    });
    expect(result.untouched).toBe(2);
  });

  it('replays the admin sessions, not the purchase, when the admin dashboard changes', () => {
    const dashboard = node(
      'component',
      (_details, label) => label === 'EcommerceAdminDashboard',
    );
    const result = relevant([
      {
        file: dashboard.filePath,
        lines: [[dashboard.line + 30, dashboard.line + 30]],
      },
    ]);
    expect(hits(result)).toEqual({
      'admin.edit-product': 'direct',
      'admin.multicontext': 'direct',
    });
  });

  it('replays every session when an HTTP route of the shop changes, because the graph has no node for it', () => {
    // A route lives in `server/routes.ts` and its call in `client/api.ts`,
    // helpers the graph does not model: no node covers them, so no session can
    // be left out. The recorded checkout does call that route.
    const order = 'http:POST:/api/orders:ok';
    expect(
      goldenSet.sessions
        .filter((session) => session.units.includes(order))
        .map((session) => session.sessionId),
    ).toEqual(['shop.checkout']);
    for (const file of ['src/server/routes.ts', 'src/client/api.ts']) {
      const result = relevant([{ file, lines: [[1, 1]] }]);
      expect(result.unmappedFiles).toEqual([file]);
      expect(hits(result)).toEqual({
        'shop.checkout': 'unmapped',
        'admin.edit-product': 'unmapped',
        'admin.multicontext': 'unmapped',
      });
    }
  });

  it('ignores what a replay cannot show, and replays everything for a code file it does not know', () => {
    expect(
      relevant([
        { file: 'src/client/app.routes.spec.ts' },
        { file: 'README.md' },
      ]),
    ).toMatchObject({
      sessions: [],
      ignoredFiles: ['src/client/app.routes.spec.ts', 'README.md'],
    });
    const unknown = relevant([
      {
        file: `${repository}libs/core/src/lib/craft-state.ts`,
        lines: [[1, 1]],
      },
    ]);
    expect(unknown.unmappedFiles).toHaveLength(1);
    expect(unknown.sessions.map((session) => session.hit)).toEqual([
      'unmapped',
      'unmapped',
      'unmapped',
    ]);
  });

  it('puts a removed line in the nodes around it, not in the call on the line before', () => {
    // « Ajouter au panier » no longer forgets the choices: the line after the
    // cart's `add` is gone. The cart is read by every page; the composer is not.
    const file = `${app}/src/client/formula-page.ts`;
    const forget =
      readFileSync(file, 'utf8')
        .split('\n')
        .findIndex((line) =>
          line.includes('shopUi.formulaPicks.forget(formula.id)'),
        ) + 1;
    expect(forget).toBeGreaterThan(1);
    // The diff `git diff -U0` gives for that removal.
    const diff = [
      '--- a/src/client/formula-page.ts',
      '+++ b/src/client/formula-page.ts',
      `@@ -${forget} +${forget - 1},0 @@`,
    ].join('\n');
    const result = relevant(
      changesFromUnifiedDiff(diff).map((change) => ({ ...change, file })),
    );
    const changed = result.changed.map((node) => `${node.kind}:${node.label}`);
    expect(changed).toEqual(
      expect.arrayContaining([
        'component:EcommerceFormulaComposer',
        'template-element:add-formula',
      ]),
    );
    expect(changed).not.toContain('property:cart.cartLines');
    // The other pages provide their own instance of the services the formula
    // page provides: none of them is touched through it.
    expect(result.sessions.flatMap((session) => session.because)).not.toContain(
      'service:storefrontView',
    );
  });

  it('replays everything for a stylesheet: it changes what every page shows', () => {
    const result = relevant([
      { file: 'src/client/app.css', lines: [[38, 38]] },
    ]);
    expect(result.unmappedFiles).toEqual(['src/client/app.css']);
    expect(result.sessions.map((session) => session.hit)).toEqual([
      'unmapped',
      'unmapped',
      'unmapped',
    ]);
  });

  it('takes the whole file when the changed lines fall outside every node', () => {
    const button = node(
      'template-element',
      (details) => details['localName'] === 'confirm-order',
    );
    expect(
      hits(relevant([{ file: button.filePath, lines: [[1, 1]] }]))[
        'shop.checkout'
      ],
    ).toBe('direct');
  });
});
