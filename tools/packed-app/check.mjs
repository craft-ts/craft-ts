#!/usr/bin/env node
/**
 * What a user of the published packages gets: built, packed, installed outside
 * the repository without downloading anything, type-checked, then built for
 * production and used in Chromium; and what an application pays for it.
 *
 *   node tools/packed-app/check.mjs
 *   node tools/packed-app/check.mjs --update-size-budget
 *
 * Everything happens in one temporary folder, removed on success and failure.
 */
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';

import { buildApp, checkPage } from './page.mjs';
import { buildInCopy, packAndInstall } from './packages.mjs';
import { checkSize } from './size.mjs';
import { checkTypes } from './types.mjs';

const updateBudget = process.argv.includes('--update-size-budget');
const root = resolve(import.meta.dirname, '../..');
const fixture = join(import.meta.dirname, 'fixture');

async function step(label, action) {
  const started = performance.now();
  const result = await action();
  console.log(`${label}: ${Math.round(performance.now() - started)} ms`);
  return result;
}

// The real path: macOS reaches its temporary folder through a link, and the
// compilers answer with resolved paths.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'craft-packed-app-')));
try {
  const temp = join(scratch, 'tmp');
  mkdirSync(temp);
  // What the tools themselves leave in the temporary folder goes with it.
  const env = { ...process.env, TMPDIR: temp };
  const copy = join(scratch, 'workspace');
  const consumer = join(scratch, 'consumer');

  await step('build', () => buildInCopy(root, copy, env));
  const { packages, dependencies } = await step('pack and install', () =>
    packAndInstall({ root, copy, scratch, consumer, env }),
  );
  console.log(
    `installed: ${packages.map(({ name }) => name).join(', ')}; third party: ${dependencies.join(', ')}`,
  );
  cpSync(fixture, consumer, { recursive: true });
  await step('types', () => checkTypes({ root, consumer, packages, env }));
  await step('app build', () => buildApp({ root, consumer, env }));
  await step('page', () => checkPage({ consumer }));
  await step('size', () => checkSize({ consumer, packages, updateBudget }));
  console.log('packed app: ok');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
