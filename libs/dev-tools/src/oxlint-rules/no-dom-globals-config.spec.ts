import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const noDomGlobals = require('./no-dom-globals-config.cjs');
const libsRoot = fileURLToPath(new URL('../../../', import.meta.url));
const oxlint = require
  .resolve('oxlint/package.json')
  .replace('package.json', 'bin/oxlint');

const FIXTURES = {
  'unbound.ts': `export function insertSelect(selector: string) {
    return { path: \`\${name}.state\`, selector };
  }`,
  'boundary.ts': `export const url = origin;`,
  'accepted.ts': `export const path = (name: string) => [name, window.name, globalThis.status];`,
};

let directory: string;
let diagnostics: { filename: string; message: string; help?: string }[];

// The rule is Oxlint's own: only Oxlint itself can run it.
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'craft-no-dom-globals-'));
  await Promise.all([
    ...Object.entries(FIXTURES).map(([name, text]) =>
      writeFile(join(directory, name), text),
    ),
    writeFile(
      join(directory, 'lint.json'),
      JSON.stringify({
        categories: { correctness: 'off' },
        overrides: [noDomGlobals],
      }),
    ),
  ]);
  diagnostics = await new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [oxlint, '--config', 'lint.json', '--format', 'json', '.'],
      { cwd: directory },
      (_, stdout, stderr) => {
        try {
          resolve(JSON.parse(stdout).diagnostics);
        } catch {
          reject(new Error(`${stdout}${stderr}`));
        }
      },
    );
  });
}, 30_000);

afterAll(() => rm(directory, { recursive: true, force: true }));

const messages = (file: keyof typeof FIXTURES) =>
  diagnostics
    .filter(({ filename }) => filename.endsWith(file))
    .map(({ message, help }) => `${message} ${help ?? ''}`);

describe('no DOM globals in libs', () => {
  it('reports an unbound `name`, which lib.dom lets type-check', () => {
    expect(messages('unbound.ts')).toHaveLength(1);
    expect(messages('unbound.ts')[0]).toContain(
      'Declare or rename the variable',
    );
  });

  it('names the injected boundary when there is one', () => {
    expect(messages('boundary.ts')[0]).toContain('BrowserLocation.origin');
  });

  it('accepts a bound name and an explicit browser read', () => {
    expect(messages('accepted.ts')).toEqual([]);
  });

  it('is enabled by every lib', async () => {
    const libs = readdirSync(libsRoot).filter((lib) =>
      existsSync(join(libsRoot, lib, 'package.json')),
    );
    const missing: string[] = [];
    for (const lib of libs) {
      const { default: config } = await import(
        /* @vite-ignore */ join(libsRoot, lib, 'oxlint.config.mts')
      );
      const enabled = config.overrides?.some(
        (override: typeof noDomGlobals) =>
          String(override.files) === String(noDomGlobals.files) &&
          override.rules['no-restricted-globals']?.[0] === 'error',
      );
      if (!enabled) missing.push(lib);
    }
    expect(libs.length).toBeGreaterThan(10);
    expect(missing).toEqual([]);
  }, 60_000);
});
