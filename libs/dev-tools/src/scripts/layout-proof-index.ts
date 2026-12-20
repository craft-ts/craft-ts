/**
 * The proofs the browser tests leave for the `layout-stable` obligations,
 * kept out of git like the unit proofs (`behavior-proof-index.ts`).
 *
 * `expectStableLayout` (`layout-proof.ts`) writes one file per passing test
 * into `<app>/.craft/layout-proofs/`; one file per test, so that parallel
 * Playwright workers never write the same file. The architecture suite reads
 * them back as traces, keyed `<spec file> > <test title>` relative to the app,
 * next to the unit traces: the obligations, waivers and reports are the ones
 * of every other behaviour.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { BehaviorTraceLike } from './behavior-proofs.ts';

export const LAYOUT_PROOF_DIRECTORY = '.craft/layout-proofs';

export type LayoutProofFile = {
  readonly version: 1;
  /** The spec file, relative to the app. */
  readonly file: string;
  readonly test: string;
  readonly trace: BehaviorTraceLike;
};

/** The traces of the passing browser tests whose spec file still exists. */
export function readLayoutProofIndex(
  appDir: string,
  directory: string = LAYOUT_PROOF_DIRECTORY,
): Record<string, BehaviorTraceLike> {
  const root = resolve(appDir, directory);
  if (!existsSync(root)) return {};
  const traces: Record<string, BehaviorTraceLike> = {};
  for (const name of readdirSync(root).sort()) {
    if (!name.endsWith('.json')) continue;
    const proof = JSON.parse(
      readFileSync(join(root, name), 'utf8'),
    ) as Partial<LayoutProofFile>;
    if (proof.version !== 1 || !proof.file || !proof.test || !proof.trace)
      continue;
    if (!existsSync(join(appDir, proof.file))) continue;
    traces[`${proof.file} > ${proof.test}`] = proof.trace;
  }
  return traces;
}
