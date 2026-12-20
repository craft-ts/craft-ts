/**
 * The `layout-stable` obligations: the sites that show a loading feedback, the
 * ids they get, and the browser proofs that discharge them.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { BehaviorCatalog } from './behavior-catalog.ts';
import { behaviorProofsFromTrace } from './behavior-proofs.ts';
import {
  layoutFeedbackSitesOfSource,
  layoutStableId,
} from './layout-feedback-sites.ts';
import {
  LAYOUT_PROOF_DIRECTORY,
  readLayoutProofIndex,
} from './layout-proof-index.ts';

const ids = (text: string) =>
  layoutFeedbackSitesOfSource(text, 'x.ts')
    .map((site) => site.id)
    .sort();

describe('layoutFeedbackSitesOfSource', () => {
  it('names a site after the component, the sources and the phase', () => {
    expect(layoutStableId('lab', ['view.b', 'a', 'a'], 'loading')).toBe(
      'layout-stable:lab.a+b#loading',
    );
  });

  it('gives a site per phase of an asyncStateNode', () => {
    expect(
      ids(`craftComponent('lab', () => {
        asyncStateNode(view.sales, { loading: () => 'a', reloading: () => 'b' });
      })`),
    ).toEqual([
      'layout-stable:lab.sales#loading',
      'layout-stable:lab.sales#reloading',
    ]);
  });

  it('skips a phase declared with noFeedback', () => {
    expect(
      ids(`craftComponent('lab', () => {
        asyncStateNode(view.sales, { loading: noFeedback('quiet'), reloading: () => 'b' });
      })`),
    ).toEqual(['layout-stable:lab.sales#reloading']);
  });

  it('counts busy as both phases', () => {
    expect(
      ids(`craftComponent('lab', () => {
        asyncStateNode(view.sales, { busy: () => 'b' });
      })`),
    ).toEqual([
      'layout-stable:lab.sales#loading',
      'layout-stable:lab.sales#reloading',
    ]);
  });

  it('follows a local alias back to the resource', () => {
    expect(
      ids(`craftComponent('lab', () => {
        const quote = view.deliveryQuote;
        asyncStateNode(quote, { loading: () => 'a' });
      })`),
    ).toEqual(['layout-stable:lab.deliveryQuote#loading']);
  });

  it('counts an asyncPhase option as both phases', () => {
    expect(
      ids(`craftComponent('lab', () => {
        const x = { asyncPhase: view.people };
      })`),
    ).toEqual([
      'layout-stable:lab.people#loading',
      'layout-stable:lab.people#reloading',
    ]);
  });
});

describe('layout proofs', () => {
  const catalog: BehaviorCatalog = {
    version: 1,
    behaviors: [{ id: 'layout-stable:lab.sales#loading', kind: 'layout-stable' }],
  };
  const trace = (outcome: string, key = 'layout-stable:lab.sales#loading') => ({
    steps: [{ key, kind: 'layout', detail: { behavior: key, outcome } }],
  });

  it('proves an obligation from a stable layout step', () => {
    expect(behaviorProofsFromTrace(catalog, trace('stable'))).toContain(
      'layout-stable:lab.sales#loading',
    );
  });

  it('does not prove from a shifting layout or an unknown id', () => {
    expect(behaviorProofsFromTrace(catalog, trace('shifted'))).toEqual([]);
    expect(
      behaviorProofsFromTrace(catalog, trace('stable', 'layout-stable:lab.other#loading')),
    ).toEqual([]);
  });

  describe('index', () => {
    const appDir = mkdtempSync(join(tmpdir(), 'layout-proofs-'));
    afterAll(() => rmSync(appDir, { recursive: true, force: true }));

    it('reads the proofs of the spec files that still exist', () => {
      mkdirSync(join(appDir, LAYOUT_PROOF_DIRECTORY), { recursive: true });
      mkdirSync(join(appDir, 'e2e'));
      writeFileSync(join(appDir, 'e2e/lab.spec.ts'), '');
      const write = (name: string, file: string) =>
        writeFileSync(
          join(appDir, LAYOUT_PROOF_DIRECTORY, name),
          JSON.stringify({ version: 1, file, test: 'sales', trace: trace('stable') }),
        );
      write('a.json', 'e2e/lab.spec.ts');
      write('b.json', 'e2e/gone.spec.ts');
      expect(Object.keys(readLayoutProofIndex(appDir))).toEqual([
        'e2e/lab.spec.ts > sales',
      ]);
    });
  });
});
